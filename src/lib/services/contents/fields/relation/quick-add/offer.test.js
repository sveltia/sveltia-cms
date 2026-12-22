import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getRefEntries } from '$lib/services/contents/fields/relation/helpers';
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
  createHostEntry,
  createParentDraft,
  createPending,
  createPendingEdit,
  fieldConfig,
  tagCollection,
} from '$lib/test/quick-add';

import {
  getCreatableCollection,
  getPendingRefEntries,
  getRefEntriesWithPending,
  hasCreationRoom,
} from './offer';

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

describe('getCreatableCollection', () => {
  const draft = createParentDraft();

  beforeEach(() => {
    vi.mocked(getCollection).mockReturnValue(tagCollection);
    vi.mocked(isWorkflowDraft).mockReturnValue(false);
    vi.mocked(isWorkflowEnabled).mockReturnValue(false);
  });

  it('returns the referenced entry collection', () => {
    expect(getCreatableCollection({ fieldConfig, draft })).toBe(tagCollection);
    expect(getCollection).toHaveBeenCalledWith('tags');
    expect(isWorkflowDraft).toHaveBeenCalledWith(draft);
    expect(isWorkflowEnabled).toHaveBeenCalledWith(tagCollection);
  });

  it('returns nothing when the referenced collection is under Editorial Workflow', () => {
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();
  });

  it('returns nothing for a reference to a file', () => {
    expect(
      getCreatableCollection({ fieldConfig: { ...fieldConfig, file: 'cities' }, draft }),
    ).toBeUndefined();
    expect(getCollection).not.toHaveBeenCalled();
  });

  it('offers the collection while the entry is saved through Editorial Workflow', () => {
    // The new entry goes into the entry’s pull request, so the collection’s own review is kept
    // @see https://github.com/sveltia/sveltia-cms/issues/1112
    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(getCreatableCollection({ fieldConfig, draft })).toBe(tagCollection);
    expect(isWorkflowEnabled).not.toHaveBeenCalled();
  });

  it('returns nothing for the entry’s own collection while it’s saved through Editorial Workflow', () => {
    const postCollection = /** @type {any} */ ({ name: 'posts', _type: 'entry' });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getCollection).mockReturnValue(postCollection);
    expect(
      getCreatableCollection({ fieldConfig: { ...fieldConfig, collection: 'posts' }, draft }),
    ).toBeUndefined();

    vi.mocked(isWorkflowDraft).mockReturnValue(false);
    expect(
      getCreatableCollection({ fieldConfig: { ...fieldConfig, collection: 'posts' }, draft }),
    ).toBe(postCollection);
  });

  it('follows the host entry in a quick-add dialog', () => {
    const tagDraft = /** @type {EntryDraft} */ ({
      ...draft,
      collectionName: 'authors',
      quickAddHost: { collectionName: 'tags', workflow: true, entryIds: ['host'] },
    });

    // The dialog’s own draft would be saved through Editorial Workflow, but the host decides
    expect(getCreatableCollection({ fieldConfig, draft: tagDraft })).toBeUndefined();
    expect(isWorkflowDraft).not.toHaveBeenCalled();

    tagDraft.quickAddHost = { collectionName: 'posts', workflow: false, entryIds: ['host'] };
    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    expect(getCreatableCollection({ fieldConfig, draft: tagDraft })).toBeUndefined();
    expect(isWorkflowEnabled).toHaveBeenCalledWith(tagCollection);
  });

  it('returns nothing when the collection is missing or is not an entry collection', () => {
    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();

    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ name: 'tags', _type: 'file' }));
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();
  });

  it('returns nothing when entries can’t be created in the collection', () => {
    vi.mocked(getCollection).mockReturnValue({ ...tagCollection, create: false });
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();
  });

  it('returns nothing when the collection is read-only', () => {
    vi.mocked(getCollection).mockReturnValue({ ...tagCollection, readonly: true });
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();
  });

  it('returns nothing when the collection is hidden', () => {
    vi.mocked(getCollection).mockReturnValue({ ...tagCollection, hide: true });
    expect(getCreatableCollection({ fieldConfig, draft })).toBeUndefined();
  });
});

describe('hasCreationRoom', () => {
  beforeEach(() => {
    vi.mocked(getEntriesByCollection).mockReturnValue([]);
    /** @type {{ current: any[] }} */ (unpublishedEntries).current = [];
  });

  it('does not count the existing entries edited from the draft', () => {
    const collection = { ...tagCollection, limit: 2 };

    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ ([{}]));

    expect(
      hasCreationRoom({
        collection,
        draft: createParentDraft({ pendingEntries: [createPendingEdit('a')] }),
      }),
    ).toBe(true);
  });

  it('is always true without a limit', () => {
    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ ([{}, {}]));

    expect(hasCreationRoom({ collection: tagCollection, draft: createParentDraft() })).toBe(true);
  });

  it('counts the pending entries in the collection against the limit', () => {
    const collection = { ...tagCollection, limit: 3 };

    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ ([{}]));

    expect(
      hasCreationRoom({
        collection,
        draft: createParentDraft({ pendingEntries: [createPending('a'), createPending('b', 'x')] }),
      }),
    ).toBe(true);

    expect(
      hasCreationRoom({
        collection,
        draft: createParentDraft({ pendingEntries: [createPending('a'), createPending('b')] }),
      }),
    ).toBe(false);
  });

  it('counts a never-published draft in the collection against the limit', () => {
    const collection = { ...tagCollection, limit: 2 };

    /**
     * Build an entry in the collection.
     * @param {string} slug Slug.
     * @param {object} [workflow] Workflow properties of an unpublished entry.
     * @returns {any} Entry.
     */
    const entry = (slug, workflow) => ({
      slug,
      locales: { _default: { path: `tags/${slug}.md` } },
      ...(workflow ? { workflow } : {}),
    });

    vi.mocked(getEntriesByCollection).mockReturnValue([entry('a')]);
    /** @type {{ current: any[] }} */ (unpublishedEntries).current = [
      entry('b', { collectionName: 'tags' }),
      entry('c', { collectionName: 'posts' }),
    ];

    expect(hasCreationRoom({ collection, draft: createParentDraft() })).toBe(false);
  });

  it('counts a new entry riding along in another entry’s pull request against the limit', () => {
    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ ([{}]));
    /** @type {{ current: any[] }} */ (unpublishedEntries).current = [createHostEntry('svelte')];

    expect(
      hasCreationRoom({ collection: { ...tagCollection, limit: 2 }, draft: createParentDraft() }),
    ).toBe(false);
    expect(
      hasCreationRoom({ collection: { ...tagCollection, limit: 3 }, draft: createParentDraft() }),
    ).toBe(true);
  });

  it('counts a pending entry once after it has been saved to the pull request', () => {
    // The editor may stay open on the draft after the save, which still holds the entry
    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ ([{}]));
    /** @type {{ current: any[] }} */ (unpublishedEntries).current = [createHostEntry('svelte')];

    expect(
      hasCreationRoom({
        collection: { ...tagCollection, limit: 3 },
        draft: createParentDraft({ pendingEntries: [createPending('svelte')] }),
      }),
    ).toBe(true);
  });

  it('doesn’t count the collection’s index file against the limit', () => {
    const collection = { ...tagCollection, limit: 2 };

    // `_index` is the collection’s own page, so only one of the two files takes up a slot
    // @see https://github.com/sveltia/sveltia-cms/issues/1005
    vi.mocked(getEntriesByCollection).mockReturnValue(
      /** @type {any} */ ([{ _isIndexFile: true }, {}]),
    );

    expect(hasCreationRoom({ collection, draft: createParentDraft() })).toBe(true);
  });
});

describe('getPendingRefEntries', () => {
  it('returns the entries pending in the referenced collection', () => {
    const svelte = createPending('svelte');
    const react = createPending('react');
    const author = createPending('jane', 'authors');
    const draft = createParentDraft({ pendingEntries: [svelte, author, react] });

    expect(getPendingRefEntries({ draft, fieldConfig, refEntries: [] })).toEqual([
      svelte.entry,
      react.entry,
    ]);
  });

  it('leaves out an entry that has made it to the collection', () => {
    const svelte = createPending('svelte');
    const react = createPending('react');
    const draft = createParentDraft({ pendingEntries: [svelte, react] });

    expect(
      getPendingRefEntries({
        draft,
        fieldConfig,
        refEntries: [{ ...svelte.entry, commitDate: new Date() }],
      }),
    ).toEqual([react.entry]);
  });

  it('returns the entries an earlier save has committed to the pull request as well', () => {
    const react = createPending('react');
    const draft = createParentDraft({ pendingEntries: [react] });
    const hostEntry = createHostEntry('svelte');

    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);

    expect(getPendingRefEntries({ draft, fieldConfig, refEntries: [] })).toEqual([
      react.entry,
      hostEntry.workflow.companions?.[0].entry,
    ]);
    // The entry is looked up afresh, as a save or a reload may have replaced it
    expect(getUnpublishedEntryByBranch).toHaveBeenCalledWith('cms/posts/hello');

    // An entry that has been published along with the host is among the saved ones
    expect(
      getPendingRefEntries({
        draft,
        fieldConfig,
        refEntries: [/** @type {Entry} */ (hostEntry.workflow.companions?.[0].entry)],
      }),
    ).toEqual([react.entry]);

    // A pending entry saved to the pull request while the editor stays open is offered once
    const svelte = createPending('svelte');

    expect(
      getPendingRefEntries({
        draft: createParentDraft({ pendingEntries: [react, svelte] }),
        fieldConfig,
        refEntries: [],
      }),
    ).toEqual([react.entry, svelte.entry]);

    // The host entry may have left the store, e.g. once it has been published
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(undefined);

    expect(getPendingRefEntries({ draft, fieldConfig, refEntries: [] })).toEqual([react.entry]);
  });

  it('returns nothing without a draft', () => {
    expect(getPendingRefEntries({ draft: null, fieldConfig, refEntries: [] })).toEqual([]);
    expect(getPendingRefEntries({ draft: undefined, fieldConfig, refEntries: [] })).toEqual([]);
  });
});

describe('getRefEntriesWithPending', () => {
  it('appends the pending entries to the saved ones', () => {
    const svelte = createPending('svelte');
    const react = createPending('react');
    const saved = { ...svelte.entry, commitDate: new Date() };
    const draft = createParentDraft({ pendingEntries: [svelte, react] });

    vi.mocked(getRefEntries).mockReturnValue([saved]);

    expect(getRefEntriesWithPending({ draft, fieldConfig })).toEqual([saved, react.entry]);
    expect(getRefEntries).toHaveBeenCalledWith(fieldConfig);
  });

  it('offers an edited entry in place of its saved version', () => {
    const svelte = createPendingEdit('svelte');
    const react = createPending('react');
    const saved = { ...svelte.entry, commitDate: new Date() };
    const vue = createPending('vue').entry;

    const draft = createParentDraft({
      pendingEntries: [svelte, react, createPendingEdit('x', 'y')],
    });

    vi.mocked(getRefEntries).mockReturnValue([saved, vue]);

    expect(getRefEntriesWithPending({ draft, fieldConfig })).toEqual([
      svelte.entry,
      vue,
      react.entry,
    ]);
  });

  it('offers an entry an earlier save of the host entry has changed as it stands there', () => {
    const svelte = createPendingEdit('svelte');
    const react = createPendingEdit('react');
    const saved = [{ ...svelte.entry, commitDate: new Date() }, react.entry];
    const changedSvelte = { ...svelte.entry, slug: 'svelte-5' };
    const changedReact = { ...react.entry, slug: 'react-19' };
    const draft = createParentDraft({ pendingEntries: [react] });

    const hostEntry = /** @type {any} */ ({
      workflow: {
        pullRequest: { branch: 'cms/posts/hello' },
        companions: [
          { collectionName: 'tags', entry: changedSvelte, edited: true },
          { collectionName: 'tags', entry: changedReact, edited: true },
        ],
      },
    });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);
    vi.mocked(getRefEntries).mockReturnValue(saved);

    // An entry edited again since is offered as edited
    expect(getRefEntriesWithPending({ draft, fieldConfig })).toEqual([changedSvelte, react.entry]);
  });

  it('returns the saved entries as they are when nothing is pending', () => {
    const refEntries = [createPending('svelte').entry];

    vi.mocked(getRefEntries).mockReturnValue(refEntries);

    expect(getRefEntriesWithPending({ draft: null, fieldConfig })).toBe(refEntries);
  });
});
