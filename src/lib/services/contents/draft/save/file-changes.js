import { backend } from '$lib/services/backends';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import { getSavedFileConfig } from '$lib/services/contents/file/detected-formats';
import { peekFileState, takeOverFileState } from '$lib/services/contents/file/state';
import { usesSingleFileStructure } from '$lib/services/contents/i18n/config';
import { getRepositoryDatabase } from '$lib/services/utils/database';

/**
 * @import { IndexedDB } from '@sveltia/utils/storage';
 * @import {
 * Entry,
 * FileChange,
 * FileConfig,
 * FileState,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalI18nOptions,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * A change to one of the files an entry occupies, as planned by the caller of
 * {@link buildEntryFileChanges}, which then fills in the previous SHA and the file data.
 * @typedef {Omit<FileChange, 'previousSha' | 'data'> & { currentPath?: string }} EntryFilePlan
 * The `currentPath` is the path the file is stored at now, to look up its SHA with. It’s
 * `undefined` for a new file.
 */

/**
 * Resolve a usable file-cache `IndexedDB` handle: prefer the caller-provided one (so the same
 * handle is shared across composite operations like delete + renumber), otherwise open one.
 * @param {IndexedDB} [provided] Caller-provided handle.
 * @returns {IndexedDB | undefined} Cache handle, or `undefined` if no backend is configured.
 */
export const resolveCacheDB = (provided) => {
  if (provided) {
    return provided;
  }

  return getRepositoryDatabase(backend.current?.repository, 'file-cache');
};

/**
 * Get the previous SHA of the file, that of the version the stores reflect. It’s not taken from the
 * file cache, which another tab may have updated with a newer version.
 * @param {{ previousPath: string | undefined, cacheDB?: IndexedDB }} args Arguments: the previous
 * file path, and a cache database, which isn’t used.
 * @returns {Promise<string | undefined>} Previous SHA or `undefined` if not known.
 */
export const getPreviousSha = async ({ previousPath }) =>
  previousPath ? getLoadedSha(previousPath) : undefined;

/**
 * Check if the entries of a collection are stored in a single file each, rather than in a file per
 * locale.
 * @param {InternalI18nOptions} i18n Normalized i18n configuration of the collection or collection
 * file.
 * @returns {boolean} Result.
 */
export const isSingleFileEntry = ({ i18nEnabled, structureMap = /** @type {any} */ ({}) }) =>
  !i18nEnabled || usesSingleFileStructure(structureMap);

/**
 * Build the file changes for an entry, one for each file it occupies: a single one, or one per
 * locale if the collection uses a file-per-locale i18n structure. The caller plans each change,
 * and the previous SHA and the data of the file are filled in. A deleted file has no data.
 * @param {object} args Arguments.
 * @param {any} args.draft Entry draft, or a synthetic draft holding the properties read by
 * {@link formatEntryData}.
 * @param {InternalCollection | InternalCollectionFile} args.config Collection or collection file
 * the entry belongs to.
 * @param {FileConfig} args._file Entry file configuration.
 * @param {Entry} args.entry Entry to be saved.
 * @param {IndexedDB | undefined} args.cacheDB Cache database for file info.
 * @param {(locale?: InternalLocaleCode) => EntryFilePlan | undefined} args.planChange Function
 * planning the change to the file of the given locale, or to the single file if no locale is
 * given. It returns `undefined` if the file doesn’t change.
 * @param {boolean} [args.dryRun] Whether the changes are only looked at, e.g. for the live preview,
 * so nothing remembered about the files is changed.
 * @param {Map<string, FileState>} [args.fileStates] What is remembered about the files, keyed by
 * path, if the entry isn’t the version of them read last.
 * @returns {Promise<FileChange[]>} File changes.
 */
export const buildEntryFileChanges = async ({
  draft,
  config,
  _file,
  entry,
  cacheDB,
  planChange,
  dryRun = false,
  fileStates,
}) => {
  const locales = isSingleFileEntry(config._i18n) ? [undefined] : config._i18n.allLocales;

  const changes = await Promise.all(
    locales.map(async (locale) => {
      const plan = planChange(locale);

      if (!plan) {
        return undefined;
      }

      const { currentPath, ...change } = plan;

      if (change.action === 'delete') {
        return {
          ...change,
          previousSha: await getPreviousSha({ cacheDB, previousPath: currentPath }),
        };
      }

      // What is remembered about a file storing all the entries of an entry collection, e.g. the
      // source map keyed by the position of each item, only applies when the whole file is
      // formatted, see `combineArrayFileChanges()`. A new item has no path of its own to take it
      // over from either, which would make the file forget it before it’s written
      const takeState = dryRun ? peekFileState : takeOverFileState;
      const args = { previousPath: currentPath, path: change.path, fileStates };
      const state = _file.arrayFile ? {} : takeState(args);

      const [previousSha, data] = await Promise.all([
        getPreviousSha({ cacheDB, previousPath: currentPath }),
        formatEntryData({
          draft,
          config,
          _file: getSavedFileConfig({ _file, format: state.format }),
          entry,
          locale,
          state,
        }),
      ]);

      return { ...change, previousSha, data };
    }),
  );

  return /** @type {FileChange[]} */ (changes.filter(Boolean));
};
