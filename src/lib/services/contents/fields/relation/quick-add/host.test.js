import { beforeEach, describe, expect, it, vi } from 'vitest';

import { allEntries } from '$lib/services/contents';
import { compareEntries } from '$lib/services/contents/draft/save/conflict';
import {
  findEditingUnpublishedEntry,
  getUnpublishedEntry,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryByDraft,
  isWorkflowDraft,
  unpublishedEntries,
} from '$lib/services/workflow';
import { createHostEntry, createParentDraft, createPending } from '$lib/test/quick-add';

import {
  compareWithLatest,
  getLatestEntry,
  getNestedQuickAddHost,
  getQuickAddHost,
  getUnlistedEntries,
} from './host';

/**
 * @import { Entry, EntryDraft } from '$lib/types/private';
 */

vi.mock('$lib/services/contents/draft/save/conflict', () => ({
  compareEntries: vi.fn(),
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

describe('getUnlistedEntries', () => {
  it('returns the entries pending on the draft without a pull request', () => {
    const pendingEntries = [createPending('react')];
    const draft = createParentDraft({ pendingEntries });

    expect(getUnlistedEntries(undefined)).toBeUndefined();
    expect(getUnlistedEntries(draft)).toBe(pendingEntries);
  });

  it('puts the entries in the pull request of the host entry before the pending ones', () => {
    const react = createPending('react');
    const vue = createPending('vue');
    const draft = createParentDraft({ pendingEntries: [react] });
    const hostEntry = createHostEntry('svelte');

    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);

    expect(getUnlistedEntries(draft)).toEqual([...(hostEntry.workflow.companions ?? []), react]);
    expect(getUnlistedEntries(draft, [vue])).toEqual([
      ...(hostEntry.workflow.companions ?? []),
      vue,
    ]);
  });
});

describe('getQuickAddHost', () => {
  it('returns the host a quick-add draft has been given', () => {
    const quickAddHost = {
      collectionName: 'posts',
      workflow: true,
      branch: 'cms/posts/hello',
      entryIds: ['hello'],
    };

    const draft = /** @type {EntryDraft} */ ({ ...createParentDraft(), quickAddHost });

    expect(getQuickAddHost(draft)).toBe(quickAddHost);
    expect(isWorkflowDraft).not.toHaveBeenCalled();
  });

  it('makes any other draft its own host', () => {
    const draft = /** @type {EntryDraft} */ ({ ...createParentDraft(), id: 'hello' });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(createHostEntry('svelte'));

    expect(getQuickAddHost(draft)).toEqual({
      collectionName: 'posts',
      workflow: true,
      branch: 'cms/posts/hello',
      entryIds: ['hello'],
    });
    expect(getUnpublishedEntryByDraft).toHaveBeenCalledWith(draft);

    vi.mocked(isWorkflowDraft).mockReturnValue(false);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(undefined);

    expect(getQuickAddHost(draft)).toEqual({
      collectionName: 'posts',
      workflow: false,
      branch: undefined,
      entryIds: ['hello'],
    });
  });
});

describe('getNestedQuickAddHost', () => {
  it('adds the entry being edited to the host it’s saved along with', () => {
    const draft = /** @type {EntryDraft} */ ({ ...createParentDraft(), id: 'hello' });

    expect(getNestedQuickAddHost(draft)).toEqual({
      collectionName: 'posts',
      workflow: false,
      branch: undefined,
      entryIds: ['hello'],
    });

    const quickAddHost = { collectionName: 'posts', workflow: false, entryIds: ['hello'] };

    const nestedDraft = /** @type {EntryDraft} */ ({
      ...createParentDraft(),
      id: 'ada',
      quickAddHost,
    });

    expect(getNestedQuickAddHost(nestedDraft)).toEqual({
      ...quickAddHost,
      entryIds: ['hello', 'ada'],
    });
  });
});

describe('getLatestEntry', () => {
  const published = /** @type {Entry} */ ({ id: 'id-svelte', slug: 'svelte', locales: {} });
  const changed = /** @type {Entry} */ ({ ...published, locales: { en: /** @type {any} */ ({}) } });

  beforeEach(() => {
    allEntries.current = [published];
  });

  it('returns the entry on the configured branch', () => {
    expect(getLatestEntry(createParentDraft(), 'id-svelte')).toBe(published);
    expect(getLatestEntry(createParentDraft(), 'id-other')).toBeUndefined();
  });

  it('returns the entry as an earlier save of the host entry has created or changed it', () => {
    const draft = createParentDraft();

    const hostEntry = /** @type {any} */ ({
      workflow: {
        pullRequest: { branch: 'cms/posts/hello' },
        companions: [
          // A new entry an earlier save has created can be edited again too
          { collectionName: 'tags', entry: { ...published, id: 'id-new' } },
          { collectionName: 'tags', entry: changed, edited: true },
        ],
      },
    });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(hostEntry);
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(hostEntry);
    expect(getLatestEntry(draft, 'id-svelte')).toBe(changed);
    expect(getUnpublishedEntryByBranch).toHaveBeenCalledWith('cms/posts/hello');
    expect(getLatestEntry(draft, 'id-new')).toEqual({ ...published, id: 'id-new' });

    // Without companions
    vi.mocked(getUnpublishedEntryByBranch).mockReturnValue(
      /** @type {any} */ ({ workflow: { pullRequest: { branch: 'cms/posts/hello' } } }),
    );
    expect(getLatestEntry(draft, 'id-svelte')).toBe(published);
  });

  it('compares a version with the latest one', () => {
    vi.mocked(compareEntries).mockReturnValue(undefined);
    expect(compareWithLatest(createParentDraft(), published)).toBeUndefined();
    expect(compareEntries).toHaveBeenCalledWith(published, published);

    allEntries.current = [];
    compareWithLatest(createParentDraft(), published);
    expect(compareEntries).toHaveBeenLastCalledWith(published, undefined);
  });
});
