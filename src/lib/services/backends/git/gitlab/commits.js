import { getHash } from '@sveltia/utils/crypto';

import { getBaseBranch } from '$lib/services/backends/branch-selection';
import { fetchBlobNodes } from '$lib/services/backends/git/gitlab/blobs';
import { getBranchRepository, projectIds } from '$lib/services/backends/git/gitlab/fork';
import {
  fetchLastCommit,
  fetchProjectBranchCommit,
  fetchProjectBranchHead,
  getProjectId,
  recordUnbornSetBranch,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import {
  isDeadlineExceeded,
  isRefusedBeforeCommit,
  isTooManyRequests,
} from '$lib/services/backends/git/shared/commit-errors';
import {
  createAddition,
  createCommitTracker,
  encodeAdditions,
  runSplitCommits,
  sortAdditions,
} from '$lib/services/backends/git/shared/commit-split';
import {
  createCommitMessage,
  fetchPerPathCommits,
  getCommitBody,
  MAX_FILE_COMMITS,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import {
  checkDirectCommitAllowed,
  resolveSourceRepository,
} from '$lib/services/backends/git/shared/fork';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { pollUntil } from '$lib/services/backends/git/shared/poll';
import { getBranchRef } from '$lib/services/backends/git/shared/repository';
import { getChangeSetFork } from '$lib/services/backends/git/shared/working-repository';
import { user } from '$lib/services/user/account.svelte';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { getGitHash } from '$lib/services/utils/file';
import {
  FILE_READ_CONCURRENCY,
  mapConcurrently,
  runConcurrently,
} from '$lib/services/utils/scheduling';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * @import { WorkflowRef } from '$lib/types/private';
 * @import { CommitOptions, CommitResults, FileChange, FileCommit } from '$lib/types/private';
 * @import { RepositoryPath } from '$lib/types/private';
 * @import { EncodedFileAddition } from '$lib/services/backends/git/shared/commit-split';
 * @import { FileAddition } from '$lib/services/backends/git/shared/commit-split';
 * @import { BranchCommit } from '$lib/services/backends/git/gitlab/repository';
 */

/**
 * @typedef {object} CommitResponse
 * @property {string} id Commit SHA-1 hash.
 * @property {string} committed_date Commit date in ISO 8601 format.
 * @property {string[]} [parent_ids] SHA-1 hashes of the parent commits.
 */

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

const FETCH_BLOB_HASHES_QUERY = `
  query($fullPath: ID!, $branch: String!, $paths: [String!]!) {
    project(fullPath: $fullPath) {
      repository {
        blobs(ref: $branch, paths: $paths) {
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

  // Looked up in batches like the files on the initial load, which keeps a self-hosted instance
  // from being sent more than it can take
  const blobs = /** @type {{ path: string, oid: string, lfsOid?: string | null }[]} */ (
    await fetchBlobNodes(paths, FETCH_BLOB_HASHES_QUERY, {
      fullPath: `${owner}/${repo}`,
      branch: ref,
    })
  );

  const blobMap = new Map(blobs.map((blob) => [blob.path, blob]));

  const results = await mapConcurrently(
    files,
    async ({ path, data }) => {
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
    },
    { concurrency: FILE_READ_CONCURRENCY },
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
 * @param {boolean} [args.recheck] Whether to look the branch up a few more times after a deadline
 * if it hasn’t moved. Default: `true`. A check made again before a retry looks it up only once.
 * @returns {Promise<{ head?: string | null, commit?: CommitResponse }>} Commit the branch points
 * at, or `null` if the branch is gone, left out if it hasn’t been looked up; and the commit that
 * has landed with the intended changes, if any.
 * @see https://github.com/sveltia/sveltia-cms/issues/1202
 */
export const findLandedCommit = async ({
  ex,
  branch,
  repoPath,
  previousHead,
  actions,
  additions,
  recheck = true,
}) => {
  const deadline = isDeadlineExceeded(ex) && recheck;

  // A branch to be created by the commit can’t be told apart from a leftover one, and a request
  // refused before it gets to the repository, e.g. with 401 Unauthorized or 404 Not Found, hasn’t
  // made the commit. Anything else, including a server error or a response that can’t be read,
  // may come after the commit has been made
  if (!previousHead || isRefusedBeforeCommit(ex, [422])) {
    return {};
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
    return {};
  }

  /**
   * Look the branch up. A failed lookup is kept rather than thrown, so it can be tried again while
   * Gitaly may still be making the commit.
   * @returns {Promise<{ commit?: BranchCommit, error?: unknown }>} Commit the branch points at, or
   * the error the lookup failed with.
   */
  const readBranch = async () => {
    try {
      return { commit: await fetchProjectBranchCommit(branch, repoPath) };
    } catch (error) {
      return { error };
    }
  };

  const { commit, error } = await pollUntil(
    readBranch,
    (value) => !value.error && value.commit?.id !== previousHead,
    {
      attempts: deadline ? LANDED_COMMIT_RECHECKS + 1 : 1,
      interval: LANDED_COMMIT_RECHECK_INTERVAL,
    },
  );

  // The branch can’t be looked up, so the original error stands
  if (error) {
    return {};
  }

  const head = commit?.id ?? null;

  if (!head || head === previousHead) {
    return { head };
  }

  try {
    const { matched, existing } = await fetchMatchingFiles(
      [...expected].map(([path, { state, data }]) => ({
        path,
        data: state === 'written' ? data : undefined,
      })),
      { ref: head, repoPath },
    );

    const landed = [...expected].every(([path, { state }]) => {
      if (state === 'written') {
        return matched.has(path);
      }

      return existing.has(path) === (state === 'present');
    });

    if (!landed) {
      return { head };
    }

    return {
      head,
      commit: {
        id: head,
        committed_date: /** @type {string} */ (commit?.committed_date),
        parent_ids: commit?.parent_ids,
      },
    };
  } catch {
    // The commit can’t be confirmed, so the original error stands
    return { head };
  }
};

/**
 * @typedef {object} CommitActionPlan
 * @property {FileAddition[]} queue File additions to be committed in order.
 * @property {FileAddition[]} addedAgain File additions that go into the last commit, after the
 * deletions and moves that free their paths.
 * @property {(addition: EncodedFileAddition) => Record<string, any>[]} getWriteActions Function
 * to get the commit actions that write a file, once its contents are encoded.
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

  // Text is sent as is, and a binary file Base64-encoded, but only once the commit sending it is
  // made: the commits are planned from the sizes
  /** @type {FileAddition[]} */
  const additions = writes.map(({ path, data = '' }, index) =>
    createAddition({ index, path, data }, { encodeText: false }),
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
   * @param {EncodedFileAddition} addition File addition with its encoded contents.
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
 * @param {RepositoryPath} [args.repoPath] Project holding the branch. Default: the configured
 * project.
 * @returns {Promise<Set<string>>} Paths. Empty when the files can’t be checked, so they’re saved
 * again as before.
 * @see https://github.com/sveltia/sveltia-cms/issues/1203
 */
const getUnchangedLandedPaths = async ({ changes, landed, head, repoPath }) => {
  const files = changes.filter(
    ({ action, path }) => (action === 'create' || action === 'update') && landed.has(path),
  );

  if (!files.length || !head) {
    return new Set();
  }

  try {
    return (await fetchMatchingFiles(files, { ref: head, repoPath })).matched;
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
 * following commits stay. A changeset of a usual size therefore still makes a single commit. The
 * commits are spaced out by a second, and one answered with 429 Too Many
 * Requests, or with `4:Deadline Exceeded` without landing, is sent again a couple of times after a
 * wait before the save fails.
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
  checkDirectCommitAllowed(options, repository);

  // A workflow branch lives in the contributor’s fork with Open Authoring, or in the fork of the
  // contributor whose merge request a maintainer is editing, while the configured branch is only
  // ever committed to by someone who can write to the configured project
  // A contributor’s change set is in their fork too, and is committed to directly
  const setFork = options.branch ? undefined : getChangeSetFork();
  const fork = options.branch ? forkedRepository.current : setFork;
  const target = options.branch ? getBranchRepository(options.branch) : setFork;

  const branch = /** @type {string} */ (
    /** @type {{ branch?: string } | undefined} */ (target)?.branch ?? repository.branch
  );

  const { commitAuthor } = user.account ?? {};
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

  const unchangedPaths = await getUnchangedLandedPaths({
    changes,
    landed,
    head: expectedHead,
    repoPath: target,
  });

  const { queue, addedAgain, getWriteActions, lastActions } = await buildCommitActions({
    changes: changes.filter(({ path }) => !unchangedPaths.has(path)),
    landed,
    lastCommit,
  });

  const endpoint = `/projects/${getProjectId(target)}/repository/commits`;
  const commitMessage = signOffCommitMessage(createCommitMessage(changes, options));

  // The branch of a contributor’s change set is only created with its first commit, from the base
  // branch of the configured project
  const startBranch =
    options.startBranch ??
    (setFork && !(await fetchProjectBranchHead(branch, setFork))
      ? getBaseBranch(repository)
      : undefined);

  // With Open Authoring the branch is created in the contributor’s fork, but starts from the head
  // of the configured project rather than the fork’s own copy of it, so a fork that has fallen
  // behind or gained commits of its own doesn’t pass them on to the merge request. GitLab offers no
  // way to sync a fork, which makes this the only way to keep the merge request to the entry
  // edited. The project goes by its numeric ID: a path in the request body is taken as is, so the
  // encoded one {@link getProjectId} gives for a request path would name no project at all
  const startProject = fork ? { start_project: projectIds.base } : {};

  const tracker = createCommitTracker({
    // A workflow branch’s head is looked up by the Editorial Workflow service, which knows the
    // branch
    expectedHead: options.branch ? undefined : expectedHead,
    // The branch of a change set has no head until its first commit has created it
    startHead: setFork && startBranch ? undefined : expectedHead,
    /**
     * Look the branch’s head up.
     * @returns {Promise<string | undefined>} Commit SHA.
     */
    fetchBranchHead: () => fetchProjectBranchHead(branch, target),
    fetchLastCommit,
    /**
     * Check whether a commit has been refused over a file changed since. GitLab refuses one with a
     * 400 Bad Request, like any other invalid request. A deadline isn’t a refusal, though: Gitaly
     * may still make the commit after the branch has been checked for it, which would then be taken
     * for a colleague’s change.
     * @param {any} ex Error.
     * @returns {boolean} Result.
     */
    isRefusal: (ex) => ex?.cause?.status === 400 && !isDeadlineExceeded(ex),
  });

  /**
   * Error of an attempt at the current commit that has timed out within GitLab without landing, so
   * the commit may still land while it’s retried. Cleared once a commit has gone through.
   * @type {any}
   */
  let pendingDeadline;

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
      const { previousHead } = tracker;

      tracker.startCommit();

      const additions = [...group, ...(isLast ? addedAgain : [])];
      // The files are encoded for this commit only, so the encoded copies of a large changeset
      // aren’t all held in memory at once
      const encoded = await encodeAdditions(additions, { encodeText: false });

      const actions = [
        ...encoded.slice(0, group.length).flatMap(getWriteActions),
        ...(isLast
          ? [...lastActions, ...encoded.slice(group.length).flatMap(getWriteActions)]
          : []),
      ];

      // Every file is on the branch already, as a failed save has left them behind, so there is
      // nothing to commit. A commit without actions would only add an empty commit to the history.
      // A branch the commit is to create has no head yet, so it’s still created
      if (!actions.length && previousHead) {
        return getHeadCommit(previousHead, target);
      }

      const body = {
        branch,
        commit_message: commitMessage,
        actions,
        // With Sveltia CMS Additions, the token belongs to the project’s bot or a service account,
        // and the service says how to name the person as the author instead
        ...(commitAuthor
          ? { author_name: commitAuthor.name, author_email: commitAuthor.email }
          : {}),
      };

      /** @type {CommitResponse | undefined} */
      let result;

      // An earlier attempt at the commit has failed with a deadline, and the branch has been
      // checked for the commit then, but Gitaly may have finished it during the wait since, even if
      // a later attempt has been refused with 429. Sending it again would then be refused, or, for
      // a file a failed save has left behind, which is deleted and created again, make a commit
      // with no changes
      if (pendingDeadline) {
        ({ commit: result } = await findLandedCommit({
          ex: pendingDeadline,
          branch,
          repoPath: target,
          previousHead,
          actions,
          additions,
          recheck: false,
        }));
      }

      try {
        // GitLab rejects `start_branch` outright once the branch exists. That’s left to the caller
        // to sort out, because only the Editorial Workflow service can tell whether the branch is a
        // leftover to start over from or someone’s work in progress to commit onto. Only the first
        // commit of a split save creates the branch. Nothing is sent if the commit has landed
        result ??= await tracker.sendCommit(
          async () =>
            /** @type {CommitResponse} */ (
              await fetchAPI(endpoint, {
                method: 'POST',
                body:
                  startBranch && !commitCount
                    ? { ...body, start_branch: startBranch, ...startProject }
                    : body,
                // The commit can be sent again after a transient error: one that has already
                // landed is refused, as a created file then exists and a changed file has a newer
                // last commit, and the refusal is then reconciled with the commit that landed
                retryable: true,
              })
            ),
          (ex) =>
            findLandedCommit({ ex, branch, repoPath: target, previousHead, actions, additions }),
        );
      } catch (ex) {
        // GitLab may still make a commit that has timed out without landing while it’s retried
        if (isDeadlineExceeded(ex)) {
          pendingDeadline = ex;
        }

        throw ex;
      }

      pendingDeadline = undefined;

      tracker.recordCommit({ sha: result.id, parentSha: result.parent_ids?.[0], commitCount });

      if (!isLast) {
        group.forEach(({ path }) => landed.add(path));
      }

      return result;
    },
    isBranchUnmoved: tracker.isBranchUnmoved,
    onFailure: tracker.onFailure,
    /**
     * Check whether a commit has failed temporarily: refused with 429 Too Many Requests before it
     * got to the repository, or timed out within GitLab with `4:Deadline Exceeded`, which has been
     * found not to have landed by then. A deadline on a commit the branch can’t be checked for,
     * like one that creates the branch, isn’t retried: a repeat of a commit that has landed after
     * all would then fail with another error, while the commit is there.
     * @param {any} ex Error.
     * @returns {boolean} Result.
     */
    isTemporaryFailure: (ex) =>
      isTooManyRequests(ex) || (isDeadlineExceeded(ex) && !!tracker.previousHead),
    serviceLabel: repository.label,
  });

  landed.clear();

  if (setFork) {
    recordUnbornSetBranch(false);
  }

  const { id: sha, committed_date: committedDate } = response;

  // Calculate the SHA-1 hash for each file because the GitLab REST API does not return file SHAs.
  // A file moved without data, i.e. an asset, keeps its blob, so it keeps its SHA too
  const entries = await mapConcurrently(changes, async ({ action, path, previousSha, data }) => {
    if (data !== undefined) {
      return [path, { sha: await getGitHash(data) }];
    }

    return action === 'move' && previousSha ? [path, { sha: previousSha }] : null;
  });

  return {
    sha,
    date: new Date(committedDate),
    parentSha: tracker.parentSha,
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
 * @param {WorkflowRef} [workflowRef] Commit of a workflow branch to start from, rather than the
 * configured branch.
 * @returns {Promise<FileCommit[]>} Deduplicated and sorted list of commits.
 * @see https://docs.gitlab.com/api/commits/#list-repository-commits
 */
export const fetchFileCommits = async (paths, workflowRef) => {
  const source = resolveSourceRepository(repository, workflowRef?.branch);
  const ref = workflowRef?.sha ?? getBranchRef(source.branch);
  const projectId = getProjectId(source);

  /** @type {FileCommit[]} */
  const commitList = await fetchPerPathCommits(
    paths,
    (path) =>
      /** @type {Promise<any[]>} */ (
        fetchAPI(
          `/projects/${projectId}/repository/commits` +
            `?ref_name=${encodeURIComponent(ref)}` +
            `&path=${encodeURIComponent(path)}&per_page=${MAX_FILE_COMMITS}`,
        )
      ),
    (commit) => ({
      sha: commit.id,
      message: commit.title ?? '',
      body: getCommitBody(commit.message),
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
