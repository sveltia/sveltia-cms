/**
 * IndexedDB stores for the data that belongs to the person who made it, such as the draft backups,
 * which someone else signing in to the same repository mustn’t see. Each user has a store of their
 * own, in the database of the repository, so it’s deleted along with it.
 */

import { IndexedDB } from '@sveltia/utils/storage';

import { backend } from '$lib/services/backends';
import { getBackupDatabaseName } from '$lib/services/backends/fs/test-constants';
import { user } from '$lib/services/user/account.svelte';
import { adoptLegacyRecords } from '$lib/services/user/adopt-legacy';
import { getUserScope } from '$lib/services/user/scope';

/**
 * Store of one user. The methods are those of `IndexedDB`, which wait for the data stored before
 * the stores were kept apart to be moved. See {@link adoptLegacyRecords}.
 * @typedef {object} UserStore
 * @property {string} id ID telling the stores of different databases and users apart.
 * @property {() => Promise<void>} ready Move the data without an owner, if it goes to this user.
 * @property {(key: any) => Promise<any>} get Get a record.
 * @property {() => Promise<any[]>} values Get all the records.
 * @property {(value: any) => Promise<any>} put Save a record.
 * @property {(key: any) => Promise<void>} delete Delete a record.
 */

/**
 * @type {Map<string, UserStore>}
 */
const stores = new Map();

/**
 * Create the store of a user.
 * @param {object} args Arguments. See {@link adoptLegacyRecords}.
 * @param {string} args.id Store ID.
 * @param {string} args.databaseName Database name.
 * @param {string} args.storeName Name of the store the data was in before it was kept apart.
 * @param {string} args.scope Key identifying the user.
 * @param {string[]} args.keyPath Key path.
 * @param {(record: any) => number} args.getTime Get the time a record was last changed.
 * @returns {UserStore} Store.
 */
const createUserStore = ({ id, databaseName, storeName, scope, keyPath, getTime }) => {
  const userStoreName = `${storeName}:${scope}`;
  const db = new IndexedDB(databaseName, userStoreName, { keyPath });
  /** @type {Promise<void> | undefined} */
  let adoption;

  /**
   * Move the data without an owner, once. A failure is only logged, so the user’s own data can
   * still be used, and the move is tried again next time.
   * @returns {Promise<void>} Result.
   */
  const ready = () => {
    adoption ??= adoptLegacyRecords({
      databaseName,
      storeName,
      userStoreName,
      scope,
      keyPath,
      getTime,
    }).catch((ex) => {
      adoption = undefined;
      // eslint-disable-next-line no-console
      console.error(ex);
    });

    return adoption;
  };

  /**
   * Make a method that waits for the move, then calls the one of the same name on the database.
   * @param {'get' | 'values' | 'put' | 'delete'} method Method name.
   * @returns {(...args: any[]) => Promise<any>} Method.
   */
  const whenReady =
    (method) =>
    async (...args) => {
      await ready();

      return /** @type {any} */ (db)[method](...args);
    };

  return {
    id,
    ready,
    get: whenReady('get'),
    values: whenReady('values'),
    put: whenReady('put'),
    delete: whenReady('delete'),
  };
};

/**
 * Get the store of the signed-in user. It’s worked out each time, so it follows the user signing
 * out and someone else signing in, and reading it in an effect or derived value tracks that.
 * @param {string | undefined} databaseName Database name.
 * @param {string} storeName Name of the store the data was in before it was kept apart.
 * @param {object} options Options.
 * @param {string[]} options.keyPath Key path.
 * @param {(record: any) => number} options.getTime Get the time a record was last changed.
 * @returns {UserStore | undefined} Store, or `undefined` if there’s no database or no known user.
 */
export const getUserStore = (databaseName, storeName, { keyPath, getTime }) => {
  const scope = getUserScope(user.account);

  if (!databaseName || !scope) {
    return undefined;
  }

  const id = JSON.stringify([databaseName, storeName, scope]);
  let store = stores.get(id);

  if (!store) {
    store = createUserStore({ id, databaseName, storeName, scope, keyPath, getTime });
    stores.set(id, store);
  }

  return store;
};

/**
 * Get the store of the signed-in user in the database of the current repository, for records about
 * an entry, which are keyed with the collection name and the key of the entry’s draft backup.
 * @param {string} storeName Name of the store the data was in before it was kept apart.
 * @param {(record: any) => number} getTime Get the time a record was last changed.
 * @returns {UserStore | undefined} Store, or `undefined` if the backend has no database or nobody
 * is signed in.
 */
export const getRepositoryUserStore = (storeName, getTime) =>
  getUserStore(getBackupDatabaseName(backend.current), storeName, {
    keyPath: ['collectionName', 'slug'], // Composite key
    getTime,
  });
