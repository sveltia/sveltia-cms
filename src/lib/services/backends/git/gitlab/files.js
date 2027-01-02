/* eslint-disable no-await-in-loop */

import { getPathInfo } from '@sveltia/utils/file';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import {
  FETCH_BLOB_IDS_QUERY,
  fetchBlobNodes,
  fetchBlobs,
  fetchTruncatedBlobs,
  getRawFilePath,
} from '$lib/services/backends/git/gitlab/blobs';
import {
  initOpenAuthoring,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/gitlab/fork';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchDefaultBranchName,
  fetchLastCommit,
  getBaseURLs,
  getProjectId,
  repository,
} from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import { createCachedDirSHALookup } from '$lib/services/backends/git/shared/dir-sha';
import {
  fetchRepositoryFiles,
  fetchRepositoryFileText,
} from '$lib/services/backends/git/shared/files';
import { resolveSourceRepository } from '$lib/services/backends/git/shared/fork';
import { getManagedPaths } from '$lib/services/backends/git/shared/managed-paths';
import { startSimulatedProgress } from '$lib/services/backends/git/shared/progress';
import { getBranchRef } from '$lib/services/backends/git/shared/repository';
import { toFileListItems } from '$lib/services/backends/git/shared/tree';
import { listTrees } from '$lib/services/backends/git/shared/tree-cache';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { getRootDir, toRepoPath } from '$lib/services/backends/root-dir';
import { assertResponseOK } from '$lib/services/utils/networking';
import { mapConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import {
 * Asset,
 * BaseFileListItem,
 * BaseFileListItemProps,
 * RepositoryContentsMap,
 * WorkflowRef,
 * } from '$lib/types/private';
 * @import { RepositoryArgs } from '$lib/services/backends/git/shared/files';
 * @import { BlobItem } from '$lib/services/backends/git/gitlab/blobs';
 * @import { TreeListing, TreeRoot } from '$lib/services/backends/git/shared/tree-cache';
 */

const FETCH_SUBTREES_QUERY = `
  query($fullPath: ID!, $ref: String!, $path: String!, $cursor: String!) {
    project(fullPath: $fullPath) {
      repository {
        tree(ref: $ref, path: $path) {
          trees(after: $cursor) {
            nodes {
              name
              sha
            }
            pageInfo {
              endCursor
              hasNextPage
            }
          }
        }
      }
    }
  }
`;

const FETCH_BLOBS_QUERY = `
  query($fullPath: ID!, $branch: String!, $paths: [String!]!) {
    project(fullPath: $fullPath) {
      repository {
        blobs(ref: $branch, paths: $paths) {
          nodes {
            path
            size
            rawTextBlob
          }
        }
      }
    }
  }
`;

/**
 * Get the ID of the project holding the branch being worked on.
 * @returns {string} Project ID.
 */
const getWorkingProjectId = () => getProjectId(resolveWorkingRepository(repository));

/**
 * Get the GraphQL variables naming the project and branch being worked on, if they aren’t the
 * configured ones, which are otherwise added to a query as it’s sent.
 * @returns {{ fullPath?: string, branch?: string }} Variables.
 */
const getWorkingQueryVars = () => {
  const source = resolveWorkingRepository(repository);

  return source === repository
    ? {}
    : { fullPath: `${source.owner}/${source.repo}`, branch: source.branch };
};

/**
 * Number of directories listed at the same time on GitLab.com.
 */
export const TREE_CONCURRENCY = 8;

/**
 * Number of directories listed at the same time on a self-hosted instance, which typically runs on
 * less powerful hardware.
 */
export const SELF_HOSTED_TREE_CONCURRENCY = 4;

/**
 * Get the parameters of the next page from the `Link` header of a paginated response: the token
 * with keyset pagination, or the page number with offset pagination, which an instance that doesn’t
 * support keyset pagination for the endpoint falls back to. Only these are taken rather than the
 * whole URL, so the request goes to the API it’s meant for.
 * @param {string | null} linkHeader `Link` header value.
 * @returns {Record<string, string> | undefined} Parameters, or `undefined` if there is no next
 * page.
 * @see https://docs.gitlab.com/api/rest/#pagination
 */
export const getNextPageParams = (linkHeader) => {
  const url = linkHeader
    ?.split(',')
    .find((link) => /;\s*rel="next"/.test(link))
    ?.match(/<([^>]+)>/)?.[1];

  const searchParams = url ? URL.parse(url)?.searchParams : undefined;
  const pageToken = searchParams?.get('page_token');
  const page = searchParams?.get('page');

  if (pageToken) {
    return { page_token: pageToken };
  }

  return page ? { page } : undefined;
};

/**
 * List the direct children of a directory with the REST API, a page at a time. It’s much quicker
 * than the recursive listing of the GraphQL API, and several directories can be listed at once.
 * @param {string} path Directory path relative to the repository root, or an empty string for the
 * root.
 * @param {string} ref Commit SHA or branch name.
 * @returns {Promise<TreeListing>} Subtrees and files. Both are empty if the directory doesn’t
 * exist. A submodule is left out.
 * @throws {Error} When a request fails.
 * @see https://docs.gitlab.com/api/repositories/#list-repository-tree
 */
export const fetchTreeListing = async (path, ref) => {
  /** @type {TreeListing} */
  const listing = { trees: [], blobs: [] };
  /** @type {Record<string, string> | undefined} */
  let nextPage;

  for (;;) {
    const params = new URLSearchParams({
      ...(path && { path }),
      ref,
      per_page: '100',
      pagination: 'keyset',
      ...nextPage,
    });

    const response = /** @type {Response} */ (
      await fetchAPI(`/projects/${getWorkingProjectId()}/repository/tree?${params}`, {
        responseType: 'raw',
      })
    );

    // A directory that doesn’t exist, or the root of an empty repository, has no tree. A later page
    // going missing is an error, as returning what was listed would cut the directory short
    if (response.status === 404 && !nextPage) {
      return listing;
    }

    await assertResponseOK(response, 'Failed to list the files');

    const entries = /** @type {{ type: string, name: string, id: string }[]} */ (
      await response.json()
    );

    entries.forEach(({ type, name, id }) => {
      if (type === 'tree') {
        listing.trees.push([name, id]);
      } else if (type === 'blob') {
        listing.blobs.push([name, id]);
      }
    });

    nextPage = getNextPageParams(response.headers.get('Link'));

    if (!nextPage) {
      return listing;
    }
  }
};

/**
 * Look the tree SHA of a directory up, by listing the subdirectories of the directory that holds
 * it, a page at a time. Only the subdirectories are listed, unlike the REST API, which lists the
 * files as well, and the listing stops once the directory has been found.
 * @param {string} ref Commit SHA or branch name.
 * @param {string} dirPath Directory path relative to the repository root.
 * @returns {Promise<string | undefined>} Tree SHA, or `undefined` if the directory doesn’t exist.
 * @see https://docs.gitlab.com/api/graphql/reference/#tree
 */
const lookUpDirSHA = async (ref, dirPath) => {
  const { dirname = '', basename } = getPathInfo(dirPath);
  let cursor = '';

  for (;;) {
    const result = /** @type {any} */ (
      await fetchGraphQL(FETCH_SUBTREES_QUERY, {
        ref,
        path: dirname,
        cursor,
        ...getWorkingQueryVars(),
      })
    );

    const { nodes = [], pageInfo } = result.project?.repository?.tree?.trees ?? {};

    const sha = /** @type {{ name: string, sha: string }[]} */ (nodes).find(
      ({ name }) => name === basename,
    )?.sha;

    if (sha || !pageInfo?.hasNextPage) {
      return sha;
    }

    cursor = pageInfo.endCursor;
  }
};

// The check for remote changes and the file list look the root directory up at the same commit,
// so the lookup is made once; `_resetDirLookup` forgets the lookups in tests
export const { fetchDirSHA, resetDirLookups: _resetDirLookup } = createCachedDirSHALookup(
  repository,
  lookUpDirSHA,
);

/**
 * List the files in the given directories and their subdirectories.
 * @param {string[]} dirs Directory paths relative to the repository root. An empty string stands
 * for the root.
 * @param {string} [lastHash] Commit to list the files at. Default: the branch.
 * @returns {Promise<{ type: string, path: string, sha: string }[]>} Blobs, with paths relative to
 * the repository root.
 */
const fetchTreeBlobs = async (dirs, lastHash) => {
  const ref = lastHash ?? /** @type {string} */ (resolveWorkingRepository(repository).branch);

  // The tree ID of a directory is found by listing the one holding it, while the repository root,
  // which has none to look up, is always listed. A directory that doesn’t exist is left out
  const roots = (
    await mapConcurrently(
      dirs,
      /**
       * Look the tree ID of a directory up.
       * @param {string} path Directory path.
       * @returns {Promise<TreeRoot>} Directory with its tree ID, if it exists.
       */
      async (path) => (path ? { path, sha: await fetchDirSHA(ref, path) } : { path }),
    )
  ).filter(({ path, sha }) => !path || sha);

  return listTrees({
    repository,
    roots,
    /**
     * List a directory at the same commit as the rest.
     * @param {string} path Directory path.
     * @returns {Promise<TreeListing>} Listing.
     */
    fetchTreeListing: (path) => fetchTreeListing(path, ref),
    cacheable: !!lastHash,
    concurrency: repository.isSelfHosted ? SELF_HOSTED_TREE_CONCURRENCY : TREE_CONCURRENCY,
  });
};

/**
 * Fetch the repository’s file list, and return it in the canonical format. Only the folders and
 * files the CMS manages are listed, rather than the whole repository. GitLab lists a tree 100 files
 * at a time, so the folders are walked a level at a time with {@link listTrees}, which lists the
 * subfolders of a level at the same time and takes the ones that haven’t changed since the last
 * load from the cache. With the `root_dir` backend option, only the files in that directory are
 * listed; the paths are still relative to the repository root.
 * @param {string} [lastHash] The last commit’s SHA-1 hash. The tree is listed at that commit
 * rather than at the tip of the branch, which may have moved on since, so the file list matches the
 * commit the file cache is keyed on. Default: the branch.
 * @returns {Promise<BaseFileListItemProps[]>} File list.
 * @see https://github.com/sveltia/sveltia-cms/issues/1142
 */
export const fetchFileList = async (lastHash) => {
  const rootDir = getRootDir();
  const managedPaths = getManagedPaths();

  if (managedPaths) {
    const { dirs, files } = managedPaths;

    const [dirBlobs, fileBlobs] = await Promise.all([
      fetchTreeBlobs(
        dirs.map((dir) => toRepoPath(dir)),
        lastHash,
      ),
      // A file collection’s file is looked up by its path, which is quicker than listing its
      // folder; one that doesn’t exist is left out
      fetchBlobNodes(
        files.map((path) => toRepoPath(path)),
        FETCH_BLOB_IDS_QUERY,
        { ...getWorkingQueryVars(), ...(lastHash ? { branch: lastHash } : {}) },
      ),
    ]);

    const blobs = [
      ...dirBlobs,
      ...fileBlobs.map(({ path, oid }) => ({
        type: 'blob',
        path: /** @type {string} */ (path),
        sha: /** @type {string} */ (oid),
      })),
    ];

    // A site with no content yet has nothing to list there. The whole root directory is listed
    // then, so a root directory that does exist isn’t reported as missing
    if (blobs.length) {
      return toFileListItems(blobs);
    }
  }

  // The `size` is not available from the GitLab API in bulk, so it’s left as `0`
  return toFileListItems(await fetchTreeBlobs([rootDir], lastHash));
};

/**
 * Parse the file contents from the API response. The GitLab API doesn’t give us file sizes or
 * commit information in bulk, so only the text contents are filled in.
 * @param {object} args Arguments.
 * @param {BaseFileListItem[]} args.fetchingFiles Base file list.
 * @param {Record<string, BlobItem>} args.blobs Raw text blobs.
 * @returns {RepositoryContentsMap} Parsed file contents map.
 */
export const parseFileContents = ({ fetchingFiles, blobs }) =>
  Object.fromEntries(
    fetchingFiles.map(({ path, sha, type }) => {
      const text = blobs[path]?.rawTextBlob ?? undefined;

      return [
        path,
        // An entry or config file without content, e.g. one that went missing from the branch or
        // came back as binary data, is left out of the cache, so its content is requested again on
        // the next load instead. An asset’s content is never requested, so it’s complete as it is
        { sha, size: 0, text, meta: text === undefined && type !== 'asset' ? undefined : {} },
      ];
    }),
  );

/**
 * Fetch the metadata of entry/asset files as well as text file contents.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {string} [lastHash] The last commit’s SHA-1 hash, which the file list comes from. The
 * blobs are read at that commit rather than at the tip of the branch, which may have moved on
 * since, so a text is never cached under the blob SHA of another version of the file. Default: the
 * branch.
 * @returns {Promise<RepositoryContentsMap>} Fetched contents map.
 */
export const fetchFileContents = async (fetchingFiles, lastHash) => {
  // Show a simulated progress bar because the request waiting time is long
  const stopProgress = startSimulatedProgress(fetchingFiles.length);
  // Fetch blobs for entry/config files only
  const textPaths = fetchingFiles.filter(({ type }) => type !== 'asset').map(({ path }) => path);
  /** @type {Awaited<ReturnType<typeof fetchBlobs>>} */
  let blobs;

  try {
    // The `$branch` variable takes a commit SHA as well as a branch name
    blobs = await fetchBlobs(textPaths, FETCH_BLOBS_QUERY, {
      ...getWorkingQueryVars(),
      ...(lastHash ? { branch: lastHash } : {}),
    });
    await fetchTruncatedBlobs(blobs, {
      ref: lastHash ?? /** @type {string} */ (resolveWorkingRepository(repository).branch),
      projectId: getWorkingProjectId(),
    });
  } finally {
    // Also on failure, so the interval doesn’t keep running behind the error message
    stopProgress();
  }

  return parseFileContents({ fetchingFiles, blobs });
};

/**
 * Get the arguments {@link fetchRepositoryFiles} and {@link fetchRepositoryFileText} share.
 * @returns {RepositoryArgs} Arguments.
 */
const getRepositoryArgs = () => ({
  repository,
  fetchDefaultBranchName,
  fetchLastCommit,
  // A viewer’s token from Sveltia CMS Additions can only read, and the service decides who can use
  // the project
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
  });
};

/**
 * Fetch an asset as a Blob via the API. We use the `lfs` query parameter to ensure that GitLab
 * returns the file content even if it’s tracked by Git LFS.
 * @param {Asset} asset Asset to retrieve the file content.
 * @returns {Promise<Blob>} Blob data.
 * @see https://docs.gitlab.com/api/repository_files/#get-raw-file-from-repository
 */
export const fetchBlob = async (asset) => {
  const { path, workflow } = asset;
  // An asset attached to an unpublished entry is committed to a workflow branch only, so it has to
  // be read from there; on the configured branch the path is missing or holds the published
  // version. That branch lives in the contributor’s fork with Open Authoring, or when a maintainer
  // reviews a contributor’s merge request, so it’s read there
  const source = resolveSourceRepository(repository, workflow?.branch);
  const ref = getBranchRef(source.branch);
  const projectId = getProjectId(source);

  return /** @type {Promise<Blob>} */ (
    fetchAPI(getRawFilePath({ projectId, path, ref, lfs: true }), { responseType: 'blob' })
  );
};

/**
 * Read the text of a file at the given ref.
 * @param {string} path File path, relative to the repository root.
 * @param {string} ref Full name of a Git ref, or commit SHA.
 * @param {string} [projectId] Project to read from, if not the configured one.
 * @returns {Promise<string | undefined>} File content, or `undefined` if the file doesn’t exist
 * there.
 * @see https://docs.gitlab.com/api/repository_files/#get-raw-file-from-repository
 */
const fetchRawText = (path, ref, projectId = getProjectId()) =>
  /** @type {Promise<string | undefined>} */ (
    fetchAPIOrUndefined(getRawFilePath({ projectId, path, ref }), {
      responseType: 'text',
    })
  );

/**
 * Read the text of a single file on the configured branch, before the other files are fetched.
 * See {@link fetchRepositoryFileText} for details.
 * @param {string} path File path, relative to the repository root.
 * @param {object} [options] Options.
 * @param {boolean} [options.working] Whether to read the branch being worked on rather than the
 * configured one, for a file that doesn’t govern the CMS.
 * @returns {Promise<string | undefined>} File content, or `undefined` if the file doesn’t exist.
 * @throws {Error} When the user can’t read the repository, or the file can’t be read.
 * @see https://docs.gitlab.com/api/repository_files/#get-raw-file-from-repository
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
    fetchText: (branch) => fetchRawText(path, getBranchRef(branch)),
  });

/**
 * Read the text of the given files as they were at the given commit, e.g. to show an earlier
 * revision of an entry. A file that didn’t exist then gives `undefined`.
 * @param {string} sha Commit SHA.
 * @param {string[]} paths File paths, relative to the repository root.
 * @param {Pick<WorkflowRef, 'branch'>} [workflowRef] Given for a commit on a workflow branch, which
 * may be in a contributor’s fork.
 * @returns {Promise<(string | undefined)[]>} File contents, in the same order as `paths`.
 */
export const fetchFilesAtCommit = async (sha, paths, workflowRef) => {
  const projectId = getProjectId(resolveSourceRepository(repository, workflowRef?.branch));

  return mapConcurrently(paths, (path) => fetchRawText(path, sha, projectId));
};

/**
 * List the paths of all the files in the repository, not only those the CMS manages.
 * @param {string} [commit] Commit to list the files at. Default: the branch.
 * @returns {Promise<string[]>} Paths from the repository root, of the files in the `root_dir` if
 * one is configured.
 */
export const fetchFilePaths = async (commit) =>
  (await fetchTreeBlobs([getRootDir()], commit)).map(({ path }) => path);
