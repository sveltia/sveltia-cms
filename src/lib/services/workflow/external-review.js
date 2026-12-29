/*
 * The `external_review` publish mode option: pull requests are reviewed and merged on the Git
 * service, so nothing it covers is merged from the CMS.
 */

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { getCollection } from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import { getAssetPathOfFile } from '$lib/services/workflow/asset-branch';
import { getCollectionPublishModeOptions } from '$lib/services/workflow/stages';

/**
 * @import { AssetFolderInfo, FileChange, UnpublishedEntry } from '$lib/types/private';
 * @import { Collection } from '$lib/types/public';
 */

/**
 * Check whether the pull requests of the given collection are reviewed externally.
 * @param {Collection | undefined} collection Collection. `undefined` stands for the site-level
 * options.
 * @returns {boolean} Result.
 */
export const isExternalReviewCollection = (collection) =>
  getCollectionPublishModeOptions(collection).externalReview;

/**
 * Get the media folders holding the given asset. They’re matched by path, so an asset that is no
 * longer on the asset list is covered. Folders at the same path are all included, but a folder
 * isn’t when another one within it holds the asset.
 * @param {string} path Path of an asset or its metadata file.
 * @returns {AssetFolderInfo[]} Folders. Empty for an entry file, or a file outside the media
 * folders.
 */
const getInnermostAssetFolders = (path) => {
  if (getEntryFoldersByPath(path).length) {
    return [];
  }

  const folders = getAssetFoldersByPath(getAssetPathOfFile(path));
  // A folder found by path always has an internal path
  const folderPaths = folders.map(({ internalPath }) => /** @type {string} */ (internalPath));

  return folders.filter(
    ({ internalPath: parent }) =>
      !folderPaths.some((child) => child !== parent && (!parent || child.startsWith(`${parent}/`))),
  );
};

/**
 * Get the names of the collections whose media folders hold the given asset. Collections sharing a
 * folder are all included.
 * @param {string} path Path of an asset or its metadata file.
 * @returns {(string | undefined)[]} Collection names, where `undefined` stands for the global media
 * folder. Empty for an entry file, or a file outside the media folders.
 */
export const getAssetCollectionNames = (path) =>
  getInnermostAssetFolders(path).map(({ collectionName }) => collectionName);

/**
 * Get the names of the other collections whose media folders hold an asset changed along with the
 * given entry. There’s none for an asset stored alongside the entry: it’s the entry’s own, even if
 * another collection shares the folder with a different filter. The global media folder and the
 * asset collections have no publish mode, so they’re left out.
 * @param {string | undefined} ownName Name of the entry’s collection.
 * @param {string} path Path of an asset or its metadata file.
 * @returns {string[]} Collection names.
 */
const getOtherAssetCollectionNames = (ownName, path) => {
  const folders = getInnermostAssetFolders(path);

  if (folders.some((f) => f.entryRelative && f.collectionName === ownName)) {
    return [];
  }

  return /** @type {string[]} */ (
    folders
      .map(({ collectionName }) => collectionName)
      .filter((name) => name !== undefined && !!getCollection(name))
  );
};

/**
 * Get the names of the collections holding the files changed along with an entry, besides its own
 * files, e.g. those of the entries referencing it, which a rename or deletion rewrites. A rename
 * rewrites collection files as well. Collections sharing a folder can’t be told apart by path, so
 * they’re all included. So are the collections whose media folders hold the assets changed; see
 * {@link getOtherAssetCollectionNames}.
 * @param {object} args Arguments.
 * @param {{ path: string, previousPath?: string }[]} args.files Files of a pull request, or
 * changes.
 * @param {string | undefined} args.ownName Name of the entry’s collection.
 * @param {string[]} args.ownPaths Paths of the entry’s own files, including any previous ones.
 * @returns {string[]} Collection names, which may repeat.
 */
const getRewrittenCollectionNames = ({ files, ownName, ownPaths }) =>
  getChangedPaths(files)
    .filter((path) => !ownPaths.includes(path))
    .flatMap((path) => [
      // A companion file belongs to the collection of its entry
      ...getEntryFoldersByPath(path).map(({ collectionName }) =>
        getBaseCollectionName(collectionName),
      ),
      ...getOtherAssetCollectionNames(ownName, path),
    ]);

/**
 * Get the names of the externally reviewed collections that a commit made along with an entry
 * changes files in, besides the entry’s own files. Such a commit can’t go straight to the
 * configured branch, as it would skip their review. See {@link getRewrittenCollectionNames}.
 * @param {object} args Arguments.
 * @param {FileChange[]} args.changes Changes to be committed.
 * @param {string} args.ownName Name of the entry’s collection.
 * @param {string[]} args.ownPaths Paths of the entry’s own files, including any previous ones.
 * @returns {string[]} Collection names.
 */
export const getExternallyReviewedChanges = ({ changes, ownName, ownPaths }) =>
  [...new Set(getRewrittenCollectionNames({ files: changes, ownName, ownPaths }))].filter((name) =>
    isExternalReviewCollection(getCollection(name)),
  );

/**
 * Check whether the given unpublished entry is reviewed externally: its own collection is, or that
 * of any other entry its pull request changes, which merging would publish too: the entries riding
 * along, and those a rename or deletion rewrites. An asset saved with the entry counts too, when
 * it’s in the media folder of such a collection.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {boolean} Result.
 * @see https://github.com/decaporg/decap-cms/issues/1929
 */
export const isReviewedExternally = (entry) => {
  const { collectionName, companions = [] } = entry.workflow;

  return [
    collectionName,
    ...companions.map((companion) => companion.collectionName),
    ...getRewrittenCollectionNames({
      files: entry.workflow.pullRequest.files,
      ownName: collectionName,
      ownPaths: getEntryPaths(entry, { includePrevious: true }),
    }),
  ].some((name) => isExternalReviewCollection(getCollection(name)));
};

/**
 * Get the URL of the pull request of an unpublished entry to offer in the editor options menu: when
 * the entry is reviewed externally, or with developer mode.
 * @param {UnpublishedEntry | undefined} entry Unpublished entry.
 * @param {boolean} devModeEnabled Whether developer mode is enabled.
 * @returns {string | undefined} URL, or `undefined` if there’s nothing to offer.
 */
export const getPullRequestMenuURL = (entry, devModeEnabled) => {
  if (!entry || entry.workflow.pullRequest.closed) {
    return undefined;
  }

  return devModeEnabled || isReviewedExternally(entry)
    ? entry.workflow.pullRequest.url || undefined
    : undefined;
};
