/*
 * The review stages of change sets, which the header’s review counter in the main bundle and the
 * Editorial Workflow board both read. The operations on change sets are in `change-sets.js`, which
 * is loaded on demand, so this module must not import it.
 */

import { unique } from '@sveltia/utils/array';

import { cmsConfig } from '$lib/services/config';
import { allEntries, allEntryFolders } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { getOrCreate, memoizeOnSources } from '$lib/services/utils/cache';
import { getChangedPaths } from '$lib/services/utils/file-changes';
import { getPublishModeOptions, isWorkflowMode } from '$lib/services/workflow/config';
import { OPEN_AUTHORING_STAGES, WORKFLOW_STAGES } from '$lib/services/workflow/constants';
import {
  getAssetCollectionNames,
  isExternalReviewCollection,
} from '$lib/services/workflow/external-review';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { getWorkflowStages, resolveStage } from '$lib/services/workflow/stages';

/**
 * @import {
 * Entry,
 * EntryFolderInfo,
 * InternalCollection,
 * WorkflowFile,
 * WorkflowPullRequest,
 * WorkflowStatus,
 * } from '$lib/types/private';
 */

/**
 * Get the collection of a file in a change set. Collections sharing a folder are told apart by
 * their filters, which takes the entry.
 * @param {string} path File path.
 * @param {Entry} [entry] Entry of the file, if loaded.
 * @returns {{ folder: EntryFolderInfo, collection: InternalCollection }[]} The collection the entry
 * belongs to, or every collection it may belong to when that can’t be told, e.g. for a deleted
 * file.
 */
export const getFileCollections = (path, entry) => {
  const candidates = getEntryFoldersByPath(path).flatMap((folder) => {
    const collection = getCollection(folder.collectionName);

    return collection ? [{ folder, collection }] : [];
  });

  const matched = entry
    ? candidates.find(({ collection }) => matchesCollectionFilter(collection, entry))
    : undefined;

  // A companion file belongs to the collection of its entry
  return (matched ? [matched] : candidates).map(({ folder, collection }) => ({
    folder,
    collection: /** @type {InternalCollection} */ (
      getCollection(getBaseCollectionName(collection.name))
    ),
  }));
};

/**
 * Entries by path, and the collections each change set changes, keyed by its file list, which is
 * replaced when the set changes. Both start over once the entries or the collections are loaded
 * again: a set can change many files of a site with many entries, and the review screen asks for
 * the collections several times.
 */
const getChangedCollectionCache = memoizeOnSources(
  () => [allEntries.current, allEntryFolders.current],
  (entries) => ({
    entryMap: new Map(
      entries.flatMap((entry) => getEntryPaths(entry).map((path) => [path, entry])),
    ),
    /** @type {WeakMap<WorkflowFile[], InternalCollection[]>} */
    collections: new WeakMap(),
  }),
);

/**
 * Get the collections a change set changes, including those a file is renamed from.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {InternalCollection[]} Collections.
 */
export const getChangedCollections = (request) => {
  const { entryMap, collections } = getChangedCollectionCache();

  return getOrCreate(collections, request.files, () =>
    unique(
      getChangedPaths(request.files).flatMap((path) =>
        getFileCollections(path, entryMap.get(path)).map(({ collection }) => collection),
      ),
    ),
  );
};

/**
 * Get the externally reviewed collections whose media folders a change set changes files in. The
 * folders are matched by path, as a file the set deletes is no longer on the asset list.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {InternalCollection[]} Collections.
 */
export const getExternalAssetCollections = (request) =>
  unique(
    getChangedPaths(request.files)
      .flatMap(getAssetCollectionNames)
      .map((name) => (name ? getCollection(name) : undefined))
      .filter((collection) => !!collection)
      .filter(isExternalReviewCollection),
  );

/**
 * Get the review stages of a change set: those of the site-level publish mode, and of every
 * collection under review it changes, including one whose assets are reviewed externally. An Open
 * Authoring contributor only gets the stages open to them.
 * @param {WorkflowPullRequest} [request] Pull request.
 * @returns {WorkflowStatus[]} Stages.
 */
export const getChangeSetStages = (request) => {
  if (openAuthoring.current) {
    return OPEN_AUTHORING_STAGES;
  }

  const stages = new Set([
    ...getWorkflowStages(undefined),
    ...(request
      ? [...getChangedCollections(request), ...getExternalAssetCollections(request)]
      : []
    ).flatMap((collection) => {
      const options = getPublishModeOptions({ cmsConfig: cmsConfig.current, collection });

      return isWorkflowMode(options.type) ? options.stages : [];
    }),
  ]);

  return WORKFLOW_STAGES.filter((stage) => stages.has(stage));
};

/**
 * Get the stage a change set is in.
 * @param {WorkflowPullRequest} request Pull request.
 * @returns {WorkflowStatus} Stage.
 */
export const getChangeSetStage = (request) =>
  resolveStage(request.status, getChangeSetStages(request));
