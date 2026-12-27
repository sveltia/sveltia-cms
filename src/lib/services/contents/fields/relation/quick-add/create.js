import { unique } from '@sveltia/utils/array';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getDraftValues } from '$lib/services/contents/draft';
import { getHostDraft } from '$lib/services/contents/draft/host-draft';
import {
  getNewPendingEntriesByCollection,
  getReferencedPendingEntrySet,
} from '$lib/services/contents/draft/pending-entries';
import {
  createSavingEntryData,
  removeDisabledLocales,
} from '$lib/services/contents/draft/save/changes';
import { assignSaveTimeValues } from '$lib/services/contents/draft/save/save-time';
import { getCanonicalSlug, getFillSlugOptions, getSlugs } from '$lib/services/contents/draft/slugs';
import { updateComputedValues } from '$lib/services/contents/draft/update/compute';
import { updateListFieldForLocales } from '$lib/services/contents/draft/update/list';
import {
  getEntryValues,
  getOwnedValues,
} from '$lib/services/contents/fields/relation/helpers/ownership';
import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';
import { renameIfNeeded } from '$lib/services/utils/file';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { getCompanionEntries } from '$lib/services/workflow';

/**
 * @import {
 * DraftValueStoreKey,
 * EntryDraft,
 * EntrySlugVariants,
 * InternalLocaleCode,
 * PendingEntry,
 * } from '$lib/types/private';
 * @import { FieldKeyPath, RelationField } from '$lib/types/public';
 */

/**
 * Determine the slugs of an entry to be added to the draft. The slug is made unique among the
 * entries in the collection, but the entries pending on the draft aren’t there yet, so a second
 * entry added with the same title would get the same slug — and overwrite the first one on save.
 * The default locale’s slug is renamed if it’s taken by a pending entry, along with the slugs that
 * derive from it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the entry to be added.
 * @param {PendingEntry[]} args.pendingEntries Entries pending on the draft being edited, apart
 * from an earlier version of the entry to be added, if it’s added again after a change.
 * @returns {EntrySlugVariants} Slugs.
 */
export const getPendingEntrySlugs = ({ draft, pendingEntries }) => {
  // A numbered slug comes after the ones the entries pending on the parent draft have taken
  const slugs = getSlugs({ draft, pendingEntries });
  const { defaultLocaleSlug, localizedSlugs, urlSlugs } = slugs;

  // The entries riding along in a pull request, this one’s or another’s, aren’t there either
  const pendingSlugs = [
    ...pendingEntries
      .filter((pendingEntry) => pendingEntry.collectionName === draft.collectionName)
      .map(({ entry }) => entry),
    ...getCompanionEntries(draft.collectionName),
  ].map(({ slug }) => slug);

  if (renameIfNeeded(defaultLocaleSlug, pendingSlugs) === defaultLocaleSlug) {
    return slugs;
  }

  // The new slug has to be free among the saved entries as well, which the slug above was made
  // unique against, but a renamed one wasn’t. A dot in a slug is part of the name rather than a
  // file extension, so the number goes at the end
  const renamedSlug = renameIfNeeded(
    defaultLocaleSlug,
    [...pendingSlugs, ...getEntriesByCollection(draft.collectionName).map(({ slug }) => slug)],
    { hasExtension: false },
  );

  const renamedLocalizedSlugs = localizedSlugs
    ? { ...localizedSlugs, [draft.defaultLocale]: renamedSlug }
    : undefined;

  // With the `slug_field` option, a URL slug that was the same as the default one follows it
  if (urlSlugs) {
    return {
      ...slugs,
      defaultLocaleSlug: renamedSlug,
      urlSlugs: Object.fromEntries(
        Object.entries(urlSlugs).map(([locale, slug]) => [
          locale,
          slug === defaultLocaleSlug ? renamedSlug : slug,
        ]),
      ),
    };
  }

  return {
    defaultLocaleSlug: renamedSlug,
    localizedSlugs: renamedLocalizedSlugs,
    canonicalSlug: getCanonicalSlug({
      draft,
      defaultLocaleSlug: renamedSlug,
      localizedSlugs: renamedLocalizedSlugs,
      fillSlugOptions: getFillSlugOptions({ draft }),
    }),
  };
};

/**
 * Turn the draft of an entry into a pending entry of the draft being edited: the entry is prepared
 * for saving the same way any entry is, and the file changes are held on the parent draft until
 * that one is saved. The draft can be a new entry, an entry already pending on the parent draft
 * that is opened again, or an existing entry being edited. The draft has to be valid; the caller
 * checks that, as it also reports the errors.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the entry to be added.
 * @param {EntryDraft} args.parentDraft Draft being edited.
 * @param {RelationField} args.fieldConfig Configuration of the Relation field the entry is added
 * from, which decides the values the entry goes by.
 * @returns {Promise<PendingEntry>} Pending entry.
 */
export const createPendingEntry = async ({ draft, parentDraft, fieldConfig }) => {
  const { id, isNew, collectionName, originalEntry } = draft;
  // The values the draft holds before they’re prepared for saving, blob URLs included, so the entry
  // can be opened again. Taken before the save-time values below are assigned, which the entry
  // gets anew when it’s added again
  const source = getDraftValues(draft);
  // An entry added again after a change takes the place of its earlier version
  const otherPendingEntries = parentDraft.pendingEntries.filter(({ entry }) => entry.id !== id);
  const newPendingEntries = getNewPendingEntriesByCollection(parentDraft, collectionName);
  const index = newPendingEntries.findIndex(({ entry }) => entry.id === id);
  // Each new entry takes the next order and number, the same way an entry saved on its own would.
  // One added again keeps its place among the others
  const offset = index > -1 ? index : newPendingEntries.length;

  // The dates are set when the entry is added rather than when it’s saved along with the parent,
  // which is when the changes were made
  assignSaveTimeValues(draft, offset);
  // A Compute field may refer to one of those values
  updateComputedValues(draft, { saving: true });

  // An existing entry keeps its slug; the slug editor isn’t offered for it in the dialog
  const slugs = isNew
    ? getPendingEntrySlugs({ draft, pendingEntries: otherPendingEntries })
    : getSlugs({ draft });

  // The `preSave` event hooks are called when the entry is actually saved, along with the parent
  const prepared = await createSavingEntryData({ draft, slugs, runPreSave: false });
  const { changes, savingAssets } = prepared;
  // The locales turned off have no file to save, so they’re left out of the entry the stores get
  const savingEntry = removeDisabledLocales(prepared.savingEntry);

  // The value can be localized, e.g. `{{locale}}/{{slug}}`, so collect it for every locale the
  // parent entry has
  // With companion files, the value can also be picked in the main file, which may have more
  // locales than the file being edited
  const locales = unique([
    ...Object.keys(getHostDraft(parentDraft).currentValues),
    ...Object.keys(parentDraft.currentValues),
  ]);

  const values = unique(
    locales.flatMap((locale) =>
      getEntryValues({
        fieldConfig,
        collectionName,
        locale,
        entry: savingEntry,
        pendingEntries: getUnlistedEntries(parentDraft, otherPendingEntries),
      }),
    ),
  );

  return {
    collectionName,
    entry: savingEntry,
    changes,
    savingAssets,
    values,
    ...(isNew || !originalEntry ? {} : { baseEntry: getSnapshot(originalEntry) }),
    source,
  };
};

/**
 * Check whether saving the given pending entry would move one of its files, e.g. when the path
 * template of the collection uses a field that has been changed. Moving an entry takes the entries
 * nested under it and the assets stored next to it along, and rewrites the entries referencing it,
 * which a save of the entry on its own does, but not one along with another entry.
 * @param {PendingEntry} pendingEntry Pending entry.
 * @returns {boolean} Result.
 */
export const isPendingEntryMoved = ({ baseEntry, changes }) =>
  !!baseEntry && changes.some(({ action }) => action === 'move');

/**
 * Take back the values assigned to the given draft when it was turned into the given pending entry,
 * e.g. the `auto_now` dates, if the entry isn’t added after all. They would otherwise count as a
 * change to the draft, so an entry put back as it was would be saved for nothing. A value is only
 * taken back while it’s still the one the entry was prepared with, so anything typed in the
 * meantime is kept.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the entry that wasn’t added.
 * @param {PendingEntry} args.pendingEntry Pending entry made from the draft.
 */
export const revertSaveTimeValues = ({ draft, pendingEntry: { entry, source } }) => {
  Object.entries(source?.currentValues ?? {}).forEach(([locale, valueMap]) => {
    const preparedValues = entry.locales[locale]?.content ?? {};
    const currentValueMap = draft.currentValues[locale];

    // The values are only ever assigned to the fields the draft already has
    Object.entries(valueMap).forEach(([keyPath, value]) => {
      if (
        currentValueMap[keyPath] !== value &&
        currentValueMap[keyPath] === preparedValues[keyPath]
      ) {
        currentValueMap[keyPath] = value;
      }
    });
  });
};

/**
 * Add the given pending entries to the draft being edited. An entry already pending there, which
 * has been opened again and changed, takes the place of its earlier version.
 * @param {EntryDraft} draft Draft being edited.
 * @param {PendingEntry[]} pendingEntries Pending entries to add.
 */
export const addPendingEntries = (draft, pendingEntries) => {
  pendingEntries.forEach((pendingEntry) => {
    const index = draft.pendingEntries.findIndex(({ entry }) => entry.id === pendingEntry.entry.id);

    if (index > -1) {
      draft.pendingEntries[index] = pendingEntry;
    } else {
      draft.pendingEntries.push(pendingEntry);
    }
  });
};

/**
 * Get the pending entries to carry over to the draft being edited from the draft of an entry that
 * is being added to it: the entries created or edited from the Relation fields of that entry with a
 * nested quick-add dialog, as long as the entry still refers to them. The ones the draft inherited
 * from the parent when it was started are already there, unless they’ve been changed since.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft of the entry being added.
 * @param {EntryDraft} args.parentDraft Draft being edited.
 * @returns {PendingEntry[]} Pending entries.
 */
export const getNestedPendingEntries = ({ draft, parentDraft }) => {
  const referenced = getReferencedPendingEntrySet(draft);

  return draft.pendingEntries
    .filter(
      (pendingEntry) =>
        referenced.has(pendingEntry) && !parentDraft.pendingEntries.includes(pendingEntry),
    )
    .map((pendingEntry) => getSnapshot(pendingEntry));
};

/**
 * Select the given pending entry in the Relation field it was added from, so the user doesn’t have
 * to pick it from the options after creating it.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Draft being edited.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the Relation field.
 * @param {DraftValueStoreKey} args.valueStoreKey Key to store the values in {@link EntryDraft}.
 * @param {RelationField} args.fieldConfig Field configuration.
 * @param {PendingEntry} args.pendingEntry Pending entry to select.
 */
export const selectPendingEntry = ({
  draft,
  locale,
  keyPath,
  valueStoreKey,
  fieldConfig,
  pendingEntry,
}) => {
  const { i18n, multiple, max } = fieldConfig;

  const args = {
    fieldConfig,
    collectionName: pendingEntry.collectionName,
    locale,
    // The same entries as the value the pending entry is saved for is worked out with
    pendingEntries: getUnlistedEntries(draft),
  };

  // An entry with list fields in its templates can have more than one value; take the first. If
  // they all belong to entries of an earlier collection, the field shows one of those, but the
  // entry is still selected by the value: it would otherwise be left out of the save, and what the
  // user has entered lost
  const [value] = [
    ...getOwnedValues({ ...args, entries: [pendingEntry.entry] }),
    ...getEntryValues({ ...args, entry: pendingEntry.entry }),
  ];

  if (value === undefined) {
    return;
  }

  if (!multiple) {
    // Writing the locale being edited is enough: the value store duplicates the value to the other
    // locales if the field is configured so
    draft[valueStoreKey][locale][keyPath] = value;

    return;
  }

  /**
   * Add the value to the list, unless it’s already there or the list is full.
   * @param {{ valueList: any[] }} args Arguments.
   */
  const manipulate = ({ valueList }) => {
    if (!valueList.includes(value) && (typeof max !== 'number' || valueList.length < max)) {
      valueList.push(value);
    }
  };

  updateListFieldForLocales({
    draft,
    locale,
    i18n,
    fieldConfig,
    valueStoreKey,
    keyPath,
    manipulate,
  });
};
