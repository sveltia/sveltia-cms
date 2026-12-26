/**
 * Migration of the data stored in the browser before it was kept apart for each user. See
 * {@link getUserStore}.
 */

import { IndexedDB } from '@sveltia/utils/storage';

/**
 * Name of the store recording which user the data without an owner has gone to.
 */
export const LEGACY_OWNER_STORE_NAME = 'legacy-owner';

/**
 * Move the records of a store shared by everyone to the store of a user. Such records don’t say who
 * made them, so they go to the first user who signs in after the upgrade: in a browser used by one
 * person, as most are, that’s their own drafts. The trade-off is that in a shared browser, someone
 * else’s may go to whoever signs in first.
 *
 * The user is recorded before anything is moved, so that a migration that is interrupted, e.g. by
 * closing the tab, is only ever finished by the same user. Each record is removed from the shared
 * store once it has been stored in the user’s one, so none can be lost.
 * @param {object} args Arguments.
 * @param {string} args.databaseName Database name.
 * @param {string} args.storeName Name of the shared store.
 * @param {string} args.userStoreName Name of the user’s store.
 * @param {string} args.scope Key identifying the user.
 * @param {string[]} args.keyPath Key path of both stores.
 * @param {(record: any) => number} args.getTime Get the time a record was last changed, to keep the
 * newer one when the user’s store already has a record with the same key.
 */
export const adoptLegacyRecords = async ({
  databaseName,
  storeName,
  userStoreName,
  scope,
  keyPath,
  getTime,
}) => {
  /**
   * Move the records, unless they belong to another user.
   */
  const adopt = async () => {
    const owners = new IndexedDB(databaseName, LEGACY_OWNER_STORE_NAME);
    const owner = await owners.get('owner');

    if (owner === undefined) {
      await owners.set('owner', scope);
    } else if (owner !== scope) {
      return;
    }

    const legacyStore = new IndexedDB(databaseName, storeName, { keyPath });
    const userStore = new IndexedDB(databaseName, userStoreName, { keyPath });
    /** @type {any[]} */
    const records = await legacyStore.values();

    // A record that can’t be moved, e.g. because the storage is full, is left for the next time,
    // rather than keeping the others from being moved
    const results = await Promise.allSettled(
      records.map(async (record) => {
        const key = keyPath.map((property) => record[property]);
        const existing = await userStore.get(key);

        if (!existing || getTime(record) > getTime(existing)) {
          await userStore.put(record);
        }

        await legacyStore.delete(key);
      }),
    );

    results.forEach((result) => {
      if (result.status === 'rejected') {
        // eslint-disable-next-line no-console
        console.error(result.reason);
      }
    });
  };

  // Only one tab at a time, so two users can’t both be taken for the first one
  if (globalThis.navigator?.locks) {
    await globalThis.navigator.locks.request(`sveltia-cms.adopt:${databaseName}`, adopt);
  } else {
    await adopt();
  }
};
