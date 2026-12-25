import { compare } from '@sveltia/utils/string';

import {
  DEFAULT_INDEX_FILE_NAMES,
  getEntryDirPath,
  getNestedConfig,
  getSharedEntryFileName,
} from '$lib/services/contents/collection/nested';
import { getNestedPathTemplate } from '$lib/services/contents/collection/nested/template';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getOrCreate } from '$lib/services/utils/cache';
import { getBaseName } from '$lib/services/utils/file';

/**
 * @import { Entry, InternalCollection, InternalLocaleCode } from '$lib/types/private';
 */

/**
 * A folder within a collection with nested entries, shown as an item in the collection tree.
 * @typedef {object} NestedTreeNode
 * @property {string} path Directory path relative to the collection folder, without leading and
 * trailing slashes.
 * @property {string} label Human-readable label.
 * @property {NestedTreeNode[]} children Child folders, sorted by label.
 * @property {boolean} [disabled] Whether the folder can’t be picked, as the entry would end up too
 * deep, while a folder below it can.
 */

/**
 * Count the segments of a path.
 * @param {string} path Path relative to the collection folder, e.g. `about/team`.
 * @returns {number} Number of segments, `0` for the collection folder itself.
 */
const countSegments = (path) => (path ? path.split('/').length : 0);

/**
 * Rate how well an entry represents the folder it’s stored in, so a folder that holds more than one
 * entry is labelled with its index file rather than with whichever entry happens to come first.
 * @param {string} fileName Entry’s file name, without an extension.
 * @param {string | undefined} indexFileName Configured index file name, if any.
 * @returns {number} `2` for a folder’s own entry, `1` for a usable fallback, `0` for an entry that
 * must not label the folder.
 * @see https://github.com/decaporg/decap-cms/issues/7651
 */
const getIndexEntryRank = (fileName, indexFileName) => {
  if (indexFileName) {
    return fileName === indexFileName ? 2 : 0;
  }

  return DEFAULT_INDEX_FILE_NAMES.includes(fileName) ? 2 : 1;
};

/**
 * Collect every folder that holds an entry, along with all of their ancestors, and remember the
 * entry that gives each folder its label.
 * @param {object} args Arguments.
 * @param {Entry[]} args.entries Entries in the collection.
 * @param {string | undefined} args.indexFileName Shared index file name, if configured.
 * @param {boolean} args.subfolders Whether the collection uses the `subfolders` mode.
 * @returns {Map<string, Entry | undefined>} Key is a folder path, value is the folder’s index
 * entry, which is only looked up in the `subfolders` mode.
 */
const collectFolders = ({ entries, indexFileName, subfolders }) => {
  /** @type {Map<string, Entry | undefined>} */
  const folders = new Map();
  /** @type {Map<string, number>} */
  const ranks = new Map();

  entries.forEach((entry) => {
    const dirPath = getEntryDirPath(entry.subPath);

    if (!dirPath) {
      return;
    }

    if (subfolders) {
      const fileName = entry.subPath.slice(dirPath.length + 1);
      const rank = getIndexEntryRank(fileName, indexFileName);

      if (rank > (ranks.get(dirPath) ?? 0)) {
        ranks.set(dirPath, rank);
        folders.set(dirPath, entry);
      } else if (!folders.has(dirPath)) {
        folders.set(dirPath, undefined);
      }
    } else if (!folders.has(dirPath)) {
      folders.set(dirPath, undefined);
    }

    // Register the ancestors, which don’t necessarily hold an entry of their own
    let ancestorPath = getEntryDirPath(dirPath);

    while (ancestorPath && !folders.has(ancestorPath)) {
      folders.set(ancestorPath, undefined);
      ancestorPath = getEntryDirPath(ancestorPath);
    }
  });

  return folders;
};

/**
 * Get the label for a folder in the collection tree.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {string} args.path Folder path.
 * @param {Entry | undefined} args.indexEntry Entry that represents the folder, if any.
 * @param {string | undefined} args.summaryTemplate Summary template from the `nested.summary`
 * option.
 * @param {InternalLocaleCode} [args.locale] Locale to label the folder in. Defaults to the default
 * locale.
 * @returns {string} Label.
 */
const getNodeLabel = ({ collection, path, indexEntry, summaryTemplate, locale }) => {
  const folderName = getBaseName(path);

  if (!indexEntry) {
    return folderName;
  }

  return (
    getEntrySummary(collection, indexEntry, {
      locale,
      useTemplate: true,
      template: summaryTemplate,
      // A folder’s own `summary` in `nested.folders` is for the entry list, not for the tree
      useFolderTemplate: false,
    }) || folderName
  );
};

/**
 * Check whether an entry filed in the given folder stays within the collection’s depth.
 * @param {object} args Arguments.
 * @param {string} args.path Folder path relative to the collection folder.
 * @param {number} args.maxDepth Number of path segments the entry’s folder can be in at most.
 * @param {(path: string) => string} [args.getDestination] See {@link buildTree}.
 * @returns {boolean} Result.
 */
const isWithinDepth = ({ path, maxDepth, getDestination = (folderPath) => folderPath }) =>
  maxDepth === Infinity || countSegments(getDestination(path)) <= maxDepth;

/**
 * Build a folder tree for a collection with nested entries.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry[]} args.entries Entries in the collection.
 * @param {boolean} args.pruneLeaves Whether to leave out a folder that has no subfolder of its own.
 * @param {string} [args.excludePath] Folder to leave out along with everything below it.
 * @param {number} [args.maxDepth] Number of path segments a folder can have at most. A deeper one
 * is left out along with everything below it.
 * @param {(path: string) => string} [args.getDestination] Get the folder an entry ends up in when
 * the given folder is picked, which is what `maxDepth` applies to. Default: the given folder.
 * @param {InternalLocaleCode} [args.locale] Locale to label the folders in.
 * @returns {NestedTreeNode[]} Top-level folders, sorted by label. An empty array if the collection
 * has no nested entries or has no folder to show.
 */
const buildTree = ({
  collection,
  entries,
  pruneLeaves,
  excludePath,
  maxDepth = Infinity,
  getDestination,
  locale,
}) => {
  const config = getNestedConfig(collection);

  if (!config) {
    return [];
  }

  const { summary: summaryTemplate, subfolders } = config;
  const indexFileName = getSharedEntryFileName(collection);
  const folders = collectFolders({ entries, indexFileName, subfolders });
  /** @type {Map<string, string[]>} */
  const childPaths = new Map();

  [...folders.keys()].forEach((path) => {
    const parentPath = getEntryDirPath(path);

    getOrCreate(childPaths, parentPath, () => []).push(path);
  });

  /**
   * Check whether an entry filed in the given folder stays within the depth.
   * @param {string} path Folder path.
   * @returns {boolean} Result.
   */
  const fits = (path) => isWithinDepth({ path, maxDepth, getDestination });

  /**
   * Recursively build the nodes for the given folder’s children.
   * @param {string} parentPath Parent folder path.
   * @returns {NestedTreeNode[]} Child nodes.
   */
  const buildNodes = (parentPath) =>
    (childPaths.get(parentPath) ?? [])
      .filter(
        (path) =>
          // A leaf folder in the `subfolders` mode is an entry, not a container
          (!pruneLeaves || !subfolders || !!childPaths.get(path)?.length) && path !== excludePath,
      )
      .map((path) => ({
        path,
        label: getNodeLabel({
          collection,
          path,
          indexEntry: folders.get(path),
          summaryTemplate,
          locale,
        }),
        children: buildNodes(path),
        ...(fits(path) ? {} : { disabled: true }),
      }))
      // A folder too deep to be picked stays as long as one below it can be
      .filter(({ disabled, children }) => !disabled || !!children.length)
      .sort((a, b) => compare(a.label, b.label));

  return buildNodes('');
};

/**
 * Build the folder tree shown below a collection with nested entries in the primary sidebar. Only
 * folders are included; the entries themselves are listed in the main area once a folder is
 * selected.
 *
 * In the default `subfolders` mode, a folder that has no subfolder of its own is left out, because
 * such a folder is an entry rather than a container: it holds nothing but its own index file, and
 * it’s already listed in its parent folder’s entry list.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry[]} args.entries Entries in the collection.
 * @returns {NestedTreeNode[]} Top-level folders, sorted by label. An empty array if the collection
 * has no nested entries or has no subfolder.
 */
export const getNestedTree = ({ collection, entries }) =>
  buildTree({ collection, entries, pruneLeaves: true });

/**
 * Get the number of path segments a folder offered by the entry path editor can have at most, so an
 * entry filed in it stays within the collection’s `nested.depth`. Anything deeper isn’t part of the
 * collection, so an entry saved there would vanish from the CMS as soon as it’s saved. An entry
 * takes one segment below its folder as a file, or two in the `subfolders` mode, where it’s a
 * folder of its own holding an index file. A new entry laid out by the collection’s `path` option
 * takes as many segments as the template has. An existing entry takes the pages below it along, so
 * they need room too.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry[]} args.entries Entries in the collection.
 * @param {string} [args.ownFolderPath] Folder of the entry being moved, in the `subfolders` mode.
 * @returns {number} Maximum number of segments, `Infinity` if the depth is unlimited.
 */
export const getMaxParentFolderDepth = ({ collection, entries, ownFolderPath }) => {
  const depth = getNestedConfig(collection)?.depth ?? Infinity;

  if (!getSharedEntryFileName(collection)) {
    return depth - 1;
  }

  if (!ownFolderPath) {
    // The folders of the template, or else the entry’s own folder, then the index file
    return depth - (getNestedPathTemplate(collection)?.folderCount ?? 1) - 1;
  }

  const baseDepth = countSegments(getEntryDirPath(ownFolderPath));

  const height = Math.max(
    2,
    ...entries
      .filter(({ subPath }) => subPath.startsWith(`${ownFolderPath}/`))
      .map(({ subPath }) => countSegments(subPath) - baseDepth),
  );

  return depth - height;
};

/**
 * Build the folder tree offered by the entry path editor, which lists every folder an entry can be
 * filed in. Unlike the sidebar tree, a folder that holds nothing but its own entry is included,
 * because an entry can be filed below any other entry. A folder too deep for the entry to stay
 * within the collection’s depth is left out; see {@link getMaxParentFolderDepth}.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry[]} args.entries Entries in the collection.
 * @param {string} [args.excludePath] Folder of the entry being moved, in the `subfolders` mode.
 * It’s left out along with everything below it, so an entry can’t be filed within itself.
 * @param {InternalLocaleCode} [args.locale] Locale to label the folders in, which is the locale of
 * the pane showing the tree. A folder is labelled with its entry’s summary, so with localized
 * content each pane names the folders in its own language.
 * @param {(path: string) => string} [args.getDestination] Get the folder an entry being moved ends
 * up in when the given folder is picked, which can be deeper than that one. Default: the given
 * folder.
 * @returns {NestedTreeNode[]} Top-level folders, sorted by label.
 */
export const getParentFolderTree = ({ collection, entries, excludePath, locale, getDestination }) =>
  buildTree({
    collection,
    entries,
    pruneLeaves: false,
    excludePath,
    maxDepth: getMaxParentFolderDepth({ collection, entries, ownFolderPath: excludePath }),
    getDestination,
    locale,
  });

/**
 * Add a folder that holds no entry yet to a tree, creating any missing folders above it, so that it
 * can be chosen with the parent folder picker before anything is stored in it. A folder is labelled
 * with its own name here, because a label of its own only comes from the entry it holds.
 * @param {object} args Arguments.
 * @param {NestedTreeNode[]} args.nodes Folders at the top level of the tree.
 * @param {string} args.path Folder path relative to the collection folder.
 * @returns {NestedTreeNode[]} Folders at the top level, with the new one in place and each level
 * sorted by label. The tree is returned unchanged if the folder is already in it, or if the path is
 * empty, which is the collection folder itself.
 */
export const addFolderToTree = ({ nodes, path }) => {
  const segments = path.split('/').filter(Boolean);

  /**
   * Put the next segment in place among the given folders, recursing until the path runs out.
   * @param {NestedTreeNode[]} siblings Folders sharing a parent.
   * @param {string[]} remainingSegments Segments still to be added.
   * @param {string} parentPath Path of the folder holding the siblings.
   * @returns {NestedTreeNode[]} Folders sharing a parent, with the segment in place.
   */
  const addSegment = (siblings, [name, ...remaining], parentPath) => {
    const nodePath = parentPath ? `${parentPath}/${name}` : name;
    const existingNode = siblings.find((node) => node.path === nodePath);

    if (existingNode) {
      // The folder is already there, so only the folders below it can still be missing
      return remaining.length
        ? siblings.map((node) =>
            node === existingNode
              ? { ...node, children: addSegment(node.children, remaining, nodePath) }
              : node,
          )
        : siblings;
    }

    const newNode = {
      path: nodePath,
      label: name,
      children: remaining.length ? addSegment([], remaining, nodePath) : [],
    };

    return [...siblings, newNode].sort((a, b) => compare(a.label, b.label));
  };

  return segments.length ? addSegment(nodes, segments, '') : nodes;
};

/**
 * Look up a folder in a tree by its path.
 * @param {NestedTreeNode[]} nodes Nodes to search, at any level.
 * @param {string} path Folder path relative to the collection folder.
 * @returns {NestedTreeNode | undefined} Found node.
 */
export const findNestedTreeNode = (nodes, path) =>
  nodes.reduce(
    (/** @type {NestedTreeNode | undefined} */ found, node) =>
      found ?? (node.path === path ? node : findNestedTreeNode(node.children, path)),
    undefined,
  );

/**
 * Get the name of the folder an entry occupies, which travels with it when the entry is filed
 * elsewhere with the parent folder picker. Only an entry that’s already saved in a collection where
 * every entry shares one file name has one: a new entry’s folder is named after its slug at save
 * time, and in the other modes an entry is a file rather than a folder.
 * @param {object} args Arguments.
 * @param {InternalCollection | undefined} args.collection Collection.
 * @param {string | undefined} args.subPath Entry’s sub path, e.g. `docs/guides/_index`.
 * @param {boolean} [args.isNew] Whether the entry is new.
 * @returns {string | undefined} Folder name, e.g. `guides`, or `undefined` if the entry doesn’t
 * occupy a folder, including the collection’s own index file.
 */
export const getMovableFolderName = ({ collection, subPath, isNew = false }) => {
  if (isNew || !subPath || !collection || !getSharedEntryFileName(collection)) {
    return undefined;
  }

  const dirPath = getEntryDirPath(subPath);

  return dirPath ? getBaseName(dirPath) : undefined;
};

/**
 * Get the tree the parent folder picker offers: the collection folder, with the folders an entry
 * can be filed in below it, along with the folders created with the picker that hold no entry yet.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {string} args.label Label of the collection folder.
 * @param {Entry[]} args.entries Entries in the collection, including the unpublished ones, so a
 * folder that only exists as a draft can be chosen too.
 * @param {string[]} args.newFolderPaths Paths of the folders created with the picker.
 * @param {string} [args.excludePath] Folder of the entry being moved, which is left out.
 * @param {InternalLocaleCode} [args.locale] Locale to label the folders in.
 * @param {(path: string) => string} [args.getDestination] See {@link getParentFolderTree}.
 * @returns {NestedTreeNode} Root node, standing for the collection folder.
 */
export const getParentFolderPickerTree = ({
  collection,
  label,
  entries,
  newFolderPaths,
  excludePath,
  locale,
  getDestination,
}) => {
  const fits = isWithinDepth({
    path: '',
    maxDepth: getMaxParentFolderDepth({ collection, entries, ownFolderPath: excludePath }),
    getDestination,
  });

  return {
    path: '',
    label,
    children: newFolderPaths.reduce(
      (nodes, path) => addFolderToTree({ nodes, path }),
      getParentFolderTree({ collection, entries, excludePath, locale, getDestination }),
    ),
    ...(fits ? {} : { disabled: true }),
  };
};

/**
 * Get the names of the folders directly within the given one, which a new folder there can’t take.
 * @param {NestedTreeNode | undefined} node Folder.
 * @returns {string[]} Folder names.
 */
export const getChildFolderNames = (node) =>
  (node?.children ?? []).map(({ path }) => getBaseName(path));
