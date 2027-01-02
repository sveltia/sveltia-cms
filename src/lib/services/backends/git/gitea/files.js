/* eslint-disable no-await-in-loop */

import { decodeBase64 } from '@sveltia/utils/file';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { getApiSettings } from '$lib/services/backends/git/gitea/api';
import { fetchBlobText, requestRawBlob } from '$lib/services/backends/git/gitea/blobs';
import {
  initOpenAuthoring,
  isOpenAuthoringConfigured,
} from '$lib/services/backends/git/gitea/fork';
import { checkInstanceVersion, instance } from '$lib/services/backends/git/gitea/instance';
import {
  checkBranchAccess,
  checkRepositoryAccess,
  fetchBranchCommit,
  fetchDefaultBranchName,
  fetchLastCommit,
  getBaseURLs,
  repository,
} from '$lib/services/backends/git/gitea/repository';
import {
  fetchTreeEntries,
  fetchTreePages,
  isCutShort,
} from '$lib/services/backends/git/gitea/trees';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { createCachedDirSHALookup } from '$lib/services/backends/git/shared/dir-sha';
import {
  fetchRepositoryFiles,
  fetchRepositoryFileText,
} from '$lib/services/backends/git/shared/files';
import { resolveSourceRepository } from '$lib/services/backends/git/shared/fork';
import { getRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { toFileListItems } from '$lib/services/backends/git/shared/tree';
import { resolveWorkingRepository } from '$lib/services/backends/git/shared/working-repository';
import { getRootDir } from '$lib/services/backends/root-dir';
import { dataLoadedProgress } from '$lib/services/contents';
import { splitIntoSizedChunks } from '$lib/services/utils/array';
import { getDirPrefix, getGitHashLike } from '$lib/services/utils/file';
import { awaitLater, mapConcurrently, runConcurrently } from '$lib/services/utils/scheduling';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import {
 * Asset,
 * BaseFileListItem,
 * BaseFileListItemProps,
 * RepositoryContentsMap,
 * RepositoryPath,
 * WorkflowRef,
 * } from '$lib/types/private';
 * @import { PartialGitEntry } from '$lib/services/backends/git/gitea/trees';
 * @import { RepositoryArgs } from '$lib/services/backends/git/shared/files';
 */

/**
 * An item in a bulk file contents response. Gitea returns the file path and Forgejo the blob SHA,
 * which is what each of them takes as the identifier in the request as well.
 * @typedef {{
 * path?: string,
 * sha?: string,
 * content?: string | null,
 * encoding?: 'base64' | null,
 * } | null} PartialContentsListItem
 */

/**
 * Maximum size of a single blob whose content an instance returns, which is 10 MiB by default. Used
 * when the instance doesn’t report the limit it actually applies.
 * @see https://docs.gitea.com/administration/config-cheat-sheet
 */
const DEFAULT_MAX_BLOB_SIZE = 10485760;

/**
 * Look the tree SHA of a directory up, by walking down to it from the root of the repository.
 * Gitea/Forgejo also resolve a `ref:path` expression in place of a tree SHA, but only with the
 * slashes in the path encoded as `%2F`, which a reverse proxy in front of a self-hosted instance
 * may decode. The contents endpoint takes a path, but Gitea takes a tag or branch named like the
 * commit SHA over the commit there. See {@link fetchTreeEntries}.
 * @param {string} ref Commit SHA or branch name.
 * @param {string} dirPath Directory path relative to the repository root.
 * @returns {Promise<string | undefined>} Tree SHA, or `undefined` if the directory doesn’t exist.
 */
const lookUpDirSHA = async (ref, dirPath) => {
  const [entries] = await fetchTreeEntries({
    repoPath: resolveWorkingRepository(repository),
    commitSHAs: [ref],
    paths: [dirPath],
  });

  const entry = entries.get(dirPath);

  return entry?.type === 'tree' ? entry.sha : undefined;
};

// The check for remote changes and the file list look the root directory up at the same commit,
// so the lookup is made once; `_resetDirLookup` forgets the lookups in tests
export const { fetchDirSHA, resetDirLookups: _resetDirLookup } = createCachedDirSHALookup(
  repository,
  lookUpDirSHA,
);

/**
 * List the given trees, including all the pages of each listing.
 * @param {string[]} treeRefs Commit SHAs, branch names or tree SHAs.
 * @param {boolean} recursive Whether to list the subtrees as well.
 * @returns {Promise<{ entries: PartialGitEntry[], incomplete: boolean }[]>} Entries of each tree,
 * and whether the instance has left some of them out because the tree is too big.
 */
const listTrees = async (treeRefs, recursive) => {
  const pageLists = await fetchTreePages(resolveWorkingRepository(repository), treeRefs, recursive);

  return pageLists.map((pages) => ({
    entries: pages.flatMap(({ tree }) => tree ?? []),
    incomplete: isCutShort(pages),
  }));
};

/**
 * Fetch the repository’s complete file list, and return it in the canonical format. Gitea 29 and
 * later cut a recursive listing short at 100,000 entries or 7 MiB, so a tree bigger than that has
 * its subtrees listed separately instead. With the `root_dir` backend option, only the files in
 * that directory are listed, which saves listing the whole of a big monorepo; the paths are still
 * relative to the repository root.
 * @param {string} [lastHash] The last commit’s SHA-1 hash.
 * @returns {Promise<BaseFileListItemProps[]>} File list. It’s empty if the root directory doesn’t
 * exist.
 * @see https://github.com/go-gitea/gitea/pull/40805
 */
export const fetchFileList = async (lastHash) => {
  // The limits the instance applies to a response are needed to fetch the contents once the list
  // is ready, so they’re asked for in the meantime. A failure is ignored here, and the request is
  // made again then
  awaitLater(getApiSettings());

  const { branch } = repository;
  const commitRef = /** @type {string} */ (lastHash ?? branch);
  const rootDir = getRootDir();
  const treeSHA = rootDir ? await fetchDirSHA(commitRef, rootDir) : commitRef;

  if (!treeSHA) {
    return [];
  }

  /** @type {PartialGitEntry[][]} */
  const entryLists = [];

  /**
   * Collect the entries of a directory, with their paths relative to the repository root.
   * @param {string} prefix Path prefix of the directory.
   * @param {PartialGitEntry[]} entries Entries, with their paths relative to the directory.
   * @returns {PartialGitEntry[]} Collected entries.
   */
  const collect = (prefix, entries) => {
    const collected = entries.map((entry) => ({ ...entry, path: `${prefix}${entry.path}` }));

    entryLists.push(collected);

    return collected;
  };

  let pending = [{ sha: treeSHA, prefix: getDirPrefix(rootDir) }];

  // One level at a time, so the requests in flight stay within the concurrency limit
  while (pending.length) {
    const directories = pending;

    const listings = await listTrees(
      directories.map(({ sha }) => sha),
      true,
    );

    const oversized = directories.filter((_, index) => listings[index].incomplete);

    // List these directories alone, which has no limit, and their subdirectories separately
    const ownListings = await listTrees(
      oversized.map(({ sha }) => sha),
      false,
    );

    directories.forEach(({ prefix }, index) => {
      if (!listings[index].incomplete) {
        collect(prefix, listings[index].entries);
      }
    });

    pending = oversized.flatMap(({ prefix }, index) =>
      collect(prefix, ownListings[index].entries)
        .filter(({ type }) => type === 'tree')
        .map(({ sha, path }) => ({ sha, prefix: `${path}/` })),
    );
  }

  return toFileListItems(entryLists.flat());
};

/**
 * Parse the file contents from the API response.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {Record<string, PartialContentsListItem>} results Results from the API, keyed with a file
 * path. A file the API didn’t return content for is simply absent.
 * @returns {Promise<RepositoryContentsMap>} Parsed file contents map.
 */
export const parseFileContents = async (fetchingFiles, results) => {
  const entries = await Promise.all(
    fetchingFiles.map(async ({ path, sha, size, type }) => {
      const item = results[path];

      // A text file the API returned nothing for is left without text and metadata, so it’s not
      // cached as fetched: an empty text would stand in for its content until the file changes,
      // and the entry would lose its content the next time it’s saved. It’s requested again on the
      // next load instead. An asset’s content is never requested, so it’s complete as it is
      if (!item && type !== 'asset') {
        return [path, { sha, size: size ?? 0, text: undefined, meta: undefined }];
      }

      const { content, encoding } = item ?? {};

      const data = {
        sha,
        size: size ?? 0,
        text: content && encoding === 'base64' ? await decodeBase64(content) : '',
        // Omit commit author/data because it’s costly to fetch commit data for each file
        meta: {},
      };

      return [path, data];
    }),
  );

  return Object.fromEntries(entries);
};

/**
 * Split the given files into batches an instance will return in full. Both Gitea and Forgejo cut a
 * response short rather than reporting an error, so a batch has to stay within the number of items
 * they’re willing to return and, on Gitea, the combined size of the encoded contents.
 * @param {BaseFileListItem[]} files Files to fetch, none of which exceeds the per-blob limit.
 * @param {object} limits Limits reported by the instance.
 * @param {number} limits.maxItems Maximum number of files per batch.
 * @param {number} limits.maxResponseSize Maximum combined size of the encoded contents per batch.
 * @returns {BaseFileListItem[][]} Batches.
 */
export const createBatches = (files, { maxItems, maxResponseSize }) =>
  splitIntoSizedChunks(files, {
    maxItems,
    maxSize: maxResponseSize,
    /**
     * Get the size of a file’s contents once encoded. An instance measures a response by the size
     * of the Base64-encoded contents it returns, and the encoding inflates a file by four bytes for
     * every three.
     * @param {BaseFileListItem} file File.
     * @returns {number} Encoded size.
     */
    getSize: (file) => ((file.size ?? 0) * 4) / 3,
  });

/**
 * Fetch the metadata of entry/asset files as well as text file contents. Gitea and Forgejo have
 * different API endpoints for this, so we handle both cases here.
 * @param {BaseFileListItem[]} fetchingFiles Base file list.
 * @param {string} [lastHash] The last commit’s SHA-1 hash, which the file list comes from. Gitea
 * reads the files by path, so they’re read at that commit rather than at the tip of the branch,
 * which may have moved on since, so a text is never cached under the blob SHA of another version
 * of the file. Forgejo reads them by blob SHA, which needs no commit. Default: the branch. Gitea
 * takes a tag or branch named like the commit SHA over the commit, so each file it returns is
 * checked against the blob SHA in the file list, which can’t be mistaken for a name.
 * @returns {Promise<RepositoryContentsMap>} Fetched contents map.
 * @see https://github.com/go-gitea/gitea/pull/34139
 * @see https://codeberg.org/forgejo/forgejo/pulls/8139
 */
export const fetchFileContents = async (fetchingFiles, lastHash) => {
  const { branch } = repository;
  const { owner, repo } = resolveWorkingRepository(repository);
  const { isForgejo } = instance;
  const commitRef = String(lastHash ?? branch);
  const workingPath = getRepositoryPath({ owner, repo });

  const requestPath = isForgejo
    ? `${workingPath}/git/blobs`
    : `${workingPath}/file-contents?ref=${encodeURIComponent(commitRef)}`;

  // Forgejo uses `sha` as the identifier for files, while Gitea uses `path`. Each item in the
  // response carries the same field, which is how a result is matched to the file it was requested
  // for; the position of an item can’t be relied on, as an instance may drop some of them
  const idField = isForgejo ? 'sha' : 'path';
  const textFiles = fetchingFiles.filter(({ type }) => type !== 'asset');

  if (!textFiles.length) {
    return {};
  }

  dataLoadedProgress.current = 0;

  // The progress bar is cleared even when a request fails, so it doesn’t stay on screen
  try {
    // Ask the instance for the limits it applies to a response, so a request can be kept within
    // them
    const {
      default_paging_num: pagingNum = 30,
      max_response_items: maxResponseItems = Infinity,
      default_max_blob_size: maxBlobSize,
      default_max_response_size: maxResponseSize = Infinity,
    } = await getApiSettings();

    // A blob this large comes back with no content at all, so it has to be read separately
    const blobSizeLimit = Number(maxBlobSize) || DEFAULT_MAX_BLOB_SIZE;
    const oversizedFiles = textFiles.filter(({ size = 0 }) => size >= blobSizeLimit);

    const batches = createBatches(
      textFiles.filter(({ size = 0 }) => size < blobSizeLimit),
      { maxItems: Math.min(pagingNum, maxResponseItems), maxResponseSize },
    );

    /** @type {Record<string, PartialContentsListItem>} */
    const results = {};
    let fetchedCount = 0;

    /**
     * Update the progress bar to reflect the files fetched so far.
     * @param {number} count Number of files just fetched.
     */
    const advanceProgress = (count) => {
      fetchedCount += count;
      dataLoadedProgress.current = Math.ceil((fetchedCount / textFiles.length) * 100);
    };

    /** @type {Record<string, string>} */
    const oversizedTexts = {};
    /** @type {BaseFileListItem[]} */
    const unmatchedFiles = [];

    /**
     * Fetch a batch of files with the bulk API endpoint. A file it returns without the content, or
     * doesn’t return in the version in the file list, is left to {@link fetchUnmatchedFile}.
     * @param {BaseFileListItem[]} batch Files.
     */
    const fetchBatch = async (batch) => {
      const result = /** @type {PartialContentsListItem[]} */ (
        await (isForgejo
          ? fetchAPI(`${requestPath}?shas=${batch.map(({ sha }) => sha).join(',')}`)
          : fetchAPI(requestPath, {
              method: 'POST',
              body: { files: batch.map(({ path }) => path) },
            }))
      );

      const itemMap = new Map(result.filter((item) => !!item).map((item) => [item[idField], item]));

      batch.forEach((file) => {
        const item = itemMap.get(file[idField]);

        if (item?.sha === file.sha && (item.content || !file.size)) {
          results[file.path] = item;
        } else {
          unmatchedFiles.push(file);
        }
      });

      advanceProgress(batch.filter(({ path }) => path in results).length);
    };

    /**
     * Fetch a file the bulk endpoints won’t return from the raw endpoint, which has no size cap.
     * It’s read at the same commit as the file list, on Forgejo too, as the endpoint goes by path.
     * There’s no other way to read such a file, so if it turns out to be another version, it’s left
     * without text rather than shown with the wrong one.
     * @param {BaseFileListItem} file File.
     */
    const fetchOversizedFile = async ({ path, sha }) => {
      const blob = await requestRawBlob({ owner, repo, path, ref: commitRef });

      if ((await getGitHashLike(blob, sha)) === sha) {
        oversizedTexts[path] = await blob.text();
      }

      advanceProgress(1);
    };

    /**
     * Fetch a file by its blob SHA, if the bulk endpoint hasn’t returned it as expected. An item
     * without the content is left out, so the file is requested again on the next load rather than
     * taken for an empty one.
     * @param {BaseFileListItem} file File.
     */
    const fetchUnmatchedFile = async ({ path, sha, size }) => {
      const item = /** @type {PartialContentsListItem} */ (
        await fetchAPI(`${workingPath}/git/blobs/${sha}`)
      );

      if (item?.content || !size) {
        results[path] = item;
      }

      advanceProgress(1);
    };

    // Use the new bulk API endpoint to fetch multiple files at once. The batches, and the files
    // read from the raw endpoint, are independent, so several of them are requested in parallel
    // rather than one after another; a large repository needs dozens of them, and each is a full
    // round trip to the instance
    await runConcurrently(
      [
        ...batches.map((batch) => () => fetchBatch(batch)),
        ...oversizedFiles.map((file) => () => fetchOversizedFile(file)),
      ],
      (task) => task(),
    );

    // Usually none
    await runConcurrently(unmatchedFiles, fetchUnmatchedFile);

    const fileMap = await parseFileContents(fetchingFiles, results);

    // The bulk endpoints weren’t asked for an oversized file, so its metadata is filled in with the
    // text
    Object.entries(oversizedTexts).forEach(([path, text]) => {
      Object.assign(fileMap[path], { text, meta: {} });
    });

    return fileMap;
  } finally {
    dataLoadedProgress.current = undefined;
  }
};

/**
 * Check that the instance is supported and that the user can read the repository. Neither check is
 * needed until the file contents are requested, so they run alongside the branch and commit
 * requests rather than ahead of them, and alongside each other. An unsupported instance is
 * reported first, though, as it may also be why the repository can’t be read.
 */
const checkAccess = async () => {
  // A token from Sveltia CMS Additions belongs to a bot account that only reads for a viewer; the
  // service decides who can use the repository
  if (isAdditionsEnabled()) {
    await checkInstanceVersion();

    return;
  }

  // The rejection is handled below, once the version has been checked
  const repositoryAccessPromise = awaitLater(checkRepositoryAccess());

  await checkInstanceVersion();
  await repositoryAccessPromise;
};

/**
 * Check the instance version, then set up Open Authoring for the signed-in user. The set-up asks
 * the instance for what only a supported version offers, so the version is checked first here
 * rather than alongside the repository, as {@link checkAccess} does.
 */
const checkVersionAndInitOpenAuthoring = async () => {
  await checkInstanceVersion();
  await initOpenAuthoring();
};

/**
 * Get the arguments {@link fetchRepositoryFiles} and {@link fetchRepositoryFileText} share.
 * @returns {RepositoryArgs} Arguments.
 */
const getRepositoryArgs = () => ({
  repository,
  fetchDefaultBranchName,
  fetchLastCommit,
  checkAccess,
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
    initOpenAuthoring: checkVersionAndInitOpenAuthoring,
    getBaseURLs,
    checkBranchAccess,
    lastCommit,
    fetchFileList,
    fetchFileContents,
  });
};

/**
 * Fetch an asset as a Blob via the API.
 * @param {Asset} asset Asset to retrieve the file content.
 * @returns {Promise<Blob>} Blob data.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetRawFileOrLFS
 */
export const fetchBlob = async (asset) => {
  const { path } = asset;
  // An asset attached to an unpublished entry only exists on the workflow branch, so that’s where
  // it has to be read from — in the contributor’s fork with Open Authoring, or when a maintainer
  // reviews a contributor’s pull request
  const source = resolveSourceRepository(repository, asset.workflow?.branch);
  const repoPath = getRepositoryPath(source);
  const ref = source.branch;
  const refAndPath = `${encodePathSegments(String(ref))}/${encodePathSegments(path)}`;

  return /** @type {Promise<Blob>} */ (
    fetchAPI(`${repoPath}/media/${refAndPath}`, {
      responseType: 'blob',
    })
  );
};

/**
 * Read the text of the given files at a commit, by blob SHA, as Gitea takes a tag or branch named
 * like the commit SHA over the commit when a file is read by path. See {@link fetchTreeEntries}.
 * @param {RepositoryPath} repoPath Repository holding the commit.
 * @param {string} sha Commit SHA.
 * @param {string[]} paths File paths, relative to the repository root.
 * @returns {Promise<(string | undefined)[]>} File contents, in the same order as `paths`. A file
 * that doesn’t exist gives `undefined`.
 */
const fetchTextsAtCommit = async (repoPath, sha, paths) => {
  const [entries] = await fetchTreeEntries({ repoPath, commitSHAs: [sha], paths });

  return mapConcurrently(paths, async (path) => {
    const entry = entries.get(path);

    return entry?.type === 'blob' ? fetchBlobText(entry.sha, repoPath) : undefined;
  });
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
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetBranch
 */
export const fetchFileText = async (path, { working = false } = {}) =>
  fetchRepositoryFileText({
    ...getRepositoryArgs(),
    working,
    /**
     * Read the file on the given branch. It’s read at the commit the branches endpoint gives, as
     * Forgejo takes a tag with the same name over the branch when a file is read by path.
     * @param {string} branch Branch name.
     * @returns {Promise<string | undefined>} File content, or `undefined` if the file or the branch
     * doesn’t exist.
     */
    fetchText: async (branch) => {
      // Always the configured repository, even with a change set in a fork
      const commit = await fetchBranchCommit(branch);

      return commit ? (await fetchTextsAtCommit(repository, commit.id, [path]))[0] : undefined;
    },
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
export const fetchFilesAtCommit = async (sha, paths, workflowRef) =>
  fetchTextsAtCommit(resolveSourceRepository(repository, workflowRef?.branch), sha, paths);

/**
 * List the paths of all the files in the repository.
 * @param {string} [commit] Commit to list the files at. Default: the branch.
 * @returns {Promise<string[]>} Paths from the repository root, of the files in the `root_dir` if
 * one is configured.
 */
export const fetchFilePaths = async (commit) =>
  (await fetchFileList(commit)).map(({ path }) => path);
