import { encodeBase64 } from '@sveltia/utils/file';

import { getBranchRepository } from '$lib/services/backends/git/gitea/fork';
import {
  fetchBranchCommit,
  fetchLastCommit,
  repository,
} from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { isRefusedBeforeCommit } from '$lib/services/backends/git/shared/commit-errors';
import { runSplitCommits, sortAdditions } from '$lib/services/backends/git/shared/commit-split';
import {
  assertBranchNotMoved,
  createCommitMessage,
  fetchPerPathCommits,
  MAX_FILE_COMMITS,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import { checkDirectCommitAllowed } from '$lib/services/backends/git/shared/fork';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { user } from '$lib/services/user/account.svelte';
import { getGitHash } from '$lib/services/utils/file';
import { runConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import { CommitOptions, CommitResults, FileChange, FileCommit, User } from '$lib/types/private';
 * @import { RepositoryPath } from '$lib/types/private';
 * @import { FileAddition } from '$lib/services/backends/git/shared/commit-split';
 */

/**
 * @typedef {object} CommitResponse
 * @property {object} commit Commit information, including the commit SHA and creation date.
 * @property {string} commit.sha Commit SHA.
 * @property {string} commit.created Commit creation date in ISO format.
 * @property {{ sha: string }[]} [commit.parents] Parent commits, each with its SHA.
 * @property {({ path: string, sha: string } | null)[]} files List of saved files, each with its
 * path and SHA. It can be `null` if the file was deleted.
 */

/**
 * Get the blob SHA of a file being updated, moved or deleted, as the user knows it. It normally
 * comes with the change, taken from the file cache or the asset list, but it can be missing, e.g.
 * while the cache is still being written after the site data is shown, or once it’s been cleared.
 * Gitea accepts a change without one whatever the file is now, overwriting someone else’s change,
 * so the SHA is then looked up as of the commit the site data reflects rather than the branch head,
 * which keeps the guard working.
 * @param {FileChange} change File change.
 * @param {string} [workflowBranch] Workflow branch the commit lands on, if it isn’t the configured
 * branch.
 * @returns {Promise<string | undefined>} Blob SHA, or `undefined` for a new file.
 * @throws {Error} When the site data hasn’t been loaded, or the lookup failed.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetContents
 */
const getKnownSha = async ({ action, path, previousPath, previousSha }, workflowBranch) => {
  if (action === 'create' || previousSha) {
    return previousSha;
  }

  // A workflow branch has moved on from the configured one, so the file is looked up on the branch
  // the commit lands on, in the repository it lives in. The Editorial Workflow service resolves
  // these ahead of the commit, so this is a fallback rather than the usual path
  const target = workflowBranch ? getBranchRepository(workflowBranch) : undefined;
  const repoPath = getRepositoryPath(target ?? repository);
  const ref = target?.branch ?? repositoryHead.current;
  const knownPath = (action === 'move' && previousPath) || path;

  if (!ref) {
    throw new Error(`The last known version of ${knownPath} could not be determined.`);
  }

  const filePath = encodePathSegments(knownPath);

  const { sha } = /** @type {{ sha: string }} */ (
    await fetchAPI(`${repoPath}/contents/${filePath}?ref=${encodeURIComponent(ref)}`)
  );

  return sha;
};

/**
 * Fetch the blob SHAs of the given files, other than deleted ones, as of the given commit, by
 * listing the folder of each, which takes a request per folder rather than per file. A file tracked
 * with Git LFS has the SHA of its pointer, which is what the API returns for a saved file, so it
 * can’t be computed from the content.
 * @param {object} args Arguments.
 * @param {RepositoryPath} args.repoPath Repository.
 * @param {string} args.ref Commit SHA.
 * @param {FileChange[]} args.changes File changes.
 * @returns {Promise<Map<string, string> | undefined>} Blob SHAs keyed by path, or `undefined` if a
 * file is missing.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetContentsList
 */
const fetchBlobShas = async ({ repoPath, ref, changes }) => {
  const paths = changes.filter(({ action }) => action !== 'delete').map(({ path }) => path);
  const dirs = [...new Set(paths.map((path) => path.split('/').slice(0, -1).join('/')))];
  /** @type {Map<string, string>} */
  const shas = new Map();

  await runConcurrently(dirs, async (dir) => {
    const entries = /** @type {{ path: string, sha: string }[]} */ (
      await fetchAPI(
        `${getRepositoryPath(repoPath)}/contents${dir ? `/${encodePathSegments(dir)}` : ''}` +
          `?ref=${ref}`,
      )
    );

    entries.forEach(({ path, sha }) => shas.set(path, sha));
  });

  return paths.every((path) => shas.has(path)) ? shas : undefined;
};

/**
 * Find out whether a commit request that failed has landed after all. A request can fail after
 * Gitea/Forgejo has made the commit: the response can be lost on the way back, or a gateway can
 * time out while the server is still at it, and a repeat sent after a 502 Bad Gateway is refused,
 * as a created file then exists and a changed file no longer has the given SHA. Instead of taking
 * the moved branch for a colleague’s change, the commit the branch now points at is looked up: it’s
 * taken as the commit when it sits right on top of the commit the save started from, has the same
 * message, and has changed nothing but the files being saved, including every file being created,
 * and every saved file is there. The blob SHAs, which the response would have carried, are read
 * from the folders of the saved files, which takes a request per folder.
 * @param {object} args Arguments.
 * @param {any} args.ex Error the commit request has failed with.
 * @param {RepositoryPath} args.repoPath Repository holding the branch.
 * @param {string} args.branch Branch committed to.
 * @param {string | undefined} args.baseHead Commit the branch pointed at before the request.
 * @param {string} args.message Commit message.
 * @param {FileChange[]} args.changes File changes being saved.
 * @returns {Promise<{ head?: string | null, response?: CommitResponse }>} Commit the branch points
 * at, or `null` if the branch is gone, and the commit that has landed with the intended changes, in
 * the shape of a commit response, if any.
 * @see https://github.com/sveltia/sveltia-cms/issues/1202
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetSingleCommit
 */
export const findLandedCommit = async ({ ex, repoPath, branch, baseHead, message, changes }) => {
  if (!baseHead || isRefusedBeforeCommit(ex)) {
    return {};
  }

  const head = (await fetchBranchCommit(branch, repoPath))?.id;

  if (!head) {
    return { head: null };
  }

  if (head === baseHead) {
    return { head };
  }

  const commit = /** @type {Record<string, any>} */ (
    await fetchAPI(
      `${getRepositoryPath(repoPath)}/git/commits/${head}?stat=false&verification=false`,
    )
  );

  /** @type {string[] | undefined} */
  const changedPaths = commit.files?.map((/** @type {any} */ { filename }) => filename);

  const touchedPaths = new Set(
    changes.flatMap(({ path, previousPath }) => (previousPath ? [path, previousPath] : [path])),
  );

  const landed =
    commit.parents?.length === 1 &&
    commit.parents[0].sha === baseHead &&
    String(commit.commit?.message).trim() === message.trim() &&
    !!changedPaths?.length &&
    changedPaths.every((path) => touchedPaths.has(path)) &&
    changes.every(({ action, path }) => action !== 'create' || changedPaths.includes(path));

  if (!landed) {
    return { head };
  }

  const blobShas = await fetchBlobShas({ repoPath, ref: head, changes });

  // Every saved file is there. Its blob SHA can’t be compared with the content, as a file tracked
  // with Git LFS is stored as a pointer, but the commit is the one the request was to make anyway
  if (!blobShas) {
    return { head };
  }

  const files = changes.map(({ action, path }) =>
    action === 'delete' ? null : { path, sha: /** @type {string} */ (blobShas.get(path)) },
  );

  return {
    head,
    response: {
      commit: { sha: head, created: commit.created, parents: commit.parents },
      files,
    },
  };
};

/**
 * Largest size of the Base64-encoded file contents sent in a single commit request (32 MB). The
 * request body has to stay below the limit of the instance and anything in front of it, e.g. a
 * reverse proxy, and the instance holds the whole body in memory. A larger changeset is split into
 * several commits, and an instance with a lower limit makes the commits smaller still; see
 * {@link commitChanges}.
 */
export const MAX_COMMIT_PAYLOAD_SIZE = 32 * 1024 * 1024;

/**
 * Get the given commit in the shape of a commit response, for a save that has nothing left to
 * commit.
 * @param {string} sha Commit SHA.
 * @param {RepositoryPath} repoPath Repository holding the commit.
 * @returns {Promise<CommitResponse>} Commit. Its parents are left out, as it’s not a commit the
 * save has made.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetSingleCommit
 */
const getCommitResponse = async (sha, repoPath) => {
  const { created } = /** @type {{ created: string }} */ (
    await fetchAPI(
      `${getRepositoryPath(repoPath)}/git/commits/${sha}?stat=false&verification=false&files=false`,
    )
  );

  return { commit: { sha, created }, files: [] };
};

/**
 * Blob SHAs of the files a split save has created or changed on the configured branch before
 * failing on a later commit, keyed by path. The retry saves them again under the same paths, which
 * Gitea/Forgejo refuses to `create` once they exist, so a file with the same content is left out,
 * and a changed one is updated against the blob that landed instead. Cleared once a save has gone
 * through.
 * @type {Map<string, string>}
 */
const landedFiles = new Map();

/**
 * Reset {@link landedFiles}. Used in tests.
 */
export const _resetLandedFiles = () => {
  landedFiles.clear();
};

/**
 * Save entries or assets remotely. The changes normally go into a single commit, but a large
 * changeset, typically an entry with many new images, is split into several commits made one after
 * another, with the entry files, moves and deletions in the last one, like the GitHub and GitLab
 * backends do: a request over the body size limit of the instance, or of a proxy in front of it,
 * fails with 413 Content Too Large, which the browser typically reports as a network error. A
 * commit that is too large or times out is retried with half of its files, at which size the
 * following commits stay. A changeset of a usual size therefore still makes a single commit.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @returns {Promise<CommitResults>} Commit results, including the commit SHA and updated file SHAs.
 * The commit is the last one made when the changes have been split.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoChangeFiles
 */
export const commitChanges = async (changes, options) => {
  checkDirectCommitAllowed(options);

  // A workflow branch lives in the contributor’s fork with Open Authoring, or in the fork of the
  // contributor whose pull request a maintainer is editing, while the configured branch is only
  // ever committed to by someone who can write to the configured repository
  const target = options.branch ? getBranchRepository(options.branch) : undefined;
  const repoPath = getRepositoryPath(target ?? repository);
  // An Editorial Workflow change lands on a workflow branch rather than the configured one
  const branch = /** @type {string} */ (target?.branch ?? repository.branch);
  const { startBranch } = options;
  const commitMessage = signOffCommitMessage(createCommitMessage(changes, options));
  const { name, email } = /** @type {User} */ (user.account);
  const date = new Date().toJSON();

  // The API has no branch-level guard like GitHub’s `expectedHeadOid`, but an update, a move or a
  // deletion carries the blob SHA of the file as the user knows it, taken from the cached file list
  // rather than looked up now, so the commit is refused if someone else has changed the file since.
  // Gitea doesn’t insist on one, so it’s never left out
  const files = await Promise.all(
    changes.map(async (change) => {
      const { action, path, previousPath, data = '' } = change;

      const [content, sha] = await Promise.all([
        encodeBase64(data),
        getKnownSha(change, options.branch),
      ]);

      return {
        operation: action === 'move' ? 'update' : action,
        path,
        content,
        from_path: previousPath,
        sha,
      };
    }),
  );

  // Files a failed save has left behind, which only the configured branch keeps track of, like the
  // head. A workflow branch is reset from scratch when no pull request comes out of it
  const landed = options.branch ? new Map() : landedFiles;
  /**
   * Blob SHAs of the files saved so far, keyed by path.
   * @type {Map<string, string>}
   */
  const savedShas = new Map();

  await Promise.all(
    changes.map(async ({ action, path, data }, index) => {
      const landedSha = landed.get(path);

      if (landedSha === undefined || (action !== 'create' && action !== 'update')) {
        return;
      }

      // The file is already on the branch with the content to be saved, so it’s left out: saving
      // it again would only make a commit with no changes
      if (landedSha === (await getGitHash(/** @type {string | File} */ (data)))) {
        savedShas.set(path, landedSha);
      } else {
        files[index] = { ...files[index], operation: 'update', sha: landedSha };
      }
    }),
  );

  /** @type {FileAddition[]} */
  const additions = [];
  /** @type {number[]} */
  const lastIndexes = [];

  // Moves and deletions go into the last commit along with the entries, so a file isn’t removed
  // before the entry stops referring to it
  changes.forEach(({ action, path, data }, index) => {
    if (action === 'create' || action === 'update') {
      if (!savedShas.has(path)) {
        additions.push({ index, path, contents: files[index].content, data });
      }
    } else {
      lastIndexes.push(index);
    }
  });

  // A file created at a path a deletion or a move frees goes into the last commit, after them, as
  // the instance applies the changes in order
  const { queue, addedAgain } = sortAdditions(
    additions,
    new Set(
      lastIndexes.map((index) => {
        const { action, path, previousPath } = changes[index];

        return /** @type {string} */ (action === 'move' ? previousPath : path);
      }),
    ),
  );

  // The guard is about the configured branch. A workflow branch is guarded by the Editorial
  // Workflow service instead, which checks it for someone else’s commit before the save and reads
  // the blob SHAs at the commit the entry was loaded or saved at
  const expectedHead = options.branch ? undefined : repositoryHead.current;
  // The commit the branch points at before each commit is made, as far as this save knows. A branch
  // the first commit is to create has none, and can’t be told apart from a leftover one
  let previousHead = startBranch ? undefined : expectedHead || options.headOid;
  /** @type {string | undefined} */
  let parentSha;
  /**
   * Commit the branch was found to point at after the last commit request failed, or `null` if the
   * branch was gone, or `undefined` if it wasn’t looked up.
   * @type {string | null | undefined}
   */
  let failedCommitHead;

  const response = await runSplitCommits({
    queue,
    payloadSize: MAX_COMMIT_PAYLOAD_SIZE,
    /**
     * Make a commit with the given additions.
     * @param {object} args Arguments.
     * @param {FileAddition[]} args.group Additions.
     * @param {boolean} args.isLast Whether it’s the last commit.
     * @param {number} args.commitCount Number of the commits made so far.
     * @returns {Promise<CommitResponse>} Commit.
     */
    commitGroup: async ({ group, isLast, commitCount }) => {
      failedCommitHead = undefined;

      const indexes = [
        ...group.map(({ index }) => index),
        ...(isLast ? [...lastIndexes, ...addedAgain.map(({ index }) => index)] : []),
      ];

      // Every file is on the branch already, as a failed save has left them behind, so there is
      // nothing to commit. A branch the commit is to create has no head yet, so it’s still created
      if (!indexes.length && previousHead) {
        return getCommitResponse(previousHead, target ?? repository);
      }

      /** @type {CommitResponse} */
      let result;

      try {
        result = /** @type {CommitResponse} */ (
          await fetchAPI(`${repoPath}/contents`, {
            method: 'POST',
            body: {
              // `new_branch` creates the target branch from `branch` as part of the commit.
              // Gitea/Forgejo rejects it outright once the branch exists. That’s left to the caller
              // to sort out, because only the Editorial Workflow service can tell whether the
              // branch is a leftover to start over from or someone’s work in progress to commit
              // onto. Only the first commit of a split save creates the branch
              ...(startBranch && !commitCount
                ? { branch: startBranch, new_branch: branch }
                : { branch }),
              author: { name, email },
              committer: { name, email },
              dates: { author: date, committer: date },
              message: commitMessage,
              files: indexes.map((index) => files[index]),
            },
            // The commit can be sent again after a transient error: one that has already landed is
            // refused, as a created file then exists and a changed file no longer has the given
            // SHA, and the refusal is then reconciled with the commit that landed below
            retryable: true,
          })
        );
      } catch (/** @type {any} */ ex) {
        // The commit may have landed even though the request has failed, in which case the save
        // goes on from there rather than taking the commit for a colleague’s change
        const { head, response: landedResponse } = await findLandedCommit({
          ex,
          repoPath: target ?? repository,
          branch,
          baseHead: previousHead,
          message: commitMessage,
          changes: indexes.map((index) => changes[index]),
        }).catch(() => ({ head: undefined, response: undefined }));

        // The head is kept for the checks that follow a failure, so it isn’t looked up again
        failedCommitHead = head;

        if (!landedResponse) {
          throw ex;
        }

        result = landedResponse;
      }

      const parentId = result.commit.parents?.[0]?.sha;

      // Only the files being changed are checked, so a commit can land on top of someone else’s
      // commit to another file; the caller tells that from the parent. Only the first commit is
      // expected to have one this save doesn’t know about
      if (!commitCount || parentId !== previousHead) {
        parentSha = parentId;
      }

      previousHead = result.commit.sha;

      result.files.forEach((file, position) => {
        if (file) {
          savedShas.set(file.path, file.sha);
        } else {
          savedShas.set(changes[indexes[position]].path, '');
        }
      });

      if (!isLast) {
        group.forEach(({ path }) => landed.set(path, /** @type {string} */ (savedShas.get(path))));
      }

      return result;
    },
    /**
     * Check whether the branch is still where it was before the failed commit, so the commit
     * hasn’t landed. A branch the first commit was to create is still missing then.
     * @returns {Promise<boolean>} Result.
     */
    isBranchUnmoved: async () =>
      (failedCommitHead !== undefined
        ? failedCommitHead
        : // A lookup that fails tells nothing, which is never taken for an unmoved branch
          await fetchBranchCommit(branch, target).then(
            (commit) => commit?.id,
            () => null,
          )) === previousHead,
    /**
     * Check the branch, and keep track of the commits made, when a commit has failed.
     * @param {any} ex Error.
     * @param {{ commitCount: number }} args Number of the commits made.
     */
    onFailure: async (ex, { commitCount }) => {
      // The commit the loaded site data, along with the commits this save has made, reflects: the
      // last of them, unless one has landed on top of someone else’s commit, which the site data
      // doesn’t reflect yet. The head is then the one the save started from
      const knownHead = parentSha === expectedHead ? previousHead : expectedHead;
      const seenHead = failedCommitHead;

      // A changed file is refused with a 409 Conflict on Forgejo and a 422 Unprocessable Entity on
      // Gitea, and a file someone else has created at the same path with a 422 on both. The head
      // found after the failure is used rather than looked up again, and a branch that is gone is
      // left to the original error
      if (knownHead && expectedHead && seenHead !== null && [409, 422].includes(ex.cause?.status)) {
        await assertBranchNotMoved(
          knownHead,
          seenHead ? async () => ({ hash: seenHead, message: '' }) : fetchLastCommit,
        );
      }

      // Some of the assets have landed on the configured branch, but the entry hasn’t. Take the
      // last commit made as the known head, so the check before the retry doesn’t load those
      // assets, which would then be saved again under different names. The retry saves them under
      // the same paths instead, along with the entry. A commit on top of someone else’s is not
      // taken, though: their commit would never be fetched, and the retry, checking the files
      // against a head that includes their change, would overwrite it
      if (commitCount && !options.branch) {
        repositoryHead.current = /** @type {string} */ (knownHead);
      }
    },
  });

  landed.clear();

  return {
    sha: response.commit.sha,
    date: new Date(response.commit.created),
    parentSha,
    files: Object.fromEntries(
      changes.map(({ path }) => [path, { sha: savedShas.get(path) ?? '' }]),
    ),
  };
};

/**
 * Maximum number of pages to read from a file’s commit history, a safety net against a runaway
 * loop on an instance configured with a tiny page size.
 */
const MAX_FILE_COMMIT_PAGES = 10;

/**
 * Fetch the commit history of a file, up to {@link MAX_FILE_COMMITS} commits. With a `path` filter,
 * the instance ignores `limit` and returns `[git] COMMITS_RANGE_SIZE` commits per page, 50 by
 * default, so the further pages are read while the `X-HasMore` header says there are any. The
 * header is exposed to cross-origin requests; without it, only the first page is read.
 * @param {string} path File path.
 * @returns {Promise<any[]>} Raw commit list.
 * @throws {Error} When the instance responded with an error.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetAllCommits
 * @see https://docs.gitea.com/administration/config-cheat-sheet#git-git
 */
const fetchFileHistory = async (path) => {
  const { branch } = repository;
  /** @type {any[]} */
  const commits = [];

  for (let page = 1; page <= MAX_FILE_COMMIT_PAGES; page += 1) {
    // The response is taken as is to read the paging headers
    const response = /** @type {Response} */ (
      // eslint-disable-next-line no-await-in-loop
      await fetchAPI(
        `${getRepositoryPath(repository)}/commits` +
          `?sha=${encodeURIComponent(branch ?? '')}` +
          `&path=${encodeURIComponent(path)}&limit=${MAX_FILE_COMMITS}&page=${page}`,
        { responseType: 'raw' },
      )
    );

    if (!response.ok) {
      throw new Error('Server responded with an error', { cause: { status: response.status } });
    }

    // eslint-disable-next-line no-await-in-loop
    commits.push(.../** @type {any[]} */ (await response.json()));

    if (response.headers.get('X-HasMore') !== 'true' || commits.length >= MAX_FILE_COMMITS) {
      break;
    }
  }

  return commits.slice(0, MAX_FILE_COMMITS);
};

/**
 * Fetch commit history for the given file paths.
 * @param {string[]} paths File paths to fetch commit history for.
 * @returns {Promise<FileCommit[]>} Deduplicated and sorted list of commits.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetAllCommits
 */
export const fetchFileCommits = async (paths) =>
  fetchPerPathCommits(paths, fetchFileHistory, (commit) => ({
    sha: commit.sha,
    // A message written on Windows can have CRLF line breaks
    message: (commit.commit?.message ?? '').split(/\r?\n/)[0],
    authorName: commit.commit?.author?.name ?? '',
    authorEmail: commit.commit?.author?.email,
    authorAvatarURL: commit.author?.avatar_url,
    authorLogin: commit.author?.login,
    // Date it by when it was committed, like GitHub and GitLab do, rather than authored, as a
    // rebased or cherry-picked commit keeps its author date
    date: new Date(commit.commit?.committer?.date ?? commit.created),
  }));
