import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getDraftValues } from '$lib/services/contents/draft';
import { getReferencedPendingEntrySet } from '$lib/services/contents/draft/pending-entries';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { assignManualSortOrder } from '$lib/services/contents/draft/save/sort-order';
import { getCanonicalSlug, getFillSlugOptions, getSlugs } from '$lib/services/contents/draft/slugs';
import { updateComputedValues } from '$lib/services/contents/draft/update/compute';
import { assignAutoNowValues } from '$lib/services/contents/fields/date-time/auto-now';
import { assignAutoIncrementValues } from '$lib/services/contents/fields/number/auto-increment';
import { getEntryOptions } from '$lib/services/contents/fields/relation/helpers';
import {
  findEditingUnpublishedEntry,
  getUnpublishedEntry,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryByDraft,
  unpublishedEntries,
} from '$lib/services/workflow';
import {
  createHostEntry,
  createParentDraft,
  createPending,
  createPendingEdit,
  fieldConfig,
} from '$lib/test/quick-add';

import {
  addPendingEntries,
  createPendingEntry,
  getNestedPendingEntries,
  getPendingEntrySlugs,
  isPendingEntryMoved,
  revertSaveTimeValues,
  selectPendingEntry,
} from './create';

/**
 * @import { Entry, EntryDraft } from '$lib/types/private';
 */

vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
  // The real one drops the collection’s index file, which it tells by the entry’s path; here a
  // test marks that entry with `_isIndexFile` instead
  countCollectionEntries: vi.fn(
    (_collectionName, entries) =>
      entries.filter((/** @type {any} */ { _isIndexFile }) => !_isIndexFile).length,
  ),
}));

vi.mock('$lib/services/contents/fields/date-time/auto-now', () => ({
  assignAutoNowValues: vi.fn(),
}));

vi.mock('$lib/services/contents/draft', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getDraftValues: vi.fn(),
  isDraftModified: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/pending-entries', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getReferencedPendingEntrySet: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/save/changes', async (importOriginal) => ({
  createSavingEntryData: vi.fn(),
  removeDisabledLocales: /** @type {any} */ (await importOriginal()).removeDisabledLocales,
}));

vi.mock('$lib/services/contents/draft/save/sort-order', () => ({
  assignManualSortOrder: vi.fn(),
}));

vi.mock('$lib/services/contents/fields/number/auto-increment', () => ({
  assignAutoIncrementValues: vi.fn(),
}));

// The drafts here have no values to sort
vi.mock('$lib/services/contents/fields/list/sort-draft', () => ({
  sortDraftLists: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/update/compute', () => ({
  updateComputedValues: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/slugs', () => ({
  getCanonicalSlug: vi.fn(),
  getFillSlugOptions: vi.fn(() => ({ content: {} })),
  getSlugs: vi.fn(),
}));

vi.mock('$lib/services/contents/fields/relation/helpers', () => ({
  getEntryOptions: vi.fn(),
  getRefEntries: vi.fn(() => []),
}));

// `mergeUnpublishedEntries` is a pure helper and is used as is, and so is `getCompanionEntries`,
// pointed at the store mocked here
vi.mock('$lib/services/workflow', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());
  const store = { current: [] };

  return {
    ...original,
    findEditingUnpublishedEntry: vi.fn(),
    getCompanionEntries: vi.fn((collectionName, entries = store.current) =>
      original.getCompanionEntries(collectionName, entries),
    ),
    getEditedCompanionEntries: vi.fn((collectionName, entries = store.current) =>
      original.getEditedCompanionEntries(collectionName, entries),
    ),
    getUnpublishedEntry: vi.fn(),
    getUnpublishedEntryByBranch: vi.fn(),
    getUnpublishedEntryByDraft: vi.fn(),
    isWorkflowDraft: vi.fn(() => false),
    isWorkflowEnabled: vi.fn(() => false),
    unpublishedEntries: store,
  };
});

beforeEach(() => {
  vi.mocked(findEditingUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getUnpublishedEntry).mockReturnValue(undefined);
  vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(undefined);
  vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(undefined);
  /** @type {{ current: any[] }} */ (unpublishedEntries).current = [];
});

describe('getPendingEntrySlugs', () => {
  const draft = /** @type {EntryDraft} */ (
    /** @type {any} */ ({ collectionName: 'tags', defaultLocale: 'en' })
  );

  beforeEach(() => {
    vi.mocked(getEntriesByCollection).mockReturnValue([]);
  });

  it('returns the slugs as they are when nothing pending takes them', () => {
    const slugs = {
      defaultLocaleSlug: 'svelte',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    };

    vi.mocked(getSlugs).mockReturnValue(slugs);

    expect(getPendingEntrySlugs({ draft, pendingEntries: [] })).toBe(slugs);
    expect(
      getPendingEntrySlugs({
        draft,
        pendingEntries: [createPending('react')],
      }),
    ).toBe(slugs);
    expect(getCanonicalSlug).not.toHaveBeenCalled();
  });

  it('numbers the slug after the entries pending on the parent draft', () => {
    const pendingEntries = [createPending('react')];

    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: '1',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });

    getPendingEntrySlugs({ draft, pendingEntries });

    expect(getSlugs).toHaveBeenCalledWith({ draft, pendingEntries });
  });

  it('renames the slug taken by a pending entry', () => {
    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: 'svelte',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });
    vi.mocked(getCanonicalSlug).mockReturnValue(undefined);

    expect(
      getPendingEntrySlugs({
        draft,
        pendingEntries: [createPending('svelte'), createPending('svelte-1')],
      }),
    ).toEqual({
      defaultLocaleSlug: 'svelte-2',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });
  });

  it('numbers a slug with a dot at the end rather than before the dot', () => {
    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: 'release-2.0',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });
    vi.mocked(getCanonicalSlug).mockReturnValue(undefined);

    expect(
      getPendingEntrySlugs({
        draft,
        pendingEntries: [createPending('release-2.0')],
      }).defaultLocaleSlug,
    ).toBe('release-2.0-1');
  });

  it('renames the slug taken by a new entry riding along in a pull request', () => {
    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: 'svelte',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });
    vi.mocked(getCanonicalSlug).mockReturnValue(undefined);
    /** @type {{ current: any[] }} */ (unpublishedEntries).current = [createHostEntry('svelte')];

    expect(getPendingEntrySlugs({ draft, pendingEntries: [] }).defaultLocaleSlug).toBe('svelte-1');
  });

  it('does not rename the slug to one taken by a saved entry', () => {
    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: 'svelte',
      localizedSlugs: undefined,
      canonicalSlug: undefined,
    });
    vi.mocked(getCanonicalSlug).mockReturnValue(undefined);
    vi.mocked(getEntriesByCollection).mockReturnValue([
      /** @type {Entry} */ ({ id: 'saved', slug: 'svelte-1', subPath: 'svelte-1', locales: {} }),
    ]);

    expect(
      getPendingEntrySlugs({
        draft,
        pendingEntries: [createPending('svelte')],
      }).defaultLocaleSlug,
    ).toBe('svelte-2');
    expect(getEntriesByCollection).toHaveBeenCalledWith('tags');
  });

  it('renames the localized and canonical slugs along with the default one', () => {
    vi.mocked(getSlugs).mockReturnValue({
      defaultLocaleSlug: 'svelte',
      localizedSlugs: { en: 'svelte', fr: 'svelte-fr' },
      canonicalSlug: 'svelte',
    });
    vi.mocked(getCanonicalSlug).mockReturnValue('svelte-1');

    const result = getPendingEntrySlugs({
      draft,
      pendingEntries: [createPending('svelte')],
    });

    expect(result).toEqual({
      defaultLocaleSlug: 'svelte-1',
      localizedSlugs: { en: 'svelte-1', fr: 'svelte-fr' },
      canonicalSlug: 'svelte-1',
    });
    expect(getCanonicalSlug).toHaveBeenCalledWith({
      draft,
      defaultLocaleSlug: 'svelte-1',
      localizedSlugs: { en: 'svelte-1', fr: 'svelte-fr' },
      fillSlugOptions: { content: {} },
    });
    expect(getFillSlugOptions).toHaveBeenCalledWith({ draft });
  });
});

describe('createPendingEntry', () => {
  const draft = /** @type {EntryDraft} */ (
    /** @type {any} */ ({
      id: 'new',
      isNew: true,
      collectionName: 'tags',
      defaultLocale: 'en',
      collection: { _type: 'entry' },
    })
  );

  const source = /** @type {any} */ ({ currentValues: { en: { title: 'Svelte' } }, files: {} });

  const savingEntry = /** @type {Entry} */ ({
    id: 'new',
    slug: 'svelte',
    subPath: 'svelte',
    locales: { en: { slug: 'svelte', path: 'tags/svelte.md', content: { title: 'Svelte' } } },
  });

  const changes = [{ action: 'create', path: 'tags/svelte.md', data: 'title: Svelte' }];
  const savingAssets = [{ path: 'uploads/image.png' }];

  const slugs = {
    defaultLocaleSlug: 'svelte',
    localizedSlugs: undefined,
    canonicalSlug: undefined,
  };

  beforeEach(() => {
    vi.mocked(getDraftValues).mockReturnValue(source);
    vi.mocked(getSlugs).mockReturnValue(slugs);
    vi.mocked(createSavingEntryData).mockResolvedValue(
      /** @type {any} */ ({ savingEntry, changes, savingAssets }),
    );
    vi.mocked(getEntryOptions).mockImplementation(({ locale }) => [
      { label: 'Svelte', value: `${locale}/svelte`, searchValue: 'Svelte' },
      { label: 'Svelte', value: 'svelte', searchValue: 'Svelte' },
    ]);
  });

  it('prepares the entry for saving and collects the values it goes by', async () => {
    const parentDraft = createParentDraft({
      pendingEntries: [createPending('react')],
      currentValues: { en: {}, fr: {} },
    });

    const result = await createPendingEntry({ draft, parentDraft, fieldConfig });

    expect(assignManualSortOrder).toHaveBeenCalledWith(draft, 1);
    expect(assignAutoIncrementValues).toHaveBeenCalledWith(draft, 1);
    expect(assignAutoNowValues).toHaveBeenCalledWith(draft);
    // A Compute field referring to a value assigned above is resolved before the entry is saved
    expect(updateComputedValues).toHaveBeenCalledWith(draft, { saving: true });
    expect(vi.mocked(updateComputedValues).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(assignAutoNowValues).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(updateComputedValues).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createSavingEntryData).mock.invocationCallOrder[0],
    );
    // The `preSave` event hooks are held back until the entry is committed with the parent
    expect(createSavingEntryData).toHaveBeenCalledWith({ draft, slugs, runPreSave: false });
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'en',
      fieldConfig,
      refEntry: savingEntry,
      pendingEntries: parentDraft.pendingEntries,
    });
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'fr',
      fieldConfig,
      refEntry: savingEntry,
      pendingEntries: parentDraft.pendingEntries,
    });
    expect(result).toEqual({
      collectionName: 'tags',
      entry: savingEntry,
      changes,
      savingAssets,
      values: ['en/svelte', 'svelte', 'fr/svelte'],
      source,
    });
    expect(result).not.toHaveProperty('baseEntry');
    expect(getDraftValues).toHaveBeenCalledWith(draft);
  });

  it('keeps the place of a pending entry added again, leaving its earlier version out', async () => {
    const react = createPending('react');
    const earlier = { ...createPending('svelte'), entry: { ...savingEntry } };
    const vue = createPending('vue');
    const parentDraft = createParentDraft({ pendingEntries: [react, earlier, vue] });

    await createPendingEntry({ draft, parentDraft, fieldConfig });

    expect(assignManualSortOrder).toHaveBeenCalledWith(draft, 1);
    expect(assignAutoIncrementValues).toHaveBeenCalledWith(draft, 1);
    expect(getSlugs).toHaveBeenCalledWith({ draft, pendingEntries: [react, vue] });
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'en',
      fieldConfig,
      refEntry: savingEntry,
      pendingEntries: [react, vue],
    });
  });

  it('prepares an existing entry with its own slug, along with the version it was edited from', async () => {
    const originalEntry = { ...savingEntry, locales: {} };

    const existingDraft = /** @type {EntryDraft} */ (
      /** @type {any} */ ({ ...draft, id: 'new', isNew: false, originalEntry })
    );

    const parentDraft = createParentDraft({
      pendingEntries: [createPending('react'), createPendingEdit('vue')],
    });

    const result = await createPendingEntry({ draft: existingDraft, parentDraft, fieldConfig });

    expect(assignManualSortOrder).not.toHaveBeenCalled();
    // The edited entry already has its number, so only the new one counts
    expect(assignAutoIncrementValues).toHaveBeenCalledWith(existingDraft, 1);
    expect(getSlugs).toHaveBeenCalledWith({ draft: existingDraft });
    expect(result.baseEntry).toEqual(originalEntry);
    expect(result.baseEntry).not.toBe(originalEntry);
  });

  it('leaves the locales turned off out of the entry', async () => {
    vi.mocked(createSavingEntryData).mockResolvedValue(
      /** @type {any} */ ({
        // A locale turned off only carries the path its file would have
        savingEntry: { ...savingEntry, locales: { ...savingEntry.locales, fr: { path: 'x.md' } } },
        changes,
        savingAssets,
      }),
    );

    const parentDraft = createParentDraft({ currentValues: { en: {} } });
    const result = await createPendingEntry({ draft, parentDraft, fieldConfig });

    expect(result.entry).toEqual(savingEntry);
  });
});

describe('isPendingEntryMoved', () => {
  it('tells whether an existing entry would be moved', () => {
    const edit = createPendingEdit('svelte');
    const move = /** @type {any} */ ({ action: 'move', path: 'b.md', previousPath: 'a.md' });
    const update = /** @type {any} */ ({ action: 'update', path: 'a.md' });

    expect(isPendingEntryMoved({ ...edit, changes: [update] })).toBe(false);
    expect(isPendingEntryMoved({ ...edit, changes: [update, move] })).toBe(true);
    // A new entry is only ever created
    expect(isPendingEntryMoved({ ...createPending('svelte'), changes: [move] })).toBe(false);
  });
});

describe('revertSaveTimeValues', () => {
  it('puts back the values assigned when the entry was prepared for saving', () => {
    const pendingEntry = {
      ...createPendingEdit('svelte'),
      entry: /** @type {Entry} */ ({
        id: 'id-svelte',
        slug: 'svelte',
        subPath: 'svelte',
        locales: {
          en: /** @type {any} */ ({
            content: { title: 'Svelte', date: '2026-11-02', note: 'Old', body: 'Hi' },
          }),
        },
      }),
      source: /** @type {any} */ ({
        currentValues: { en: { title: 'Svelte', date: '', note: 'Old', body: 'Hi' }, fr: {} },
      }),
    };

    const draft = /** @type {EntryDraft} */ (
      /** @type {any} */ ({
        // `note` has been typed in while the entry was being prepared
        currentValues: {
          en: { title: 'Svelte', date: '2026-11-02', note: 'New', body: 'Hi' },
          fr: {},
        },
      })
    );

    revertSaveTimeValues({ draft, pendingEntry });
    expect(draft.currentValues).toEqual({
      en: { title: 'Svelte', date: '', note: 'New', body: 'Hi' },
      fr: {},
    });

    // Nothing to put back without the values
    const { source: _source, ...withoutSource } = createPendingEdit('svelte');

    revertSaveTimeValues({ draft, pendingEntry: withoutSource });
    expect(draft.currentValues.en.date).toBe('');
  });
});

describe('addPendingEntries', () => {
  it('adds new entries and replaces the earlier versions of the others', () => {
    const react = createPending('react');
    const svelte = createPending('svelte');
    const draft = createParentDraft({ pendingEntries: [react, svelte] });
    const changedReact = { ...createPending('react'), values: ['changed'] };
    const vue = createPending('vue');

    addPendingEntries(draft, [changedReact, vue]);

    expect(draft.pendingEntries).toEqual([changedReact, svelte, vue]);
    expect(draft.pendingEntries[0]).toBe(changedReact);
  });
});

describe('getNestedPendingEntries', () => {
  it('returns an inherited entry changed in the draft', () => {
    const inherited = createPending('react');
    const changed = { ...createPending('react'), values: ['changed'] };
    const draft = createParentDraft({ pendingEntries: [changed] });
    const parentDraft = createParentDraft({ pendingEntries: [inherited] });

    vi.mocked(getReferencedPendingEntrySet).mockReturnValue(new Set([changed]));
    expect(getNestedPendingEntries({ draft, parentDraft })).toEqual([changed]);
  });

  it('returns the entries the draft added on its own, as long as they are referenced', () => {
    const inherited = createPending('react');
    const own = createPending('svelte');
    const draft = createParentDraft({ pendingEntries: [inherited, own] });
    const parentDraft = createParentDraft({ pendingEntries: [inherited] });

    vi.mocked(getReferencedPendingEntrySet).mockReturnValue(new Set([inherited, own]));
    expect(getNestedPendingEntries({ draft, parentDraft })).toEqual([own]);
    expect(getReferencedPendingEntrySet).toHaveBeenCalledWith(draft);

    // Deselected in the draft
    vi.mocked(getReferencedPendingEntrySet).mockReturnValue(new Set([inherited]));
    expect(getNestedPendingEntries({ draft, parentDraft })).toEqual([]);
  });
});

describe('selectPendingEntry', () => {
  const pendingEntry = createPending('svelte');

  beforeEach(() => {
    vi.mocked(getEntryOptions).mockReturnValue([
      { label: 'Svelte', value: 'svelte', searchValue: 'Svelte' },
    ]);
  });

  it('sets the value of a single-value field in the locale being edited', () => {
    const draft = createParentDraft({ currentValues: { en: { tag: '' }, fr: { tag: '' } } });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tag',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, name: 'tag' },
      pendingEntry,
    });

    expect(draft.currentValues.en.tag).toBe('svelte');
    expect(draft.currentValues.fr.tag).toBe('');
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'en',
      fieldConfig: { ...fieldConfig, name: 'tag' },
      refEntry: pendingEntry.entry,
      pendingEntries: draft.pendingEntries,
    });
  });

  it('resolves the value against the entries in the pull request of the host entry', () => {
    const draft = createParentDraft({ currentValues: { en: { tag: '' } } });
    const hostEntry = createHostEntry('react');

    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tag',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, name: 'tag' },
      pendingEntry,
    });

    expect(getEntryOptions).toHaveBeenCalledWith(
      expect.objectContaining({ pendingEntries: hostEntry.workflow.companions }),
    );
  });

  it('adds the value to a multiple-value field', () => {
    const draft = createParentDraft({ currentValues: { en: { title: 'Hi', 'tags.0': 'react' } } });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tags',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, multiple: true },
      pendingEntry,
    });

    expect(draft.currentValues.en).toEqual({ title: 'Hi', 'tags.0': 'react', 'tags.1': 'svelte' });
  });

  it('adds the value to every locale of a duplicated field', () => {
    const draft = createParentDraft({ currentValues: { en: {}, fr: {} } });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tags',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, multiple: true, i18n: 'duplicate' },
      pendingEntry,
    });

    expect(draft.currentValues.en).toEqual({ 'tags.0': 'svelte' });
    expect(draft.currentValues.fr).toEqual({ 'tags.0': 'svelte' });
  });

  it('localizes a locale-prefixed value for every locale of a duplicated field', () => {
    vi.mocked(getEntryOptions).mockReturnValue([
      { label: 'Svelte', value: 'en/svelte', searchValue: 'Svelte' },
    ]);

    const draft = createParentDraft({
      currentValues: { en: { 'tags.0': 'en/react' }, fr: { 'tags.0': 'fr/react' } },
    });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tags',
      valueStoreKey: 'currentValues',
      fieldConfig: {
        ...fieldConfig,
        multiple: true,
        i18n: 'duplicate',
        value_field: '{{locale}}/{{slug}}',
      },
      pendingEntry,
    });

    expect(draft.currentValues.en).toEqual({ 'tags.0': 'en/react', 'tags.1': 'en/svelte' });
    expect(draft.currentValues.fr).toEqual({ 'tags.0': 'fr/react', 'tags.1': 'fr/svelte' });
  });

  it('leaves a list alone when the value is there or the list is full', () => {
    const draft = createParentDraft({
      currentValues: { en: { 'tags.0': 'svelte' }, fr: { 'tags.0': 'react' } },
    });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tags',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, multiple: true },
      pendingEntry,
    });
    expect(draft.currentValues.en).toEqual({ 'tags.0': 'svelte' });

    selectPendingEntry({
      draft,
      locale: 'fr',
      keyPath: 'tags',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, multiple: true, max: 1 },
      pendingEntry,
    });
    expect(draft.currentValues.fr).toEqual({ 'tags.0': 'react' });
  });

  it('does nothing when the entry has no value', () => {
    vi.mocked(getEntryOptions).mockReturnValue([]);

    const draft = createParentDraft({ currentValues: { en: { tag: '' } } });

    selectPendingEntry({
      draft,
      locale: 'en',
      keyPath: 'tag',
      valueStoreKey: 'currentValues',
      fieldConfig: { ...fieldConfig, name: 'tag' },
      pendingEntry,
    });

    expect(draft.currentValues.en.tag).toBe('');
  });
});
