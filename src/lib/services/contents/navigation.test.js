// @vitest-environment happy-dom

import { _ } from '@sveltia/i18n';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { announcedPageStatus, goto, parseLocation } from '$lib/services/app/navigation';
import {
  getCollection,
  getCollectionLabel,
  getFirstCollection,
  getSingletonCollection,
  hasSingletonList,
  selectedCollection,
} from '$lib/services/contents/collection';
import { adminSingletonOpen } from '$lib/services/contents/collection/admin-singletons';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  getCollectionFile,
  getCollectionFileEntry,
  getCollectionFileLabel,
  getCollectionFilesByEntry,
} from '$lib/services/contents/collection/files';
import {
  getMetaPathConfig,
  isNestedFolder,
  nestedFilterPath,
} from '$lib/services/contents/collection/nested';
import { listedEntries } from '$lib/services/contents/collection/view';
import { revokeDraftFileURLs } from '$lib/services/contents/draft';
import { cancelRestoreCheck } from '$lib/services/contents/draft/backup';
import { createDraft } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import { refreshOpenedDraft } from '$lib/services/contents/draft/reload';
import { showContentOverlay } from '$lib/services/contents/editor';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { resolveContentsRoute } from '$lib/services/contents/navigation';
import { isSearchRoute } from '$lib/services/search/navigation';
import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';
import {
  getForkUnpublishedEntry,
  getUnpublishedEntriesByCollection,
  getUnpublishedEntry,
  mergeUnpublishedEntries,
  workflowDataReady,
} from '$lib/services/workflow';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn(), locale: { current: 'en' } }));

vi.mock('$lib/services/app/navigation', () => ({
  announcedPageStatus: { current: '' },
  goto: vi.fn(),
  parseLocation: vi.fn(),
}));

vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getCollectionLabel: vi.fn(),
  getFirstCollection: vi.fn(),
  getSingletonCollection: vi.fn(),
  hasSingletonList: vi.fn(),
  selectedCollection: { current: undefined },
}));

vi.mock('$lib/services/contents/collection/data', () => ({}));
vi.mock('$lib/services/contents/collection/entries', () => ({ getEntriesByCollection: vi.fn() }));

vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFile: vi.fn(),
  getCollectionFileEntry: vi.fn(),
  getCollectionFileLabel: vi.fn(),
  getCollectionFilesByEntry: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/collection/nested', () => ({
  getMetaPathConfig: vi.fn(),
  isNestedFolder: vi.fn(),
  nestedFilterPath: { current: '' },
}));

vi.mock('$lib/services/contents/collection/view', () => ({ listedEntries: { current: [] } }));
vi.mock('$lib/services/contents/draft', () => ({ revokeDraftFileURLs: vi.fn() }));
vi.mock('$lib/services/contents/draft/backup', () => ({ cancelRestoreCheck: vi.fn() }));
vi.mock('$lib/services/contents/draft/create', () => ({ createDraft: vi.fn() }));
vi.mock('$lib/services/contents/draft/create/default-value-providers', () => ({
  runDefaultValueProviders: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/reload', () => ({ refreshOpenedDraft: vi.fn() }));
vi.mock('$lib/services/contents/editor', () => ({ showContentOverlay: { current: false } }));
vi.mock('$lib/services/contents/entry/summary', () => ({ getEntrySummary: vi.fn() }));
vi.mock('$lib/services/search/navigation', () => ({ isSearchRoute: vi.fn() }));
vi.mock('$lib/services/user/env.svelte', () => ({ env: { isSmallScreen: false } }));

vi.mock('$lib/services/workflow', () => ({
  getForkUnpublishedEntry: vi.fn(),
  getRenamedUnpublishedEntry: vi.fn(),
  getUnpublishedEntriesByCollection: vi.fn(),
  getUnpublishedEntry: vi.fn(),
  mergeUnpublishedEntries: vi.fn(),
  workflowDataReady: { current: true },
}));

const posts = /** @type {any} */ ({ name: 'posts', label: 'Posts', _type: 'entry' });
const pages = /** @type {any} */ ({ name: 'pages', label: 'Pages', _type: 'entry' });
const hidden = /** @type {any} */ ({ name: 'secret', _type: 'entry', hide: true });

const general = /** @type {any} */ ({
  name: 'general',
  label: 'General',
  _i18n: { initialLocales: ['en', 'fr'] },
});

const settings = /** @type {any} */ ({
  name: 'settings',
  label: 'Settings',
  _type: 'file',
  _fileMap: { general },
});

const initial = {
  isIndexPage: false,
  isSearchPage: false,
  notFoundKey: '',
  awaitingDrafts: false,
  editorLocale: undefined,
};

/** @type {any} */
let entryDraft;

/**
 * Point the router at the given path.
 * @param {string} path Path.
 * @param {Record<string, string>} [params] Query params.
 */
const visit = (path, params = {}) => {
  vi.mocked(parseLocation).mockReturnValue({ path, params });
};

/**
 * Resolve the current route.
 * @returns {import('$lib/services/contents/navigation').ContentsRouteState} State.
 */
const resolve = () => resolveContentsRoute({ entryDraft });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(_).mockImplementation((key) => /** @type {string} */ (key));
  vi.mocked(getCollectionLabel).mockImplementation((c) => c.label ?? c.name);
  vi.mocked(getCollectionFileLabel).mockImplementation((f) => f.label ?? f.name);
  vi.mocked(getEntrySummary).mockReturnValue('Summary');
  vi.mocked(getUnpublishedEntriesByCollection).mockReturnValue([]);
  vi.mocked(mergeUnpublishedEntries).mockImplementation((a) => a);
  vi.mocked(createDraft).mockImplementation(
    ({ newDraftId = 'new-id' }) => /** @type {any} */ ({ id: newDraftId }),
  );
  entryDraft = { current: null };
  selectedCollection.current = undefined;
  showContentOverlay.current = false;
  announcedPageStatus.current = '';
  nestedFilterPath.current = '';
  /** @type {any} */ (workflowDataReady).current = true;
  env.isSmallScreen = false;
  vi.mocked(getCollection).mockImplementation(
    (name) => ({ posts, pages, secret: hidden, settings })[name],
  );
  vi.mocked(hasSingletonList).mockReturnValue(true);
  vi.mocked(isNestedFolder).mockReturnValue(true);
  vi.mocked(getEntriesByCollection).mockReturnValue([]);
  vi.mocked(isSearchRoute).mockReturnValue(false);
  vi.mocked(runDefaultValueProviders).mockReturnValue(undefined);
  window.history.replaceState(null, '');
});

describe('resolveContentsRoute()', () => {
  test('reads the editor locale from the params and drops it', () => {
    const params = { _locale: 'fr' };

    visit('/collections/posts', params);

    expect(resolve().editorLocale).toBe('fr');
    expect(params).toEqual({});
  });

  test('drops the singletons pseudo-collection when there are real ones', () => {
    selectedCollection.current = /** @type {any} */ ({ name: '_singletons', files: [] });
    vi.mocked(hasSingletonList).mockReturnValue(false);
    visit('/assets');

    resolve();

    expect(selectedCollection.current).toBeUndefined();
  });

  test('keeps the singletons pseudo-collection when it’s all there is to list', () => {
    const singletons = /** @type {any} */ ({ name: '_singletons', files: [] });

    selectedCollection.current = singletons;
    visit('/assets');

    resolve();

    expect(selectedCollection.current).toBe(singletons);
  });

  test('passes a different page through, closing the editor', () => {
    showContentOverlay.current = true;
    visit('/assets');

    expect(resolve()).toEqual(initial);
    expect(showContentOverlay.current).toBe(false);
  });

  test('shows the search results', () => {
    vi.mocked(isSearchRoute).mockReturnValue(true);
    visit('/search/hello');

    expect(resolve()).toEqual({ ...initial, isSearchPage: true });
    expect(isSearchRoute).toHaveBeenCalledWith('/search/hello', {});
  });

  describe('collection list', () => {
    test('shows the list alone on a small screen', () => {
      env.isSmallScreen = true;
      selectedCollection.current = posts;
      showContentOverlay.current = true;
      visit('/collections');

      expect(resolve()).toEqual({ ...initial, isIndexPage: true });
      expect(selectedCollection.current).toBeUndefined();
      expect(showContentOverlay.current).toBe(false);
      expect(announcedPageStatus.current).toBe('viewing_collection_list');
    });

    test('redirects to the selected collection', () => {
      selectedCollection.current = pages;
      visit('/collections');

      expect(resolve()).toEqual(initial);
      expect(goto).toHaveBeenCalledWith('/collections/pages', { replaceState: true });
    });

    test('redirects to the first collection', () => {
      vi.mocked(getFirstCollection).mockReturnValue(posts);
      visit('/collections');

      resolve();

      expect(goto).toHaveBeenCalledWith('/collections/posts', { replaceState: true });
    });

    test('redirects to the singleton collection', () => {
      vi.mocked(getSingletonCollection).mockReturnValue(
        /** @type {any} */ ({ name: '_singletons' }),
      );
      visit('/collections');

      resolve();

      expect(goto).toHaveBeenCalledWith('/collections/_singletons', { replaceState: true });
    });
  });

  describe('collection', () => {
    test('selects the collection and resets the folder being browsed', () => {
      selectedCollection.current = pages;
      nestedFilterPath.current = 'old';
      visit('/collections/posts');

      expect(resolve()).toEqual(initial);
      expect(selectedCollection.current).toBe(posts);
      expect(nestedFilterPath.current).toBe('');
      expect(showContentOverlay.current).toBe(false);
      expect(announcedPageStatus.current).toBe('viewing_x_collection');
    });

    test('keeps the collection selected', () => {
      selectedCollection.current = posts;
      visit('/collections/posts');

      resolve();

      expect(selectedCollection.current).toBe(posts);
    });

    test('doesn’t open a companion file by its internal name', () => {
      visit('/collections/posts>validity');

      expect(resolve()).toEqual({ ...initial, notFoundKey: 'collection_not_found' });
    });

    test('reports an unknown or hidden collection', () => {
      selectedCollection.current = posts;
      visit('/collections/nope');

      expect(resolve()).toEqual({ ...initial, notFoundKey: 'collection_not_found' });
      expect(selectedCollection.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('collection_not_found');

      visit('/collections/secret');

      expect(resolve()).toEqual({ ...initial, notFoundKey: 'collection_not_found' });
    });

    test('reports a dead link under the collection', () => {
      visit('/collections/posts/foo/ever');

      expect(resolve()).toEqual({ ...initial, notFoundKey: 'page_not_found' });
      expect(announcedPageStatus.current).toBe('page_not_found');
    });
  });

  describe('nested folder', () => {
    test('browses an existing folder', () => {
      visit('/collections/posts/filter/2026/09');

      expect(resolve()).toEqual(initial);
      expect(nestedFilterPath.current).toBe('2026/09');
      expect(isNestedFolder).toHaveBeenCalledWith(
        expect.objectContaining({ collection: posts, dirPath: '2026/09' }),
      );
    });

    test('browses the root folder without a path', () => {
      nestedFilterPath.current = 'old';
      visit('/collections/posts/filter');

      expect(resolve()).toEqual(initial);
      expect(nestedFilterPath.current).toBe('');
    });

    test('waits for the drafts before giving up on a missing folder', () => {
      vi.mocked(isNestedFolder).mockReturnValue(false);
      /** @type {any} */ (workflowDataReady).current = false;
      visit('/collections/posts/filter/2026');

      expect(resolve()).toEqual({ ...initial, awaitingDrafts: true });
      expect(announcedPageStatus.current).toBe('loading');
    });

    test('reports a missing folder once the drafts are in', () => {
      vi.mocked(isNestedFolder).mockReturnValue(false);
      visit('/collections/posts/filter');

      expect(resolve()).toEqual({ ...initial, notFoundKey: 'page_not_found' });
      expect(isNestedFolder).toHaveBeenCalledWith(expect.objectContaining({ dirPath: '' }));
    });
  });

  describe('entry collection editor', () => {
    test('waits for the drafts before opening a deep-linked entry', () => {
      /** @type {any} */ (workflowDataReady).current = false;
      visit('/collections/posts/entries/hello');

      expect(resolve()).toEqual({ ...initial, awaitingDrafts: true });
      expect(showContentOverlay.current).toBe(true);
      expect(announcedPageStatus.current).toBe('loading_entries');
      expect(createDraft).not.toHaveBeenCalled();
    });

    test('creates a new entry with the query params as dynamic values', () => {
      visit('/collections/posts/new', { title: 'Hi', path: 'sub' });

      expect(resolve()).toEqual(initial);
      expect(showContentOverlay.current).toBe(true);
      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: posts,
        dynamicValues: { title: 'Hi', path: 'sub' },
        initialPath: undefined,
        initialSlug: undefined,
        isIndexFile: false,
        newDraftId: undefined,
        restoreConfirmed: false,
      });
      // Nothing to bring up to date for a new entry
      expect(refreshOpenedDraft).not.toHaveBeenCalled();
      expect(announcedPageStatus.current).toBe('create_entry_announcement');
    });

    test('creates a new entry in the folder given as `path` for nested entries', () => {
      vi.mocked(getMetaPathConfig).mockReturnValue(/** @type {any} */ ({}));
      window.history.replaceState({ index: true }, '');
      visit('/collections/posts/new', { path: 'sub' });

      resolve();

      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: posts,
        dynamicValues: {},
        initialPath: 'sub',
        initialSlug: undefined,
        isIndexFile: true,
        newDraftId: undefined,
        restoreConfirmed: false,
      });
      // The rest of the history state is kept
      expect(window.history.state).toEqual({ index: true, draftId: 'new-id' });
    });

    test('comes back to the draft of a new entry named in the history state', () => {
      window.history.replaceState({ draftId: 'abc' }, '');
      visit('/collections/posts/new');

      resolve();

      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ newDraftId: 'abc' }));
      expect(window.history.state).toEqual({ draftId: 'abc' });
    });

    test('restores the edits to an entry opened from its draft without asking', () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([
        /** @type {any} */ ({ subPath: 'hello' }),
      ]);
      window.history.replaceState({ restoreDraft: true }, '');
      visit('/collections/posts/entries/hello');

      resolve();

      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ restoreConfirmed: true }));
    });

    test('creates a new entry with the slug given as `_slug`', () => {
      visit('/collections/posts/new', { title: 'Hi', _slug: 'hello-world' });

      resolve();

      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: posts,
        // Not a field value
        dynamicValues: { title: 'Hi' },
        initialPath: undefined,
        initialSlug: 'hello-world',
        isIndexFile: false,
        newDraftId: undefined,
        restoreConfirmed: false,
      });
    });

    test('creates a new entry with the template given as `_template`', () => {
      visit('/collections/posts/new', { title: 'Hi', _template: '' });

      resolve();

      expect(createDraft).toHaveBeenCalledWith(
        expect.objectContaining({ dynamicValues: { title: 'Hi' }, templateId: '' }),
      );
    });

    test('opens an existing entry', () => {
      const entry = /** @type {any} */ ({ subPath: 'hello' });

      vi.mocked(getEntriesByCollection).mockReturnValue([entry]);
      visit('/collections/posts/entries/hello');

      expect(resolve()).toEqual(initial);
      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: posts,
        originalEntry: entry,
        restoreConfirmed: false,
      });
      // The entry is brought up to date with the repository in the background
      expect(refreshOpenedDraft).toHaveBeenCalledWith(entryDraft);
      expect(announcedPageStatus.current).toBe('edit_entry_announcement');
    });

    test('prefers the unpublished version of an entry', () => {
      const entry = /** @type {any} */ ({ subPath: 'hello' });
      const draft = /** @type {any} */ ({ subPath: 'hello', workflow: {} });

      vi.mocked(getEntriesByCollection).mockReturnValue([entry]);
      vi.mocked(getUnpublishedEntry).mockReturnValue(draft);
      visit('/collections/posts/entries/hello');

      resolve();

      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ originalEntry: draft }));
    });

    test('opens the entry from the contributor’s pull request the route names', () => {
      const entry = /** @type {any} */ ({ subPath: 'hello' });
      const draft = /** @type {any} */ ({ subPath: 'hello', workflow: { pullRequest: {} } });

      vi.mocked(getEntriesByCollection).mockReturnValue([entry]);
      vi.mocked(getForkUnpublishedEntry).mockReturnValue(draft);
      visit('/collections/posts/entries/hello', { _pr: '7' });

      resolve();

      expect(getForkUnpublishedEntry).toHaveBeenCalledWith({
        collectionName: 'posts',
        subPath: 'hello',
        number: 7,
      });
      expect(getUnpublishedEntry).not.toHaveBeenCalled();
      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ originalEntry: draft }));
    });

    test('opens nothing in place of a contributor’s pull request that has gone', () => {
      // The published version isn’t what the link was for
      vi.mocked(getEntriesByCollection).mockReturnValue([
        /** @type {any} */ ({ subPath: 'hello' }),
      ]);
      entryDraft.current = {};
      visit('/collections/posts/entries/hello', { _pr: '7' });

      resolve();

      expect(createDraft).not.toHaveBeenCalled();
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('entry_not_found');
    });

    test('waits for the app locale before opening an entry', async () => {
      const i18n = await import('@sveltia/i18n');
      const entry = /** @type {any} */ ({ subPath: 'hello' });

      vi.mocked(getEntriesByCollection).mockReturnValue([entry]);
      /** @type {any} */ (i18n.locale).current = '';
      visit('/collections/posts/entries/hello');

      expect(resolve()).toEqual(initial);
      expect(createDraft).not.toHaveBeenCalled();
      /** @type {any} */ (i18n.locale).current = 'en';
    });

    test('reports a missing entry', () => {
      entryDraft.current = {};
      visit('/collections/posts/entries/nope');

      expect(resolve()).toEqual(initial);
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('entry_not_found');
    });

    test('reports a malformed editor route', () => {
      entryDraft.current = {};
      visit('/collections/posts/new/foo');

      expect(resolve()).toEqual(initial);
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('entry_not_found');

      visit('/collections/posts/entries');

      resolve();

      expect(createDraft).not.toHaveBeenCalled();
    });
  });

  describe('singletons with the `admin` option', () => {
    const site = /** @type {any} */ ({
      name: 'site',
      admin: true,
      _i18n: { initialLocales: ['en'] },
    });

    const singletons = /** @type {any} */ ({
      name: '_singletons',
      _type: 'singleton',
      files: [site],
      _fileMap: { site },
    });

    beforeEach(() => {
      vi.mocked(getCollection).mockReturnValue(singletons);
      vi.mocked(getCollectionFile).mockReturnValue(site);
      vi.mocked(getCollectionFileEntry).mockReturnValue(/** @type {any} */ ({ id: 'x' }));
      user.account = undefined;
      adminSingletonOpen.current = false;
    });

    test('open like any file, and are known to be open', () => {
      visit('/collections/_singletons/entries/site');
      resolve();

      expect(createDraft).toHaveBeenCalled();
      expect(adminSingletonOpen.current).toBe(true);

      visit('/assets');
      resolve();

      expect(adminSingletonOpen.current).toBe(false);
    });

    test('can’t be found by someone who can’t see them', () => {
      user.account = /** @type {any} */ ({ role: 'editor' });
      visit('/collections/_singletons/entries/site');
      resolve();

      expect(createDraft).not.toHaveBeenCalled();
      expect(announcedPageStatus.current).toBe('file_not_found');
      expect(adminSingletonOpen.current).toBe(false);
      user.account = undefined;
    });

    test('aren’t counted in the singleton list', () => {
      /** @type {any} */ (listedEntries).current = [{ id: 'a' }, { id: 'b' }];
      vi.mocked(getCollectionFilesByEntry).mockImplementation((_collection, entry) =>
        entry.id === 'a' ? [site] : [],
      );
      visit('/collections/_singletons');
      resolve();

      expect(_).toHaveBeenCalledWith('viewing_x_collection', {
        values: { collection: '_singletons', count: 1 },
      });
      /** @type {any} */ (listedEntries).current = [];
    });
  });

  describe('file collection editor', () => {
    test('opens an existing file', () => {
      const entry = /** @type {any} */ ({ slug: 'general' });

      vi.mocked(getCollectionFileEntry).mockReturnValue(entry);
      visit('/collections/settings/entries/general');

      expect(resolve()).toEqual(initial);
      expect(showContentOverlay.current).toBe(true);
      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: settings,
        collectionFile: general,
        originalEntry: entry,
        restoreConfirmed: false,
      });
      expect(refreshOpenedDraft).toHaveBeenCalledWith(entryDraft);
      expect(announcedPageStatus.current).toBe('edit_file_announcement');
    });

    test('prefers the unpublished version of a file', () => {
      const draft = /** @type {any} */ ({ slug: 'general', workflow: {} });

      vi.mocked(getUnpublishedEntry).mockReturnValue(draft);
      vi.mocked(getCollectionFileEntry).mockReturnValue(/** @type {any} */ ({ slug: 'x' }));
      visit('/collections/settings/entries/general');

      resolve();

      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ originalEntry: draft }));
    });

    test('opens the file from the contributor’s pull request the route names', () => {
      const draft = /** @type {any} */ ({ slug: 'general', workflow: { pullRequest: {} } });

      vi.mocked(getForkUnpublishedEntry).mockReturnValue(draft);
      visit('/collections/settings/entries/general', { _pr: '7' });

      resolve();

      expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ originalEntry: draft }));
    });

    test('opens nothing in place of a file whose contributor’s pull request has gone', () => {
      vi.mocked(getCollectionFileEntry).mockReturnValue(/** @type {any} */ ({ slug: 'general' }));
      entryDraft.current = {};
      visit('/collections/settings/entries/general', { _pr: '7' });

      resolve();

      expect(createDraft).not.toHaveBeenCalled();
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('file_not_found');
    });

    test('starts a file that hasn’t been created yet', () => {
      visit('/collections/settings/entries/general');

      resolve();

      expect(createDraft).toHaveBeenCalledWith({
        entryDraft,
        collection: settings,
        collectionFile: general,
        originalEntry: { slug: 'general', locales: { en: {}, fr: {} } },
        restoreConfirmed: false,
      });
    });

    test('reports a file that isn’t part of the collection', () => {
      entryDraft.current = {};
      visit('/collections/settings/entries/nope');

      expect(resolve()).toEqual(initial);
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('file_not_found');
      expect(createDraft).not.toHaveBeenCalled();
    });

    test('reports a file named after an `Object.prototype` member', () => {
      entryDraft.current = {};
      visit('/collections/settings/entries/constructor');

      expect(resolve()).toEqual(initial);
      expect(announcedPageStatus.current).toBe('file_not_found');
      expect(createDraft).not.toHaveBeenCalled();
    });

    test('reports a route a file collection doesn’t have', () => {
      entryDraft.current = {};
      visit('/collections/settings/new');

      expect(resolve()).toEqual(initial);
      expect(entryDraft.current).toBeUndefined();
      expect(announcedPageStatus.current).toBe('file_not_found');
    });
  });
});

describe('a new draft with default value providers', () => {
  /** @type {PromiseWithResolvers<any>} */
  let run;

  beforeEach(() => {
    run = Promise.withResolvers();
    vi.mocked(runDefaultValueProviders).mockReturnValue(run.promise);
    entryDraft.current = { id: 'previous' };
    visit('/collections/posts/new', { title: 'Hi' });
    window.location.hash = '#/collections/posts/new?title=Hi';
  });

  test('is created once the providers are done', async () => {
    window.history.replaceState({ draftId: 'kept' }, '');

    const { pendingDraft } = resolve();

    expect(entryDraft.current).toBeUndefined();
    expect(revokeDraftFileURLs).toHaveBeenCalledWith({ id: 'previous' });
    expect(cancelRestoreCheck).toHaveBeenCalled();
    expect(announcedPageStatus.current).toBe('loading_entries');
    expect(createDraft).not.toHaveBeenCalled();

    run.resolve({ _default: { title: 'P' } });

    await expect(pendingDraft?.ready).resolves.toBe(true);
    expect(createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        dynamicValues: { title: 'Hi' },
        newDraftId: 'kept',
        providerValues: { _default: { title: 'P' } },
      }),
    );
    expect(announcedPageStatus.current).toBe('create_entry_announcement');
  });

  test('starts a nested entry in the folder browsed when it was asked for', async () => {
    vi.mocked(getMetaPathConfig).mockReturnValue(/** @type {any} */ ({}));
    selectedCollection.current = posts;
    nestedFilterPath.current = 'guides';

    const { pendingDraft } = resolve();

    nestedFilterPath.current = 'other';
    run.resolve({});
    await pendingDraft?.ready;

    expect(createDraft).toHaveBeenCalledWith(expect.objectContaining({ initialPath: 'guides' }));
  });

  test('keeps the new draft ID in the history state', async () => {
    const { pendingDraft } = resolve();

    run.resolve({});
    await pendingDraft?.ready;

    expect(window.history.state).toEqual({ draftId: 'new-id' });
  });

  test('is never created once aborted', async () => {
    const { pendingDraft } = resolve();
    const [[{ signal }]] = vi.mocked(runDefaultValueProviders).mock.calls;

    pendingDraft?.abort();
    expect(signal.aborted).toBe(true);
    run.resolve({});

    await expect(pendingDraft?.ready).resolves.toBe(false);
    expect(createDraft).not.toHaveBeenCalled();
    expect(window.history.state).toBeNull();
  });

  test('is never created once the URL has changed', async () => {
    const { pendingDraft } = resolve();

    window.location.hash = '#/collections/posts';
    run.resolve({});

    await expect(pendingDraft?.ready).resolves.toBe(false);
    expect(createDraft).not.toHaveBeenCalled();
  });

  test('logs a failure to create the draft', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(createDraft).mockImplementation(() => {
      throw new Error('broken');
    });

    const { pendingDraft } = resolve();

    run.resolve({});

    await expect(pendingDraft?.ready).resolves.toBe(true);
    expect(error).toHaveBeenCalled();
  });

  test('is used for a file that doesn’t exist yet, not for one that does', async () => {
    visit('/collections/settings/entries/general');

    const { pendingDraft } = resolve();

    run.resolve({});
    await pendingDraft?.ready;

    expect(createDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ collectionFile: general, providerValues: {} }),
    );

    vi.mocked(getCollectionFileEntry).mockReturnValue(/** @type {any} */ ({ id: 'x' }));

    expect(resolve().pendingDraft).toBeUndefined();
  });
});
