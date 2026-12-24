/*
 * The `external_review` publish mode option: pull requests are reviewed and merged on the Git
 * service, so nothing it covers is merged from the CMS.
 */

import { getCollection } from '$lib/services/contents/collection';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { getCollectionPublishModeOptions } from '$lib/services/workflow/stages';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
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
 * Get the names of the collections whose files the pull request of the given entry changes besides
 * its own, e.g. those of the entries referencing it, which a rename or deletion rewrites. A rename
 * rewrites collection files as well, which aren’t among the companions. Collections sharing a
 * folder can’t be told apart by path, so they’re all included.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {string[]} Collection names.
 */
const getRewrittenCollectionNames = (entry) => {
  const ownPaths = getEntryPaths(entry, { includePrevious: true });

  return entry.workflow.pullRequest.files
    .filter(({ path }) => !ownPaths.includes(path))
    .flatMap(({ path }) => getEntryFoldersByPath(path))
    .map(({ collectionName }) => collectionName);
};

/**
 * Check whether the given unpublished entry is reviewed externally: its own collection is, or that
 * of any other entry its pull request changes, which merging would publish too: the entries riding
 * along, and those a rename or deletion rewrites.
 * @param {UnpublishedEntry} entry Unpublished entry.
 * @returns {boolean} Result.
 * @see https://github.com/decaporg/decap-cms/issues/1929
 */
export const isReviewedExternally = (entry) => {
  const { collectionName, companions = [] } = entry.workflow;

  return [
    collectionName,
    ...companions.map((companion) => companion.collectionName),
    ...getRewrittenCollectionNames(entry),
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
