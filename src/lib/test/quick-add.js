/**
 * Fixtures shared by the tests of the quick-add modules of the Relation field.
 */

/**
 * @import { Entry, EntryDraft, PendingEntry, UnpublishedEntry } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

/** @type {RelationField} */
export const fieldConfig = { name: 'tags', widget: 'relation', collection: 'tags' };
export const tagCollection = /** @type {any} */ ({ name: 'tags', _type: 'entry' });

/**
 * Build a pending entry.
 * @param {string} slug Slug.
 * @param {string} [collectionName] Collection name.
 * @returns {PendingEntry} Pending entry.
 */
export const createPending = (slug, collectionName = 'tags') => ({
  collectionName,
  entry: /** @type {Entry} */ ({ id: `id-${slug}`, slug, subPath: slug, locales: {} }),
  changes: [],
  savingAssets: [],
  values: [slug],
  source: /** @type {any} */ ({ currentValues: {}, files: {} }),
});

/**
 * Build a pending entry standing for an existing entry edited from a Relation field.
 * @param {string} slug Slug.
 * @param {string} [collectionName] Collection name.
 * @returns {PendingEntry} Pending entry.
 */
export const createPendingEdit = (slug, collectionName = 'tags') => {
  const pendingEntry = createPending(slug, collectionName);

  return { ...pendingEntry, baseEntry: { ...pendingEntry.entry } };
};

/**
 * Build an entry of the host’s pull request that a new tag rides along in.
 * @param {string} slug Slug of the tag.
 * @returns {UnpublishedEntry} Unpublished entry.
 */
export const createHostEntry = (slug) =>
  /** @type {any} */ ({
    workflow: {
      collectionName: 'posts',
      pullRequest: { branch: 'cms/posts/hello' },
      companions: [
        { collectionName: 'tags', entry: { id: `id-${slug}`, slug, subPath: slug, locales: {} } },
        { collectionName: 'authors', entry: { id: 'id-jane', slug: 'jane', locales: {} } },
      ],
    },
  });

/**
 * Build a parent draft.
 * @param {object} [options] Options.
 * @param {PendingEntry[]} [options.pendingEntries] Pending entries.
 * @param {Record<string, Record<string, any>>} [options.currentValues] Values keyed by locale.
 * @returns {EntryDraft} Draft.
 */
export const createParentDraft = ({ pendingEntries = [], currentValues = { en: {} } } = {}) =>
  /** @type {any} */ ({
    collection: { name: 'posts', _type: 'entry', _i18n: { defaultLocale: 'en' } },
    collectionName: 'posts',
    currentValues,
    expanderStates: { _: {} },
    pendingEntries,
  });
