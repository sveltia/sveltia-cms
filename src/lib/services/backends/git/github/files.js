import { isAdditionsEnabled } from '$lib/services/app/additions';
import { fetchBlobText, requestBlob } from '$lib/services/backends/git/github/blobs';
import { fetchLastCommit } from '$lib/services/backends/git/github/commits';
import {
  getContentRepository,
  initOpenAuthoring,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/github/fork';
import { fetchAliasedBatch } from '$lib/services/backends/git/github/graphql';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchDefaultBranchName,
  getBaseURLs,
  repository,
} from '$lib/services/backends/git/github/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import {
  fetchRepositoryFiles,
  fetchRepositoryFileText,
} from '$lib/services/backends/git/shared/files';
import { startSimulatedProgress } from '$lib/services/backends/git/shared/progress';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { toFileListItems } from '$lib/services/backends/git/shared/tree';
import {
  getChangeSetFork,
  resolveWorkingRepository,
} from '$lib/services/backends/git/shared/working-repository';
import { getRootDir } from '$lib/services/backends/root-dir';
import { getBotCoAuthor } from '$lib/services/utils/commit-author';
import { mapConcurrently, runConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import {
 * Asset,
 * BaseFileListItem,
 * BaseFileListItemProps,
 * RepositoryContentsMap,
 * WorkflowRef,
 * } from '$lib/types/private';
 * @import { RepositoryArgs } from '$lib/services/backends/git/shared/files';
 * @import { RepositoryMetadataMap } from '$lib/services/backends/git/shared/fetch';
 */

/**
 * @typedef {{ type: string, path: string, sha: string, size: number }} GitTreeEntry
 */

/**
 * Fetch a Git tree.
 * @param {string} treeRef Commit SHA, branch name or tree SHA.
 * @param {boolean} recursive Whether to list the subtrees as well.
 * @returns {Promise<{ tree: GitTreeEntry[], truncated: boolean }>} Tree, and whether the response
 * was truncated because the tree is too big.
 * @see https://docs.github.com/en/rest/git/trees#get-a-tree
 */
const fetchTree = async (treeRef, recursive) => {
  const query = recursive ? '?recursive=1' : '';

  return /** @type {{ tree: GitTreeEntry[], truncated: boolean }} */ (
    await fetchAPI(
      `${getRepositoryPath(resolveWorkingRepository(repository))}/git/trees/` +
        `${encodePathSegments(treeRef)}${query}`,
    )
  );
};

/**
 * Fetch the repository’s complete file list, and return it in the canonical format. A tree too big
 * to be listed recursively in one response, as in a huge repository, has its subtrees listed
 * separately instead, as GitHub suggests. With the `root_dir` backend option, only the files in
 * that directory are listed, which saves listing the whole of a big monorepo; the paths are still
 * relative to the repository root.
 * @param {string} [lastHash] The last commit’s SHA-1 hash.
 * @returns {Promise<BaseFileListItemProps[]>} File list. It’s empty if the root directory doesn’t
 * exist.
 * @throws {Error} If a single directory has too many files to list.
 */
export const fetchFileList = async (lastHash) => {
  const ref = /** @type {string} */ (lastHash ?? repository.branch);
  const rootDir = getRootDir();
  /** @type {GitTreeEntry[]} */
  const blobs = [];

  /** @type {{ sha: string, prefix: string }[]} */
  let pending = [
    // A tree-ish expression addresses the directory’s tree without looking its SHA up first
    rootDir ? { sha: `${ref}:${rootDir}`, prefix: `${rootDir}/` } : { sha: ref, prefix: '' },
  ];

  // One level at a time, so the requests in flight stay within the concurrency limit
  while (pending.length) {
    // eslint-disable-next-line no-await-in-loop
    const results = await mapConcurrently(pending, async ({ sha, prefix }) => {
      const { tree, truncated } = await fetchTree(sha, true).catch((ex) => {
        // A root directory that doesn’t exist has no tree, so it’s listed as empty, and the shared
        // check reports it as missing, as on the other services
        if (rootDir && sha === `${ref}:${rootDir}` && ex?.cause?.status === 404) {
          return { tree: [], truncated: false };
        }

        throw ex;
      });

      if (!truncated) {
        return { prefix, entries: tree, subtrees: [] };
      }

      // List this directory alone, and its subdirectories separately
      const { tree: children, truncated: tooBig } = await fetchTree(sha, false);

      if (tooBig) {
        throw new Error(`The directory '${prefix || '/'}' has too many files to list.`);
      }

      return {
        prefix,
        entries: children,
        subtrees: children.filter(({ type }) => type === 'tree'),
      };
    });

    pending = results.flatMap(({ prefix, subtrees }) =>
      subtrees.map(({ path, sha }) => ({ sha, prefix: `${prefix}${path}/` })),
    );

    results.forEach(({ prefix, entries }) => {
      entries.forEach((entry) => {
        if (entry.type === 'blob') {
          blobs.push({ ...entry, path: `${prefix}${entry.path}` });
        }
      });
    });
  }

  return toFileListItems(blobs);
};

const FETCH_DIR_SHA_QUERY = `
  query($owner: String!, $repo: String!, $expression: String!) {
    repository(owner: $owner, name: $repo) {
      object(expression: $expression) {
        oid
      }
    }
  }
`;

/**
 * Find the tree SHA of a directory at the given commit.
 * @param {string} ref Commit SHA or branch name.
 * @param {string} dirPath Directory path relative to the repository root.
 * @returns {Promise<string | undefined>} Tree SHA, or `undefined` if the directory doesn’t exist.
 * @see https://docs.github.com/en/graphql/reference/objects#repository
 */
export const fetchDirSHA = async (ref, dirPath) => {
  const { owner, repo } = resolveWorkingRepository(repository);

  const result = /** @type {{ repository?: { object?: { oid: string } | null } | null }} */ (
    await fetchGraphQL(FETCH_DIR_SHA_QUERY, { owner, repo, expression: `${ref}:${dirPath}` })
  );

  return result.repository?.object?.oid;
};

/**
 * Number of files requested per GraphQL query. The API has no hard limit on aliases, but a bigger
 * query takes longer to answer and is more likely to time out.
 */
const CHUNK_SIZE = 250;

/**
 * Get the GraphQL field selection for fetching the text content of the given file.
 * @param {BaseFileListItem} file File.
 * @returns {string} Field selection, or an empty string for an asset, which has no content to read
 * and is just listed for its metadata.
 */
export const getFileContentsFragment = ({ type, sha }) =>
  type === 'asset'
    ? ''
    : `object(oid: ${JSON.stringify(sha)}) { ... on Blob { text isTruncated } }`;

/**
 * Get the GraphQL field selection for fetching the last commit of the given file. The commit body
 * is only requested with Sveltia CMS Additions, whose GitHub App credits the user in a trailer:
 * many files can share the same last commit, e.g. a squash merge, whose body would otherwise come
 * back once per file on a cold start.
 * @param {BaseFileListItem} file File.
 * @returns {string} Field selection.
 */
export const getFileMetadataFragment = ({ path }) => `
  ref(qualifiedName: $branch) {
    target {
      ... on Commit {
        history(first: 1, path: ${JSON.stringify(path)}) {
          nodes {
            author {
              name
              email
              user {
                id: databaseId
                login
              }
            }
            committedDate
            ${isAdditionsEnabled() ? 'messageBody' : ''}
          }
        }
      }
    }
  }
`;

/**
 * Parse the file contents from the API response.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {any[]} results Result for each file from the API, in the same order.
 * @returns {Promise<RepositoryContentsMap>} Parsed file contents map. The commit metadata is left
 * out; it’s fetched separately with {@link fetchFileMetadata}.
 */
export const parseFileContents = async (fetchingFiles, results) => {
  /** @type {{ sha: string, data: { text?: string } }[]} */
  const truncatedFiles = [];

  const entries = fetchingFiles.map(({ path, sha, size }, index) => {
    const { text, isTruncated } = results[index] ?? {};
    const data = { sha, size: /** @type {number} */ (size), text, meta: undefined };

    if (isTruncated) {
      truncatedFiles.push({ sha, data });
    }

    return [path, data];
  });

  // Read any oversized blob again with the REST API, which has no such size cap
  const { owner, repo } = resolveWorkingRepository(repository);

  await runConcurrently(truncatedFiles, async ({ sha, data }) => {
    data.text = await fetchBlobText({ owner, repo, sha });
  });

  return Object.fromEntries(entries);
};

/**
 * Parse the file metadata from the API response.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {any[]} results Result for each file from the API, in the same order.
 * @returns {RepositoryMetadataMap} Parsed file metadata map.
 */
export const parseFileMetadata = (fetchingFiles, results) =>
  Object.fromEntries(
    fetchingFiles.flatMap(({ path }, index) => {
      const commit = results[index]?.target?.history?.nodes?.[0];

      // The file may have been deleted since the tree was fetched, leaving no commit to read. Skip
      // it rather than losing the metadata of every other file; it’s fetched again next time
      if (!commit) {
        return [];
      }

      const { author, committedDate, messageBody } = commit;
      const user = author?.user;
      // A commit made by an app for someone, e.g. with Sveltia CMS Additions, is theirs
      const coAuthor = getBotCoAuthor(author, messageBody);

      return [
        [
          path,
          {
            // The author can be `null` when the commit has no valid author info
            commitAuthor:
              coAuthor ||
              (author
                ? { name: author.name, email: author.email, id: user?.id, login: user?.login }
                : undefined),
            commitDate: new Date(committedDate),
          },
        ],
      ];
    }),
  );

/**
 * Query the API for the given files, a chunk at a time to avoid an API timeout, with a limited
 * number of requests in flight at once to avoid a Too Many Requests error.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {string} alias Alias prefix.
 * @param {(file: BaseFileListItem) => string} getFragment Function to build the field selection
 * for a file.
 * @param {object} [options] Options.
 * @param {boolean} [options.useBranch] Whether the field selection uses the `$branch` variable.
 * @returns {Promise<any[]>} Result for each file, in the same order as `fetchingFiles`.
 */
const fetchInChunks = (fetchingFiles, alias, getFragment, { useBranch = false } = {}) =>
  fetchAliasedBatch({
    items: fetchingFiles,
    alias,
    getFragment,
    chunkSize: CHUNK_SIZE,
    useBranch,
    // The owner and name of the configured repository are used unless the files are in the fork
    variables: getChangeSetFork(),
  });

/**
 * Fetch the text contents of entry/config files. The commit metadata of the files is not included;
 * see {@link fetchFileMetadata}.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @returns {Promise<RepositoryContentsMap>} Fetched contents map.
 */
export const fetchFileContents = async (fetchingFiles) => {
  // Show a simulated progress bar because the request waiting time is long
  const stopProgress = startSimulatedProgress(fetchingFiles.length);
  /** @type {any[]} */
  let results;

  try {
    results = await fetchInChunks(fetchingFiles, 'content', getFileContentsFragment);
  } finally {
    // Also on failure, so the interval doesn’t keep running behind the error message
    stopProgress();
  }

  return parseFileContents(fetchingFiles, results);
};

/**
 * Fetch the last commit of each entry/asset file. Looking up the history of every path is the slow
 * part of a cold start — far slower than reading the blobs — so it’s done in this second pass,
 * after the contents have been shown.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @returns {Promise<RepositoryMetadataMap>} Fetched metadata map.
 */
export const fetchFileMetadata = async (fetchingFiles) =>
  parseFileMetadata(
    fetchingFiles,
    await fetchInChunks(fetchingFiles, 'commit', getFileMetadataFragment, { useBranch: true }),
  );

/**
 * Get the arguments {@link fetchRepositoryFiles} and {@link fetchRepositoryFileText} share.
 * @returns {RepositoryArgs} Arguments.
 */
const getRepositoryArgs = () => ({
  repository,
  fetchDefaultBranchName,
  fetchLastCommit,
  // With Sveltia CMS Additions, the GitHub token is limited to the repository and the user’s role,
  // and an installation token has no repository permissions to check
  checkAccess: isAdditionsEnabled() ? undefined : checkRepositoryAccess,
  isOpenAuthoringConfigured,
});

/**
 * Fetch file list from the backend service, download/parse all the entry files, then cache them in
 * the {@link allEntries} and {@link allAssets} stores.
 * @param {object} [options] Options.
 * @param {{ hash: string, message: string }} [options.lastCommit] Last commit on the branch, if the
 * caller has just fetched it, so it isn’t fetched again.
 */
export const fetchFiles = async ({ lastCommit } = {}) => {
  await fetchRepositoryFiles({
    ...getRepositoryArgs(),
    initOpenAuthoring,
    getBaseURLs,
    checkBranchAccess,
    lastCommit,
    fetchFileList,
    fetchFileContents,
    fetchFileMetadata,
  });
};

/**
 * Request the content of an asset. A file the CMS doesn’t manage has no known blob ID, so it’s
 * requested by its path, on the workflow branch of the asset or else the branch being worked on.
 * @param {object} args Arguments.
 * @param {string} args.owner Repository owner.
 * @param {string} args.repo Repository name.
 * @param {string} args.sha Blob ID, if known.
 * @param {string} args.path File path.
 * @param {string} [args.branch] Workflow branch.
 * @returns {Promise<Response>} Response.
 */
const requestAssetBlob = async ({ owner, repo, sha, path, branch }) => {
  if (sha) {
    return /** @type {Promise<Response>} */ (
      requestBlob({ owner, repo, sha, responseType: 'raw' })
    );
  }

  const ref = branch ?? String(resolveWorkingRepository(repository).branch);

  const response = /** @type {Response} */ (
    await fetchAPI(
      `${getRepositoryPath({ owner, repo })}/contents/${encodePathSegments(path)}` +
        `?ref=${encodeURIComponent(ref)}`,
      { headers: { Accept: 'application/vnd.github.raw' }, responseType: 'raw' },
    )
  );

  // A directory is listed as JSON even when the raw content is asked for, so there’s no such file
  return response.headers?.get('Content-Type')?.startsWith('application/json')
    ? new Response(null, { status: 404 })
    : response;
};

/**
 * Fetch an asset as a Blob via the API.
 * @param {Asset} asset Asset to retrieve the file content.
 * @returns {Promise<Blob>} Blob data.
 */
export const fetchBlob = async (asset) => {
  // An asset attached to an unpublished entry is committed to a workflow branch, whose blobs are
  // read from the repository that serves the workflow branches’ files
  const { owner, repo } = asset.workflow
    ? getContentRepository()
    : resolveWorkingRepository(repository);

  const { sha, path } = asset;
  const branch = asset.workflow?.branch;
  const response = await requestAssetBlob({ owner, repo, sha, path, branch });

  // A `raw` response skips the shared error handling, so an error body would otherwise be returned
  // as the file content, and moving or renaming the asset would commit it in place of the file
  if (!response.ok) {
    throw new Error('Failed to fetch the blob', { cause: { status: response.status } });
  }

  // Keep the bytes as they are, even for a text file: decoding it would strip a UTF-8 BOM and
  // transcode a file GitHub serves in another encoding, e.g. `charset=iso-8859-1`, and moving or
  // renaming the asset would then commit the altered bytes. The caller sets the MIME type from the
  // file name, as GitHub serves an SVG or any other text file as `text/plain`
  return response.blob();
};

/**
 * Read the text of a single file on the configured branch, before the other files are fetched.
 * See {@link fetchRepositoryFileText} for details.
 * @param {string} path File path, relative to the repository root.
 * @param {object} [options] Options.
 * @param {boolean} [options.working] Whether to read the branch being worked on rather than the
 * configured one, for a file that doesn’t govern the CMS.
 * @returns {Promise<string | undefined>} File content, or `undefined` if the file doesn’t exist.
 * @throws {Error} When the user can’t read the repository, or the file can’t be read.
 * @see https://docs.github.com/en/rest/repos/contents#get-repository-content
 */
export const fetchFileText = async (path, { working = false } = {}) =>
  fetchRepositoryFileText({
    ...getRepositoryArgs(),
    working,
    /**
     * Read the file on the given branch.
     * @param {string} branch Branch name.
     * @returns {Promise<string | undefined>} File content, or `undefined` if it doesn’t exist.
     */
    fetchText: (branch) =>
      /** @type {Promise<string | undefined>} */ (
        // Always the base branch of the configured repository, even with a change set in a fork
        fetchAPIOrUndefined(
          `${getRepositoryPath(repository)}/contents/${encodePathSegments(path)}` +
            `?ref=${encodeURIComponent(branch)}`,
          { headers: { Accept: 'application/vnd.github.raw' }, responseType: 'text' },
        )
      ),
  });

/**
 * Number of files whose content at a commit is requested per GraphQL query.
 */
const FILES_AT_COMMIT_CHUNK_SIZE = 100;

/**
 * Read the text of the given files as they were at the given commit, e.g. to show an earlier
 * revision of an entry. A file that didn’t exist then, or a binary file, gives `undefined`.
 * @param {string} sha Commit SHA.
 * @param {string[]} paths File paths, relative to the repository root.
 * @param {Pick<WorkflowRef, 'branch'>} [workflowRef] Given for a commit on a workflow branch.
 * @returns {Promise<(string | undefined)[]>} File contents, in the same order as `paths`.
 * @see https://docs.github.com/en/graphql/reference/objects#repository
 */
export const fetchFilesAtCommit = async (sha, paths, workflowRef) => {
  const { owner, repo } = workflowRef
    ? getContentRepository()
    : resolveWorkingRepository(repository);

  const blobs = await fetchAliasedBatch({
    items: paths,
    alias: 'file',
    /**
     * Build the field selection for a file at the commit.
     * @param {string} path File path.
     * @returns {string} Field selection.
     */
    getFragment: (path) => `
      object(expression: ${JSON.stringify(`${sha}:${path}`)}) {
        ... on Blob {
          oid
          isBinary
          isTruncated
          text
        }
      }
    `,
    chunkSize: FILES_AT_COMMIT_CHUNK_SIZE,
    variables: { owner, repo },
  });

  return mapConcurrently(blobs, async (blob) => {
    if (!blob || blob.isBinary) {
      return undefined;
    }

    // The GraphQL API cuts `Blob.text` off at 512 KB, so read an oversized blob again with the REST
    // API, which returns it in full
    if (blob.isTruncated) {
      return fetchBlobText({ owner, repo, sha: blob.oid });
    }

    return blob.text ?? undefined;
  });
};

/**
 * List the paths of all the files in the repository.
 * @param {string} [commit] Commit to list the files at. Default: the branch.
 * @returns {Promise<string[]>} Paths from the repository root, of the files in the `root_dir` if
 * one is configured.
 */
export const fetchFilePaths = async (commit) =>
  (await fetchFileList(commit)).map(({ path }) => path);
