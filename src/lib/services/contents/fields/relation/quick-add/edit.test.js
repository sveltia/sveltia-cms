import { beforeEach, describe, expect, it, vi } from 'vitest';

import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { isDraftModified } from '$lib/services/contents/draft';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import { buildDraft } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import { getReferencedPendingEntrySet } from '$lib/services/contents/draft/pending-entries';
import { compareEntries } from '$lib/services/contents/draft/save/conflict';
import { getField } from '$lib/services/contents/entry/fields';
import { isEntryReadonly } from '$lib/services/contents/entry/readonly';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getEntryOptions } from '$lib/services/contents/fields/relation/helpers';
import {
  findEditingUnpublishedEntry,
  getUnpublishedEntry,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryByDraft,
  isWorkflowDraft,
  isWorkflowEnabled,
  unpublishedEntries,
} from '$lib/services/workflow';
import {
  createParentDraft,
  createPending,
  createPendingEdit,
  fieldConfig,
  tagCollection,
} from '$lib/test/quick-add';

import {
  buildQuickAddDraft,
  canEditEntry,
  getEditableEntries,
  getEditingHostName,
  getEditTarget,
  isEditUnchanged,
  replaceEntryValues,
} from './edit';

/**
 * @import { Entry, EntryDraft, InternalEntryCollection } from '$lib/types/private';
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

vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getField: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/save/conflict', () => ({
  compareEntries: vi.fn(),
}));

vi.mock('$lib/services/contents/draft', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getDraftValues: vi.fn(),
  isDraftModified: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/backup/restore', () => ({
  restoreBackup: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/create', () => ({
  buildDraft: vi.fn(() => ({ id: 'built' })),
}));

vi.mock('$lib/services/contents/draft/create/default-value-providers', () => ({
  runDefaultValueProviders: vi.fn(),
}));

vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn(),
}));

vi.mock('$lib/services/contents/entry/readonly', () => ({
  isEntryReadonly: vi.fn(() => false),
}));

vi.mock('$lib/services/contents/draft/pending-entries', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getReferencedPendingEntrySet: vi.fn(),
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

describe('isEditUnchanged', () => {
  const inherited = createPendingEdit('react');

  const draft = /** @type {EntryDraft} */ (
    /** @type {any} */ ({ id: 'id-svelte', isNew: false, pendingEntries: [inherited] })
  );

  beforeEach(() => {
    vi.mocked(getReferencedPendingEntrySet).mockReturnValue(new Set([inherited]));
  });

  it('tells an existing entry left as it was', () => {
    const parentDraft = createParentDraft({ pendingEntries: [inherited] });

    vi.mocked(isDraftModified).mockReturnValue(false);
    expect(isEditUnchanged({ draft, parentDraft })).toBe(true);
    // The entries inherited from the parent are no change of the draft’s own
    expect(isDraftModified).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'id-svelte', pendingEntries: [] }),
    );

    vi.mocked(isDraftModified).mockReturnValue(true);
    expect(isEditUnchanged({ draft, parentDraft })).toBe(false);
  });

  it('takes an entry added from the draft’s own Relation fields as a change', () => {
    const own = createPendingEdit('vue');

    vi.mocked(isDraftModified).mockReturnValue(false);
    vi.mocked(getReferencedPendingEntrySet).mockReturnValue(new Set([inherited, own]));

    expect(
      isEditUnchanged({
        draft: /** @type {EntryDraft} */ ({ ...draft, pendingEntries: [inherited, own] }),
        parentDraft: createParentDraft({ pendingEntries: [inherited] }),
      }),
    ).toBe(false);
  });

  it('never takes a new entry, or one edited before, as unchanged', () => {
    vi.mocked(isDraftModified).mockReturnValue(false);

    expect(
      isEditUnchanged({
        draft: /** @type {EntryDraft} */ ({ ...draft, isNew: true }),
        parentDraft: createParentDraft(),
      }),
    ).toBe(false);
    expect(
      isEditUnchanged({
        draft,
        parentDraft: createParentDraft({ pendingEntries: [createPendingEdit('svelte')] }),
      }),
    ).toBe(false);
  });
});

describe('replaceEntryValues', () => {
  const previousEntry = /** @type {Entry} */ ({ id: 'svelte', slug: 'svelte', locales: {} });
  const entry = /** @type {Entry} */ ({ id: 'svelte', slug: 'svelte-js', locales: {} });
  const multipleFieldConfig = { ...fieldConfig, name: 'related', multiple: true };

  beforeEach(() => {
    vi.mocked(getEntryOptions).mockImplementation(({ locale, refEntry }) => [
      { label: refEntry.slug, value: `${locale}/${refEntry.slug}`, searchValue: '' },
    ]);
    // `tag` and the items of `related` and `items.*.tag` point at the `tags` collection, `category`
    // elsewhere
    vi.mocked(getField).mockImplementation(
      ({ keyPath }) =>
        /** @type {any} */ (
          keyPath === 'tag' || /^items\.\d+\.tag$/.test(keyPath)
            ? fieldConfig
            : /^related\.\d+$/.test(keyPath)
              ? multipleFieldConfig
              : keyPath === 'category'
                ? { ...fieldConfig, collection: 'categories' }
                : keyPath === 'title'
                  ? { name: 'title', widget: 'string' }
                  : undefined
        ),
    );
  });

  it('replaces the value of a single-value field in every locale', () => {
    const draft = createParentDraft({
      currentValues: { en: { tag: 'en/svelte' }, fr: { tag: 'fr/react' }, de: {} },
    });

    replaceEntryValues({
      draft,
      keyPath: 'tag',
      valueStoreKey: 'currentValues',
      fieldConfig,
      previousEntry,
      entry,
    });

    expect(draft.currentValues).toEqual({
      en: { tag: 'en/svelte-js' },
      fr: { tag: 'fr/react' },
      de: {},
    });
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'en',
      fieldConfig,
      refEntry: previousEntry,
      pendingEntries: draft.pendingEntries,
    });
  });

  it('replaces the values of every Relation field pointing at the collection', () => {
    const draft = createParentDraft({
      currentValues: {
        en: {
          title: 'en/svelte',
          tag: 'en/react',
          'related.0': 'en/react',
          'related.1': 'en/svelte',
          'items.0.tag': 'en/svelte',
          'items.0.other': 'en/svelte',
          category: 'en/svelte',
        },
      },
    });

    replaceEntryValues({
      draft,
      keyPath: 'tag',
      valueStoreKey: 'currentValues',
      fieldConfig,
      previousEntry,
      entry,
    });

    expect(draft.currentValues.en).toEqual({
      title: 'en/svelte',
      tag: 'en/react',
      'related.0': 'en/react',
      'related.1': 'en/svelte-js',
      'items.0.tag': 'en/svelte-js',
      'items.0.other': 'en/svelte',
      category: 'en/svelte',
    });
    // Each field’s values are worked out with its own configuration, once per locale
    expect(getEntryOptions).toHaveBeenCalledWith(
      expect.objectContaining({ fieldConfig: multipleFieldConfig, refEntry: previousEntry }),
    );
    expect(
      vi
        .mocked(getEntryOptions)
        .mock.calls.filter(([args]) => args.fieldConfig === fieldConfig && args.refEntry === entry),
    ).toHaveLength(1);
  });

  it('replaces the value of the field in the values of a rich text editor component', () => {
    const draft = /** @type {any} */ ({
      ...createParentDraft({ currentValues: { en: { tag: 'en/svelte' } } }),
      extraValues: {
        en: { 'tags.0': 'en/svelte', 'tags.1': 'en/react', label: 'en/svelte' },
        fr: { 'tags.0': 'fr/svelte' },
      },
    });

    replaceEntryValues({
      draft,
      keyPath: 'tags',
      valueStoreKey: 'extraValues',
      fieldConfig: { ...fieldConfig, multiple: true },
      previousEntry,
      entry,
    });

    expect(draft.extraValues).toEqual({
      en: { 'tags.0': 'en/svelte-js', 'tags.1': 'en/react', label: 'en/svelte' },
      fr: { 'tags.0': 'fr/svelte-js' },
    });
    // The entry’s own fields are updated as well
    expect(draft.currentValues.en.tag).toBe('en/svelte-js');

    const singleDraft = /** @type {any} */ ({
      ...createParentDraft(),
      extraValues: { en: { tag: 'en/svelte' } },
    });

    replaceEntryValues({
      draft: singleDraft,
      keyPath: 'tag',
      valueStoreKey: 'extraValues',
      fieldConfig,
      previousEntry,
      entry,
    });

    expect(singleDraft.extraValues.en.tag).toBe('en/svelte-js');
  });

  it('leaves the values alone if they have not changed, or cannot be paired', () => {
    const draft = createParentDraft({ currentValues: { en: { tag: 'en/svelte' } } });
    const args = { draft, keyPath: 'tag', valueStoreKey: /** @type {const} */ ('currentValues') };

    replaceEntryValues({ ...args, fieldConfig, previousEntry, entry: previousEntry });
    expect(draft.currentValues.en.tag).toBe('en/svelte');

    vi.mocked(getEntryOptions).mockImplementation(({ refEntry }) =>
      refEntry === entry ? [] : [{ label: 'Svelte', value: 'en/svelte', searchValue: '' }],
    );
    replaceEntryValues({ ...args, fieldConfig, previousEntry, entry });
    expect(draft.currentValues.en.tag).toBe('en/svelte');
  });
});

describe('canEditEntry', () => {
  const collection = { ...tagCollection, _file: {} };

  const entry = /** @type {Entry} */ ({
    id: 'id-svelte',
    slug: 'svelte',
    subPath: 'svelte',
    locales: {},
  });

  beforeEach(() => {
    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(isEntryReadonly).mockReturnValue(false);
    vi.mocked(isWorkflowDraft).mockReturnValue(false);
    vi.mocked(isWorkflowEnabled).mockReturnValue(false);
  });

  it('allows a new entry pending on the draft, as long as its values are kept', () => {
    const pendingEntry = createPending('svelte');

    // Even where an existing entry couldn’t be edited
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);

    expect(
      canEditEntry({
        fieldConfig,
        draft: createParentDraft({ pendingEntries: [pendingEntry] }),
        entry: pendingEntry.entry,
      }),
    ).toBe(true);

    const { source: _source, ...withoutSource } = pendingEntry;

    expect(
      canEditEntry({
        fieldConfig,
        draft: createParentDraft({ pendingEntries: [withoutSource] }),
        entry: pendingEntry.entry,
      }),
    ).toBe(false);
  });

  it('allows an existing entry saved on its own on the configured branch', () => {
    expect(canEditEntry({ fieldConfig, draft: createParentDraft(), entry })).toBe(true);
    expect(getCollection).toHaveBeenCalledWith('tags');
    expect(getUnpublishedEntry).toHaveBeenCalledWith({ collectionName: 'tags', subPath: 'svelte' });

    // Edited before
    const draft = createParentDraft({ pendingEntries: [createPendingEdit('svelte')] });

    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(true);
  });

  it('refuses an entry that cannot be saved on its own, or not along with the draft', () => {
    const draft = createParentDraft();

    expect(canEditEntry({ fieldConfig: { ...fieldConfig, file: 'x' }, draft, entry })).toBe(false);

    /** @type {any[]} */ ([
      undefined,
      { ...collection, _type: 'file' },
      { ...collection, _file: { arrayFile: true } },
      { ...collection, readonly: true },
    ]).forEach((_collection) => {
      vi.mocked(getCollection).mockReturnValue(_collection);
      expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);
    });

    // The collection’s index file, which has fields of its own
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({ ...collection, fields: [], index_file: true }),
    );
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(true);
    expect(canEditEntry({ fieldConfig, draft, entry: { ...entry, slug: '_index' } })).toBe(false);

    // A hidden collection isn’t meant to be edited
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ ...collection, hide: true }));
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);

    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(isEntryReadonly).mockReturnValue(true);
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);

    vi.mocked(isEntryReadonly).mockReturnValue(false);
    expect(
      canEditEntry({
        fieldConfig,
        draft,
        entry: /** @type {any} */ ({ ...entry, workflow: { status: 'pending_deletion' } }),
      }),
    ).toBe(false);
  });

  it('allows an entry of another collection to go into the pull request of the draft', () => {
    const draft = createParentDraft();

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    // Even if the collection uses the workflow, as it’s reviewed along with the draft
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(true);

    // An entry of the same collection couldn’t be told apart from the draft on the board
    vi.mocked(getCollection).mockReturnValue({ ...collection, name: 'posts' });
    expect(
      canEditEntry({ fieldConfig: { ...fieldConfig, collection: 'posts' }, draft, entry }),
    ).toBe(false);
  });

  it('refuses an entry that would skip the review, or another pull request changes', () => {
    const draft = createParentDraft();

    // Saved on the configured branch along with the draft
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);

    vi.mocked(isWorkflowEnabled).mockReturnValue(false);
    vi.mocked(getUnpublishedEntry).mockReturnValue(/** @type {any} */ ({}));
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);
    vi.mocked(getUnpublishedEntry).mockReturnValue(undefined);

    // Edited along with another entry
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(
      /** @type {any} */ ({ workflow: { pullRequest: { branch: 'cms/posts/other' } } }),
    );
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);
    expect(findEditingUnpublishedEntry).toHaveBeenCalledWith(entry);

    // Edited along with the draft by an earlier save
    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(
      /** @type {any} */ ({ workflow: { pullRequest: { branch: 'cms/posts/other' } } }),
    );
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(true);
  });

  it('refuses an entry changed on the configured branch since the pull request was opened', () => {
    const draft = createParentDraft();

    const hostEntry = /** @type {any} */ ({
      workflow: {
        pullRequest: { branch: 'cms/posts/hello', createdDate: new Date('2026-01-02T00:00:00Z') },
      },
    });

    /**
     * Check whether the entry last committed at the given date can be edited.
     * @param {string} date Commit date.
     * @returns {boolean} Result.
     */
    const canEditAt = (date) =>
      canEditEntry({ fieldConfig, draft, entry: { ...entry, commitDate: new Date(date) } });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(undefined);

    expect(canEditAt('2026-01-01T00:00:00Z')).toBe(true);
    expect(canEditAt('2026-01-03T00:00:00Z')).toBe(false);
    // Without the commit date, there’s nothing to tell
    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(true);

    // The pull request changes the entry already, so its branch has the entry as it is now
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(hostEntry);
    expect(canEditAt('2026-01-03T00:00:00Z')).toBe(true);
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(undefined);

    // So does an entry created in the pull request by an earlier save
    hostEntry.workflow.companions = [{ collectionName: 'tags', entry: { id: entry.id } }];
    expect(canEditAt('2026-01-03T00:00:00Z')).toBe(true);
    delete hostEntry.workflow.companions;

    // Without a pull request, the entry is saved on the configured branch
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(undefined);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(undefined);
    expect(canEditAt('2026-01-03T00:00:00Z')).toBe(true);

    // The pull request has gone in the meantime
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(undefined);
    expect(canEditAt('2026-01-03T00:00:00Z')).toBe(true);
  });

  it('refuses the entry being edited itself', () => {
    const draft = /** @type {EntryDraft} */ ({ ...createParentDraft(), id: 'id-svelte' });

    expect(canEditEntry({ fieldConfig, draft, entry })).toBe(false);

    const nestedDraft = /** @type {EntryDraft} */ ({
      ...createParentDraft(),
      id: 'other',
      // Being edited in a dialog the nested one was opened from
      quickAddHost: { collectionName: 'tags', workflow: false, entryIds: ['top', 'id-svelte'] },
    });

    expect(canEditEntry({ fieldConfig, draft: nestedDraft, entry })).toBe(false);
  });
});

describe('getEditableEntries', () => {
  const collection = { ...tagCollection, _file: {} };
  const svelte = /** @type {Entry} */ ({ id: 'id-svelte', slug: 'svelte', locales: {} });
  const react = /** @type {Entry} */ ({ id: 'id-react', slug: 'react', locales: {} });
  const other = /** @type {Entry} */ ({ id: 'id-other', slug: 'other', locales: {} });

  beforeEach(() => {
    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(isEntryReadonly).mockReturnValue(false);
    vi.mocked(isWorkflowDraft).mockReturnValue(false);
    vi.mocked(isWorkflowEnabled).mockReturnValue(false);
    vi.mocked(getEntryOptions).mockImplementation(({ refEntry }) =>
      refEntry === other
        ? // Goes by the same value as React, e.g. a shared title
          [{ label: 'React (other)', value: 'react', searchValue: '' }]
        : [{ label: refEntry.slug.toUpperCase(), value: refEntry.slug, searchValue: '' }],
    );
  });

  it('returns the selected entries that can be edited, by their value and label', () => {
    const draft = createParentDraft();

    const args = {
      draft,
      locale: 'en',
      fieldConfig,
      getTargetEntries: vi.fn(() => [svelte, react]),
    };

    expect(getEditableEntries({ ...args, currentValue: 'svelte' })).toEqual([
      { value: 'svelte', label: 'SVELTE', entry: svelte, target: fieldConfig },
    ]);
    expect(getEditableEntries({ ...args, currentValue: ['react', 'svelte', 'vue'] })).toEqual([
      { value: 'react', label: 'REACT', entry: react, target: fieldConfig },
      { value: 'svelte', label: 'SVELTE', entry: svelte, target: fieldConfig },
    ]);
    expect(getEntryOptions).toHaveBeenCalledWith({
      locale: 'en',
      fieldConfig,
      refEntry: svelte,
      pendingEntries: draft.pendingEntries,
    });
  });

  it('returns nothing without a value', () => {
    const args = {
      draft: createParentDraft(),
      locale: 'en',
      fieldConfig,
      getTargetEntries: vi.fn(() => [svelte]),
    };

    [undefined, null, '', []].forEach((currentValue) => {
      expect(getEditableEntries({ ...args, currentValue })).toEqual([]);
    });

    expect(getEntryOptions).not.toHaveBeenCalled();
  });

  it('leaves out a value matching more than one entry, and an entry that cannot be edited', () => {
    const draft = createParentDraft();

    const args = {
      draft,
      locale: 'en',
      fieldConfig,
      getTargetEntries: vi.fn(() => [svelte, react, other]),
    };

    expect(getEditableEntries({ ...args, currentValue: ['react', 'svelte'] })).toEqual([
      { value: 'svelte', label: 'SVELTE', entry: svelte, target: fieldConfig },
    ]);

    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(getEditableEntries({ ...args, currentValue: 'svelte' })).toEqual([]);
  });

  it('offers an entry going by more than one selected value once', () => {
    // E.g. two items of a list field used as the value
    vi.mocked(getEntryOptions).mockImplementation(({ refEntry }) =>
      ['a', 'b'].map((item) => ({
        label: `${refEntry.slug} ${item}`,
        value: `${refEntry.slug}-${item}`,
        searchValue: '',
      })),
    );

    expect(
      getEditableEntries({
        draft: createParentDraft(),
        locale: 'en',
        fieldConfig,
        getTargetEntries: vi.fn(() => [svelte]),
        currentValue: ['svelte-a', 'svelte-b'],
      }),
    ).toEqual([{ value: 'svelte-a', label: 'svelte a', entry: svelte, target: fieldConfig }]);
  });
});

describe('getEditTarget', () => {
  beforeEach(() => {
    allEntries.current = [];
    vi.mocked(compareEntries).mockReturnValue(undefined);
  });

  it('creates a new entry without an entry to edit', () => {
    expect(getEditTarget({ parentDraft: createParentDraft(), entry: undefined })).toEqual({
      changedSince: false,
    });
  });

  it('edits an existing entry from the version the field offers', () => {
    const { entry } = createPending('svelte');
    const parentDraft = createParentDraft({ pendingEntries: [createPending('react')] });

    expect(getEditTarget({ parentDraft, entry })).toEqual({
      baseEntry: entry,
      changedSince: false,
    });
  });

  it('opens a new pending entry again on its own', () => {
    const pendingEntry = createPending('svelte');
    const parentDraft = createParentDraft({ pendingEntries: [pendingEntry] });

    expect(getEditTarget({ parentDraft, entry: pendingEntry.entry })).toEqual({
      pendingEntry,
      changedSince: false,
    });
  });

  it('opens an edited entry again on top of its latest version, telling if it has changed', () => {
    const pendingEntry = createPendingEdit('svelte');
    const latest = /** @type {Entry} */ ({ ...pendingEntry.entry, locales: {} });
    const parentDraft = createParentDraft({ pendingEntries: [pendingEntry] });
    const args = { parentDraft, entry: pendingEntry.entry };

    allEntries.current = [latest];
    expect(getEditTarget(args)).toEqual({ pendingEntry, baseEntry: latest, changedSince: false });
    expect(compareEntries).toHaveBeenCalledWith(pendingEntry.baseEntry, latest);

    vi.mocked(compareEntries).mockReturnValue({ type: 'modified', canOverwrite: true });
    expect(getEditTarget(args).changedSince).toBe(true);

    // Deleted since, so it’s edited from the version it was edited from
    allEntries.current = [];
    expect(getEditTarget(args)).toEqual({
      pendingEntry,
      baseEntry: pendingEntry.baseEntry,
      changedSince: false,
    });
  });
});

describe('buildQuickAddDraft', () => {
  const collection = /** @type {InternalEntryCollection} */ ({ name: 'tags' });

  beforeEach(() => {
    allEntries.current = [];
    vi.mocked(compareEntries).mockReturnValue(undefined);
  });

  it('gives a new entry the values of the default value providers', async () => {
    const { signal } = new AbortController();
    const providerValues = { _default: { title: 'P' } };

    vi.mocked(runDefaultValueProviders).mockResolvedValueOnce(providerValues);

    await buildQuickAddDraft({
      collection,
      parentDraft: /** @type {EntryDraft} */ (createParentDraft()),
      signal,
    });

    expect(runDefaultValueProviders).toHaveBeenCalledWith({ collection, signal });
    expect(buildDraft).toHaveBeenLastCalledWith({ collection, initialPath: '', providerValues });
  });

  it('builds a new entry at the root of the collection folder', async () => {
    const parentDraft = /** @type {EntryDraft} */ ({ ...createParentDraft(), id: 'hello' });
    const { draft, changedSince } = await buildQuickAddDraft({ collection, parentDraft });

    expect(buildDraft).toHaveBeenCalledWith({ collection, initialPath: '' });
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(changedSince).toBe(false);
    expect(draft.id).toBe('built');
    expect(draft.pendingEntries).toEqual([]);
    expect(draft.quickAddHost?.entryIds).toEqual(['hello']);
  });

  it('builds an existing entry from its version, restoring the values it was added with', async () => {
    const pendingEntry = { ...createPending('svelte'), source: /** @type {any} */ ({ a: 1 }) };
    const parentDraft = createParentDraft({ pendingEntries: [pendingEntry] });
    const { entry } = createPending('react');

    await buildQuickAddDraft({ collection, parentDraft, entry });
    expect(buildDraft).toHaveBeenLastCalledWith({ collection, originalEntry: entry });

    const { draft } = await buildQuickAddDraft({
      collection,
      parentDraft,
      entry: pendingEntry.entry,
    });

    expect(draft.id).toBe(pendingEntry.entry.id);
    expect(restoreBackup).toHaveBeenCalledWith({ backup: { a: 1 }, draft });
    expect(draft.pendingEntries).toEqual([pendingEntry]);
    expect(draft.pendingEntries).not.toBe(parentDraft.pendingEntries);
  });
});

describe('getEditingHostName', () => {
  const draft = /** @type {EntryDraft} */ (
    /** @type {any} */ ({ isNew: false, originalEntry: { id: 'id-ada', slug: 'ada' } })
  );

  /**
   * Build the unpublished entry of a post.
   * @param {object} [workflow] Workflow properties.
   * @returns {any} Unpublished entry.
   */
  const createPostEntry = (workflow = {}) => ({
    slug: 'hello',
    locales: { _default: { content: { title: 'Hello' } } },
    workflow: { collectionName: 'posts', ...workflow },
  });

  beforeEach(() => {
    vi.mocked(getEntrySummary).mockReturnValue('Hello World');
  });

  it('returns nothing without an existing entry that another pull request changes', () => {
    expect(getEditingHostName(undefined)).toBeUndefined();
    expect(getEditingHostName(/** @type {any} */ ({ isNew: true }))).toBeUndefined();
    expect(getEditingHostName(/** @type {any} */ ({ isNew: false }))).toBeUndefined();
    expect(getEditingHostName(draft)).toBeUndefined();
    expect(findEditingUnpublishedEntry).toHaveBeenCalledWith(draft.originalEntry);
  });

  it('names the entry whose pull request changes the entry', () => {
    const posts = { name: 'posts', _type: 'entry' };

    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(createPostEntry());
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ (posts));
    expect(getEditingHostName(draft)).toBe('Hello World');
    expect(getEntrySummary).toHaveBeenCalledWith(posts, expect.objectContaining({ slug: 'hello' }));

    // A file of a file collection
    vi.mocked(findEditingUnpublishedEntry).mockReturnValue(
      createPostEntry({ collectionName: 'pages', fileName: 'home' }),
    );
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({
        name: 'pages',
        _type: 'file',
        _fileMap: { home: { name: 'home', label: 'Home Page' } },
      }),
    );
    expect(getEditingHostName(draft)).toBe('Home Page');

    // A collection removed from the configuration since leaves the slug to go by
    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(getEditingHostName(draft)).toBe('hello');
  });
});
