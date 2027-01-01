import { getContentRepository } from '$lib/services/backends/git/github/fork';
import {
  createGitDataCommit,
  isSecondaryRateLimitError,
  RATE_LIMIT_DELAYS,
} from '$lib/services/backends/git/github/git-data';
import { fetchAliasedBatch } from '$lib/services/backends/git/github/graphql';
import { repository } from '$lib/services/backends/git/github/repository';
import { fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { isRefusedBeforeCommit } from '$lib/services/backends/git/shared/commit-errors';
import {
  createAddition,
  createCommitTracker,
  encodeAdditions,
  runSplitCommits,
  sortAdditions,
} from '$lib/services/backends/git/shared/commit-split';
import {
  addCommitTrailer,
  assertBranchNotMoved,
  createCommitMessage,
  dedupeFileCommits,
  formatPersonTrailer,
  getCommitBody,
  MAX_FILE_COMMITS,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import { createLastCommitError } from '$lib/services/backends/git/shared/errors';
import {
  checkDirectCommitAllowed,
  resolveSourceRepository,
} from '$lib/services/backends/git/shared/fork';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { pollUntil } from '$lib/services/backends/git/shared/poll';
import { getChangeSetFork } from '$lib/services/backends/git/shared/working-repository';
import { user } from '$lib/services/user/account.svelte';
import { getBotCoAuthor } from '$lib/services/utils/commit-author';
import { getByteSize, getGitHash } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY, mapConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import { RepositoryPath, WorkflowRef } from '$lib/types/private';
 * @import { AdditionsCommitAuthor, CommitOptions, CommitResults } from '$lib/types/private';
 * @import { FileChange, FileCommit } from '$lib/types/private';
 * @import { FileAddition } from '$lib/services/backends/git/shared/commit-split';
 */

/**
 * @typedef {object} LastCommitResponse
 * @property {object} repository Repository information.
 * @property {object} repository.ref Reference information.
 * @property {object} repository.ref.target Target commit.
 * @property {object} repository.ref.target.history Commit history.
 * @property {{ oid: string, message: string }[]} repository.ref.target.history.nodes Nodes in the
 * commit history, containing the commit SHA-1 hash and message.
 */

const FETCH_LAST_COMMIT_QUERY = `
  query($owner: String!, $repo: String!, $branch: String!) {
    repository(owner: $owner, name: $repo) {
      ref(qualifiedName: $branch) {
        target {
          ... on Commit {
            history(first: 1) {
              nodes {
                oid
                message
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * Fetch the last commit on the repository.
 * @param {string} [branchName] Branch to look at. Default: the branch configured in the site
 * configuration. An Editorial Workflow branch can be passed here, in which case the commit is
 * looked up in the repository that holds the branch: see {@link resolveSourceRepository}.
 * @returns {Promise<{ hash: string, message: string }>} Commit’s SHA-1 hash and message.
 * @throws {Error} When the branch could not be found.
 */
export const fetchLastCommit = async (branchName) => {
  const { owner, repo, branch } = resolveSourceRepository(repository, branchName);

  const result = /** @type {LastCommitResponse} */ (
    await fetchGraphQL(FETCH_LAST_COMMIT_QUERY, { owner, repo, ...(branchName ? { branch } : {}) })
  );

  if (!result.repository) {
    throw createLastCommitError('repository_not_found', { repo });
  }

  if (!result.repository.ref) {
    throw createLastCommitError('branch_not_found', { repo, branch });
  }

  const { oid: hash, message } = result.repository.ref.target.history.nodes[0];

  return { hash, message };
};

/**
 * GitHub’s GraphQL API cannot resolve blob OIDs for files over this size (10 MB).
 * @see https://github.com/sveltia/sveltia-cms/issues/692
 */
const MAX_GRAPHQL_BLOB_SIZE = 10 * 1024 * 1024;

/**
 * Get the head a commit is expected to go on top of. The caller knows it when it has just created
 * the branch. On the configured branch, it’s the commit the loaded site data reflects, which the
 * caller has just brought up to date: GitHub then refuses the commit if someone else has pushed in
 * the meantime, rather than letting it overwrite their change. On a workflow branch, the caller
 * passes the head the entry was loaded or saved at when there is one, for the same reason;
 * otherwise the head is looked up.
 * @param {CommitOptions} options Commit options.
 * @returns {Promise<string>} Commit SHA.
 */
const getExpectedHeadOid = async ({ headOid, branch }) => {
  if (headOid) {
    return headOid;
  }

  if (!branch && repositoryHead.current) {
    return repositoryHead.current;
  }

  return (await fetchLastCommit(branch)).hash;
};

/**
 * Maximum size of the Base64-encoded file contents sent in a single commit mutation (16 MB).
 * GitHub’s GraphQL API aborts a much larger request, which the browser only reports as a network
 * error, so the changes are split into several commits beyond this size.
 * @see https://github.com/sveltia/sveltia-cms/issues/1012
 */
export const MAX_COMMIT_PAYLOAD_SIZE = 16 * 1024 * 1024;

/**
 * Size of the Base64-encoded file contents sent in the first commit mutation (2 MB). GitHub closes
 * a request whose body hasn’t arrived within about ten seconds, so the size a commit can take
 * depends on the upload speed, which isn’t known until something has been uploaded. The size of the
 * following commits is worked out from the speed of the previous one.
 * @see https://github.com/sveltia/sveltia-cms/issues/1084
 */
export const INITIAL_COMMIT_PAYLOAD_SIZE = 2 * 1024 * 1024;

/**
 * Minimum size of the Base64-encoded file contents sent in a commit mutation (256 KB), so a slow
 * connection doesn’t end up with a commit per small file.
 */
export const MIN_COMMIT_PAYLOAD_SIZE = 256 * 1024;

/**
 * Time a commit mutation is meant to take (5 seconds), well within the time GitHub waits for a
 * request body.
 */
const TARGET_COMMIT_DURATION = 5000;

/**
 * Work out the payload size of the next commit from how long the previous one took, so a commit
 * takes about {@link TARGET_COMMIT_DURATION} on the connection.
 * @param {number} size Size of the Base64-encoded file contents sent in the previous commit.
 * @param {number} duration Time the previous commit took, in milliseconds.
 * @returns {number} Payload size, between {@link MIN_COMMIT_PAYLOAD_SIZE} and
 * {@link MAX_COMMIT_PAYLOAD_SIZE}.
 */
export const getNextPayloadSize = (size, duration) =>
  Math.min(
    MAX_COMMIT_PAYLOAD_SIZE,
    Math.max(
      MIN_COMMIT_PAYLOAD_SIZE,
      Math.floor((size / Math.max(duration, 1)) * TARGET_COMMIT_DURATION),
    ),
  );

/**
 * Split a commit message into the headline and the body, as the GraphQL API takes them separately
 * and joins them with a blank line. The body is left out if there is none.
 * @param {string} message Commit message.
 * @returns {{ headline: string, body?: string }} Message parts.
 */
const splitCommitMessage = (message) => {
  const [headline, ...rest] = message.split(/\r?\n/);
  const body = rest.join('\n').trim();

  return body ? { headline, body } : { headline };
};

/**
 * Commit the given additions and deletions on top of the given head.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.branch Branch name.
 * @param {string} args.expectedHeadOid Commit the new commit has to go on top of.
 * @param {FileAddition[]} args.additions File additions.
 * @param {{ path: string }[]} args.deletions File deletions.
 * @param {string} args.message Commit message.
 * @param {AdditionsCommitAuthor} [args.coAuthor] Person to credit in a `Co-authored-by` trailer,
 * since the author is the app whose token makes the commit.
 * @returns {Promise<Record<string, any>>} Commit, including the new file SHAs aliased as
 * `file_{index}`.
 */
const createGraphQLCommit = async ({
  owner,
  repo,
  branch,
  expectedHeadOid,
  additions,
  deletions,
  message,
  coAuthor,
}) => {
  // Part of the query to fetch new file SHAs; skip files over 10 MB to avoid a GitHub GraphQL
  // limitation where large blob OIDs cannot be resolved
  // @see https://github.com/sveltia/sveltia-cms/issues/692
  const fileShaQuery = additions
    .map(({ index, path, data }) =>
      getByteSize(data ?? '') <= MAX_GRAPHQL_BLOB_SIZE
        ? `file_${index}: file(path: ${JSON.stringify(path)}) { oid }`
        : '',
    )
    .filter(Boolean)
    .join(' ');

  const query = `
    mutation($input: CreateCommitOnBranchInput!) {
      createCommitOnBranch(input: $input) {
        commit {
          oid
          committedDate
          ${fileShaQuery}
        }
      }
    }
  `;

  const input = {
    branch: {
      repositoryNameWithOwner: `${owner}/${repo}`,
      branchName: branch,
    },
    expectedHeadOid,
    fileChanges: {
      // Encoded for this commit only, so a large changeset isn’t held in memory encoded all at once
      additions: (await encodeAdditions(additions)).map(({ path, contents }) => ({
        path,
        contents,
      })),
      deletions,
    },
    message: splitCommitMessage(
      coAuthor
        ? addCommitTrailer(message, formatPersonTrailer('Co-authored-by', coAuthor))
        : message,
    ),
  };

  const {
    createCommitOnBranch: { commit },
  } = /** @type {{ createCommitOnBranch: { commit: Record<string, any> }}} */ (
    // The commit can be sent again after a transient error: one that has already landed is
    // refused, as the branch no longer points at `expectedHeadOid`
    await fetchGraphQL(query, { input }, { retryable: true })
  );

  return commit;
};

/**
 * Number of times the branch is looked up again, after the first lookup, when a commit has been
 * refused over a stale head but the branch still seems to point at it. See
 * {@link findLandedCommit}.
 */
const STALE_HEAD_RECHECKS = 3;

/**
 * Wait between the lookups of a branch that seems not to have moved, in milliseconds.
 */
export const STALE_HEAD_RECHECK_INTERVAL = 1000;

/**
 * Check if a commit mutation has been refused because the branch no longer points at the expected
 * head, which GitHub reports as a `STALE_DATA` GraphQL error. A repeat of a commit that has landed
 * is refused this way, as is a commit made after a colleague’s.
 * @param {any} ex Error thrown.
 * @returns {boolean} Result.
 */
export const isStaleHeadError = (ex) =>
  Array.isArray(ex?.cause?.errors) &&
  ex.cause.errors.some((/** @type {any} */ error) => error?.type === 'STALE_DATA');

/**
 * Find out whether a commit request that failed has landed after all. A request can fail after
 * GitHub has made the commit: the response can be lost on the way back, or a gateway can time out
 * while GitHub is still at it, and a repeat sent after a 502 Bad Gateway is refused, as the branch
 * no longer points at the expected head. Instead of taking the moved branch for a colleague’s
 * change, the commit the branch now points at is checked in a single query: it’s taken as the
 * commit when it sits right on top of the expected head, which GitHub requires of a new commit,
 * has the same headline, and has every added file with the intended content and every deleted file
 * gone. GitHub can’t resolve the object ID of a file over {@link MAX_GRAPHQL_BLOB_SIZE}, so such a
 * file is only checked for its presence.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.branch Branch name.
 * @param {string} args.expectedHeadOid Commit the failed commit was to go on top of.
 * @param {FileAddition[]} args.additions File additions.
 * @param {{ path: string }[]} args.deletions File deletions.
 * @param {string} args.message Commit message.
 * @param {boolean} [args.staleHead] Whether the request was refused because the branch no longer
 * points at the expected head, in which case a lookup that still finds it there is made again.
 * @returns {Promise<{ head: string | null, commit?: Record<string, any> }>} Commit the branch
 * points at, or `null` if the branch is gone, and the commit that has landed with the intended
 * changes, in the shape {@link createGraphQLCommit} returns, if any.
 * @see https://github.com/sveltia/sveltia-cms/issues/1202
 */
export const findLandedCommit = async ({
  owner,
  repo,
  branch,
  expectedHeadOid,
  additions,
  deletions,
  message,
  staleHead = false,
}) => {
  const addedPaths = new Set(additions.map(({ path }) => path));
  const removedPaths = deletions.map(({ path }) => path).filter((path) => !addedPaths.has(path));
  /**
   * Check whether the given file’s object ID can be fetched.
   * @param {FileAddition} addition File addition.
   * @returns {boolean} Result.
   */
  const hasResolvableOid = ({ data }) => getByteSize(data ?? '') <= MAX_GRAPHQL_BLOB_SIZE;

  const fileQuery = [
    ...additions.map(
      (addition) =>
        `file_${addition.index}: file(path: ${JSON.stringify(addition.path)}) ` +
        `{ ${hasResolvableOid(addition) ? 'oid' : 'name'} }`,
    ),
    ...removedPaths.map(
      (path, index) => `removed_${index}: file(path: ${JSON.stringify(path)}) { name }`,
    ),
  ].join(' ');

  const query = `
    query($owner: String!, $repo: String!, $branch: String!) {
      repository(owner: $owner, name: $repo) {
        ref(qualifiedName: $branch) {
          target {
            ... on Commit {
              oid
              committedDate
              message
              parents(first: 2) {
                nodes {
                  oid
                }
              }
              ${fileQuery}
            }
          }
        }
      }
    }
  `;

  // A commit refused over a stale head proves the branch has moved, so a branch that still seems to
  // point at the expected head is read from a replica that hasn’t caught up yet, and read again
  /** @type {Record<string, any> | undefined} */
  const target = await pollUntil(
    async () =>
      /** @type {any} */ (await fetchGraphQL(query, { owner, repo, branch })).repository?.ref
        ?.target,
    (found) => found?.oid !== expectedHeadOid,
    { attempts: staleHead ? STALE_HEAD_RECHECKS + 1 : 1, interval: STALE_HEAD_RECHECK_INTERVAL },
  );

  if (!target?.oid || target.oid === expectedHeadOid) {
    return { head: target?.oid ?? null };
  }

  const head = target.oid;
  const parents = /** @type {{ oid: string }[]} */ (target.parents?.nodes ?? []);

  if (
    parents.length !== 1 ||
    parents[0].oid !== expectedHeadOid ||
    // The headline the API gives can be shortened, so it’s taken from the message instead
    String(target.message).split(/\r?\n/)[0] !== splitCommitMessage(message).headline ||
    removedPaths.some((_path, index) => !!target[`removed_${index}`])
  ) {
    return { head };
  }

  const hashes = await mapConcurrently(additions, ({ data }) => getGitHash(data ?? ''), {
    concurrency: FILE_READ_CONCURRENCY,
  });

  const matched = additions.every((addition, index) => {
    const file = target[`file_${addition.index}`];

    return !!file && (!hasResolvableOid(addition) || file.oid === hashes[index]);
  });

  if (!matched) {
    return { head };
  }

  // The commit is the one the request was to make, so every file, including one too large to
  // resolve, has the content that was sent
  return {
    head,
    commit: {
      oid: head,
      committedDate: target.committedDate,
      ...Object.fromEntries(additions.map(({ index }, i) => [`file_${index}`, { oid: hashes[i] }])),
    },
  };
};

/**
 * Create a commit, with the Git Data API when it has to be authored by the given person, or with
 * GraphQL otherwise.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.branch Branch name.
 * @param {string} args.expectedHeadOid Expected head commit SHA.
 * @param {FileAddition[]} args.additions File additions.
 * @param {{ path: string }[]} args.deletions File deletions.
 * @param {string} args.message Commit message.
 * @param {boolean} args.onWorkflowBranch Whether the commit goes to an Editorial Workflow branch.
 * @param {AdditionsCommitAuthor} [args.author] Person to author the commit, with Sveltia CMS
 * Additions.
 * @param {AdditionsCommitAuthor} [args.coAuthor] Person to credit in a `Co-authored-by` trailer,
 * since the author is the app whose token makes the commit.
 * @param {(send: () => Promise<Record<string, any>>, findLanded: (ex: any) => Promise<{
 * head?: string | null, commit?: Record<string, any> }>) => Promise<Record<string, any>>}
 * args.sendCommit Function to send the request, which keeps the head found after it has failed,
 * from the commit tracker.
 * @returns {Promise<Record<string, any>>} Commit, including the new file SHAs aliased as
 * `file_{index}`.
 */
const createCommit = ({ onWorkflowBranch, author, coAuthor, sendCommit, ...args }) =>
  sendCommit(
    () =>
      author
        ? createGitDataCommit({ ...args, author })
        : createGraphQLCommit({ ...args, coAuthor }),
    async (ex) => {
      // The commit may have landed even though the request has failed, in which case the save
      // goes on from there rather than taking the commit for a colleague’s change. A request
      // refused before it got to the repository hasn’t made the commit
      /** @type {{ head?: string | null, commit?: Record<string, any> }} */
      const { head, commit } = isRefusedBeforeCommit(ex)
        ? {}
        : await findLandedCommit({ ...args, staleHead: isStaleHeadError(ex) }).catch(() => ({}));

      // GitHub says so in the error message, but the head is looked up rather than the wording
      // relied upon. The head has just been looked up, unless the lookup has failed. A branch that
      // is gone is left to the original error. The branch is checked before a failure is retried,
      // so a commit refused as someone else has committed since isn’t sent again
      if (!commit && !onWorkflowBranch && head !== null) {
        await assertBranchNotMoved(
          args.expectedHeadOid,
          head ? async () => ({ hash: head }) : fetchLastCommit,
        );
      }

      return { head, commit };
    },
  );

/**
 * Save entries or assets remotely. The changes normally go into a single commit, but a large
 * changeset, typically an entry with many new images, is split into several commits made one after
 * another, with the entry files in the last one. The size of each commit follows the upload speed
 * measured on the previous one, and a commit that times out is retried with fewer files. The
 * commits are spaced out by a second, and one refused by the secondary rate
 * limit is sent again after the waits GitHub asks for before the save fails.
 * @param {FileChange[]} changes File changes to be saved.
 * @param {CommitOptions} options Commit options.
 * @returns {Promise<CommitResults>} Commit results, including the commit SHA and updated file SHAs.
 * The commit is the last one made when the changes have been split.
 * @see https://github.blog/changelog/2021-09-13-a-simpler-api-for-authoring-commits/
 * @see https://docs.github.com/en/graphql/reference/mutations#createcommitonbranch
 */
export const commitChanges = async (changes, options) => {
  checkDirectCommitAllowed(options, repository);

  // A workflow branch lives in the contributor’s fork with Open Authoring, or in the fork of the
  // contributor whose pull request a maintainer is editing, while the configured branch is only
  // ever committed to by someone who can write to the configured repository
  const { owner, repo, branch } = /** @type {RepositoryPath & { branch: string }} */ (
    resolveSourceRepository(repository, options.branch)
  );

  // The files are only encoded once the commit sending them is made: the commits are planned from
  // the sizes
  /** @type {FileAddition[]} */
  const additions = changes
    .filter(({ action }) => ['create', 'update', 'move'].includes(action))
    .map(({ path, data }, index) => createAddition({ index, path, data }));

  const deletions = changes
    .filter(({ action }) => ['move', 'delete'].includes(action))
    .map(({ previousPath, path }) => ({ path: previousPath ?? path }));

  // With Sveltia CMS Additions, the token belongs to an app, which GraphQL makes the author. The
  // Git Data API takes an author, and has no size limit on a commit, which goes in one piece
  const { commitAuthor } = user.account ?? {};
  const author = commitAuthor?.mode === 'user' ? commitAuthor : undefined;

  const { queue, addedAgain } = sortAdditions(
    additions,
    new Set(deletions.map(({ path }) => path)),
  );

  const message = signOffCommitMessage(createCommitMessage(changes, options));
  const startHead = await getExpectedHeadOid(options);

  // Every commit goes on top of the previous one, guarded by its SHA, so it never lands on top of
  // someone else’s commit, and the parent of the commits made is always the head the save started
  // from. A workflow branch isn’t tracked; it’s reset from scratch when no pull request comes out
  // of it. A refused commit is checked for a colleague’s commit as soon as it fails instead
  const tracker = createCommitTracker({
    expectedHead: options.branch ? undefined : startHead,
    startHead,
    /**
     * Look the branch’s head up.
     * @returns {Promise<string>} Commit SHA.
     */
    fetchBranchHead: async () => (await fetchLastCommit(options.branch)).hash,
    fetchLastCommit,
    /**
     * Leave a refusal alone when a commit fails for good, as {@link createCommit} has checked the
     * branch for a colleague’s commit already.
     * @returns {boolean} Result.
     */
    isRefusal: () => false,
  });

  /** @type {Record<string, any>} */
  const fileShas = {};

  // The additions go in groups sized so that each commit takes a few seconds to upload. The
  // deletions go into the last commit along with the entries, so a file isn’t removed before the
  // entry stops referring to it
  const commit = await runSplitCommits({
    queue,
    payloadSize: author ? Infinity : INITIAL_COMMIT_PAYLOAD_SIZE,
    /**
     * Make a commit with the given additions.
     * @param {object} args Arguments.
     * @param {FileAddition[]} args.group Additions.
     * @param {boolean} args.isLast Whether it’s the last commit.
     * @param {number} args.commitCount Number of the commits made so far.
     * @returns {Promise<Record<string, any>>} Commit.
     */
    commitGroup: async ({ group, isLast, commitCount }) => {
      const expectedHeadOid = /** @type {string} */ (tracker.previousHead);

      tracker.startCommit();

      const result = await createCommit({
        owner,
        repo,
        branch,
        expectedHeadOid,
        additions: isLast ? [...group, ...addedAgain] : group,
        deletions: isLast ? deletions : [],
        message,
        onWorkflowBranch: !!options.branch,
        author,
        coAuthor: commitAuthor,
        sendCommit: tracker.sendCommit,
      });

      Object.assign(fileShas, result);
      tracker.recordCommit({ sha: result.oid, parentSha: expectedHeadOid, commitCount });

      return result;
    },
    isBranchUnmoved: tracker.isBranchUnmoved,
    onFailure: tracker.onFailure,
    /**
     * Size the next commit to the upload speed measured on the last one.
     * @param {{ groupSize: number, duration: number, timedOutSize: number }} args Arguments.
     * @returns {number} Payload size.
     */
    getNextPayloadSize: ({ groupSize, duration, timedOutSize }) =>
      Math.min(getNextPayloadSize(groupSize, duration), timedOutSize - 1),
    // A commit refused by the rate limit is sent again after a wait, which GitHub wants to be long.
    // The commit goes on top of the expected head, so a repeat of one that has landed is refused.
    // The Git Data API already waits for each request it sends, and makes a single commit
    isTemporaryFailure: author ? undefined : isSecondaryRateLimitError,
    retryDelays: RATE_LIMIT_DELAYS,
    serviceLabel: repository.label,
  });

  return {
    sha: commit.oid,
    date: new Date(commit.committedDate),
    parentSha: tracker.parentSha,
    files: Object.fromEntries(
      additions.map(({ index, path, data }) => [
        path,
        {
          sha: fileShas[`file_${index}`]?.oid,
          // Preserve the original file for large uploads so the UI can create a blob URL
          ...(data instanceof Blob && data.size > MAX_GRAPHQL_BLOB_SIZE ? { file: data } : {}),
        },
      ]),
    ),
  };
};

/**
 * Number of file paths whose history is requested per GraphQL query. Each one asks for up to 100
 * commits, so a long list is split to keep a query within the API’s cost limits.
 */
const FILE_COMMITS_CHUNK_SIZE = 50;
/**
 * Number of a commit’s authors requested, for the co-author of a commit an app made for someone:
 * the app, the person, and anyone else credited.
 */
const MAX_COMMIT_AUTHORS = 3;

/**
 * Fetch commit history for the given file paths.
 * @param {string[]} paths File paths to fetch commit history for.
 * @param {WorkflowRef} [workflowRef] Commit of a workflow branch to start from, rather than the
 * configured branch.
 * @returns {Promise<FileCommit[]>} Deduplicated and sorted list of commits.
 * @see https://docs.github.com/en/graphql/reference/objects#commit
 */
export const fetchFileCommits = async (paths, workflowRef) => {
  const results = await fetchAliasedBatch({
    items: paths,
    alias: 'history',
    useBranch: !workflowRef,
    // Read the commit where the other draft content is read from: see `getContentRepository`
    variables: workflowRef ? getContentRepository() : getChangeSetFork(),
    /**
     * Build the field selection for the history of a file.
     * @param {string} path File path.
     * @returns {string} Field selection.
     */
    getFragment: (path) => {
      const history = `
            history(first: ${MAX_FILE_COMMITS}, path: ${JSON.stringify(path)}) {
              nodes {
                oid
                messageHeadline
                messageBody
                author {
                  name
                  email
                  avatarUrl
                  user { login }
                }
                authors(first: ${MAX_COMMIT_AUTHORS}) {
                  nodes {
                    email
                    avatarUrl
                    user { login }
                  }
                }
                committedDate
              }
            }
      `;

      return workflowRef
        ? `
          object(oid: ${JSON.stringify(workflowRef.sha)}) {
            ... on Commit {
              ${history}
            }
          }
        `
        : `
          ref(qualifiedName: $branch) {
            target {
              ... on Commit {
                ${history}
              }
            }
          }
        `;
    },
    chunkSize: FILE_COMMITS_CHUNK_SIZE,
  });

  return dedupeFileCommits(
    results.flatMap((result) =>
      ((result?.target ?? result)?.history?.nodes ?? []).map((/** @type {any} */ node) => {
        // A commit made by an app for someone, e.g. with Sveltia CMS Additions, is theirs. GitHub
        // lists the co-authors along with the author, with the avatar it shows for each. Only a
        // GitHub user’s avatar is taken: anyone else gets GitHub’s default one, which tells nothing
        // about them, so their initials are shown instead
        const coAuthor = getBotCoAuthor(node.author, node.messageBody);
        const headline = node.messageHeadline ?? '';

        // A headline cut short with an ellipsis goes on in the first line of the body
        const messageBody = headline.endsWith('…')
          ? node.messageBody.replace(/^.*\n*/, '')
          : (node.messageBody ?? '');

        const author = coAuthor
          ? {
              ...coAuthor,
              ...node.authors?.nodes?.find(
                (/** @type {any} */ actor) =>
                  actor?.email?.toLowerCase() === coAuthor.email.toLowerCase(),
              ),
            }
          : node.author;

        return {
          sha: node.oid,
          message: headline,
          body: getCommitBody(`${headline}\n${messageBody}`),
          // The author can be `null` when the commit has no valid author info
          authorName: coAuthor?.name ?? node.author?.name ?? '',
          authorEmail: coAuthor ? coAuthor.email : node.author?.email,
          authorAvatarURL: author?.user ? author.avatarUrl : undefined,
          authorLogin: author?.user?.login,
          date: new Date(node.committedDate),
        };
      }),
    ),
  );
};
