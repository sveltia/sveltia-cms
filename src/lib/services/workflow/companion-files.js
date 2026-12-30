/*
 * The companion files of an entry under Editorial Workflow, given with the `companion_files` option
 * of its collection. They’re part of the entry, so they’re committed to its pull request. An
 * unpublished entry holds the pull request’s version of each file the pull request touches in
 * `workflow.companionFiles`, and the other files are those on the configured branch. Not to be
 * confused with `workflow.companions`, which are other entries riding along in the pull request.
 */

import { findEntryByPaths } from '$lib/services/contents';
import { parseCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { findEntryBySlug } from '$lib/services/contents/collection/companion-slugs';
import {
  canHaveCompanionFiles,
  getCollectionCompanions,
  getCompanionFileEntries,
  getMainEntry,
  isOwnCompanionEntry,
} from '$lib/services/contents/collection/companions';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';

/**
 * @import {
 * BaseEntryListItem,
 * CompanionFileVersion,
 * Entry,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * A companion entry parsed from a pull request.
 * @typedef {object} ParsedCompanionFile
 * @property {string} collectionName Internal name of the companion collection.
 * @property {Entry} entry Entry holding the locales the pull request carries.
 */

/**
 * Companion files of the entries of a collection found in a pull request.
 * @typedef {object} PullRequestCompanionFiles
 * @property {ParsedCompanionFile[]} parsed Files the pull request adds or changes.
 * @property {Set<string>} vacatedPaths Paths of the companion files the pull request deletes or
 * renames.
 * @property {Entry[]} mainEntries Published main entries whose companion files the pull request
 * touches.
 */

/**
 * Get the name of the companion collection the given file belongs to, if it’s a companion file of
 * an entry in the given collection.
 * @param {string} path File path.
 * @param {string} collectionName Parent collection name.
 * @returns {string | undefined} Internal collection name.
 */
const getCompanionCollectionNameByPath = (path, collectionName) => {
  const name = getEntryFoldersByPath(path)[0]?.collectionName;

  return parseCompanionCollectionName(name)?.parentName === collectionName ? name : undefined;
};

/**
 * Read the companion files a pull request holds for the entries of a collection.
 * @param {object} args Arguments.
 * @param {BaseEntryListItem[]} args.entryFiles Entry files in the pull request, with their text.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string} args.collectionName Name of the collection the pull request was opened for.
 * @returns {Promise<PullRequestCompanionFiles | undefined>} Companion files, or `undefined` if the
 * collection has none.
 */
export const readCompanionFiles = async ({ entryFiles, pullRequest, collectionName }) => {
  if (!getCollectionCompanions(collectionName).length) {
    return undefined;
  }

  const files = entryFiles.filter(
    ({ folder, path, text }) =>
      text !== undefined &&
      parseCompanionCollectionName(folder.collectionName)?.parentName === collectionName &&
      getCompanionCollectionNameByPath(path, collectionName) === folder.collectionName,
  );

  const { entries } = files.length ? await prepareEntries(files) : { entries: [] };

  const parsed = entries.map((entry) => ({
    collectionName: /** @type {string} */ (
      getCompanionCollectionNameByPath(getEntryPaths(entry)[0], collectionName)
    ),
    entry,
  }));

  const vacatedPaths = new Set(
    pullRequest.files
      .flatMap(({ path, deleted, previousPath }) =>
        previousPath ? [previousPath] : deleted ? [path] : [],
      )
      .filter((path) => !!getCompanionCollectionNameByPath(path, collectionName)),
  );

  const published = [...vacatedPaths].flatMap((path) => {
    const entry = findEntryByPaths([path]);

    return entry
      ? [
          {
            collectionName: /** @type {string} */ (
              getCompanionCollectionNameByPath(path, collectionName)
            ),
            entry,
          },
        ]
      : [];
  });

  const mainEntries = [...parsed, ...published].flatMap(
    ({ collectionName: name, entry }) => getMainEntry(name, entry) ?? [],
  );

  return { parsed, vacatedPaths, mainEntries: [...new Set(mainEntries)] };
};

/**
 * Attach the pull request to the version of a companion file, so the assets committed to its branch
 * can be found when the file is edited.
 * @param {object} args Arguments.
 * @param {Entry} args.entry Companion entry.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @param {string} args.collectionName Name of the parent collection.
 * @returns {UnpublishedEntry} Entry.
 */
export const addWorkflow = ({ entry, pullRequest, collectionName }) => ({
  ...entry,
  workflow: { pullRequest, status: pullRequest.status, collectionName },
});

/**
 * Remove the pull request from a companion entry that has been published.
 * @param {Entry | UnpublishedEntry} entry Companion entry.
 * @returns {Entry} Entry.
 */
export const removeWorkflow = (entry) => {
  const { workflow: _workflow, ...rest } = /** @type {UnpublishedEntry} */ (entry);

  return rest;
};

/**
 * Get the companion files an entry in a pull request has on the configured branch. A new entry can
 * take over the ones left there without an entry. The publish check and the Review dialog both go
 * by this, so nothing the former accepts is missing from the latter.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {Entry | UnpublishedEntry} args.entry Entry as it stands in the pull request.
 * @param {Entry | undefined} args.publishedEntry Published version of the entry.
 * @returns {ReturnType<typeof getCompanionFileEntries>} Companion files.
 */
export const getPublishedCompanionFiles = ({ collectionName, entry, publishedEntry }) =>
  getCompanionFileEntries(collectionName, publishedEntry ?? removeWorkflow(entry));

/**
 * Get the pull request’s version of each companion file of an entry that the pull request touches.
 * The locales the pull request doesn’t touch come from the published file, and those of a file it
 * deletes are left out.
 * @param {object} args Arguments.
 * @param {PullRequestCompanionFiles} args.companionFiles Files of the pull request.
 * @param {Entry} args.entry Entry as it stands in the pull request.
 * @param {Entry | undefined} args.publishedEntry Published version of the entry.
 * @param {string} args.collectionName Collection name.
 * @param {WorkflowPullRequest} args.pullRequest Pull request.
 * @returns {CompanionFileVersion[]} Versions.
 */
export const getCompanionFileVersions = ({
  companionFiles: { parsed, vacatedPaths },
  entry,
  publishedEntry,
  collectionName,
  pullRequest,
}) => {
  // A file at the slug of the index file belongs to no entry, so it’s not accounted for
  if (!canHaveCompanionFiles({ collectionName, entry })) {
    return [];
  }

  const changedPaths = new Set(pullRequest.files.map(({ path }) => path));

  return getPublishedCompanionFiles({ collectionName, entry, publishedEntry }).flatMap(
    ({ name, collectionName: companionCollectionName, entry: published }) => {
      // The localized files of an entry are parsed as an entry each. A file of another published
      // entry with the same slug is left out, so it’s not accounted for
      const found = parsed
        .filter(
          (file) =>
            file.collectionName === companionCollectionName &&
            !!findEntryBySlug([entry], file.entry) &&
            isOwnCompanionEntry(companionCollectionName, file.entry, publishedEntry),
        )
        .map((file) => file.entry);

      const previousPaths = published
        ? getEntryPaths(published).filter((path) => vacatedPaths.has(path))
        : [];

      if (!found.length && !previousPaths.length) {
        return [];
      }

      // A file the pull request changes but that couldn’t be read is left out as well. Showing the
      // published one instead would hide the change, which then isn’t accounted for either
      const locales = {
        ...Object.fromEntries(
          Object.entries(published?.locales ?? {}).filter(
            ([, { path }]) => !vacatedPaths.has(path) && !changedPaths.has(path),
          ),
        ),
        ...Object.assign({}, ...found.map((file) => file.locales)),
      };

      const file = /** @type {Entry} */ (found[0] ?? published);

      const version = Object.keys(locales).length
        ? addWorkflow({
            entry: {
              ...published,
              ...file,
              id: published?.id ?? file.id,
              slug: entry.slug,
              locales,
            },
            pullRequest,
            collectionName,
          })
        : undefined;

      return [{ name, collectionName: companionCollectionName, entry: version, previousPaths }];
    },
  );
};

/**
 * Work out the versions of the companion files held in a pull request after some of them have been
 * written to it.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {CompanionFileVersion[]} [args.versions] Versions before the save.
 * @param {Entry | undefined} args.publishedEntry Published version of the entry.
 * @param {{ collectionName: string, entry: Entry }[]} args.written Companion entries written.
 * @returns {CompanionFileVersion[]} Versions.
 */
export const getWrittenCompanionFileVersions = ({
  collectionName,
  versions = [],
  publishedEntry,
  written,
}) => {
  const published = publishedEntry ? getCompanionFileEntries(collectionName, publishedEntry) : [];

  const updated = written.map(({ collectionName: companionCollectionName, entry }) => {
    const { companionName } = /** @type {{ companionName: string }} */ (
      parseCompanionCollectionName(companionCollectionName)
    );

    const paths = new Set(getEntryPaths(entry));
    const publishedFile = published.find(({ name }) => name === companionName)?.entry;

    return {
      name: companionName,
      collectionName: companionCollectionName,
      // A file whose every locale is deleted has no entry left
      entry: Object.keys(entry.locales).length ? entry : undefined,
      previousPaths: publishedFile
        ? getEntryPaths(publishedFile).filter((path) => !paths.has(path))
        : [],
    };
  });

  const names = new Set(updated.map(({ name }) => name));

  return [...versions.filter(({ name }) => !names.has(name)), ...updated];
};
