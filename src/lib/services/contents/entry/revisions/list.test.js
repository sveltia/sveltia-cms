// @ts-nocheck

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isDraftModified } from '$lib/services/contents/draft';
import { fetchRevision } from '$lib/services/contents/entry/revisions/fetch';

import { RevisionList } from './list.svelte';

vi.mock('$lib/services/contents/draft', () => ({ isDraftModified: vi.fn(() => false) }));
vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({ fetchRevision: vi.fn() }));

const commits = [
  { sha: 'c3', message: 'Third' },
  { sha: 'c2', message: 'Second' },
  { sha: 'c1', message: 'First' },
];

const savedEntry = {
  id: 'posts/hello',
  locales: { en: { slug: 'hello', path: 'content/posts/hello.md', content: { title: 'Third' } } },
};

/**
 * Create a revision of the entry with the given title.
 * @param {string} title Title.
 * @returns {any} Revision.
 */
const createRevision = (title) => ({
  entry: { ...savedEntry, locales: { en: { ...savedEntry.locales.en, content: { title } } } },
  files: {},
  deleted: false,
  unparsable: false,
});

const unpublishedEntry = {
  ...savedEntry,
  workflow: {
    pullRequest: {
      author: { name: 'Ada', login: 'ada', email: 'ada@example.com' },
      updatedDate: new Date('2026-12-20T10:00:00Z'),
    },
  },
};

const draft = {
  originalEntry: savedEntry,
  collection: { name: 'posts' },
  fields: [{ name: 'title' }],
  currentLocales: { en: true },
  currentValues: { en: { title: 'Edited' } },
};

/**
 * Create a list of the given commits.
 * @param {any[]} [list] Commits, newest first.
 * @param {any} [currentDraft] Draft.
 * @returns {RevisionList} List.
 */
const createList = (list = commits, currentDraft = draft) =>
  new RevisionList({
    /**
     * Get the draft.
     * @returns {any} Draft.
     */
    getDraft: () => currentDraft,
    /**
     * Get the commits.
     * @returns {any[]} Commits.
     */
    getCommits: () => list,
  });

beforeEach(() => {
  vi.mocked(isDraftModified).mockReturnValue(false);
  vi.mocked(fetchRevision).mockImplementation(async ({ sha }) =>
    createRevision({ c1: 'First', c2: 'Second', c3: 'Third' }[sha]),
  );
});

describe('RevisionList', () => {
  test('lists the saved revisions, oldest first', () => {
    const list = createList();

    expect(list.commits.map(({ sha }) => sha)).toEqual(['c1', 'c2', 'c3']);
    expect(list.getCommit(0)?.sha).toBe('c1');
    expect(list.getCommit(3)).toBeUndefined();
    expect(list.getState(3)).toBeUndefined();
    expect(list.unsaved).toBe(false);
    expect(list.draftIndex).toBeUndefined();
    expect(list.lastIndex).toBe(2);
  });

  test('adds the unsaved changes after the saved revisions', () => {
    vi.mocked(isDraftModified).mockReturnValue(true);

    const list = createList();

    expect(list.unsaved).toBe(true);
    expect(list.draftIndex).toBe(3);
    expect(list.lastIndex).toBe(3);
    expect(list.getState(3)).toMatchObject({ status: 'loaded', revision: { unsaved: true } });
    expect(list.getRevision(3)?.entry.locales.en.content).toEqual({ title: 'Edited' });
    // The unsaved changes aren’t the saved entry
    expect(list.isCurrent(3)).toBe(false);
  });

  test('adds the saved draft of an unpublished entry after the saved revisions', () => {
    const list = createList(commits, { ...draft, originalEntry: unpublishedEntry });

    expect(list.unsaved).toBe(false);
    expect(list.savedDraft).toBe(true);
    expect(list.draftIndex).toBe(3);
    expect(list.lastIndex).toBe(3);
    expect(list.getState(3)).toEqual({
      status: 'loaded',
      revision: { entry: unpublishedEntry, files: {}, deleted: false, unparsable: false },
    });
    expect(list.getCommit(3)).toBeUndefined();
    expect(list.getSummaryCommit(3)).toMatchObject({
      authorName: 'Ada',
      authorLogin: 'ada',
      authorEmail: 'ada@example.com',
      date: unpublishedEntry.workflow.pullRequest.updatedDate,
    });
    expect(list.getSummaryCommit(1)?.sha).toBe('c2');
  });

  test('shows the unsaved changes instead of the saved draft, and none without a history', () => {
    vi.mocked(isDraftModified).mockReturnValue(true);

    const edited = createList(commits, { ...draft, originalEntry: unpublishedEntry });

    expect(edited.savedDraft).toBe(false);
    expect(edited.draftIndex).toBe(3);
    expect(edited.getSummaryCommit(3)).toBeUndefined();

    vi.mocked(isDraftModified).mockReturnValue(false);

    expect(createList([], { ...draft, originalEntry: unpublishedEntry }).savedDraft).toBe(false);
    expect(createList().savedDraft).toBe(false);
  });

  test('makes up a summary for a pull request without an author', () => {
    const entry = {
      ...unpublishedEntry,
      workflow: { pullRequest: { updatedDate: new Date() } },
    };

    const list = createList(commits, { ...draft, originalEntry: entry });

    expect(list.getSummaryCommit(3)).toMatchObject({ authorName: '' });
  });

  test('finds the index of a commit', () => {
    const list = createList();

    expect(list.indexOf('c2')).toBe(1);
    // The newest saved revision if not found
    expect(list.indexOf('zzz')).toBe(2);
    expect(list.indexOf(undefined)).toBe(2);
    // Without saved revisions
    expect(createList([]).indexOf('c1')).toBe(0);
  });

  test('loads a saved revision once', async () => {
    const list = createList();

    expect(list.getState(1)).toBeUndefined();

    const loading = list.load(1);

    flushSync();
    expect(list.getState(1)).toEqual({ status: 'loading' });
    // Not again while it’s being loaded, nor once it has been
    list.load(1);
    await loading;
    list.load(1);
    expect(fetchRevision).toHaveBeenCalledOnce();
    expect(fetchRevision).toHaveBeenCalledWith({
      entry: savedEntry,
      collection: draft.collection,
      fields: draft.fields,
      sha: 'c2',
    });
    expect(list.getRevision(1)?.entry.locales.en.content.title).toBe('Second');
    // An index with no saved revision loads nothing
    await list.load(-1);
    await list.load(5);
    expect(fetchRevision).toHaveBeenCalledOnce();
  });

  test('tells which revision is the saved entry', async () => {
    const list = createList();

    await Promise.all([list.load(1), list.load(2)]);
    expect(list.isCurrent(2)).toBe(true);
    expect(list.isCurrent(1)).toBe(false);
    // Not loaded yet
    expect(list.isCurrent(0)).toBe(false);
  });

  test('loads a revision that failed again once the failures are forgotten', async () => {
    vi.mocked(fetchRevision).mockRejectedValueOnce(new Error('Offline'));

    const list = createList();

    await list.load(0);
    expect(list.getState(0)).toEqual({ status: 'error' });
    expect(list.getRevision(0)).toBeUndefined();

    await list.load(1);
    list.forgetFailures();
    expect(list.getState(0)).toBeUndefined();
    // A loaded revision is kept
    expect(list.getState(1)?.status).toBe('loaded');

    await list.load(0);
    expect(list.getRevision(0)?.entry.locales.en.content.title).toBe('First');
  });

  test('takes the commits of the workflow branch for the saved draft', async () => {
    const branchCommits = [
      { sha: 'd2', unpublished: true, branch: 'cms/posts/hello' },
      { sha: 'd1', unpublished: true, branch: 'cms/posts/hello' },
      ...commits,
    ];

    const list = createList(branchCommits, { ...draft, originalEntry: unpublishedEntry });

    expect(list.savedDraft).toBe(false);
    expect(list.draftIndex).toBeUndefined();
    expect(list.lastIndex).toBe(4);
    expect(list.publishedIndex).toBe(2);

    await list.load(3);

    expect(fetchRevision).toHaveBeenLastCalledWith(
      expect.objectContaining({ sha: 'd1', branch: 'cms/posts/hello' }),
    );
  });

  test('selects what the dialog shows when it opens', () => {
    const published = { sha: 'p1', date: new Date(2026, 0, 1), onBranch: true };
    /**
     * Create a save of a draft.
     * @param {string} sha Commit SHA.
     * @param {number} day Day of the month.
     * @returns {any} Commit.
     */
    const save = (sha, day) => ({ sha, date: new Date(2026, 0, day), unpublished: true });
    const list = createList([save('d2', 3), save('d1', 2), published]);

    expect(list.getInitialSelection({ sha: 'd1' })).toEqual({
      index: 1,
      values: [0, 1],
      skipsSaves: false,
    });
    expect(list.getInitialSelection({ showDraft: true })).toEqual({
      index: 2,
      values: [0, 2],
      skipsSaves: true,
    });
    // Saved once, the draft is next to the published version already
    expect(createList([save('d1', 2), published]).getInitialSelection({ showDraft: true })).toEqual(
      {
        index: 1,
        values: [0, 1],
        skipsSaves: false,
      },
    );
    expect(list.getInitialSelection({ sha: 'p1' }).values).toEqual([0, 0]);
  });

  test('compares the first save of a draft with the published revision that predates it', () => {
    /**
     * Create a commit.
     * @param {string} sha SHA.
     * @param {number} day Day of the month.
     * @param {boolean} [unpublished] Whether it’s on the workflow branch.
     * @returns {any} Commit.
     */
    const commit = (sha, day, unpublished) => ({
      sha,
      date: new Date(2026, 0, day),
      ...(unpublished ? { unpublished } : { onBranch: true }),
    });

    // Newest first: two saves of a draft, then the published ones, one made after the first save
    const list = createList([
      commit('d2', 4, true),
      commit('d1', 2, true),
      commit('p2', 3),
      commit('p1', 1),
    ]);

    expect(list.getPreviousIndex(2)).toBe(0);
    expect(list.getPreviousIndex(3)).toBe(2);
    expect(list.getPreviousIndex(1)).toBe(0);

    // A commit merged since isn’t on the branch, though it’s dated before the draft
    const merged = { sha: 'm1', date: new Date(2026, 0, 1) };

    expect(createList([commit('d1', 2, true), merged, commit('p1', 1)]).getPreviousIndex(2)).toBe(
      0,
    );

    // No published revision predates it
    expect(createList([commit('d1', 1, true), commit('p1', 2)]).getPreviousIndex(1)).toBe(-1);
  });

  test('has no published revision when there are only workflow branch commits', () => {
    expect(createList([{ sha: 'd1', unpublished: true }]).publishedIndex).toBe(-1);
  });

  test('reads the newest save at the head of the branch', async () => {
    vi.mocked(fetchRevision).mockResolvedValue(createRevision('Merged'));

    const originalEntry = { ...savedEntry, workflow: { pullRequest: { headSHA: 'merge' } } };

    const list = createList(
      [
        { sha: 'd2', unpublished: true, branch: 'cms/posts/hello' },
        { sha: 'd1', unpublished: true, branch: 'cms/posts/hello' },
      ],
      { ...draft, originalEntry },
    );

    await list.load(0);
    await list.load(1);

    expect(vi.mocked(fetchRevision).mock.calls.map(([{ sha }]) => sha)).toEqual(['d1', 'merge']);
  });
});
