import { getHash } from '@sveltia/utils/crypto';
import { encodeBase64 } from '@sveltia/utils/file';
import { sleep } from '@sveltia/utils/misc';

import { getBranchRepository, projectIds } from '$lib/services/backends/git/gitlab/fork';
import {
  fetchProjectBranchHead,
  getBranchPath,
  getProjectId,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import { runSplitCommits, sortAdditions } from '$lib/services/backends/git/shared/commit-split';
import {
  assertBranchNotMoved,
  createCommitMessage,
  createLastCommitError,
  fetchPerPathCommits,
  MAX_FILE_COMMITS,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import { checkDirectCommitAllowed } from '$lib/services/backends/git/shared/fork';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { splitIntoChunks } from '$lib/services/utils/array';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { getGitHash } from '$lib/services/utils/file';
import { runConcurrently } from '$lib/services/utils/scheduling';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * @import { CommitOptions, CommitResults, FileChange, FileCommit } from '$lib/types/private';
 * @import { RepositoryPath } from '$lib/types/private';
 * @import { FileAddition } from '$lib/services/backends/git/shared/commit-split';
 */

/**
 * @typedef {object} FetchLastCommitResponse
 * @property {object} project Project information.
 * @property {object} project.repository Repository information.
 * @property {object} project.repository.tree Tree information.
 * @property {object} project.repository.tree.lastCommit Last commit information.
 * @property {string} project.repository.tree.lastCommit.sha Commit SHA-1 hash.
 * @property {string} project.repository.tree.lastCommit.message Commit message.
 */

/**
 * @typedef {object} CommitResponse
 * @property {string} id Commit SHA-1 hash.
 * @property {string} committed_date Commit date in ISO 8601 format.
 * @property {string[]} [parent_ids] SHA-1 hashes of the parent commits.
 */

const FETCH_LAST_COMMIT_QUERY = `
  query($fullPath: ID!, $branch: String!) {
    project(fullPath: $fullPath) {
      repository {
        tree(ref: $branch) {
          lastCommit {
            sha
            message
          }
        }
      }
    }
  }
`;

/**
 * Fetch the last commit on the repository.
 * @returns {Promise<{ hash: string, message: string }>} Commit’s SHA-1 hash and message.
 * @throws {Error} When the branch could not be found.
 * @see https://docs.gitlab.com/api/graphql/reference/#tree
 */
export const fetchLastCommit = async () => {
  const { repo, branch } = repository;

  const result = /** @type {FetchLastCommitResponse} */ (
    await fetchGraphQL(FETCH_LAST_COMMIT_QUERY)
  );

  if (!result.project) {
    throw createLastCommitError('repository_not_found', { repo });
  }

  const { lastCommit } = result.project.repository.tree ?? {};

  if (!lastCommit) {
    throw createLastCommitError('branch_not_found', { repo, branch });
  }

  const { sha: hash, message } = lastCommit;

  return { hash, message };
};

/**
 * Largest size of the encoded file contents sent in a single commit request (64 MB). The request
 * body has to stay below the limit of the instance and anything in front of it, e.g. the
 * `client_max_body_size` of 250 MB that GitLab’s bundled NGINX sets by default, or the 100 MB a
 * Cloudflare proxy takes, and both the browser and GitLab hold the whole body in memory. A larger
 * changeset is split into several commits, and an instance with a lower limit makes the commits
 * smaller still; see {@link commitChanges}.
 * @see https://github.com/sveltia/sveltia-cms/issues/1141
 */
export const MAX_COMMIT_PAYLOAD_SIZE = 64 * 1024 * 1024;

/**
 * Paths of the files a split save has created on the configured branch before failing on a later
 * commit. The retry saves them again under the same paths, which GitLab refuses to `create` once
 * they exist, so they’re deleted and created again instead. Cleared once a save has gone through.
 * @type {Set<string>}
 */
const landedPaths = new Set();

/**
 * Reset {@link landedPaths}. Used in tests.
 */
export const _resetLandedPaths = () => {
  landedPaths.clear();
};

/**
 * Number of times the branch is looked up again, after the first lookup, when a commit request has
 * timed out within GitLab, which may still be finishing the commit. See {@link findLandedCommit}.
 */
const LANDED_COMMIT_RECHECKS = 3;

/**
 * Wait between the lookups of the branch after a commit request has timed out within GitLab, in
 * milliseconds.
 */
export const LANDED_COMMIT_RECHECK_INTERVAL = 2000;

/**
 * HTTP statuses a commit request is refused with before it gets to the repository, so the commit
 * hasn’t been made: 401 Unauthorized, 403 Forbidden, 404 Not Found, 422 Unprocessable Entity and
 * 429 Too Many Requests.
 */
const REFUSED_STATUSES = [401, 403, 404, 422, 429];
/**
 * Number of paths looked up in a single GraphQL query when checking the files a commit has made.
 */
const BLOB_HASH_BATCH_SIZE = 100;

const FETCH_BLOB_HASHES_QUERY = `
  query($fullPath: ID!, $ref: String!, $paths: [String!]!) {
    project(fullPath: $fullPath) {
      repository {
        blobs(ref: $ref, paths: $paths) {
          nodes {
            path
            oid
            lfsOid
          }
        }
      }
    }
  }
`;

/**
 * Check if a commit request has failed with `4:Deadline Exceeded`, which GitLab answers with 400
 * Bad Request when Gitaly, its Git storage service, has taken too long over the commit. Unlike
 * other 400 errors, it doesn’t mean the commit has been refused: Gitaly may have made it before or
 * after the deadline, so the commit may well have landed.
 * @param {any} ex Error thrown.
 * @returns {boolean} Result.
 * @see https://docs.gitlab.com/user/project/repository/branches/#error-failed-to-create-branch-4deadline-exceeded
 * @see https://gitlab.com/gitlab-org/gitlab/-/issues/349731
 * @see https://github.com/sveltia/sveltia-cms/issues/1202
 */
export const isDeadlineExceeded = (ex) =>
  ex?.cause?.status === 400 && /\bDeadline Exceeded\b/i.test(ex?.cause?.message ?? '');

/**
 * Check if the given file data is binary, which is sent Base64-encoded.
 * @param {FileChange['data']} data File data.
 * @returns {data is File} Result.
 */
const isBinary = (data) => data !== undefined && typeof data !== 'string';

/**
 * Check which of the given files are on the given commit with the given content. A binary file
 * tracked with Git LFS is stored as a pointer, so it’s matched by the SHA-256 hash of its content,
 * which the pointer carries, rather than by its Git object ID.
 * @param {{ path: string, data?: FileChange['data'] }[]} files Files to check. A file without
 * data is only checked for its existence.
 * @param {object} args Arguments.
 * @param {string} args.ref Commit SHA.
 * @param {RepositoryPath} [args.repoPath] Project holding the commit. Default: the configured
 * project.
 * @returns {Promise<{ matched: Set<string>, existing: Set<string> }>} Paths of the files that have
 * the given content, and paths of all the files that exist on the commit.
 * @see https://docs.gitlab.com/api/graphql/reference/#repositoryblob
 */
export const fetchMatchingFiles = async (files, { ref, repoPath }) => {
  const { owner, repo } = repoPath ?? repository;
  const paths = [...new Set(files.map(({ path }) => path))];

  /** @type {{ path: string, oid: string, lfsOid?: string | null }[]} */
  const blobs = (
    await Promise.all(
      splitIntoChunks(paths, BLOB_HASH_BATCH_SIZE).map(
        async (chunk) =>
          /** @type {any} */ (
            await fetchGraphQL(FETCH_BLOB_HASHES_QUERY, {
              fullPath: `${owner}/${repo}`,
              ref,
              paths: chunk,
            })
          ).project.repository.blobs.nodes,
      ),
    )
  ).flat();

  const blobMap = new Map(blobs.map((blob) => [blob.path, blob]));

  const results = await Promise.all(
    files.map(async ({ path, data }) => {
      const blob = blobMap.get(path);

      if (!blob || data === undefined) {
        return false;
      }

      if (blob.oid === (await getGitHash(data))) {
        return true;
      }

      return (
        isBinary(data) &&
        !!blob.lfsOid &&
        blob.lfsOid === (await getHash(data, { algorithm: 'SHA-256' }))
      );
    }),
  );

  return {
    matched: new Set(files.filter((_file, index) => results[index]).map(({ path }) => path)),
    existing: new Set(blobMap.keys()),
  };
};

/**
 * Find out whether a commit request that failed has landed after all. A request can fail after
 * GitLab has made the commit: the response can be lost on the way back, a gateway can time out
 * while GitLab is still at it, a repeat sent after a 502 Bad Gateway is refused because the first
 * request has created the files already, and GitLab answers with `4:Deadline Exceeded` when Gitaly
 * has taken too long, whether or not the commit is made in the end. Instead of taking the moved
 * branch for a colleague’s change, the files the commit was to change are checked on the commit
 * the branch now points at, in a single query: the commit is taken as landed when every file has
 * the intended content, and every deleted or moved file is gone. After a deadline, Gitaly may
 * still be making the commit, so a branch that hasn’t moved yet is looked up a few more times.
 * @param {object} args Arguments.
 * @param {any} args.ex Error the commit request has failed with.
 * @param {string} args.branch Branch committed to.
 * @param {RepositoryPath} [args.repoPath] Project holding the branch. Default: the configured
 * project.
 * @param {string | undefined} args.previousHead Commit the branch pointed at before the request.
 * @param {Record<string, any>[]} args.actions Commit actions sent.
 * @param {FileAddition[]} args.additions File additions the actions write.
 * @returns {Promise<CommitResponse | undefined>} Commit that has landed with the intended changes,
 * or `undefined` if there is none, or it couldn’t be determined.
 * @see https://github.com/sveltia/sveltia-cms/issues/1202
 */
export const findLandedCommit = async ({
  ex,
  branch,
  repoPath,
  previousHead,
  actions,
  additions,
}) => {
  const deadline = isDeadlineExceeded(ex);

  // A branch to be created by the commit can’t be told apart from a leftover one, and a request
  // refused before it gets to the repository, e.g. with 401 Unauthorized or 404 Not Found, hasn’t
  // made the commit. Anything else, including a server error or a response that can’t be read,
  // may come after the commit has been made
  if (!previousHead || REFUSED_STATUSES.includes(ex?.cause?.status)) {
    return undefined;
  }

  /** @type {Map<string, FileChange['data']>} */
  const dataMap = new Map(additions.map(({ path, data }) => [path, data]));
  /**
   * The state each path is to be in once the commit has landed, as the actions are applied in
   * order: `written` with the given data, `present` with the content it had, or `removed`.
   * @type {Map<string, { state: 'written' | 'present' | 'removed', data?: FileChange['data'] }>}
   */
  const expected = new Map();

  actions.forEach(({ action, file_path: path, previous_path: previousPath, content }) => {
    if (action === 'delete') {
      expected.set(path, { state: 'removed' });
    } else if (action === 'move') {
      expected.set(previousPath, { state: 'removed' });
      expected.set(
        path,
        content === undefined ? { state: 'present' } : { state: 'written', data: content },
      );
    } else {
      expected.set(path, { state: 'written', data: dataMap.get(path) });
    }
  });

  if (!expected.size) {
    return undefined;
  }

  try {
    /** @type {{ id?: string, committed_date?: string, parent_ids?: string[] } | undefined} */
    let commit;

    for (let check = 0; ; check += 1) {
      /** @type {any} */
      let branchInfo;

      try {
        // eslint-disable-next-line no-await-in-loop
        branchInfo = await fetchAPIOrUndefined(getBranchPath(branch, repoPath));
      } catch (error) {
        // While Gitaly may still be making the commit, a failed lookup is tried again
        if (!deadline || check === LANDED_COMMIT_RECHECKS) {
          throw error;
        }

        branchInfo = { commit: { id: previousHead } };
      }

      commit = branchInfo?.commit;

      if (commit?.id !== previousHead || !deadline || check === LANDED_COMMIT_RECHECKS) {
        break;
      }

      // eslint-disable-next-line no-await-in-loop
      await sleep(LANDED_COMMIT_RECHECK_INTERVAL);
    }

    if (!commit?.id || commit.id === previousHead) {
      return undefined;
    }

    const { matched, existing } = await fetchMatchingFiles(
      [...expected].map(([path, { state, data }]) => ({
        path,
        data: state === 'written' ? data : undefined,
      })),
      { ref: commit.id, repoPath },
    );

    const landed = [...expected].every(([path, { state }]) => {
      if (state === 'written') {
        return matched.has(path);
      }

      return existing.has(path) === (state === 'present');
    });

    if (!landed) {
      return undefined;
    }

    return {
      id: commit.id,
      committed_date: /** @type {string} */ (commit.committed_date),
      parent_ids: commit.parent_ids,
    };
  } catch {
    // The commit can’t be confirmed, so the original error stands
    return undefined;
  }
};

/**
 * @typedef {object} CommitActionPlan
 * @property {FileAddition[]} queue File additions to be committed in order.
 * @property {FileAddition[]} addedAgain File additions that go into the last commit, after the
 * deletions and moves that free their paths.
 * @property {(addition: FileAddition) => Record<string, any>[]} getWriteActions Function to get
 * the commit actions that write a file.
 * @property {Record<string, any>[]} lastActions Deletions and moves, which go into the last commit.
 */

/**
 * Plan the commit actions for the given changes. Moves and deletions go into the last commit along
 * with the entries, so a file isn’t removed before the entry stops referring to it.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes File changes to be saved.
 * @param {Set<string>} args.landed Paths of the files a failed save has created already.
 * @param {{ last_commit_id?: string }} args.lastCommit Commit the branch is expected to point at,
 * to go with every action that changes an existing file, so GitLab refuses a file someone else has
 * changed since.
 * @returns {Promise<CommitActionPlan>} Plan.
 */
export const buildCommitActions = async ({ changes, landed, lastCommit }) => {
  /** @type {FileChange[]} */
  const writes = [];
  /** @type {string[]} */
  const deletedPaths = [];
  /** @type {FileChange[]} */
  const moves = [];

  // Moves and deletions go into the last commit along with the entries, so a file isn’t removed
  // before the entry stops referring to it
  changes.forEach((change) => {
    if (change.action === 'delete') {
      deletedPaths.push(change.path);
    } else if (change.action === 'move') {
      moves.push(change);
    } else {
      writes.push(change);
    }
  });

  /** @type {FileAddition[]} */
  const additions = await Promise.all(
    writes.map(async ({ path, data = '' }, index) => ({
      index,
      path,
      data,
      contents: isBinary(data) ? await encodeBase64(data) : data,
    })),
  );

  // A file created at a path a deletion or a move frees goes into the last commit, after them, as
  // GitLab applies the actions in order
  const { queue, addedAgain } = sortAdditions(
    additions,
    new Set([
      ...deletedPaths,
      ...moves.map(({ previousPath }) => /** @type {string} */ (previousPath)),
    ]),
  );

  // GitLab only runs a file through its Git LFS handling when it’s created: an `update`, or a
  // `move` with content, commits the bytes as a regular blob even if `.gitattributes` tracks the
  // path with LFS. A replaced binary file is therefore deleted and created again instead, which
  // makes the same tree for a file outside LFS. The deletion still carries `last_commit_id`, so a
  // file someone else has changed since is still refused. Text files, like entries, are updated as
  // is
  // @see https://github.com/sveltia/sveltia-cms/issues/1140
  /**
   * Get the commit actions that write the given file.
   * @param {FileAddition} addition File addition.
   * @returns {Record<string, any>[]} Actions.
   */
  const getWriteActions = ({ index, contents }) => {
    const { action, path, data } = writes[index];
    const encoding = isBinary(data) ? 'base64' : 'text';
    const create = { action: 'create', content: contents, encoding, file_path: path };

    // The file has been created by a commit of a save that failed afterwards, so it didn’t exist
    // as of the head yet
    if (landed.has(path)) {
      return [{ action: 'delete', file_path: path }, create];
    }

    if (action !== 'update') {
      return [create];
    }

    if (isBinary(data)) {
      return [{ action: 'delete', file_path: path, ...lastCommit }, create];
    }

    return [{ action, content: contents, encoding, file_path: path, ...lastCommit }];
  };

  // A moved binary file, i.e. an asset, keeps its content, so it’s moved without any: GitLab then
  // takes the existing blob, which is an LFS pointer for a file tracked with LFS, and the file
  // doesn’t have to be uploaded again. A text file, like an entry, can be rewritten as it’s moved.
  // `content` is left out rather than empty, which would empty the file
  const lastActions = [
    ...deletedPaths.map((path) => ({ action: 'delete', file_path: path, ...lastCommit })),
    ...moves.map(({ path, previousPath, data }) => ({
      action: 'move',
      ...(typeof data === 'string' ? { content: data, encoding: 'text' } : {}),
      file_path: path,
      previous_path: previousPath,
      ...lastCommit,
    })),
  ];

  return { queue, addedAgain, getWriteActions, lastActions };
};

/**
 * Get the paths of the files a failed save has left behind on the branch that already have the
 * content they are to be saved with. The retry doesn’t need to save them again: deleting and
 * creating a file with the same content, as is done for a file that has landed, would make a commit
 * with no changes. A file whose content has changed since, e.g. an image edited before the retry,
 * is still saved again.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes File changes to be saved.
 * @param {Set<string>} args.landed Paths of the files a failed save has created already.
 * @param {string | undefined} args.head Commit the branch is expected to point at, which is the
 * last commit the failed save has made.
 * @returns {Promise<Set<string>>} Paths. Empty when the files can’t be checked, so they’re saved
 * again as before.
 * @see https://github.com/sveltia/sveltia-cms/issues/1203
 */
const getUnchangedLandedPaths = async ({ changes, landed, head }) => {
  const files = changes.filter(
    ({ action, path }) => (action === 'create' || action === 'update') && landed.has(path),
  );

  if (!files.length || !head) {
    return new Set();
  }

  try {
    return (await fetchMatchingFiles(files, { ref: head })).matched;
  } catch {
    return new Set();
  }
};

/**
 * Get the given commit in the shape of a commit response, for a save that has nothing left to
 * commit.
 * @param {string} sha Commit SHA.
 * @param {RepositoryPath} [repoPath] Project holding the commit. Default: the configured project.
 * @returns {Promise<CommitResponse>} Commit. Its parent is left out, as it’s not a commit the save
 * has made.
 * @see https://docs.gitlab.com/api/commits/#get-a-single-commit
 */
const getHeadCommit = async (sha, repoPath) => {
  const { id, committed_date: committedDate } = /** @type {CommitResponse} */ (
    await fetchAPI(`/projects/${getProjectId(repoPath)}/repository/commits/${sha}`)
  );

  return { id, committed_date: committedDate };
};

/**
 * Save entries or assets remotely. Note that the `commitCreate` GraphQL mutation is broken and
 * images cannot be uploaded properly, so we use the REST API instead. The changes normally go into
 * a single commit, but a large changeset, typically an entry with many new images, is split into
 * several commits made one after another, with the entry files, moves and deletions in the last
 * one, like the GitHub backend does: a request over the body size limit of the instance fails with
 * 413 Content Too Large, which the browser reports as a network error, as the answer comes without
 * CORS headers. Unlike GitHub, GitLab doesn’t close a request that takes a while to upload, so the
 * commits aren’t sized to the upload speed: each takes up to {@link MAX_COMMIT_PAYLOAD_SIZE}, and a
 * commit that is too large or times out is retried with half of its files, at which size the
 * following commits stay. A changeset of a usual size therefore still makes a single commit.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @returns {Promise<CommitResults>} Commit results, including the commit SHA and updated file SHAs.
 * The commit is the last one made when the changes have been split.
 * @see https://docs.gitlab.com/api/commits.html#create-a-commit-with-multiple-files-and-actions
 * @see https://gitlab.com/gitlab-org/gitlab/-/merge_requests/31102
 * @see https://docs.gitlab.com/api/graphql/reference/#mutationcommitcreate
 * @see https://forum.gitlab.com/t/how-to-commit-a-image-via-gitlab-commit-api/26632/4
 */
export const commitChanges = async (changes, options) => {
  checkDirectCommitAllowed(options);

  // A workflow branch lives in the contributor’s fork with Open Authoring, or in the fork of the
  // contributor whose merge request a maintainer is editing, while the configured branch is only
  // ever committed to by someone who can write to the configured project
  const fork = options.branch ? forkedRepository.current : undefined;
  const target = options.branch ? getBranchRepository(options.branch) : undefined;
  const branch = /** @type {string} */ (target?.branch ?? repository.branch);
  // The commit the branch is expected to point at: on the configured branch, the one the loaded
  // site data reflects, which the caller has just brought up to date; on a workflow branch, the
  // merge request’s head, which the caller has just compared the branch with. GitLab has no
  // branch-level guard like GitHub’s `expectedHeadOid`: a `start_sha` is refused on an existing
  // branch unless `force` is set, which would discard someone else’s push instead. But an action
  // can take a `last_commit_id`, and GitLab 15.10+ refuses an update, move or deletion when the
  // file’s last commit on the branch differs from its last commit as of that ID, i.e. when someone
  // else has changed the file since. So the head goes with every such action, which takes no lookup
  // per file. A workflow branch is named after the entry, not the editor, so others can push to it
  // too. The head stays the same for every commit of a split save: taking the previous commit
  // instead would let through a colleague’s change made before it, which that commit is on top of
  const expectedHead = (options.branch ? options.headOid : repositoryHead.current) || undefined;
  const lastCommit = expectedHead ? { last_commit_id: expectedHead } : {};
  // Files a failed save has left behind, which only the configured branch keeps track of, like the
  // head. A workflow branch is reset from scratch when no merge request comes out of it
  const landed = options.branch ? new Set() : landedPaths;
  const unchangedPaths = await getUnchangedLandedPaths({ changes, landed, head: expectedHead });

  const { queue, addedAgain, getWriteActions, lastActions } = await buildCommitActions({
    changes: changes.filter(({ path }) => !unchangedPaths.has(path)),
    landed,
    lastCommit,
  });

  const endpoint = `/projects/${getProjectId(target)}/repository/commits`;
  const commitMessage = signOffCommitMessage(createCommitMessage(changes, options));
  const { startBranch } = options;
  // With Open Authoring the branch is created in the contributor’s fork, but starts from the head
  // of the configured project rather than the fork’s own copy of it, so a fork that has fallen
  // behind or gained commits of its own doesn’t pass them on to the merge request. GitLab offers no
  // way to sync a fork, which makes this the only way to keep the merge request to the entry
  // edited. The project goes by its numeric ID: a path in the request body is taken as is, so the
  // encoded one {@link getProjectId} gives for a request path would name no project at all
  const startProject = fork ? { start_project: projectIds.base } : {};
  // The commit the branch points at before each commit is made, as far as this save knows
  let previousHead = expectedHead;
  /** @type {string | undefined} */
  let parentSha;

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
      const actions = [
        ...group.flatMap(getWriteActions),
        ...(isLast ? [...lastActions, ...addedAgain.flatMap(getWriteActions)] : []),
      ];

      // Every file is on the branch already, as a failed save has left them behind, so there is
      // nothing to commit. A commit without actions would only add an empty commit to the history.
      // A branch the commit is to create has no head yet, so it’s still created
      if (!actions.length && previousHead) {
        return getHeadCommit(previousHead, target);
      }

      const body = { branch, commit_message: commitMessage, actions };
      /** @type {CommitResponse} */
      let result;

      try {
        // GitLab rejects `start_branch` outright once the branch exists. That’s left to the caller
        // to sort out, because only the Editorial Workflow service can tell whether the branch is a
        // leftover to start over from or someone’s work in progress to commit onto. Only the first
        // commit of a split save creates the branch
        result = /** @type {CommitResponse} */ (
          await fetchAPI(endpoint, {
            method: 'POST',
            body:
              startBranch && !commitCount
                ? { ...body, start_branch: startBranch, ...startProject }
                : body,
            // The commit can be sent again after a transient error: one that has already landed is
            // refused, as a created file then exists and a changed file has a newer last commit,
            // and the refusal is then reconciled with the commit that landed below
            retryable: true,
          })
        );
      } catch (ex) {
        // The commit may have landed even though the request has failed, in which case the save
        // goes on from there rather than taking the commit for a colleague’s change
        const landedCommit = await findLandedCommit({
          ex,
          branch,
          repoPath: target,
          previousHead,
          actions,
          additions: [...group, ...(isLast ? addedAgain : [])],
        });

        if (!landedCommit) {
          throw ex;
        }

        result = landedCommit;
      }

      const parentId = result.parent_ids?.[0];

      // GitLab only checks the files being changed, so a commit can land on top of someone else’s
      // commit to another file; the caller tells that from the parent. Only the first commit is
      // expected to have one this save doesn’t know about
      if (!commitCount || parentId !== previousHead) {
        parentSha = parentId;
      }

      previousHead = result.id;

      if (!isLast) {
        group.forEach(({ path }) => landed.add(path));
      }

      return result;
    },
    /**
     * Check whether the branch is still where it was before the failed commit, so the commit
     * hasn’t landed. A branch the first commit was to create is still missing then.
     * @returns {Promise<boolean>} Result.
     */
    isBranchUnmoved: async () =>
      (await fetchProjectBranchHead(branch, target).catch(() => null)) === previousHead,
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

      // GitLab refuses a changed file with a 400 Bad Request, like any other invalid request. A
      // workflow branch’s head is looked up by the Editorial Workflow service, which knows the
      // branch. A deadline isn’t a refusal, though: Gitaly may still make the commit after the
      // branch has been checked for it, which would then be taken for a colleague’s change
      if (knownHead && !options.branch && ex.cause?.status === 400 && !isDeadlineExceeded(ex)) {
        await assertBranchNotMoved(knownHead, fetchLastCommit);
      }

      // Some of the assets have landed on the configured branch, but the entry hasn’t. Take the
      // last commit made as the known head, so the check before the retry doesn’t load those
      // assets, which would then be saved again under different names. The retry saves them under
      // the same paths instead, with the same content, along with the entry. A commit on top of
      // someone else’s is not taken, though: their commit would never be fetched, and the retry,
      // checking the files against a head that includes their change, would overwrite it
      if (commitCount && !options.branch) {
        repositoryHead.current = /** @type {string} */ (knownHead);
      }
    },
  });

  landed.clear();

  const { id: sha, committed_date: committedDate } = response;

  // Calculate the SHA-1 hash for each file because the GitLab REST API does not return file SHAs
  const entries = await Promise.all(
    changes.map(async ({ path, data }) =>
      data === undefined ? null : [path, { sha: await getGitHash(data) }],
    ),
  );

  return {
    sha,
    date: new Date(committedDate),
    parentSha,
    files: Object.fromEntries(entries.filter((entry) => !!entry)),
  };
};

/**
 * Avatar URLs looked up so far, keyed by email address. The commit history is fetched every time
 * the history of an entry is shown, and mostly lists the same few authors, so each of them is only
 * looked up once.
 * @type {Map<string, Promise<string | undefined>>}
 */
const avatarURLCache = new Map();

/**
 * Reset {@link avatarURLCache}. Used in tests.
 */
export const _resetAvatarURLCache = () => {
  avatarURLCache.clear();
};

/**
 * Fetch the avatar URL for a given email address.
 * @param {string} email Email address.
 * @returns {Promise<string | undefined>} Avatar URL, or `undefined` if not available.
 * @see https://docs.gitlab.com/api/avatar/
 */
const fetchAvatarURL = async (email) => {
  try {
    // A failure isn’t remembered, so the avatar can show up next time
    return await getOrCreateAsync(avatarURLCache, email, async () => {
      const { avatar_url: avatarURL } = /** @type {{ avatar_url: string }} */ (
        await fetchAPI(`/avatar?email=${encodeURIComponent(email)}&size=48`)
      );

      return avatarURL || undefined;
    });
  } catch {
    return undefined;
  }
};

/**
 * Fetch commit history for the given file paths.
 * @param {string[]} paths File paths to fetch commit history for.
 * @returns {Promise<FileCommit[]>} Deduplicated and sorted list of commits.
 * @see https://docs.gitlab.com/api/commits/#list-repository-commits
 */
export const fetchFileCommits = async (paths) => {
  const { branch } = repository;
  const projectId = getProjectId();

  /** @type {FileCommit[]} */
  const commitList = await fetchPerPathCommits(
    paths,
    (path) =>
      /** @type {Promise<any[]>} */ (
        fetchAPI(
          `/projects/${projectId}/repository/commits` +
            `?ref_name=${encodeURIComponent(branch ?? '')}` +
            `&path=${encodeURIComponent(path)}&per_page=${MAX_FILE_COMMITS}`,
        )
      ),
    (commit) => ({
      sha: commit.id,
      message: commit.title ?? '',
      authorName: commit.author_name,
      authorEmail: commit.author_email,
      authorAvatarURL: undefined,
      date: new Date(commit.committed_date),
    }),
  );

  // Resolve avatar URLs for unique author emails via the GitLab Avatar API
  /** @type {string[]} */
  const uniqueEmails = /** @type {string[]} */ (
    [...new Set(commitList.map((c) => c.authorEmail))].filter((e) => !!e)
  );

  /** @type {Map<string, string | undefined>} */
  const avatarMap = new Map();

  await runConcurrently(uniqueEmails, async (email) => {
    avatarMap.set(email, await fetchAvatarURL(email));
  });

  commitList.forEach((commit) => {
    commit.authorAvatarURL = avatarMap.get(/** @type {string} */ (commit.authorEmail));
  });

  return commitList;
};
