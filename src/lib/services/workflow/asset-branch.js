/*
 * Kept apart from `asset-requests.js` and `asset-review.js` on purpose: the asset list in the main
 * bundle reads this, so it has next to no dependencies, while the pull request handling is loaded
 * on demand with the `workflow` chunk. Merging the modules would pull that into the main bundle.
 */

import {
  getAssetMetadataPath,
  getAssetPathFromMetadataPath,
  isAssetMetadataPath,
} from '$lib/services/assets/metadata';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { WorkflowFile, WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Open pull requests holding changes made from the Asset Library and waiting for review: files
 * uploaded, files deleted, and metadata edited. The uploaded assets are in the regular asset list,
 * marked with their `workflow.branch`.
 * @type {{ current: WorkflowPullRequest[] }}
 */
export const assetRequests = createRawState([]);

/**
 * Character that starts a segment of a branch name reserved for the CMS, e.g. `cms/=assets/…`,
 * which tells it from a collection name. Besides Git, the deployment services have to accept it:
 * Cloudflare Workers Builds only allows letters, digits and `-_/.+=` in the name of a preview. Of
 * these, `+` is a special character in the branch filters of GitHub Actions, and the others are
 * common in collection names.
 * @see https://github.com/sveltia/sveltia-cms/issues/1270
 */
export const RESERVED_MARK = '=';

/**
 * Character used in place of {@link RESERVED_MARK} up to Sveltia CMS 5.17.0. No branch is created
 * with it anymore, but an open pull request keeps its branch, so it’s still recognized.
 */
export const LEGACY_RESERVED_MARK = '@';

/**
 * Every character a reserved segment can start with, the current one first.
 */
export const RESERVED_MARKS = [RESERVED_MARK, LEGACY_RESERVED_MARK];

/**
 * Pseudo collection name in the branch name of a pull request that holds only assets uploaded from
 * the Asset Library, e.g. `cms/=assets/3f2a9c1b`. A collection can’t be named like this in a branch
 * of its own, as the {@link RESERVED_MARK} is reserved for the CMS’s own branches.
 */
export const ASSET_BRANCH_COLLECTION = `${RESERVED_MARK}assets`;

/**
 * Source of the pattern matching the end of the branch name of an asset-only pull request, from the
 * pseudo collection name on, with any of the {@link RESERVED_MARKS}.
 */
export const ASSET_BRANCH_PATTERN = `[${RESERVED_MARKS.join('')}]assets/[^/]+$`;

/**
 * Pattern matching the branch of an asset-only pull request, whatever precedes the pseudo
 * collection name: the prefix, the fork of an Open Authoring contributor or the `root_dir` option.
 */
const ASSET_BRANCH_REGEX = new RegExp(`(?:^|/)${ASSET_BRANCH_PATTERN}`);

/**
 * Check whether the given workflow branch is one of an asset-only pull request, which the Asset
 * Library opens for the files it uploads. It has no dependencies, so the asset list can use it.
 * @param {string | undefined} branch Branch name.
 * @returns {boolean} Result.
 */
export const isAssetRequestBranch = (branch) => !!branch && ASSET_BRANCH_REGEX.test(branch);

/**
 * Check whether the given asset is waiting for review, which is to say it was uploaded from the
 * Asset Library and lives on the branch of an asset-only pull request. Nothing but publishing or
 * discarding it can be done until then.
 * @param {{ workflow?: { branch: string } } | undefined} asset Asset.
 * @returns {boolean} Result.
 */
export const isAwaitingReview = (asset) => isAssetRequestBranch(asset?.workflow?.branch);

/**
 * What an asset pull request does to a file.
 * @typedef {'upload' | 'delete' | 'metadata'} AssetChangeKind
 */

/**
 * Get the pull request of the changes to the given asset that are waiting for review, and what they
 * are: the asset is uploaded in it, or a published asset is deleted or has its metadata edited in
 * it. Nothing but publishing or discarding them can be done until then.
 * @param {{ path: string, workflow?: { branch: string } }} asset Asset.
 * @returns {{ request: WorkflowPullRequest, kind: AssetChangeKind } | undefined} Pull request and
 * the kind of change, or `undefined` if nothing is waiting.
 */
export const getAssetReview = (asset) => {
  const { branch } = asset.workflow ?? {};

  if (branch) {
    const request = assetRequests.current.find((item) => item.branch === branch);

    return request ? { request, kind: 'upload' } : undefined;
  }

  const metadataPath = getAssetMetadataPath(asset.path);

  const deleting = assetRequests.current.find(({ files }) =>
    files.some(({ path, deleted }) => path === asset.path && deleted),
  );

  if (deleting) {
    return { request: deleting, kind: 'delete' };
  }

  const editing = assetRequests.current.find(({ files }) =>
    files.some(({ path }) => path === metadataPath),
  );

  return editing ? { request: editing, kind: 'metadata' } : undefined;
};

/**
 * Get the path of the asset a file of an asset pull request belongs to: the asset itself, or the
 * one a metadata file describes.
 * @param {string} path File path.
 * @returns {string} Asset path.
 */
export const getAssetPathOfFile = (path) =>
  isAssetMetadataPath(path) ? getAssetPathFromMetadataPath(path) : path;

/**
 * Get the paths of the assets the given files delete. The metadata of a deleted asset goes with it,
 * so it isn’t counted.
 * @param {WorkflowFile[]} files Files of a pull request.
 * @returns {Set<string>} Asset paths.
 */
export const getDeletedAssetPaths = (files) =>
  new Set(
    files
      .filter(({ path, deleted }) => deleted && !isAssetMetadataPath(path))
      .map(({ path }) => path),
  );

/**
 * Check whether the given asset has changes waiting for review, of whatever kind.
 * @param {{ path: string, workflow?: { branch: string } }} asset Asset.
 * @returns {boolean} Result.
 */
export const hasPendingChange = (asset) => !!getAssetReview(asset);

/**
 * Check whether the given published asset is waiting to be deleted or have its metadata edited,
 * which has to be published or discarded before the file is overwritten.
 * @param {{ path: string, workflow?: { branch: string } }} asset Asset.
 * @returns {boolean} Result.
 */
export const hasPendingEdit = (asset) => {
  const kind = getAssetReview(asset)?.kind;

  return kind === 'delete' || kind === 'metadata';
};

/**
 * List what the given asset pull request changes, for the reviewer: the assets uploaded or deleted,
 * and the metadata edited for an asset the pull request doesn’t change itself. The metadata file of
 * an asset uploaded or deleted in it goes with the asset, so it isn’t listed.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {{ path: string, kind: AssetChangeKind }[]} Changes.
 */
export const getRequestChanges = ({ files }) => {
  const assetPaths = new Set(
    files.filter(({ path }) => !isAssetMetadataPath(path)).map(({ path }) => path),
  );

  return files.flatMap((file) => {
    const { path, deleted } = file;

    if (!isAssetMetadataPath(path)) {
      return [{ path, kind: /** @type {AssetChangeKind} */ (deleted ? 'delete' : 'upload') }];
    }

    const assetPath = getAssetPathOfFile(path);

    return assetPaths.has(assetPath)
      ? []
      : [{ path: assetPath, kind: /** @type {AssetChangeKind} */ ('metadata') }];
  });
};

/**
 * List the metadata files the given asset pull request writes, with their text, so the reviewer can
 * read what is being published: the credit, the alternative text and the rest are shown on the
 * site, and the asset details only show the metadata of the configured branch.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {{ path: string, text: string | undefined }[]} Asset paths and the new metadata text.
 */
export const getRequestMetadata = ({ files }) =>
  files
    .filter(({ path, deleted }) => !deleted && isAssetMetadataPath(path))
    .map(({ path, text }) => ({ path: getAssetPathFromMetadataPath(path), text }));
