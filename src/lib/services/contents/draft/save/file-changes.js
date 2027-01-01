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
 * Get the file-cache `IndexedDB` handle of the current repository.
 * @returns {IndexedDB | undefined} Cache handle, or `undefined` if no backend is configured.
 */
export const resolveCacheDB = () =>
  getRepositoryDatabase(backend.current?.repository, 'file-cache');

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
 * @param {(locale?: InternalLocaleCode) => EntryFilePlan | undefined} args.planChange Function
 * planning the change to the file of the given locale, or to the single file if no locale is
 * given. It returns `undefined` if the file doesn’t change.
 * @param {boolean} [args.dryRun] Whether the changes are only looked at, e.g. for the live preview,
 * so nothing remembered about the files is changed.
 * @param {Map<string, FileState>} [args.fileStates] What is remembered about the files, keyed by
 * path, if the entry isn’t the version of them read last. Without it, an entry read from a branch,
 * which has a `branchFileRecord`, is formatted with what’s remembered about the files there.
 * @returns {Promise<FileChange[]>} File changes.
 */
export const buildEntryFileChanges = async ({
  draft,
  config,
  _file,
  entry,
  planChange,
  dryRun = false,
  fileStates,
}) => {
  const locales = isSingleFileEntry(config._i18n) ? [undefined] : config._i18n.allLocales;

  // An entry read from a branch is saved back there the way its files on the branch are written
  const record = fileStates
    ? undefined
    : (entry.branchFileRecord ?? draft.originalEntry?.branchFileRecord);

  const changes = await Promise.all(
    locales.map(async (locale) => {
      const plan = planChange(locale);

      if (!plan) {
        return undefined;
      }

      const { currentPath, ...change } = plan;
      // The SHA of the version the stores reflect, not that in the file cache, which another tab
      // may have updated with a newer version
      const previousSha = currentPath ? getLoadedSha(currentPath) : undefined;

      if (change.action === 'delete') {
        return { ...change, previousSha };
      }

      // What is remembered about a file storing all the entries of an entry collection, e.g. the
      // source map keyed by the position of each item, only applies when the whole file is
      // formatted, see `combineArrayFileChanges()`. A new item has no path of its own to take it
      // over from either, which would make the file forget it before it’s written
      const takeState = dryRun ? peekFileState : takeOverFileState;

      const states = record?.states.has(/** @type {string} */ (currentPath))
        ? record.states
        : fileStates;

      const args = { previousPath: currentPath, path: change.path, fileStates: states };
      const fileState = _file.arrayFile ? {} : takeState(args);
      // A value can come from another file of the branch, e.g. that of the default locale
      const state = record ? { ...fileState, integerSources: record.integerSources } : fileState;

      const data = await formatEntryData({
        draft,
        config,
        _file: getSavedFileConfig({ _file, format: state.format }),
        entry,
        locale,
        state,
      });

      return { ...change, previousSha, data };
    }),
  );

  return /** @type {FileChange[]} */ (changes.filter(Boolean));
};
