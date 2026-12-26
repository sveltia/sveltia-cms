/**
 * Singletons with the `admin` option, which are listed in the Site Settings section of the
 * Administration page instead of the collection list. Kept as a leaf module, so it can be imported
 * from anywhere without a cycle.
 */

import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { getValidSingletonFiles } from '$lib/services/contents/collection/predicates';
import { user } from '$lib/services/user/account.svelte';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { CollectionFile } from '$lib/types/public';
 */

/**
 * Key of the Administration section listing these files.
 */
export const ADMIN_SINGLETONS_SECTION_KEY = 'site';

/**
 * Path of that section.
 */
export const ADMIN_SINGLETONS_PATH = `/admin/${ADMIN_SINGLETONS_SECTION_KEY}`;

/**
 * Whether the content editor has one of these files open, so the page switcher can highlight
 * Administration rather than Contents. Set by the Content Library route resolver.
 * @type {{ current: boolean }}
 */
export const adminSingletonOpen = createRawState(false);

/**
 * Check whether the user can see the files. With Sveltia CMS Additions, only an admin can; other
 * sites have no roles, so everyone can. This only hides them in the UI and isn’t access control.
 * The role can change while the user is signed in, so call this each time rather than keeping the
 * result.
 * @returns {boolean} Result.
 */
export const canSeeAdminSingletons = () => {
  const role = user.account?.role;

  return role === undefined || role === 'admin';
};

/**
 * Check whether a file is a singleton with the `admin` option. The option means nothing on a file
 * of a file collection.
 * @param {string | undefined} collectionName Name of the file’s collection.
 * @param {CollectionFile | undefined} file Collection file.
 * @returns {boolean} Result.
 */
export const isAdminSingleton = (collectionName, file) =>
  collectionName === SINGLETONS_COLLECTION_NAME && file?.admin === true;

/**
 * Check whether a file has to be hidden from the user altogether.
 * @param {string | undefined} collectionName Name of the file’s collection.
 * @param {CollectionFile | undefined} file Collection file.
 * @returns {boolean} Result.
 */
export const isHiddenSingleton = (collectionName, file) =>
  isAdminSingleton(collectionName, file) && !canSeeAdminSingletons();

/**
 * Check whether a singleton is listed in the collection list and the singletons’ own list, which
 * the ones with the `admin` option aren’t, whoever the user is.
 * @param {CollectionFile} file Singleton.
 * @returns {boolean} Result.
 */
export const isListedInContents = (file) => file.admin !== true;

/**
 * Get the singletons listed in the Site Settings section, whether or not the user can see them.
 * @param {unknown} singletons Value of the `singletons` option.
 * @returns {CollectionFile[]} Files.
 */
export const getAdminSingletonFiles = (singletons) =>
  getValidSingletonFiles(singletons).filter((file) => file.admin === true);
