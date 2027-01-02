import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { backend, backendName, loadBackendService } from '$lib/services/backends';
import { lockedBranch, mergeLockedBranch } from '$lib/services/backends/branch-access';
import { changeSet } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import {
  allUnpublishedEntries,
  canMergePullRequest,
  canSkipReviewAlong,
  checkPublishedVersion,
  findEditingUnpublishedEntry,
  finishLoadingUnpublishedEntries,
  getCompanionEntries,
  getDeletionSelection,
  getEditedCompanionEntries,
  getEditedCompanionPaths,
  getEntryIdsInPullRequests,
  getForkUnpublishedEntry,
  getPublishAction,
  getPublishedVersion,
  getPullRequestEntries,
  getRenamedUnpublishedEntry,
  getUnpublishedEntriesByCollection,
  getUnpublishedEntry,
  getUnpublishedEntryByBranch,
  getUnpublishedEntryByDraft,
  getUnpublishedEntryById,
  getUnpublishedEntryBySlug,
  hasPublishedVersion,
  isDirectPublishAllowed,
  isDiscardableDraft,
  isDraftLocked,
  isOrphanedForkDraft,
  isPendingDeletion,
  isPublishAllowed,
  isPublishedEntryDraft,
  isWorkflowDraft,
  isWorkflowEnabled,
  mergeUnpublishedEntries,
  swapUnpublishedEntries,
  unpublishedEntries,
  unpublishedEntriesLoaded,
  unpublishedEntriesLoading,
  workflowDataReady,
  workflowEnabled,
} from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockForkPullRequest } from '$lib/test/factories';

vi.mock('$lib/services/contents/collection', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, getCollection: vi.fn(actual.getCollection) };
});

/**
 * Collections the entries riding along with another one can belong to: one without Editorial
 * Workflow, one whose review can be skipped, and one whose review can’t.
 * @type {Record<string, any>}
 */
const alongCollections = {
  tags: { name: 'tags', publish_mode: 'simple' },
  authors: { name: 'authors', publish_mode: { type: 'editorial_workflow', direct_publish: true } },
  reviewed: { name: 'reviewed', publish_mode: 'editorial_workflow' },
};

/**
 * Look the collections up in {@link alongCollections} for the current test.
 */
const mockAlongCollections = () => {
  const { current: config } = cmsConfig;
  const { current: name } = backendName;

  backendName.current = 'github';
  cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
  vi.mocked(getCollection).mockImplementation((collectionName) => alongCollections[collectionName]);
  onTestFinished(() => {
    cmsConfig.current = config;
    backendName.current = name;
    vi.mocked(getCollection).mockReset();
  });
};

/**
 * Create a minimal unpublished entry for testing.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} args.subPath Entry sub path.
 * @returns {any} Unpublished entry.
 */
const createEntry = ({ collectionName, subPath }) => ({
  id: `${collectionName}/${subPath}`,
  slug: subPath,
  subPath,
  locales: { _default: { path: `content/${collectionName}/${subPath}.md` } },
  workflow: {
    collectionName,
    status: 'draft',
    pullRequest: { branch: `cms/${collectionName}/${subPath}` },
  },
});

describe('workflow/index', () => {
  beforeEach(() => {
    allUnpublishedEntries.current = [];
    unpublishedEntriesLoaded.current = false;
    allEntries.current = [];
    cmsConfig.current = undefined;
    backendName.current = undefined;
    forkedRepository.current = undefined;
  });

  describe('workflowDataReady', () => {
    test('is true right away when the feature is disabled', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'simple' });
      expect(workflowDataReady.current).toBe(true);
    });

    test('waits for the unpublished entries when the feature is enabled', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      expect(workflowDataReady.current).toBe(false);

      unpublishedEntriesLoaded.current = true;
      expect(workflowDataReady.current).toBe(true);
    });
  });

  describe('workflowEnabled', () => {
    test('is false without the editorial_workflow publish mode', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'simple' });
      expect(workflowEnabled.current).toBe(false);
    });

    test('is false when the backend doesn’t implement the feature', () => {
      backendName.current = 'test-repo';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      expect(backend.current?.workflow).toBeUndefined();
      expect(workflowEnabled.current).toBe(false);
    });

    test.each(['github', 'gitlab', 'gitea'])(
      'is true with the %s backend and the editorial_workflow publish mode',
      async (name) => {
        // GitLab and Gitea are kept in chunks, which are loaded before a backend is selected
        await loadBackendService(name);
        backendName.current = name;
        cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
        expect(workflowEnabled.current).toBe(true);
      },
    );

    test('is true when a collection opts in on its own', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({
        publish_mode: 'simple',
        collections: [{ name: 'posts', folder: 'posts', publish_mode: 'editorial_workflow' }],
      });
      expect(workflowEnabled.current).toBe(true);
    });

    test('stays true when every collection opts out', () => {
      // Singletons follow the site-level option
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({
        publish_mode: 'editorial_workflow',
        collections: [{ name: 'posts', folder: 'posts', publish_mode: 'simple' }],
      });
      expect(workflowEnabled.current).toBe(true);
    });
  });

  describe('isWorkflowEnabled', () => {
    /** @type {any} */
    const posts = { name: 'posts', folder: 'posts' };
    /** @type {any} */
    const optedOut = { name: 'settings', files: [], publish_mode: 'simple' };
    /** @type {any} */
    const optedIn = { name: 'reviewed', folder: 'reviewed', publish_mode: 'editorial_workflow' };

    test('is false in a change set, which commits to its branch', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
      expect(isWorkflowEnabled(undefined)).toBe(false);
      changeSet.current = undefined;
    });

    test('follows the site-level publish mode for a collection without its own', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'simple' });
      expect(isWorkflowEnabled(posts)).toBe(false);
      expect(isWorkflowEnabled(undefined)).toBe(false);

      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      expect(isWorkflowEnabled(posts)).toBe(true);
      expect(isWorkflowEnabled(undefined)).toBe(true);
    });

    test('lets a collection override the site-level publish mode', () => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      expect(isWorkflowEnabled(optedOut)).toBe(false);

      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'simple' });
      expect(isWorkflowEnabled(optedIn)).toBe(true);
    });

    test('is false when the backend doesn’t implement the feature', () => {
      backendName.current = 'test-repo';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      expect(isWorkflowEnabled(posts)).toBe(false);
      expect(isWorkflowEnabled(optedIn)).toBe(false);
    });

    test('ignores an opt-out for a contributor working on a fork', () => {
      // The contributor can’t write to the configured repository, so every change has to go
      // through a pull request
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
      forkedRepository.current = { owner: 'me', repo: 'site' };
      expect(isWorkflowEnabled(optedOut)).toBe(true);
    });
  });

  describe('isPublishedEntryDraft', () => {
    const published = /** @type {any} */ ({
      slug: 'a',
      locales: { _default: { path: 'content/posts/a.md' } },
    });

    test('is true for an entry on the configured branch without a pull request', () => {
      expect(
        isPublishedEntryDraft(
          /** @type {any} */ ({ collectionName: 'posts', originalEntry: published }),
        ),
      ).toBe(true);
    });

    test('is false once the entry has a pull request', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'a' });

      // The pull request the draft was made from has left the board, e.g. merged
      expect(
        isPublishedEntryDraft(
          /** @type {any} */ ({ collectionName: 'posts', originalEntry: entry }),
        ),
      ).toBe(false);

      // Someone else has started a draft of the entry since it was opened
      allUnpublishedEntries.current = [entry];
      expect(
        isPublishedEntryDraft(
          /** @type {any} */ ({ collectionName: 'posts', originalEntry: published }),
        ),
      ).toBe(false);
    });
  });

  describe('isWorkflowDraft', () => {
    /** @type {any} */
    const optedOut = { name: 'posts', folder: 'posts', publish_mode: 'simple' };

    beforeEach(() => {
      backendName.current = 'github';
      cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
    });

    test('follows the collection’s publish mode for an entry without a pull request', () => {
      const originalEntry = /** @type {any} */ ({
        slug: 'a',
        locales: { _default: { path: 'content/posts/a.md' } },
      });

      expect(
        isWorkflowDraft({ collection: optedOut, collectionName: 'posts', originalEntry }),
      ).toBe(false);
      expect(isWorkflowDraft({ collection: optedOut, collectionName: 'posts' })).toBe(false);
      expect(
        isWorkflowDraft({
          collection: /** @type {any} */ ({ name: 'posts', folder: 'posts' }),
          collectionName: 'posts',
        }),
      ).toBe(true);
    });

    test('keeps an entry that already has a pull request in the workflow', () => {
      // The collection has opted out since the pull request was opened, or a contributor working
      // on a fork opened it. Either way, saving straight to the configured branch would publish
      // the unreviewed changes
      const entry = createEntry({ collectionName: 'posts', subPath: 'a' });

      allUnpublishedEntries.current = [entry];

      expect(
        isWorkflowDraft({ collection: optedOut, collectionName: 'posts', originalEntry: entry }),
      ).toBe(true);
      // The published version was opened, but the pull request is found by the slug
      expect(
        isWorkflowDraft({
          collection: optedOut,
          collectionName: 'posts',
          originalEntry: /** @type {any} */ ({
            slug: 'a',
            locales: { _default: { path: 'content/posts/a.md' } },
          }),
        }),
      ).toBe(true);
      // Another entry in the same collection has no pull request
      expect(
        isWorkflowDraft({
          collection: optedOut,
          collectionName: 'posts',
          originalEntry: /** @type {any} */ ({
            slug: 'b',
            locales: { _default: { path: 'content/posts/b.md' } },
          }),
        }),
      ).toBe(false);
    });
  });

  describe('entries from contributors’ forks', () => {
    /**
     * Create an unpublished entry from the pull request a contributor opened from their fork.
     * @param {object} args Arguments.
     * @param {string} args.collectionName Collection name.
     * @param {string} args.subPath Entry sub path.
     * @param {number} args.number Pull request number.
     * @returns {any} Unpublished entry.
     */
    const createForkEntry = ({ collectionName, subPath, number }) => {
      const entry = createEntry({ collectionName, subPath });

      entry.id = `fork-${number}`;
      entry.workflow.pullRequest = /** @type {any} */ (
        createMockForkPullRequest({ number, collectionName, slug: subPath })
      );

      return entry;
    };

    test('leave the list as it is when there are none', () => {
      const own = createEntry({ collectionName: 'posts', subPath: 'a' });

      allUnpublishedEntries.current = [own];

      // The same array, so nothing downstream recomputes for nothing
      expect(unpublishedEntries.current).toBe(allUnpublishedEntries.current);
    });

    test('are left out of the entries the rest of the CMS shows', () => {
      const own = createEntry({ collectionName: 'posts', subPath: 'a' });
      const fork = createForkEntry({ collectionName: 'posts', subPath: 'a', number: 7 });

      allUnpublishedEntries.current = [fork, own];

      expect(unpublishedEntries.current).toEqual([own]);
      expect(getUnpublishedEntriesByCollection('posts')).toEqual([own]);
      expect(getUnpublishedEntry({ collectionName: 'posts', subPath: 'a' })).toBe(own);

      allUnpublishedEntries.current = [fork];

      // Opening the published entry never lands in the contributor’s pull request
      expect(getUnpublishedEntry({ collectionName: 'posts', subPath: 'a' })).toBeUndefined();
      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'posts',
          slug: 'a',
          entry: /** @type {any} */ (fork),
        }),
      ).toBeUndefined();
    });

    test('tell a draft whose pull request has gone from one still open', () => {
      const fork = createForkEntry({ collectionName: 'posts', subPath: 'a', number: 7 });
      const draft = /** @type {any} */ ({ collectionName: 'posts', originalEntry: fork });

      allUnpublishedEntries.current = [fork];
      expect(isOrphanedForkDraft(draft)).toBe(false);

      allUnpublishedEntries.current = [];
      expect(isOrphanedForkDraft(draft)).toBe(true);
      // Nothing is gone from the maintainers’ own entries, nor from a missing draft
      expect(
        isOrphanedForkDraft(
          /** @type {any} */ ({
            collectionName: 'posts',
            originalEntry: createEntry({ collectionName: 'posts', subPath: 'a' }),
          }),
        ),
      ).toBe(false);
      expect(isOrphanedForkDraft(undefined)).toBe(false);
    });

    test('are found by the number of their pull request', () => {
      const own = createEntry({ collectionName: 'posts', subPath: 'a' });
      const fork7 = createForkEntry({ collectionName: 'posts', subPath: 'a', number: 7 });
      const fork8 = createForkEntry({ collectionName: 'posts', subPath: 'a', number: 8 });

      allUnpublishedEntries.current = [own, fork7, fork8];

      expect(getForkUnpublishedEntry({ collectionName: 'posts', subPath: 'a', number: 8 })).toBe(
        fork8,
      );
      expect(
        getForkUnpublishedEntry({ collectionName: 'posts', subPath: 'b', number: 8 }),
      ).toBeUndefined();
      expect(
        getForkUnpublishedEntry({ collectionName: 'posts', subPath: 'a', number: 9 }),
      ).toBeUndefined();
      // The maintainers’ own pull request isn’t one, whatever its number
      own.workflow.pullRequest = /** @type {any} */ ({ number: 1, branch: 'cms/posts/a' });
      expect(
        getForkUnpublishedEntry({ collectionName: 'posts', subPath: 'a', number: 1 }),
      ).toBeUndefined();
    });
  });

  describe('getUnpublishedEntriesByCollection', () => {
    test('filters the entries by collection', () => {
      allUnpublishedEntries.current = [
        createEntry({ collectionName: 'posts', subPath: 'a' }),
        createEntry({ collectionName: 'pages', subPath: 'b' }),
      ];

      expect(getUnpublishedEntriesByCollection('posts')).toHaveLength(1);
      expect(getUnpublishedEntriesByCollection('pages')).toHaveLength(1);
      expect(getUnpublishedEntriesByCollection('other')).toHaveLength(0);
    });

    test('returns an empty array without a collection name', () => {
      allUnpublishedEntries.current = [createEntry({ collectionName: 'posts', subPath: 'a' })];
      expect(getUnpublishedEntriesByCollection(undefined)).toEqual([]);
    });
  });

  describe('getCompanionEntries', () => {
    const guides = /** @type {any} */ ({ id: 'guides' });
    const help = /** @type {any} */ ({ id: 'help' });
    const jane = /** @type {any} */ ({ id: 'jane' });

    /**
     * Create an entry with new entries riding along in its pull request.
     * @param {any[]} [companions] Companion entries.
     * @returns {any} Unpublished entry.
     */
    const createHost = (companions) => ({
      ...createEntry({ collectionName: 'posts', subPath: 'a' }),
      workflow: { collectionName: 'posts', companions },
    });

    test('collects the entries of the collection from every pull request', () => {
      allUnpublishedEntries.current = [
        createHost([
          { collectionName: 'sections', entry: guides },
          { collectionName: 'authors', entry: jane },
        ]),
        createHost(),
        createHost([{ collectionName: 'sections', entry: help }]),
      ];

      expect(getCompanionEntries('sections')).toEqual([guides, help]);
      expect(getCompanionEntries('tags')).toEqual([]);
    });

    test('looks in the given entries only', () => {
      const host = createHost([{ collectionName: 'sections', entry: help }]);

      allUnpublishedEntries.current = [createHost([{ collectionName: 'sections', entry: guides }])];

      expect(getCompanionEntries('sections', [host])).toEqual([help]);
    });

    test('tells the existing entries changed in a pull request apart from the new ones', () => {
      const ada = /** @type {any} */ ({ id: 'ada' });
      const alan = /** @type {any} */ ({ id: 'alan' });

      const host = createHost([
        { collectionName: 'authors', entry: jane },
        { collectionName: 'authors', entry: ada, edited: true },
      ]);

      allUnpublishedEntries.current = [
        host,
        createHost(),
        createHost([{ collectionName: 'authors', entry: alan, edited: true }]),
      ];

      expect(getCompanionEntries('authors')).toEqual([jane]);
      expect(getEditedCompanionEntries('authors')).toEqual([ada, alan]);
      expect(getEditedCompanionEntries('authors', [host])).toEqual([ada]);
      expect(getEditedCompanionEntries('sections')).toEqual([]);

      expect(findEditingUnpublishedEntry(ada)).toBe(host);
      // A new entry isn’t edited
      expect(findEditingUnpublishedEntry(jane)).toBeUndefined();
      expect(findEditingUnpublishedEntry(guides)).toBeUndefined();
    });

    test('collects the paths of the edited entries on both branches, found by ID', () => {
      /**
       * Create an entry with the given locale file paths.
       * @param {string} id Entry ID.
       * @param {string[]} paths File paths.
       * @returns {any} Entry.
       */
      const createPathEntry = (id, paths) => ({
        id,
        locales: Object.fromEntries(paths.map((path, index) => [`l${index}`, { path }])),
      });

      allEntries.current = [
        createPathEntry('ada', ['authors/ada.md', 'authors/ja/ada.md']),
        createPathEntry('grace', ['authors/grace.md']),
      ];

      expect(
        getEditedCompanionPaths([
          // Renamed on the branch, and the Japanese locale turned off
          {
            collectionName: 'authors',
            entry: createPathEntry('ada', ['authors/ada-l.md']),
            edited: true,
          },
          // No longer on the configured branch
          {
            collectionName: 'authors',
            entry: createPathEntry('alan', ['authors/alan.md']),
            edited: true,
          },
          // A new one isn’t edited
          { collectionName: 'authors', entry: createPathEntry('grace', ['authors/grace.md']) },
        ]),
      ).toEqual({
        paths: ['authors/ada-l.md', 'authors/alan.md'],
        publishedPaths: new Set(['authors/ada.md', 'authors/ja/ada.md']),
      });
    });
  });

  describe('getDeletionSelection', () => {
    /**
     * Get the pull request properties recording the given deletion group in the description.
     * @param {string} group Deletion group ID.
     * @returns {{ description: string }} Properties.
     */
    const recordGroup = (group) => ({
      description: `Automatically generated\n\n<!-- sveltia-cms:deletion-group=${group} -->`,
    });

    /**
     * Create an entry awaiting deletion.
     * @param {string} subPath Sub path.
     * @param {object} [workflow] Workflow property overrides.
     * @param {object} [pullRequest] Pull request property overrides.
     * @returns {any} Unpublished entry.
     */
    const createDeletion = (subPath, workflow = {}, pullRequest = recordGroup('group-1')) => {
      const entry = createEntry({ collectionName: 'posts', subPath });

      return {
        ...entry,
        workflow: {
          ...entry.workflow,
          status: 'pending_deletion',
          pullRequest: { ...entry.workflow.pullRequest, ...pullRequest },
          ...workflow,
        },
      };
    };

    test('lists the entry, then the others of its collection deleted with it', () => {
      const entry = createDeletion('a');
      const other = createDeletion('b');
      const draft = createDeletion('c', { status: 'draft' });
      // A selection is recorded per collection, or collection file, so another one has its own
      const elsewhere = createDeletion('d', { collectionName: 'pages' }, recordGroup('group-3'));
      const file = createDeletion('e', { fileName: 'home' }, recordGroup('group-4'));
      // Deleted one at a time, or in another selection
      const lone = createDeletion('f', {}, {});
      const later = createDeletion('g', {}, recordGroup('group-2'));

      allUnpublishedEntries.current = [other, entry, draft, elsewhere, file, lone, later];

      expect(getDeletionSelection(entry)).toEqual([entry, other]);
      expect(getDeletionSelection(file)).toEqual([file]);
      expect(getDeletionSelection(later)).toEqual([later]);

      // A copy of the entry the store has replaced since isn’t listed a second time
      expect(getDeletionSelection({ ...entry })).toEqual([{ ...entry }, other]);
    });

    test('lists an entry deleted on its own alone', () => {
      // Two entries deleted one at a time, or before the selection was recorded: each pull request
      // removes only the references to its own entry
      const entry = createDeletion('a', {}, {});
      const other = createDeletion('b', {}, {});

      allUnpublishedEntries.current = [other, entry];

      expect(getDeletionSelection(entry)).toEqual([entry]);
    });
  });

  describe('getPullRequestEntries', () => {
    test('lists the unpublished entries of the collection, then the companions', () => {
      const guides = /** @type {any} */ ({ id: 'guides' });
      const section = createEntry({ collectionName: 'sections', subPath: 'about' });

      const host = {
        ...createEntry({ collectionName: 'posts', subPath: 'a' }),
        workflow: {
          collectionName: 'posts',
          companions: [{ collectionName: 'sections', entry: guides }],
        },
      };

      allUnpublishedEntries.current = [host, section];

      expect(getPullRequestEntries('sections')).toEqual([section, guides]);
      expect(getPullRequestEntries('tags')).toEqual([]);
    });
  });

  describe('getUnpublishedEntry', () => {
    test('finds the entry by collection name and sub path', () => {
      allUnpublishedEntries.current = [
        createEntry({ collectionName: 'posts', subPath: 'a' }),
        createEntry({ collectionName: 'posts', subPath: 'b' }),
      ];

      expect(getUnpublishedEntry({ collectionName: 'posts', subPath: 'b' })?.subPath).toBe('b');
      expect(getUnpublishedEntry({ collectionName: 'posts', subPath: 'c' })).toBeUndefined();
      expect(getUnpublishedEntry({ collectionName: 'pages', subPath: 'a' })).toBeUndefined();
    });

    test('finds a collection file by its name rather than its path', () => {
      const entry = createEntry({ collectionName: 'settings', subPath: 'data/site.yml' });

      entry.workflow.fileName = 'site';
      allUnpublishedEntries.current = [entry];

      // The URL carries the file name, while the entry’s `subPath` is the whole file path
      expect(getUnpublishedEntry({ collectionName: 'settings', subPath: 'site' })).toBe(entry);

      expect(
        getUnpublishedEntry({ collectionName: 'settings', subPath: 'data/site.yml' }),
      ).toBeUndefined();
    });
  });

  describe('getRenamedUnpublishedEntry', () => {
    const published = /** @type {any} */ ({
      subPath: 'a',
      locales: { _default: { path: 'content/posts/a.md' } },
    });

    /**
     * Create an unpublished entry that has moved from the given paths.
     * @param {string} subPath Entry sub path.
     * @param {string[]} previousPaths Previous paths.
     * @param {string} [collectionName] Collection name.
     * @returns {any} Unpublished entry.
     */
    const createMovedEntry = (subPath, previousPaths, collectionName = 'posts') => {
      const entry = createEntry({ collectionName, subPath });

      entry.workflow.previousPaths = previousPaths;

      return entry;
    };

    /**
     * Look up the entry that has renamed the published one.
     * @returns {any} Unpublished entry, if any.
     */
    const find = () => getRenamedUnpublishedEntry({ collectionName: 'posts', entry: published });

    test('finds the entry that has renamed the published one', () => {
      const renamed = createMovedEntry('b', ['content/posts/a.md']);

      allUnpublishedEntries.current = [createMovedEntry('c', ['content/posts/x.md']), renamed];

      expect(find()).toBe(renamed);
    });

    test('finds the same entry as the list when several have renamed the published one', () => {
      allEntries.current = [published];
      allUnpublishedEntries.current = [
        createMovedEntry('b', ['content/posts/a.md']),
        createMovedEntry('c', ['content/posts/a.md']),
      ];

      const renamed = find();

      expect(renamed?.subPath).toBe('c');
      expect(swapUnpublishedEntries([published], allUnpublishedEntries.current)).toEqual([renamed]);
    });

    test('ignores an entry moved along with the nested one the draft is of', () => {
      /**
       * Create a published page.
       * @param {string} subPath Entry sub path.
       * @returns {any} Entry.
       */
      const createPage = (subPath) => ({
        id: subPath,
        subPath,
        locales: { _default: { path: `content/posts/${subPath}.md` } },
      });

      const child = createPage('old/child/index');
      const parent = createPage('old/index');

      const moved = createMovedEntry('new/index', [
        'content/posts/old/child/index.md',
        'content/posts/old/index.md',
      ]);

      allEntries.current = [child, parent];
      allUnpublishedEntries.current = [moved];

      expect(getRenamedUnpublishedEntry({ collectionName: 'posts', entry: parent })).toBe(moved);
      expect(getRenamedUnpublishedEntry({ collectionName: 'posts', entry: child })).toBeUndefined();
    });

    test('ignores an entry deleted along with an edit to another one', () => {
      const edited = /** @type {any} */ ({
        subPath: 'b',
        locales: { _default: { path: 'content/posts/b.md' } },
      });

      allEntries.current = [published, edited];
      allUnpublishedEntries.current = [createMovedEntry('b', ['content/posts/a.md'])];

      expect(find()).toBeUndefined();
    });

    test('finds the entry when only one of its locales has been renamed', () => {
      const entry = /** @type {any} */ ({
        subPath: 'a',
        locales: { en: { path: 'content/posts/a.en.md' }, fr: { path: 'content/posts/a.fr.md' } },
      });

      const renamed = createMovedEntry('b', ['content/posts/a.en.md']);

      renamed.locales = {
        en: { path: 'content/posts/b.en.md' },
        fr: { path: 'content/posts/a.fr.md' },
      };
      allEntries.current = [entry];
      allUnpublishedEntries.current = [renamed];

      expect(getRenamedUnpublishedEntry({ collectionName: 'posts', entry })).toBe(renamed);
    });

    test('ignores a previous path the entry still occupies, e.g. that of an array file', () => {
      allUnpublishedEntries.current = [createMovedEntry('a', ['content/posts/a.md'])];

      expect(find()).toBeUndefined();
    });

    test('ignores an entry of another collection', () => {
      allUnpublishedEntries.current = [createMovedEntry('b', ['content/posts/a.md'], 'pages')];

      expect(find()).toBeUndefined();
    });

    test('ignores an entry from a contributor’s fork', () => {
      const fork = createMovedEntry('b', ['content/posts/a.md']);

      fork.workflow.pullRequest = createMockForkPullRequest({ slug: 'b' });
      allUnpublishedEntries.current = [fork];

      expect(find()).toBeUndefined();
    });
  });

  describe('getUnpublishedEntryBySlug', () => {
    /**
     * Create the published entry a branch would hold.
     * @param {string} path File path.
     * @returns {any} Entry.
     */
    const createPublished = (path) => ({ locales: { _default: { path } } });

    test('finds the entry by the branch opened for it', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });
      const published = createPublished('content/posts/hello.md');

      // The branch keeps the slug the entry had when the pull request was opened
      entry.slug = 'renamed';
      entry.subPath = 'renamed';
      allUnpublishedEntries.current = [entry];

      expect(
        getUnpublishedEntryBySlug({ collectionName: 'posts', slug: 'hello', entry: published }),
      ).toBe(entry);
      expect(
        getUnpublishedEntryBySlug({ collectionName: 'posts', slug: 'renamed', entry: published }),
      ).toBeUndefined();
      expect(
        getUnpublishedEntryBySlug({ collectionName: 'pages', slug: 'hello', entry: published }),
      ).toBeUndefined();
    });

    test('finds a nested entry whether or not its branch encodes the slashes', () => {
      const encoded = createEntry({ collectionName: 'pages', subPath: 'about/ethos' });
      const legacy = createEntry({ collectionName: 'pages', subPath: 'about/team' });

      encoded.workflow.pullRequest.branch = 'cms/pages/about%2Fethos';
      allUnpublishedEntries.current = [encoded, legacy];

      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'pages',
          slug: 'about/ethos',
          entry: createPublished('content/pages/about/ethos.md'),
        }),
      ).toBe(encoded);
      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'pages',
          slug: 'about/team',
          entry: createPublished('content/pages/about/team.md'),
        }),
      ).toBe(legacy);
      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'pages',
          slug: 'about',
          entry: createPublished('content/pages/about.md'),
        }),
      ).toBeUndefined();
    });

    test('only finds a pull request that holds the entry', () => {
      // Someone opened a pull request under the entry’s branch name that holds another entry.
      // Taking it for the entry’s would make its editor offer to publish that other entry
      const squatter = createEntry({ collectionName: 'posts', subPath: 'zzz' });

      squatter.workflow.pullRequest.branch = 'cms/posts/hello';
      allUnpublishedEntries.current = [squatter];

      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'posts',
          slug: 'hello',
          entry: createPublished('content/posts/hello.md'),
        }),
      ).toBeUndefined();

      // A renamed entry is matched by the path it vacates
      /** @type {any} */ (squatter.workflow).previousPaths = ['content/posts/hello.md'];

      expect(
        getUnpublishedEntryBySlug({
          collectionName: 'posts',
          slug: 'hello',
          entry: createPublished('content/posts/hello.md'),
        }),
      ).toBe(squatter);

      // A new entry has no pull request yet
      expect(
        getUnpublishedEntryBySlug({ collectionName: 'posts', slug: 'hello', entry: undefined }),
      ).toBeUndefined();
    });
  });

  describe('getUnpublishedEntryByBranch', () => {
    test('finds the entry by its branch name as is', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

      allUnpublishedEntries.current = [entry];

      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(entry);
      expect(getUnpublishedEntryByBranch('cms/posts/hello-2')).toBeUndefined();
    });
  });

  describe('getUnpublishedEntryById', () => {
    test('finds the current entry in the store by its ID', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

      allUnpublishedEntries.current = [entry];

      // A copy held since an action started resolves to the entry in the store now
      expect(getUnpublishedEntryById(/** @type {any} */ ({ ...entry }).id)).toBe(entry);
      // An entry that has left the board, or none at all
      expect(getUnpublishedEntryById('posts/gone')).toBeUndefined();
      expect(getUnpublishedEntryById(undefined)).toBeUndefined();
    });
  });

  describe('getUnpublishedEntryByDraft', () => {
    test('returns nothing for a new entry', () => {
      allUnpublishedEntries.current = [createEntry({ collectionName: 'posts', subPath: 'hello' })];

      expect(getUnpublishedEntryByDraft({ collectionName: 'posts' })).toBeUndefined();
    });

    test('finds the entry by the branch it is already associated with', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

      // The slug was edited after the pull request was opened, so the branch still carries the old
      // slug while the entry has the new one
      entry.slug = 'renamed';
      entry.subPath = 'renamed';
      allUnpublishedEntries.current = [entry];

      expect(getUnpublishedEntryByDraft({ collectionName: 'posts', originalEntry: entry })).toBe(
        entry,
      );
    });

    test('follows an entry replaced in the store', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });
      const updated = { ...entry, workflow: { ...entry.workflow, status: 'pending_review' } };

      allUnpublishedEntries.current = [updated];

      expect(getUnpublishedEntryByDraft({ collectionName: 'posts', originalEntry: entry })).toBe(
        updated,
      );
    });

    test('falls back to the branch derived from the slug', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });
      const { workflow, ...publishedEntry } = entry;

      allUnpublishedEntries.current = [entry];

      expect(workflow).toBeDefined();
      // The editor opened the published version, e.g. before the pull request was found
      expect(
        getUnpublishedEntryByDraft({ collectionName: 'posts', originalEntry: publishedEntry }),
      ).toBe(entry);
      expect(
        getUnpublishedEntryByDraft({ collectionName: 'pages', originalEntry: publishedEntry }),
      ).toBeUndefined();
    });

    test('addresses a collection file by its name', () => {
      const entry = createEntry({ collectionName: 'settings', subPath: 'data/site.yml' });
      const { workflow, ...publishedEntry } = entry;

      entry.workflow.fileName = 'site';
      entry.workflow.pullRequest.branch = 'cms/settings/site';
      allUnpublishedEntries.current = [entry];

      expect(workflow).toBeDefined();
      expect(
        getUnpublishedEntryByDraft({
          collectionName: 'settings',
          fileName: 'site',
          originalEntry: publishedEntry,
        }),
      ).toBe(entry);
    });

    test('returns nothing once the pull request is gone', () => {
      const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

      allUnpublishedEntries.current = [];

      expect(
        getUnpublishedEntryByDraft({ collectionName: 'posts', originalEntry: entry }),
      ).toBeUndefined();
    });
  });
});

describe('finishLoadingUnpublishedEntries', () => {
  test('marks the unpublished entries as loaded', () => {
    unpublishedEntriesLoading.current = true;
    unpublishedEntriesLoaded.current = false;
    finishLoadingUnpublishedEntries();
    expect(unpublishedEntriesLoading.current).toBe(false);
    expect(unpublishedEntriesLoaded.current).toBe(true);
    unpublishedEntriesLoaded.current = false;
  });
});

describe('getPublishedVersion', () => {
  beforeEach(() => {
    allEntries.current = [];
  });

  test('returns the published entry sharing a file path', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    const published = /** @type {any} */ ({
      id: 'p1',
      locales: { _default: { path: 'content/posts/hello.md' } },
    });

    allEntries.current = [published];

    expect(getPublishedVersion(entry)).toBe(published);
  });

  test('matches the path the entry had before the pull request renamed it', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'renamed' });

    const published = /** @type {any} */ ({
      id: 'p1',
      locales: { _default: { path: 'content/posts/hello.md' } },
    });

    entry.workflow.previousPaths = ['content/posts/hello.md'];
    allEntries.current = [published];

    expect(getPublishedVersion(entry)).toBe(published);
  });

  test('is undefined for an entry that has never been published', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/other.md' } } }),
    ];

    expect(getPublishedVersion(entry)).toBeUndefined();
  });

  test('is undefined for a published entry, which has no other version', () => {
    const published = /** @type {any} */ ({
      id: 'p1',
      locales: { _default: { path: 'content/posts/hello.md' } },
    });

    allEntries.current = [published];

    expect(getPublishedVersion(published)).toBeUndefined();
  });
});

describe('getEntryIdsInPullRequests', () => {
  test('returns the published entries changed in any pull request', async () => {
    const edited = createEntry({ collectionName: 'posts', subPath: 'hello' });
    const brandNew = createEntry({ collectionName: 'posts', subPath: 'new' });

    brandNew.workflow.companions = [
      { collectionName: 'authors', entry: { id: 'jane' }, edited: true },
      // Created along with the post, so it has never been published
      { collectionName: 'tags', entry: { id: 'travel' } },
    ];
    allEntries.current = /** @type {any[]} */ ([
      { id: 'p1', locales: { _default: { path: 'content/posts/hello.md' } } },
      { id: 'p2', locales: { _default: { path: 'content/posts/other.md' } } },
      { id: 'jane', locales: { _default: { path: 'content/authors/jane.md' } } },
    ]);
    allUnpublishedEntries.current = [edited, brandNew];
    onTestFinished(() => {
      allEntries.current = [];
      allUnpublishedEntries.current = [];
    });

    expect(await getEntryIdsInPullRequests()).toEqual(new Set(['p1', 'jane']));
  });
});

describe('hasPublishedVersion', () => {
  beforeEach(() => {
    allEntries.current = [];
  });

  test('is true when a published entry shares a file path', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/hello.md' } } }),
    ];

    expect(hasPublishedVersion(entry)).toBe(true);
  });

  test('matches the path the entry had before the pull request renamed it', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'renamed' });

    entry.workflow.previousPaths = ['content/posts/hello.md'];

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/hello.md' } } }),
    ];

    expect(hasPublishedVersion(entry)).toBe(true);
  });

  test('is false for an entry that has never been published', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/other.md' } } }),
    ];

    expect(hasPublishedVersion(entry)).toBe(false);
    allEntries.current = [];
    expect(hasPublishedVersion(entry)).toBe(false);
  });

  test('is true for a collection file, which can never be deleted from the site', () => {
    const entry = createEntry({ collectionName: 'settings', subPath: 'site' });

    entry.workflow.fileName = 'site';

    // The file hasn’t been written to the configured branch yet, but it’s still part of the
    // collection, so the pull request can only be discarded, never deleted
    expect(hasPublishedVersion(entry)).toBe(true);
  });

  test('matches any locale of a multilingual entry', () => {
    const entry = /** @type {any} */ ({
      locales: {
        en: { path: 'content/posts/en/hello.md' },
        fr: { path: 'content/posts/fr/hello.md' },
      },
      workflow: {},
    });

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { fr: { path: 'content/posts/fr/hello.md' } } }),
    ];

    expect(hasPublishedVersion(entry)).toBe(true);
  });
});

describe('isDiscardableDraft', () => {
  beforeEach(() => {
    allEntries.current = [];
  });

  test('is true for an entry with a pull request that has never been published', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    expect(isDiscardableDraft(entry)).toBe(true);

    // The pull request changes a published entry, which deleting it takes off the site
    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/hello.md' } } }),
    ];

    expect(isDiscardableDraft(entry)).toBe(false);
  });

  test('is false for a published entry or no entry', () => {
    expect(isDiscardableDraft(/** @type {any} */ ({ id: 'p1', locales: {} }))).toBe(false);
    expect(isDiscardableDraft(undefined)).toBe(false);
  });
});

describe('checkPublishedVersion', () => {
  beforeEach(() => {
    allEntries.current = [];
  });

  test('is false without an entry', () => {
    expect(checkPublishedVersion(undefined)).toBe(false);
  });

  test('tells whether the entry has a published version', () => {
    const entry = createEntry({ collectionName: 'posts', subPath: 'hello' });

    expect(checkPublishedVersion(entry)).toBe(false);

    allEntries.current = [
      /** @type {any} */ ({ id: 'p1', locales: { _default: { path: 'content/posts/hello.md' } } }),
    ];

    expect(checkPublishedVersion(entry)).toBe(true);
  });

  test('makes a derived state depend on the published entries', () => {
    const entry = createEntry({ collectionName: 'settings', subPath: 'site' });
    let count = 0;

    entry.workflow.fileName = 'site';

    const state = createDerivedState(() => {
      count += 1;

      return checkPublishedVersion(entry);
    });

    expect(state.current).toBe(true);
    // A collection file doesn’t need the store to be looked up, but it’s read all the same
    allEntries.current = [];
    expect(state.current).toBe(true);
    expect(count).toBe(2);
  });
});

describe('mergeUnpublishedEntries', () => {
  /**
   * Create a published entry for testing.
   * @param {string} id Entry ID.
   * @param {string} path File path.
   * @returns {any} Entry.
   */
  const createPublished = (id, path) => ({ id, locales: { _default: { path, content: {} } } });

  /**
   * Create an unpublished entry for testing.
   * @param {string} id Entry ID.
   * @param {string} path File path.
   * @param {string[]} [previousPaths] Paths the pull request renamed the entry from.
   * @returns {any} Unpublished entry.
   */
  const createDraft = (id, path, previousPaths = []) => ({
    id,
    locales: { _default: { path, content: {} } },
    workflow: { collectionName: 'posts', status: 'draft', previousPaths },
  });

  test('returns the published entries as is without any draft', () => {
    const entries = [createPublished('a', 'content/posts/a.md')];

    expect(mergeUnpublishedEntries(entries, [])).toBe(entries);
  });

  test('replaces a published entry with its pending version', () => {
    const published = createPublished('a', 'content/posts/a.md');
    const draft = createDraft('a-draft', 'content/posts/a.md');
    const result = mergeUnpublishedEntries([published, createPublished('b', 'b.md')], [draft]);

    expect(result.map((/** @type {any} */ { id }) => id)).toEqual(['a-draft', 'b']);
  });

  test('includes a draft that has never been published', () => {
    const published = createPublished('a', 'content/posts/a.md');
    const draft = createDraft('new', 'content/posts/new.md');

    // A new entry isn’t in `allEntries` at all, so it has to be appended
    expect(
      mergeUnpublishedEntries([published], [draft]).map((/** @type {any} */ { id }) => id),
    ).toEqual(['a', 'new']);
  });

  test('lists a renamed entry once, under its pending version', () => {
    const published = createPublished('a', 'content/posts/old.md');
    const draft = createDraft('a-draft', 'content/posts/new.md', ['content/posts/old.md']);

    expect(
      mergeUnpublishedEntries([published], [draft]).map((/** @type {any} */ { id }) => id),
    ).toEqual(['a-draft']);
  });
});

describe('swapUnpublishedEntries', () => {
  /**
   * Create an entry for testing.
   * @param {string} id Entry ID.
   * @param {Record<string, string>} paths File path of each locale.
   * @param {object} [workflow] Workflow properties, for an unpublished entry.
   * @returns {any} Entry.
   */
  const createEntryWithPaths = (id, paths, workflow) => ({
    id,
    locales: Object.fromEntries(
      Object.entries(paths).map(([locale, path]) => [locale, { path, content: {} }]),
    ),
    ...(workflow ? { workflow } : {}),
  });

  test('returns the given array as is without any draft', () => {
    const entries = [createEntryWithPaths('a', { _default: 'a.md' })];

    expect(swapUnpublishedEntries(entries, [])).toBe(entries);
  });

  test('swaps in a draft and keeps the order of the published entries', () => {
    const a = createEntryWithPaths('a', { _default: 'a.md' });
    const b = createEntryWithPaths('b', { _default: 'b.md' });
    const draft = createEntryWithPaths('b-draft', { _default: 'b.md' }, { status: 'draft' });
    const result = swapUnpublishedEntries([a, b], [draft]);

    expect(result).toEqual([a, draft]);
    expect(result[0]).toBe(a);
  });

  test('does not append a draft that matches no published entry', () => {
    const a = createEntryWithPaths('a', { _default: 'a.md' });
    const draft = createEntryWithPaths('new', { _default: 'new.md' }, { status: 'draft' });

    expect(swapUnpublishedEntries([a], [draft])).toEqual([a]);
  });

  test('matches a multi-file entry by the path of any locale', () => {
    const published = createEntryWithPaths('a', { en: 'en/a.md', ja: 'ja/a.md' });
    const draft = createEntryWithPaths('a-draft', { ja: 'ja/a.md' }, { status: 'draft' });

    expect(swapUnpublishedEntries([published], [draft])).toEqual([draft]);
  });

  test('matches an entry by a path the pull request renamed it from', () => {
    const published = createEntryWithPaths('a', { _default: 'old.md' });

    const draft = createEntryWithPaths(
      'a-draft',
      { _default: 'new.md' },
      { status: 'draft', previousPaths: ['old.md'] },
    );

    expect(swapUnpublishedEntries([published], [draft])).toEqual([draft]);
  });
});

describe('isPendingDeletion', () => {
  test('detects an entry whose pull request deletes it', () => {
    expect(
      isPendingDeletion(/** @type {any} */ ({ workflow: { status: 'pending_deletion' } })),
    ).toBe(true);
  });

  test('ignores an entry at any other status, a published entry and no entry', () => {
    expect(
      isPendingDeletion(/** @type {any} */ ({ workflow: { status: 'pending_publish' } })),
    ).toBe(false);
    expect(isPendingDeletion(/** @type {any} */ ({ locales: {} }))).toBe(false);
    expect(isPendingDeletion(undefined)).toBe(false);
  });
});

describe('Test canMergePullRequest()', () => {
  const pullRequest = /** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' });

  test('lets the user merge when nothing says otherwise', () => {
    expect(canMergePullRequest(pullRequest)).toBe(true);
    expect(canMergePullRequest({ ...pullRequest, canMerge: true })).toBe(true);
  });

  test('refuses a pull request the user can’t merge', () => {
    expect(canMergePullRequest({ ...pullRequest, canMerge: false })).toBe(false);
  });

  test('refuses a pull request from a contributor’s fork', () => {
    expect(
      canMergePullRequest({
        ...pullRequest,
        canMerge: true,
        fork: { owner: 'alice', repo: 'website', editable: true },
      }),
    ).toBe(false);
  });

  test('refuses every pull request when the user can’t merge into the branch', () => {
    mergeLockedBranch.current = 'main';

    try {
      expect(canMergePullRequest({ ...pullRequest, canMerge: true })).toBe(false);
    } finally {
      mergeLockedBranch.current = undefined;
    }
  });
});

describe('Test isPublishAllowed()', () => {
  const pullRequest = /** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' });
  const collection = /** @type {any} */ ({ name: 'posts' });

  /**
   * Create an unpublished entry at the given status.
   * @param {string} status Workflow status.
   * @param {object} [overrides] Pull request overrides.
   * @returns {any} Entry.
   */
  const createWorkflowEntry = (status, overrides = {}) => ({
    locales: {},
    workflow: { status, pullRequest: { ...pullRequest, files: [], ...overrides } },
  });

  test('allows publishing a ready entry or carrying out a pending deletion', () => {
    expect(isPublishAllowed(createWorkflowEntry('pending_publish'), collection)).toBe(true);
    expect(isPublishAllowed(createWorkflowEntry('pending_deletion'), collection)).toBe(true);
    expect(isPublishAllowed(createWorkflowEntry('pending_publish'), undefined)).toBe(true);
  });

  test('refuses an entry that hasn’t reached the last stage', () => {
    expect(isPublishAllowed(createWorkflowEntry('draft'), collection)).toBe(false);
    expect(isPublishAllowed(createWorkflowEntry('pending_review'), collection)).toBe(false);
  });

  test('refuses when the collection’s `publish` option is disabled', () => {
    expect(
      isPublishAllowed(createWorkflowEntry('pending_publish'), { ...collection, publish: false }),
    ).toBe(false);
  });

  test('refuses a pull request the user can’t merge', () => {
    expect(
      isPublishAllowed(createWorkflowEntry('pending_publish', { canMerge: false }), collection),
    ).toBe(false);
  });

  test('refuses an Open Authoring contributor', () => {
    forkedRepository.current = { owner: 'me', repo: 'site' };

    try {
      expect(isPublishAllowed(createWorkflowEntry('pending_publish'), collection)).toBe(false);
    } finally {
      forkedRepository.current = undefined;
    }
  });

  test('allows publishing from the last configured stage', () => {
    const noReview = {
      ...collection,
      publish_mode: { type: 'editorial_workflow', stages: ['draft', 'pending_publish'] },
    };

    expect(
      isPublishAllowed(createWorkflowEntry('draft'), { ...collection, publish_mode: 'preview' }),
    ).toBe(true);
    expect(isPublishAllowed(createWorkflowEntry('draft'), noReview)).toBe(false);
    // A pull request labelled In Review counts as a draft when the stage is left out
    expect(isPublishAllowed(createWorkflowEntry('pending_review'), noReview)).toBe(false);
    expect(isPublishAllowed(createWorkflowEntry('pending_publish'), noReview)).toBe(true);

    // Direct publishing skips the review altogether
    expect(
      isPublishAllowed(createWorkflowEntry('draft'), {
        ...collection,
        publish_mode: { type: 'editorial_workflow', direct_publish: true },
      }),
    ).toBe(true);
  });

  test('refuses to skip the review of an entry riding along that has to be reviewed', () => {
    mockAlongCollections();

    const directPublish = {
      ...collection,
      publish_mode: { type: 'editorial_workflow', direct_publish: true },
    };

    /**
     * Create a draft riding along with entries of the given collections.
     * @param {string[]} names Collection names.
     * @returns {any} Entry.
     */
    const createDraftWith = (names) => {
      const entry = createWorkflowEntry('draft');

      entry.workflow.companions = names.map((collectionName) => ({ collectionName }));

      return entry;
    };

    expect(isPublishAllowed(createDraftWith(['tags', 'authors']), directPublish)).toBe(true);
    expect(isPublishAllowed(createDraftWith(['tags', 'reviewed']), directPublish)).toBe(false);

    // Once reviewed, the entries riding along are published with it
    const ready = createDraftWith(['reviewed']);

    ready.workflow.status = 'pending_publish';
    expect(isPublishAllowed(ready, directPublish)).toBe(true);
  });
});

describe('Test getPublishAction()', () => {
  const collection = /** @type {any} */ ({ name: 'posts' });
  const fork = { owner: 'alice', repo: 'website', editable: true };

  /**
   * Create an unpublished entry at the given status.
   * @param {string} status Workflow status.
   * @param {object} [overrides] Pull request overrides.
   * @returns {any} Entry.
   */
  const createWorkflowEntry = (status, overrides = {}) => ({
    locales: {},
    workflow: {
      status,
      pullRequest: {
        number: 7,
        url: 'https://github.com/owner/repo/pull/7',
        files: [],
        fork,
        ...overrides,
      },
    },
  });

  test('offers the Publish button for the maintainers’ own pull request once it’s ready', () => {
    expect(
      getPublishAction(createWorkflowEntry('pending_publish', { fork: undefined }), collection),
    ).toBe('publish');
  });

  test('offers the link where a pull request from a fork could otherwise be published', () => {
    expect(getPublishAction(createWorkflowEntry('pending_publish'), collection)).toBe('review');
    expect(getPublishAction(createWorkflowEntry('pending_deletion'), collection)).toBe('review');
  });

  test('offers nothing before the last stage, or when publishing is hidden', () => {
    expect(getPublishAction(createWorkflowEntry('pending_review'), collection)).toBeUndefined();
    expect(
      getPublishAction(createWorkflowEntry('pending_publish'), { ...collection, publish: false }),
    ).toBeUndefined();
  });

  test('offers nothing for a pull request from a fork without a URL', () => {
    expect(
      getPublishAction(createWorkflowEntry('pending_publish', { url: undefined }), collection),
    ).toBeUndefined();
  });
});

describe('Test external review', () => {
  const url = 'https://github.com/owner/repo/pull/7';
  const external = { type: 'editorial_workflow', external_review: true, direct_publish: true };
  const collection = /** @type {any} */ ({ name: 'posts', publish_mode: external });

  /**
   * Create an unpublished entry.
   * @param {string} status Workflow status.
   * @param {object} [workflow] Workflow overrides.
   * @param {object} [pullRequest] Pull request overrides.
   * @returns {any} Entry.
   */
  const createExternalEntry = (status, workflow = {}, pullRequest = {}) => ({
    locales: {},
    workflow: {
      status,
      collectionName: 'posts',
      pullRequest: { number: 7, url, files: [], ...pullRequest },
      ...workflow,
    },
  });

  beforeEach(() => {
    forkedRepository.current = undefined;
    mergeLockedBranch.current = undefined;
    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'posts' ? collection : /** @type {any} */ ({ name }),
    );
    onTestFinished(() => {
      vi.mocked(getCollection).mockReset();
      forkedRepository.current = undefined;
    });
  });

  test('never allows publishing', () => {
    const entry = createExternalEntry('pending_publish');

    expect(isPublishAllowed(entry, collection)).toBe(false);
    expect(isDirectPublishAllowed(collection, entry)).toBe(false);
    expect(isDirectPublishAllowed(collection, undefined)).toBe(false);
  });

  test('links to the pull request after the drafting stage, even with `publish: false`', () => {
    expect(getPublishAction(createExternalEntry('draft'), collection)).toBeUndefined();
    ['pending_review', 'pending_publish', 'pending_deletion'].forEach((status) => {
      expect(getPublishAction(createExternalEntry(status), { ...collection, publish: false })).toBe(
        'review',
      );
    });
  });

  test('links to nothing without a URL, or for a closed request', () => {
    expect(
      getPublishAction(createExternalEntry('pending_publish', {}, { url: undefined }), collection),
    ).toBeUndefined();
    expect(
      getPublishAction(createExternalEntry('pending_publish', {}, { closed: true }), collection),
    ).toBeUndefined();
  });

  test('applies through a companion, even when the own collection allows direct publishing', () => {
    const direct = /** @type {any} */ ({
      name: 'pages',
      publish_mode: { type: 'preview', direct_publish: true },
    });

    vi.mocked(getCollection).mockImplementation((name) => (name === 'posts' ? collection : direct));

    const entry = createExternalEntry('draft', {
      collectionName: 'pages',
      companions: [{ collectionName: 'posts' }],
    });

    expect(isPublishAllowed(entry, direct)).toBe(false);
    expect(isDirectPublishAllowed(direct, entry)).toBe(false);
    // There’s no stage after the drafting one to move to
    expect(getPublishAction(entry, direct)).toBe('review');
  });

  test('links a contributor to their own pull request, with or without the option', () => {
    forkedRepository.current = { owner: 'me', repo: 'site' };

    const plain = /** @type {any} */ ({ name: 'pages' });

    expect(getPublishAction(createExternalEntry('draft', { collectionName: 'pages' }), plain)).toBe(
      'review',
    );
    expect(
      getPublishAction(createExternalEntry('draft', {}, { url: undefined }), collection),
    ).toBeUndefined();
    expect(
      getPublishAction(createExternalEntry('draft', {}, { closed: true }), collection),
    ).toBeUndefined();
  });
});

describe('Test canSkipReviewAlong()', () => {
  test('allows skipping the review of the entries whose collections allow it', () => {
    mockAlongCollections();

    expect(canSkipReviewAlong([])).toBe(true);
    expect(canSkipReviewAlong([{ collectionName: 'tags' }, { collectionName: 'authors' }])).toBe(
      true,
    );
    expect(canSkipReviewAlong([{ collectionName: 'tags' }, { collectionName: 'reviewed' }])).toBe(
      false,
    );
  });
});

describe('Test isDirectPublishAllowed()', () => {
  const collection = /** @type {any} */ ({
    name: 'posts',
    publish_mode: { type: 'editorial_workflow', direct_publish: true },
  });

  const entry = /** @type {any} */ ({
    locales: {},
    workflow: { pullRequest: { branch: 'cms/posts/hello', files: [] } },
  });

  beforeEach(() => {
    lockedBranch.current = undefined;
    mergeLockedBranch.current = undefined;
    forkedRepository.current = undefined;
  });

  test('allows it when the option is enabled', () => {
    expect(isDirectPublishAllowed(collection, undefined)).toBe(true);
    expect(isDirectPublishAllowed(collection, entry)).toBe(true);
  });

  test('refuses it without the option or a collection', () => {
    expect(isDirectPublishAllowed(undefined, undefined)).toBe(false);
    expect(isDirectPublishAllowed(/** @type {any} */ ({ name: 'posts' }), undefined)).toBe(false);
    expect(
      isDirectPublishAllowed(
        /** @type {any} */ ({ name: 'posts', publish_mode: { direct_publish: true } }),
        undefined,
      ),
    ).toBe(false);
  });

  test('refuses it when publishing is disabled for the collection', () => {
    expect(isDirectPublishAllowed({ ...collection, publish: false }, undefined)).toBe(false);
  });

  test('refuses it to an Open Authoring contributor', () => {
    forkedRepository.current = { owner: 'me', repo: 'site' };
    expect(isDirectPublishAllowed(collection, undefined)).toBe(false);
    forkedRepository.current = undefined;
  });

  test('refuses it to a user who can’t push to the branch, or merge the pull request', () => {
    lockedBranch.current = 'main';
    expect(isDirectPublishAllowed(collection, undefined)).toBe(false);
    expect(isDirectPublishAllowed(collection, entry)).toBe(true);

    lockedBranch.current = undefined;
    mergeLockedBranch.current = 'main';
    expect(isDirectPublishAllowed(collection, undefined)).toBe(true);
    expect(isDirectPublishAllowed(collection, entry)).toBe(false);
  });
});

describe('isDraftLocked', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
    onTestFinished(() => {
      cmsConfig.current = undefined;
    });
  });

  test('returns false without a draft, or for an editable one', () => {
    expect(isDraftLocked(undefined)).toBe(false);
    expect(isDraftLocked(null)).toBe(false);
    expect(isDraftLocked(/** @type {any} */ ({ collection: {}, originalEntry: undefined }))).toBe(
      false,
    );
  });

  test('detects a read-only draft', () => {
    expect(isDraftLocked(/** @type {any} */ ({ collection: { readonly: true } }))).toBe(true);
  });

  test('detects a draft whose entry is awaiting deletion', () => {
    expect(
      isDraftLocked(
        /** @type {any} */ ({
          collection: {},
          originalEntry: { workflow: { status: 'pending_deletion' } },
        }),
      ),
    ).toBe(true);
  });
});
