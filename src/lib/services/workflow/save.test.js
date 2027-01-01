import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetBlob } from '$lib/services/assets/info';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { createCommitMessage } from '$lib/services/backends/git/shared/commits';
import { createFileList } from '$lib/services/backends/process';
import { getCommitAuthor } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import {
  allUnpublishedEntries,
  getUnpublishedEntryByBranch,
  publishingBranches,
} from '$lib/services/workflow';
import { getUsedAssetPaths } from '$lib/services/workflow/assets';
import { findOtherCollectionFolder } from '$lib/services/workflow/entries';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { saveWorkflowChanges } from '$lib/services/workflow/save';
import { upsertUnpublishedEntry } from '$lib/services/workflow/unpublished-store';
import { createMockForkPullRequest } from '$lib/test/factories';
import { classifyFiles, createCompanion, createEntry, workflowService } from '$lib/test/workflow';

const { additions } = vi.hoisted(() => ({
  additions: {
    cancelEntrySchedule: vi.fn(),
    recordScheduleCommit: vi.fn(),
    renewEntrySchedule: vi.fn(),
  },
}));

vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn(() => additions) }));
vi.mock('$lib/services/api/events');
vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));
vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/backends/process', () => ({
  createFileList: vi.fn(() => ({ entryFiles: [], assetFiles: [] })),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(() => ({ name: 'posts', _type: 'entry', _file: {} })),
}));
vi.mock('$lib/services/workflow/companion-listing', () => ({
  isCompanionListable: vi.fn((name) => name !== 'locked'),
}));
vi.mock('$lib/services/workflow/entries', async (importOriginal) => ({
  ...(await importOriginal()),
  findOtherCollectionFolder: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/collections', () => ({
  getAssociatedCollections: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/backends/commit-prompt', () => ({
  promptCommitMessage: vi.fn(async (_changes, options) => options),
}));
vi.mock('$lib/services/backends/git/shared/commits');
vi.mock('$lib/services/backends/save');
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({ resolveCacheDB: vi.fn() }));
vi.mock('$lib/services/deployments/resolve');
vi.mock('$lib/services/workflow/deploy');
vi.mock('$lib/services/workflow/merge-checks', () => ({
  checkReviewedHead: vi.fn(),
  verifyMergeState: vi.fn(),
}));
vi.mock('$lib/services/workflow/assets', async (importOriginal) => ({
  ...(await importOriginal()),
  getUsedAssetPaths: vi.fn(() => new Set()),
}));

/**
 * Find the given asset paths that the given entry or its companions hold in their content.
 * @param {any} entry Entry.
 * @param {any[]} companions Companion entries.
 * @param {string[]} paths Asset paths.
 * @returns {Set<string>} Paths used.
 */
const findUsedAssetPaths = (entry, companions, paths) => {
  const content = JSON.stringify(
    [entry, ...companions.map((c) => c.entry)].map(({ locales }) => locales),
  );

  return new Set(paths.filter((path) => content.includes(path)));
};

describe('workflow/save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => options);
    allUnpublishedEntries.current = [];
    publishingBranches.current = [];
    allEntries.current = [];
    forkedRepository.current = undefined;

    /** @type {any} */ (backend).current = { workflow: workflowService };
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  describe('saveWorkflowChanges', () => {
    const savingEntry = /** @type {any} */ ({
      id: 'new',
      slug: 'hello',
      subPath: 'hello',
      locales: { _default: { slug: 'hello', path: 'content/posts/hello.md', content: {} } },
    });

    const args = /** @type {any} */ ({
      changes: [{ action: 'create', path: 'content/posts/hello.md', slug: 'hello', data: '' }],
      savingEntry,
      options: { commitType: 'create' },
      collectionName: 'posts',
      fileName: undefined,
      slug: 'hello',
    });

    beforeEach(() => {
      vi.mocked(createCommitMessage).mockReturnValue('Create Post “hello”');
      vi.mocked(getCommitAuthor).mockReturnValue({ name: 'Me', email: 'me@example.com' });
    });

    afterEach(() => {
      allAssets.current = [];
    });

    test('titles the pull request with the paths relative to the repository root', async () => {
      // @ts-ignore Partial configuration
      cmsConfig.current = {
        backend: { name: 'github', repo: 'owner/repo', root_dir: 'apps/site' },
      };
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/apps/site/posts/hello', number: 1, files: [], status: 'draft' },
      });

      await saveWorkflowChanges(args);

      expect(createCommitMessage).toHaveBeenCalledWith(
        [expect.objectContaining({ path: 'apps/site/content/posts/hello.md' })],
        { commitType: 'create' },
      );
      // The backend is given the paths the CMS deals with, and converts them itself
      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ changes: args.changes }),
      );
    });

    test('refuses to save an entry whose contributor’s pull request has gone', async () => {
      // The pull request was merged or closed since the editor was opened, so the entry is no
      // longer in the store. The changes mustn’t go into a pull request of the maintainers’ own
      allUnpublishedEntries.current = [];

      await expect(
        saveWorkflowChanges({
          ...args,
          originalEntry: /** @type {any} */ ({
            ...savingEntry,
            workflow: {
              pullRequest: createMockForkPullRequest(),
            },
          }),
        }),
      ).rejects.toThrow('The pull request is no longer open.');

      expect(workflowService.savePullRequest).not.toHaveBeenCalled();
    });

    test('commits and titles the pull request with the commit message the user enters', async () => {
      vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => ({
        ...options,
        userMessage: 'JIRA-1',
      }));
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' },
      });

      await saveWorkflowChanges(args);

      expect(promptCommitMessage).toHaveBeenCalledWith(args.changes, { commitType: 'create' });
      expect(createCommitMessage).toHaveBeenCalledWith(expect.any(Array), {
        commitType: 'create',
        userMessage: 'JIRA-1',
      });
      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ options: { commitType: 'create', userMessage: 'JIRA-1' } }),
      );
    });

    test('saves nothing when the user cancels the commit', async () => {
      vi.mocked(promptCommitMessage).mockRejectedValue(new Error('commit_cancelled'));

      await expect(saveWorkflowChanges(args)).rejects.toThrow('commit_cancelled');
      expect(workflowService.savePullRequest).not.toHaveBeenCalled();
    });

    test('registers the committed assets so they can be previewed right away', async () => {
      workflowService.savePullRequest.mockResolvedValue({
        commit: {
          sha: 'abc',
          date: new Date('2026-01-01'),
          files: { 'static/img.png': { sha: 'blob-sha' } },
        },
        pullRequest: { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' },
      });

      allAssets.current = [
        /** @type {any} */ ({ path: 'static/img.png', sha: 'stale' }),
        /** @type {any} */ ({ path: 'static/other.png' }),
      ];

      const results = await saveWorkflowChanges({
        ...args,
        savingAssets: [{ path: 'static/img.png', sha: 'local', name: 'img.png' }],
      });

      // The SHA returned by the backend wins over the locally computed one
      expect(results.savedAssets).toEqual([
        expect.objectContaining({ path: 'static/img.png', sha: 'blob-sha' }),
      ]);

      // The map keeps the existing order, and the shadowed published asset is kept aside
      expect(
        allAssets.current.map((/** @type {any} */ a) => [a.path, a.sha, a.workflow?.branch]),
      ).toEqual([
        ['static/img.png', 'blob-sha', 'cms/posts/hello'],
        ['static/other.png', undefined, undefined],
      ]);

      expect(allAssets.current[0].workflow?.replacedAsset).toEqual({
        path: 'static/img.png',
        sha: 'stale',
      });
    });

    test('falls back to the locally computed asset SHA', async () => {
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' },
      });

      const results = await saveWorkflowChanges({
        ...args,
        savingAssets: [{ path: 'static/img.png', sha: 'local', name: 'img.png' }],
      });

      expect(results.savedAssets[0].sha).toBe('local');
    });

    test('takes the assets the draft no longer uses off the branch', async () => {
      const blob = new Blob(['published logo']);
      const pending = createEntry('cms/posts/hello');

      vi.mocked(createFileList).mockImplementation(classifyFiles);
      vi.mocked(getUsedAssetPaths).mockImplementation(findUsedAssetPaths);
      vi.mocked(getAssetBlob).mockResolvedValue(blob);

      pending.locales._default.content = {
        image: 'static/uploads/first.webp',
        logo: 'static/uploads/logo.png',
        photo: 'static/uploads/kept.png',
        icon: 'static/uploads/icon.png',
      };
      pending.workflow.companions = [createCompanion('intro', 'static/uploads/section.png')];
      pending.workflow.pullRequest.files = [
        { path: 'content/posts/hello.md', deleted: false },
        { path: 'static/uploads/first.webp', deleted: false },
        { path: 'static/uploads/logo.png', deleted: false },
        { path: 'static/uploads/kept.png', deleted: false },
        // Moved by the save, which takes care of it
        { path: 'static/uploads/icon.png', deleted: false },
        { path: 'static/uploads/section.png', deleted: false },
        // Committed outside the CMS, which the publish check refuses instead
        { path: 'static/uploads/stray.png', deleted: false },
        // Already removed
        { path: 'static/uploads/gone.png', deleted: true },
      ];
      upsertUnpublishedEntry(pending);

      allAssets.current = [
        /** @type {any} */ ({
          path: 'static/uploads/first.webp',
          sha: 'f1',
          workflow: { branch: 'cms/posts/hello' },
        }),
        // Shadows the published version, which is put back
        /** @type {any} */ ({
          path: 'static/uploads/logo.png',
          sha: 'l2',
          workflow: {
            branch: 'cms/posts/hello',
            replacedAsset: { path: 'static/uploads/logo.png', sha: 'l1' },
          },
        }),
        /** @type {any} */ ({
          path: 'static/uploads/kept.png',
          sha: 'k1',
          workflow: { branch: 'cms/posts/hello' },
        }),
      ];

      const changes = [
        {
          action: 'update',
          path: 'content/posts/hello.md',
          slug: 'hello',
          data: 'image: static/uploads/second.webp\nphoto: static/uploads/kept.png',
        },
        { action: 'create', path: 'static/uploads/second.webp', slug: 'hello', data: new Blob() },
        {
          action: 'move',
          path: 'static/uploads/favicon.png',
          previousPath: 'static/uploads/icon.png',
          slug: 'hello',
        },
      ];

      workflowService.savePullRequest.mockImplementation(async () => ({
        commit: {
          sha: 'new',
          date: new Date('2026-01-01'),
          files: {
            'static/uploads/second.webp': { sha: 's1' },
            'static/uploads/logo.png': { sha: 'l1' },
          },
        },
        pullRequest: { ...pending.workflow.pullRequest },
      }));

      const { savedEntries } = await saveWorkflowChanges({
        ...args,
        changes,
        originalEntry: pending,
        savingEntry: {
          ...savingEntry,
          locales: {
            _default: {
              ...savingEntry.locales._default,
              content: {
                image: 'static/uploads/second.webp',
                photo: 'static/uploads/kept.png',
                icon: 'static/uploads/favicon.png',
              },
            },
          },
        },
        savingAssets: [{ path: 'static/uploads/second.webp', sha: 'local', name: 'second.webp' }],
      });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          changes: [
            ...changes,
            { action: 'delete', slug: 'hello', path: 'static/uploads/first.webp' },
            { action: 'update', slug: 'hello', path: 'static/uploads/logo.png', data: blob },
          ],
        }),
      );
      // The commit message and the title only describe what the user has done
      expect(promptCommitMessage).toHaveBeenCalledWith(changes, expect.anything());
      expect(createCommitMessage).toHaveBeenCalledWith(changes, expect.anything());
      expect(getAssetBlob).toHaveBeenCalledWith({ path: 'static/uploads/logo.png', sha: 'l1' });

      expect(
        allAssets.current.map((/** @type {any} */ a) => [a.path, a.sha, a.workflow?.branch]),
      ).toEqual([
        ['static/uploads/logo.png', 'l1', undefined],
        ['static/uploads/kept.png', 'k1', 'cms/posts/hello'],
        ['static/uploads/second.webp', 's1', 'cms/posts/hello'],
      ]);

      expect(
        /** @type {any} */ (savedEntries[0]).workflow.pullRequest.files
          .filter((/** @type {any} */ file) => file.path.startsWith('static/'))
          .map((/** @type {any} */ file) => [file.path, file.deleted]),
      ).toEqual([
        ['static/uploads/first.webp', true],
        ['static/uploads/logo.png', false],
        ['static/uploads/kept.png', false],
        ['static/uploads/icon.png', true],
        ['static/uploads/section.png', false],
        ['static/uploads/stray.png', false],
        ['static/uploads/gone.png', true],
        ['static/uploads/second.webp', false],
        ['static/uploads/favicon.png', false],
      ]);
    });

    test('moves and deletes the metadata files of the assets on the branch', async () => {
      const pending = createEntry('cms/posts/hello');

      pending.workflow.pullRequest.files = [
        { path: 'content/posts/hello.md', deleted: false },
        { path: 'static/uploads/icon.png', deleted: false },
        // Added by an earlier save, which the configured branch doesn’t have
        {
          path: '.sveltia/media/static/uploads/icon.png.json',
          sha: 'm1',
          text: '{"credit":"Icon"}',
          deleted: false,
        },
      ];
      upsertUnpublishedEntry(pending);
      assetMetadataFiles.current = /** @type {any[]} */ ([
        { path: '.sveltia/media/static/uploads/old.png.json', sha: 'm2', text: '{}' },
        { path: '.sveltia/media/static/uploads/kite.png.json', sha: 'm3', text: '{}' },
      ]);

      const changes = [
        {
          action: 'move',
          path: 'static/uploads/favicon.png',
          previousPath: 'static/uploads/icon.png',
          slug: 'hello',
        },
        { action: 'delete', path: 'static/uploads/old.png', slug: 'hello' },
        // Left behind by an image deleted outside the CMS
        { action: 'create', path: 'static/uploads/kite.png', slug: 'hello', data: new Blob() },
      ];

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'new', date: new Date('2026-01-01'), files: {} },
        pullRequest: { ...pending.workflow.pullRequest },
      });

      await saveWorkflowChanges({ ...args, changes, originalEntry: pending });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          changes: [
            ...changes,
            {
              action: 'move',
              path: '.sveltia/media/static/uploads/favicon.png.json',
              previousPath: '.sveltia/media/static/uploads/icon.png.json',
              previousSha: 'm1',
              data: '{"credit":"Icon"}',
            },
            {
              action: 'delete',
              path: '.sveltia/media/static/uploads/old.png.json',
              previousSha: 'm2',
            },
            {
              action: 'delete',
              path: '.sveltia/media/static/uploads/kite.png.json',
              previousSha: 'm3',
            },
          ],
        }),
      );
      // Nor do they go into the commit message
      expect(promptCommitMessage).toHaveBeenCalledWith(changes, expect.anything());

      assetMetadataFiles.current = [];
    });

    test('leaves an asset it can’t put back on the branch, and saves anyway', async () => {
      const pending = createEntry('cms/posts/hello');

      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(createFileList).mockImplementation(classifyFiles);
      vi.mocked(getUsedAssetPaths).mockImplementation(findUsedAssetPaths);
      vi.mocked(getAssetBlob).mockRejectedValue(new Error('offline'));

      pending.locales._default.content = { logo: 'static/uploads/logo.png' };
      pending.workflow.pullRequest.files = [{ path: 'static/uploads/logo.png', deleted: false }];
      upsertUnpublishedEntry(pending);

      allAssets.current = [
        /** @type {any} */ ({
          path: 'static/uploads/logo.png',
          sha: 'l2',
          workflow: {
            branch: 'cms/posts/hello',
            replacedAsset: { path: 'static/uploads/logo.png', sha: 'l1' },
          },
        }),
      ];

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'new', date: new Date('2026-01-01'), files: {} },
        pullRequest: { ...pending.workflow.pullRequest },
      });

      await saveWorkflowChanges({ ...args, originalEntry: pending });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ changes: args.changes }),
      );
      expect(allAssets.current.map((/** @type {any} */ a) => a.sha)).toEqual(['l2']);
    });

    test('records the files of the commit on the pull request until it’s read again', async () => {
      // A publish right after the save checks the files against what the commit wrote
      const image = new File(['png'], 'image.png');

      workflowService.savePullRequest.mockResolvedValue({
        commit: {
          sha: 'new',
          date: new Date('2026-01-01'),
          files: {
            'content/posts/hello-world.md': { sha: 'entry-sha' },
            'content/pages/home.md': { sha: 'home-sha' },
            'static/image.png': { sha: 'image-sha' },
          },
        },
        pullRequest: {
          branch: 'cms/posts/hello',
          number: 1,
          status: 'draft',
          headSHA: 'old',
          files: [
            {
              path: 'content/posts/hello.md',
              sha: 'old-sha',
              size: 5,
              text: 'hello',
              deleted: false,
            },
            { path: 'static/kept.png', sha: 'kept-sha', size: 3, deleted: false },
          ],
        },
      });

      const results = await saveWorkflowChanges({
        ...args,
        changes: [
          {
            action: 'move',
            path: 'content/posts/hello-world.md',
            previousPath: 'content/posts/hello.md',
            data: 'hello world',
          },
          { action: 'update', path: 'content/pages/home.md', data: 'home' },
          { action: 'create', path: 'static/image.png', data: image },
          { action: 'delete', path: 'static/old.png' },
        ],
      });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.pullRequest).toMatchObject({
        headSHA: 'new',
        files: [
          { path: 'content/posts/hello.md', sha: '', size: 0, deleted: true },
          { path: 'static/kept.png', sha: 'kept-sha', size: 3, deleted: false },
          {
            path: 'content/posts/hello-world.md',
            sha: 'entry-sha',
            size: 11,
            text: 'hello world',
            deleted: false,
          },
          { path: 'content/pages/home.md', sha: 'home-sha', size: 4, text: 'home', deleted: false },
          { path: 'static/image.png', sha: 'image-sha', size: 3, text: undefined, deleted: false },
          { path: 'static/old.png', sha: '', size: 0, deleted: true },
        ],
      });
    });

    test('records a file the commit has no ID for with an empty one', async () => {
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'new', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/posts/hello', number: 1, status: 'draft', files: [] },
      });

      const results = await saveWorkflowChanges({
        ...args,
        changes: [{ action: 'create', path: 'static/image.png', data: undefined }],
      });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.pullRequest.files).toEqual([
        { path: 'static/image.png', sha: '', size: 0, text: undefined, deleted: false },
      ]);
    });

    test('keeps the size of a file moved without its data', async () => {
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'new', date: new Date('2026-01-01'), files: {} },
        pullRequest: {
          branch: 'cms/posts/hello',
          number: 1,
          status: 'draft',
          files: [{ path: 'static/old.png', sha: 'old-sha', size: 42, deleted: false }],
        },
      });

      const results = await saveWorkflowChanges({
        ...args,
        changes: [
          {
            action: 'move',
            path: 'static/new.png',
            previousPath: 'static/old.png',
            previousSha: 'old-sha',
          },
          {
            action: 'move',
            path: 'static/other.png',
            previousPath: 'static/unknown.png',
            previousSha: 'unknown-sha',
          },
        ],
      });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.pullRequest.files).toEqual(
        expect.arrayContaining([
          { path: 'static/new.png', sha: '', size: 42, text: undefined, deleted: false },
          { path: 'static/other.png', sha: '', size: 0, text: undefined, deleted: false },
        ]),
      );
    });

    test('creates a pull request on the first save', async () => {
      const pullRequest = { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' };

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest,
      });

      const results = await saveWorkflowChanges(args);

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          branch: 'cms/posts/hello',
          title: 'Create Post “hello”',
          pullRequest: undefined,
        }),
      );

      // The head commit is taken from the commit results, so the deploy preview lookup points at
      // the build for this save rather than the previous one
      expect(/** @type {any} */ (results.savedEntries[0]).workflow).toEqual({
        pullRequest: {
          ...pullRequest,
          headSHA: 'abc',
          files: [{ path: 'content/posts/hello.md', sha: '', size: 0, text: '', deleted: false }],
        },
        status: 'draft',
        collectionName: 'posts',
        fileName: undefined,
        previousPaths: [],
      });

      expect(results.savedAssets).toEqual([]);
      expect(getUnpublishedEntryByBranch('cms/posts/hello')).toBe(results.savedEntries[0]);
    });

    test('reuses the pull request after the slug has been edited', async () => {
      const existing = createEntry('cms/posts/hello');

      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      // The new slug would derive `cms/posts/hello-2`, which no pull request matches
      await saveWorkflowChanges({
        ...args,
        slug: 'hello-2',
        savingEntry: { ...savingEntry, slug: 'hello-2', subPath: 'hello-2' },
        originalEntry: existing,
      });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          branch: 'cms/posts/hello',
          pullRequest: existing.workflow.pullRequest,
        }),
      );

      // Still a single entry, keyed by the original branch
      expect(allUnpublishedEntries.current).toHaveLength(1);
      expect(getUnpublishedEntryByBranch('cms/posts/hello')?.subPath).toBe('hello-2');
    });

    test('encodes the slashes of a nested entry slug in the branch name', async () => {
      workflowService.savePullRequest.mockImplementation(
        async (/** @type {any} */ { branch, status }) => ({
          commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
          pullRequest: { branch, number: 1, files: [], status },
        }),
      );

      // A page and its sub-page can both be in draft: Git couldn’t hold a branch `cms/pages/about`
      // alongside `cms/pages/about/ethos`
      await saveWorkflowChanges({ ...args, collectionName: 'pages', slug: 'about' });

      await saveWorkflowChanges({
        ...args,
        collectionName: 'pages',
        slug: 'about/ethos',
        savingEntry: { ...savingEntry, id: 'new-2', slug: 'about/ethos', subPath: 'about/ethos' },
      });

      expect(workflowService.savePullRequest).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ branch: 'cms/pages/about', pullRequest: undefined }),
      );
      expect(workflowService.savePullRequest).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ branch: 'cms/pages/about%2Fethos', pullRequest: undefined }),
      );
      expect(allUnpublishedEntries.current).toHaveLength(2);
    });

    test('reuses a pull request whose branch keeps the slashes of the slug', async () => {
      // A branch created by Netlify/Decap CMS or an earlier version, before slashes were encoded
      const existing = createEntry('cms/pages/about/ethos');

      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      // The entry was opened from the published list, so it doesn’t carry the branch itself
      await saveWorkflowChanges({
        ...args,
        collectionName: 'pages',
        slug: 'about/ethos',
        savingEntry: { ...savingEntry, slug: 'about/ethos', subPath: 'about/ethos' },
        originalEntry: /** @type {any} */ ({
          id: 'p0',
          slug: 'about/ethos',
          locales: existing.locales,
        }),
      });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          branch: 'cms/pages/about/ethos',
          pullRequest: existing.workflow.pullRequest,
        }),
      );

      expect(allUnpublishedEntries.current).toHaveLength(1);
    });

    test('captures the paths when a draft loaded without a rename is then renamed', async () => {
      // A pull request that hasn’t renamed anything yields an empty `previousPaths` on load
      const existing = createEntry('cms/posts/hello');

      existing.workflow.previousPaths = [];
      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      const results = await saveWorkflowChanges({
        ...args,
        slug: 'hello-2',
        savingEntry: {
          ...savingEntry,
          slug: 'hello-2',
          subPath: 'hello-2',
          locales: { _default: { path: 'content/posts/hello-2.md' } },
        },
        originalEntry: existing,
      });

      // The pre-rename path is recorded, so the entry list can still find the published version
      expect(/** @type {any} */ (results.savedEntries[0]).workflow.previousPaths).toEqual([
        'content/posts/hello.md',
      ]);
    });

    test('keeps the recorded paths once they are set', async () => {
      const existing = createEntry('cms/posts/hello');

      existing.workflow.previousPaths = ['content/posts/original.md'];
      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      const results = await saveWorkflowChanges({ ...args, originalEntry: existing });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.previousPaths).toEqual([
        'content/posts/original.md',
      ]);
    });

    test('starts a new pull request when the entry has no branch yet', async () => {
      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' },
      });

      // A published entry carries no workflow information
      await saveWorkflowChanges({
        ...args,
        originalEntry: /** @type {any} */ ({ id: 'p1', slug: 'hello', locales: {} }),
      });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'cms/posts/hello', pullRequest: undefined }),
      );
    });

    test('reuses the existing pull request and entry ID on subsequent saves', async () => {
      const existing = createEntry('cms/posts/hello');

      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      // The published version of the entry was opened
      const results = await saveWorkflowChanges({
        ...args,
        originalEntry: /** @type {any} */ ({ id: 'p0', slug: 'hello', locales: existing.locales }),
      });

      expect(workflowService.savePullRequest).toHaveBeenCalledWith(
        expect.objectContaining({ pullRequest: existing.workflow.pullRequest }),
      );

      expect(results.savedEntries[0].id).toBe(existing.id);
      // A publish scheduled with Sveltia CMS Additions follows the entry to the new commit
      expect(additions.recordScheduleCommit).toHaveBeenCalledExactlyOnceWith(
        'cms/posts/hello',
        expect.objectContaining({ sha: 'def' }),
      );
      expect(additions.renewEntrySchedule).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          workflow: expect.objectContaining({
            pullRequest: expect.objectContaining({ headSHA: 'def' }),
          }),
        }),
      );
    });

    test('keeps what was read from the branch for the next save', async () => {
      const branchFileRecord = {
        states: new Map(),
        arrayItems: new Map(),
        integerSources: new Map(),
      };

      const existing = { ...createEntry('cms/posts/hello'), branchFileRecord };

      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      const results = await saveWorkflowChanges({
        ...args,
        originalEntry: /** @type {any} */ (existing),
      });

      expect(results.savedEntries[0]).toHaveProperty('branchFileRecord', branchFileRecord);
    });

    test('records the new entries of other collections committed along with the entry', async () => {
      const guides = createCompanion('guides');

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'abc', date: new Date('2026-01-01'), files: {} },
        pullRequest: { branch: 'cms/posts/hello', number: 1, files: [], status: 'draft' },
      });

      const results = await saveWorkflowChanges({ ...args, companions: [guides] });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.companions).toEqual([guides]);
    });

    test('keeps the new entries an earlier save has committed to the pull request', async () => {
      const existing = createEntry('cms/posts/hello');
      const guides = createCompanion('guides');
      const help = createCompanion('help');

      existing.workflow.companions = [guides, help];
      upsertUnpublishedEntry(existing);

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      const results = await saveWorkflowChanges({ ...args, originalEntry: existing });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.companions).toEqual([
        guides,
        help,
      ]);

      // An entry committed again replaces its earlier version
      const updatedGuides = createCompanion('guides', 'Guides');
      const faq = createCompanion('faq');

      const resaved = await saveWorkflowChanges({
        ...args,
        originalEntry: existing,
        companions: [updatedGuides, faq],
      });

      expect(/** @type {any} */ (resaved.savedEntries[0]).workflow.companions).toEqual([
        help,
        updatedGuides,
        faq,
      ]);
    });

    test('lists the entries rewritten to refer to the entry, as after a reload', async () => {
      const existing = createEntry('cms/posts/hello');
      const [guides, help] = [createCompanion('guides'), createCompanion('help')];
      const rewritten = { ...guides.entry, slug: 'rewritten' };
      const referrer = createCompanion('faq').entry;
      // One a reload wouldn’t list, such as one in a read-only collection
      const locked = createCompanion('locked').entry;
      const archived = createCompanion('archived').entry;

      existing.workflow.companions = [{ ...guides, edited: true }, help];
      upsertUnpublishedEntry(existing);
      vi.mocked(getAssociatedCollections).mockImplementation(
        (entry) =>
          /** @type {any} */ (
            entry.id === referrer.id
              ? [{ name: 'guides', _type: 'entry' }]
              : entry.id === locked.id
                ? [{ name: 'locked' }]
                : // Another collection shares the folder, and comes first
                  [{ name: 'archive' }, { name: 'posts' }]
          ),
      );
      // The entries of the collection itself aren’t listed, unless its filter leaves them out
      vi.mocked(findOtherCollectionFolder).mockImplementation((entry) =>
        entry.id === archived.id ? /** @type {any} */ ({ collectionName: 'archive' }) : undefined,
      );

      workflowService.savePullRequest.mockResolvedValue({
        commit: { sha: 'def', date: new Date('2026-01-02'), files: {} },
        pullRequest: existing.workflow.pullRequest,
      });

      const results = await saveWorkflowChanges({
        ...args,
        originalEntry: existing,
        rewrittenEntries: [rewritten, referrer, locked, archived, createEntry('cms/posts/other')],
        revertedIds: [help.entry.id],
      });

      expect(/** @type {any} */ (results.savedEntries[0]).workflow.companions).toEqual([
        { ...guides, entry: rewritten, edited: true },
        { collectionName: 'guides', entry: referrer, edited: true },
        { collectionName: 'archive', entry: archived, edited: true },
      ]);
    });

    test('throws when the backend doesn’t support the feature', async () => {
      /** @type {any} */ (backend).current = {};

      await expect(saveWorkflowChanges(args)).rejects.toThrow(
        'Editorial Workflow is not supported',
      );
    });
  });
});
