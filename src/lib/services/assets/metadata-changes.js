import equal from 'fast-deep-equal';

import {
  assetMetadataFiles,
  getAssetMetadataFileMap,
  getAssetMetadataPath,
  getAssetPathFromMetadataPath,
  getBranchAssetMetadataFile,
  isAssetMetadataPath,
  isInAssetMetadataDir,
} from '$lib/services/assets/metadata';
import { getBaseName } from '$lib/services/utils/file';

/**
 * @import {
 * BaseAssetMetadataListItem,
 * CommitResults,
 * FileChange,
 * WorkflowChangedFile,
 * WorkflowFile,
 * } from '$lib/types/private';
 */

/**
 * Check whether the given texts of a metadata file hold the same metadata, so a file written by
 * hand, e.g. without line breaks, isn’t taken for changed because of its formatting alone.
 * @param {string | undefined} a Text.
 * @param {string | undefined} b Text.
 * @returns {boolean} Result.
 */
export const isSameMetadataText = (a, b) => {
  if (a === b) {
    return true;
  }

  try {
    return a !== undefined && b !== undefined && equal(JSON.parse(a), JSON.parse(b));
  } catch {
    return false;
  }
};

/**
 * Create the change that deletes the given metadata file.
 * @param {{ path: string, sha: string }} file File.
 * @returns {FileChange} Change.
 */
export const createMetadataDeleteChange = ({ path, sha }) => ({
  action: 'delete',
  path,
  previousSha: sha,
});

/**
 * Create the changes that write the given text to the metadata file at the given path: one that
 * creates, updates or deletes the file, or none if it would stay as it is.
 * @param {{ path: string, sha: string, text?: string } | undefined} file Current file at the path,
 * if any.
 * @param {string} path File path.
 * @param {string | undefined} text New text, or `undefined` to delete the file.
 * @returns {FileChange[]} Changes, empty if there are none.
 */
export const createMetadataWriteChanges = (file, path, text) => {
  if (text === undefined) {
    return file ? [createMetadataDeleteChange(file)] : [];
  }

  if (!file) {
    return [{ action: 'create', path, data: text }];
  }

  return isSameMetadataText(file.text, text)
    ? []
    : [{ action: 'update', path: file.path, previousSha: file.sha, data: text }];
};

/**
 * Create the changes that move the metadata file of an asset being moved to the metadata path of
 * its new location, writing the given text. A file left at the new path, e.g. by an asset deleted
 * outside the CMS, is written over rather than moved onto, which a Git service refuses.
 * @param {object} args Arguments.
 * @param {{ path: string, sha: string } | undefined} args.file Metadata file of the asset, if any.
 * @param {{ path: string, sha: string, text?: string } | undefined} args.leftover Metadata file
 * left at the new path, if any.
 * @param {string} args.path Metadata path of the new location.
 * @param {string | undefined} args.text Text to write, or `undefined` to leave no file.
 * @returns {FileChange[]} Changes.
 */
export const createMetadataMoveChanges = ({ file, leftover, path, text }) => {
  if (!file || leftover) {
    return [
      ...createMetadataWriteChanges(leftover, path, text),
      ...(file ? [createMetadataDeleteChange(file)] : []),
    ];
  }

  return text === undefined
    ? [createMetadataDeleteChange(file)]
    : [{ action: 'move', previousPath: file.path, path, previousSha: file.sha, data: text }];
};

/**
 * Get the changes that keep the asset metadata files in step with the given changes to the assets:
 * the metadata file of an asset moves along with it, and is deleted along with it. A replaced asset
 * keeps its metadata, as a replacement is often the same photo cropped or optimized. The metadata
 * files are handled whether or not writing metadata is enabled, so turning it off never leaves a
 * file describing an asset that’s no longer there. A metadata file the changes already touch is
 * left to them.
 * @param {FileChange[]} changes Changes to the assets, and to any other files.
 * @param {object} [options] Options.
 * @param {WorkflowFile[]} [options.branchFiles] Files of the pull request the changes are committed
 * to, which take the place of the files on the configured branch: a metadata file the pull request
 * has added, moved or deleted is found where it is on the branch.
 * @param {boolean} [options.clearOrphans] Whether to delete the metadata file left at the path of
 * an asset being created or moved, e.g. by an asset deleted outside the CMS, so a new asset doesn’t
 * take over the credit of an old one. An asset moved with metadata of its own writes over it
 * anyway. Not for an asset a pull request puts back as published, which keeps its metadata.
 * @returns {FileChange[]} Changes to the asset metadata files.
 */
export const getAssetMetadataChanges = (changes, { branchFiles, clearOrphans = false } = {}) => {
  const branchFileMap = new Map((branchFiles ?? []).map((file) => [file.path, file]));

  const touchedPaths = new Set(
    changes.flatMap(({ path, previousPath }) => (previousPath ? [path, previousPath] : [path])),
  );

  // Paths of the assets moved away or deleted, whose metadata files go along with them
  const vacatedPaths = new Set(
    changes.flatMap(({ action, path, previousPath }) =>
      action === 'delete' ? [path] : previousPath ? [previousPath] : [],
    ),
  );

  /**
   * Find the metadata file of the asset at the given path.
   * @param {string} assetPath Asset path.
   * @returns {{ path: string, sha: string, text?: string } | undefined} File, or `undefined` if
   * the asset has none, or the changes already touch it.
   */
  const findFile = (assetPath) => {
    const file = getBranchAssetMetadataFile(assetPath, branchFileMap);

    return file && !touchedPaths.has(file.path) ? file : undefined;
  };

  return changes.flatMap(({ action, path, previousPath }) => {
    if (isInAssetMetadataDir(path)) {
      return [];
    }

    if (action === 'delete') {
      const file = findFile(path);

      return file ? [createMetadataDeleteChange(file)] : [];
    }

    // A metadata file left where an asset is moved or created, whose asset isn’t moved away or
    // deleted along with it
    const leftover = vacatedPaths.has(path) ? undefined : findFile(path);

    if (action === 'move') {
      const file = findFile(/** @type {string} */ (previousPath));

      // A file whose text isn’t known can’t be written at the new path; it stays behind
      if (!file || file.text === undefined) {
        return leftover && clearOrphans ? [createMetadataDeleteChange(leftover)] : [];
      }

      return createMetadataMoveChanges({
        file,
        leftover,
        path: getAssetMetadataPath(path),
        text: file.text,
      });
    }

    if (action === 'create' && clearOrphans) {
      return leftover ? [createMetadataDeleteChange(leftover)] : [];
    }

    return [];
  });
};

/**
 * Create an asset metadata file list item.
 * @param {string} path File path.
 * @param {string} sha Git object ID of the file.
 * @param {string} text File text.
 * @returns {BaseAssetMetadataListItem} File.
 */
const createFileListItem = (path, sha, text) => ({
  path,
  name: getBaseName(path),
  sha,
  size: new Blob([text]).size,
  text,
  type: 'assetMetadata',
});

/**
 * Update the asset metadata files with the given changes, which have been committed to the
 * configured branch.
 * @param {FileChange[]} changes Committed changes, of which those to the asset metadata files are
 * applied.
 * @param {CommitResults['files']} files Committed files, with their new Git object IDs.
 */
export const applyAssetMetadataChanges = (changes, files) => {
  const metadataChanges = changes.filter(({ path }) => isInAssetMetadataDir(path));

  if (!metadataChanges.length) {
    return;
  }

  const fileMap = new Map(getAssetMetadataFileMap());

  metadataChanges.forEach(({ action, path, previousPath, data }) => {
    if (previousPath) {
      fileMap.delete(previousPath);
    }

    if (action === 'delete') {
      fileMap.delete(path);
    } else if (typeof data === 'string' && isAssetMetadataPath(path)) {
      fileMap.set(path, createFileListItem(path, files[path]?.sha ?? '', data));
    }
  });

  assetMetadataFiles.current = [...fileMap.values()];
};

/**
 * Update the asset metadata files with the changes a pull request has brought to the configured
 * branch by being merged.
 * @param {WorkflowChangedFile[]} changedFiles Files the pull request has changed.
 * @param {WorkflowFile[]} branchFiles Files of the pull request, with their content. A metadata
 * file whose text isn’t known gets the text of the file with the same Git object ID, which it was
 * moved from.
 */
export const applyMergedAssetMetadata = (changedFiles, branchFiles) => {
  const metadataFiles = changedFiles.filter(
    ({ path, previousPath }) =>
      isInAssetMetadataDir(path) || (!!previousPath && isInAssetMetadataDir(previousPath)),
  );

  if (!metadataFiles.length) {
    return;
  }

  const fileMap = new Map(getAssetMetadataFileMap());
  const branchFileMap = new Map(branchFiles.map((file) => [file.path, file]));

  metadataFiles.forEach(({ path, status, previousPath }) => {
    if (previousPath) {
      fileMap.delete(previousPath);
    }

    fileMap.delete(path);

    if (status === 'removed' || !isAssetMetadataPath(path)) {
      return;
    }

    // A file the pull request doesn’t list is read again on the next load, and so is one without
    // its text
    const file = branchFileMap.has(path)
      ? getBranchAssetMetadataFile(getAssetPathFromMetadataPath(path), branchFileMap)
      : undefined;

    if (file?.text !== undefined) {
      fileMap.set(path, createFileListItem(path, file.sha, file.text));
    }
  });

  assetMetadataFiles.current = [...fileMap.values()];
};
