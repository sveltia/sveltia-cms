import { _ } from '@sveltia/i18n';

import { getAdditions } from '$lib/services/app/additions';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { cmsConfig } from '$lib/services/config/state';
import { user } from '$lib/services/user/account.svelte';
import { getPublishMode, isWorkflowMode } from '$lib/services/workflow/config';
import { isLockedForkEntry } from '$lib/services/workflow/forks';

/**
 * @import { AssetFolderInfo, EntryDraft, InternalCmsConfig } from '$lib/types/private';
 * @import { AssetCollection, Collection, CollectionFile } from '$lib/types/public';
 */

/**
 * Check whether the signed-in user is a viewer, a role given by Sveltia CMS Additions. A viewer
 * can see everything but change nothing, as if the whole CMS had the `readonly` option, and
 * GitHub refuses their writes too, as their token can only read. The role can change while the
 * user is signed in, when a token refresh reports a new one, so this is read live.
 * @returns {boolean} Result.
 */
export const isViewer = () => user.account?.role === 'viewer';

/**
 * Check whether a collection, a collection file or the whole CMS is made read-only with the
 * `readonly` option. The option can be set globally, on a collection and on a collection file, and
 * any of them makes everything below it read-only: a collection can’t opt out while the whole CMS
 * is locked for maintenance, for example, and a file can’t while its collection is locked.
 * @param {object} [args] Arguments.
 * @param {InternalCmsConfig} [args.config] CMS configuration. Default: the current one.
 * @param {Collection | AssetCollection} [args.collection] Entry, file or asset collection.
 * @param {CollectionFile} [args.collectionFile] Collection file. File/singleton collection only.
 * @returns {boolean} Result.
 */
export const isConfigReadonly = ({ config = cmsConfig.current, collection, collectionFile } = {}) =>
  !!(config?.readonly || collection?.readonly || collectionFile?.readonly);

/**
 * Check whether the Asset Library is made read-only with the `asset_library.readonly` option.
 * Unlike a read-only asset folder, this leaves the uploads made through an entry’s fields alone, as
 * they’re saved along with the entry.
 * @returns {boolean} Result.
 */
export const isAssetLibraryReadonly = () => !!cmsConfig.current?.asset_library?.readonly;

/**
 * Check whether a collection is read-only because the signed-in user can’t push to the configured
 * branch. A collection with the simple publish mode commits to the branch directly, while one with
 * Editorial Workflow or Preview Workflow commits to a branch of its own and still works.
 * @param {Collection} [collection] Collection.
 * @returns {boolean} Result.
 */
export const isLockedByBranch = (collection) =>
  !!lockedBranch.current &&
  !!collection &&
  !isWorkflowMode(getPublishMode({ cmsConfig: cmsConfig.current, collection }));

/**
 * Check whether a collection, a collection file or the whole CMS is read-only, either with the
 * `readonly` option (see {@link isConfigReadonly}), because the signed-in user can’t push to the
 * configured branch (see {@link isLockedByBranch}), or because they’re a viewer (see
 * {@link isViewer}). The role is only known once the user has signed in, so it’s checked here
 * rather than with the `readonly` option, which asset folders read while parsing the
 * configuration.
 * @param {object} [args] Arguments.
 * @param {Collection} [args.collection] Entry or file collection.
 * @param {CollectionFile} [args.collectionFile] Collection file. File/singleton collection only.
 * @returns {boolean} Result.
 */
export const isReadonly = ({ collection, collectionFile } = {}) =>
  isConfigReadonly({ collection, collectionFile }) || isLockedByBranch(collection) || isViewer();

/**
 * Check whether someone else is editing an entry draft: another user, or the same user in another
 * tab, holds its Sveltia CMS Additions entry lock.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isDraftLockedByOthers = (draft) => {
  const additions = getAdditions();

  return !!additions?.getOthersLock(additions.getDraftLockKey(draft));
};

/**
 * Check whether an entry draft is read-only because its collection or collection file is, or the
 * whole CMS is.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isDraftConfigReadonly = (draft) =>
  !!draft && isReadonly({ collection: draft.collection, collectionFile: draft.collectionFile });

/**
 * Check whether an entry draft is read-only, which is when its collection or collection file is,
 * or the whole CMS is (see {@link isDraftConfigReadonly}), while the user is being asked whether to
 * restore a backup of it, when it comes from a contributor’s pull request that doesn’t let
 * maintainers push to its branch, or while someone else is editing the entry (see
 * {@link isDraftLockedByOthers}). The draft can be viewed but not changed or saved.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @returns {boolean} Result.
 */
export const isDraftReadonly = (draft) =>
  !!draft?.restorePending ||
  isDraftConfigReadonly(draft) ||
  isLockedForkEntry(draft?.originalEntry) ||
  isDraftLockedByOthers(draft);

/**
 * Get the message that says something is read-only. The whole CMS being read-only is what users
 * most need to know, e.g. during maintenance, so that message takes precedence. Otherwise a target
 * made read-only with the `readonly` option gets the message for its scope, and one that is only
 * read-only because the user can’t push to the branch gets a message naming the branch. An asset
 * folder gets the message for the whole Asset Library only when neither applies, as that message
 * says files can still be uploaded with an entry. The `asset_library` scope is for the cloud
 * storage services, which the branch has nothing to do with.
 * @param {'collection' | 'entry' | 'asset_folder' | 'asset_library'} scope What is read-only.
 * @param {object} [target] What is read-only.
 * @param {Collection} [target.collection] Collection of the collection or entry.
 * @param {CollectionFile} [target.collectionFile] Collection file of the entry.
 * @param {AssetFolderInfo} [target.folder] Asset folder.
 * @returns {string} Message.
 */
export const getReadonlyMessage = (scope, { collection, collectionFile, folder } = {}) => {
  if (cmsConfig.current?.readonly) {
    return _('readonly_cms');
  }

  if (isViewer()) {
    return _('readonly_role');
  }

  if (scope === 'asset_library') {
    return _('readonly_asset_library');
  }

  const configReadonly =
    scope === 'asset_folder'
      ? !!folder?.readonly
      : isConfigReadonly({ collection, collectionFile });

  if (!configReadonly && lockedBranch.current) {
    return _('readonly_branch', { values: { branch: lockedBranch.current } });
  }

  if (!configReadonly && scope === 'asset_folder' && isAssetLibraryReadonly()) {
    return _('readonly_asset_library');
  }

  return _(`readonly_${scope}`);
};
