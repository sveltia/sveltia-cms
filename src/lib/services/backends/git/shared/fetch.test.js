// @ts-nocheck
import { IndexedDB } from '@sveltia/utils/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allAssets } from '$lib/services/assets/state';
import { changeSet } from '$lib/services/backends/branch-selection';
import { fileCacheRevision } from '$lib/services/backends/file-cache-revision';
import { graphqlVars } from '$lib/services/backends/git/shared/api';
import { gitConfigFiles } from '$lib/services/backends/git/shared/config';
import { dataGeneration, repositoryHead } from '$lib/services/backends/git/shared/head';
import {
  clearLoadedFiles,
  getLoadedSha,
  setLoadedFiles,
} from '$lib/services/backends/git/shared/loaded-files';
import { createFileList, describeFileList } from '$lib/services/backends/process';
import { updateStores as updateSavedStores } from '$lib/services/backends/save';
import { cmsConfigVersion } from '$lib/services/config';
import { allEntries, dataLoaded, entryParseErrors } from '$lib/services/contents';
import { prepareEntries } from '$lib/services/contents/file/process';
import { setLastCommitPublishHint } from '$lib/services/deployments';
import { user } from '$lib/services/user/account.svelte';
import { createDebugLogger } from '$lib/services/utils/logging';

import { fetchAndParseFiles } from './fetch';

// Mock dependencies
vi.mock('@sveltia/utils/storage');
vi.mock('$lib/services/assets', () => ({ allAssets: { current: [] } }));
vi.mock('$lib/services/backends/git/shared/config', () => ({ gitConfigFiles: { current: [] } }));
vi.mock('$lib/services/backends/process');
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
  cmsConfigVersion: { current: undefined },
}));
vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
  dataLoaded: { current: false },
  entryParseErrors: { current: [] },
  allEntryFolders: { current: [] },
}));
vi.mock('$lib/services/contents/file/process');
// No collection uses a multi-file i18n structure, so each entry is made of a single file
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/deployments');
vi.mock('$lib/services/utils/logging');

const lastConfigHash = 'config-hash-1';

describe('git/shared/fetch', () => {
  let mockMetaDB;
  let mockCacheDB;

  beforeEach(() => {
    cmsConfigVersion.current = lastConfigHash;
    allEntries.current = [];
    allAssets.current = [];
    repositoryHead.current = '';
    clearLoadedFiles();

    mockMetaDB = {
      entries: vi.fn(),
      saveEntries: vi.fn(),
      get: vi.fn(),
      set: vi.fn(),
    };

    mockCacheDB = {
      entries: vi.fn(),
      saveEntries: vi.fn(),
      deleteEntries: vi.fn(),
    };

    // Mock IndexedDB constructor - Vitest 4 requires proper constructor with 'class' keyword
    /** @type {any} */
    class MockIndexedDB {
      /**
       * Creates an instance that returns appropriate mock based on store name.
       * @param {string} dbName Database name.
       * @param {string} storeName Store name.
       */
      constructor(dbName, storeName) {
        if (storeName === 'meta') {
          Object.assign(this, mockMetaDB);
        } else if (storeName === 'file-cache') {
          Object.assign(this, mockCacheDB);
        }
      }
    }

    vi.mocked(IndexedDB).mockImplementation(MockIndexedDB);

    vi.mocked(createFileList).mockReturnValue({
      count: 10,
      entryFiles: [],
      assetFiles: [],
      configFiles: [],
      assetMetadataFiles: [],
      entryTemplateFiles: [],
      allFiles: [],
    });

    vi.mocked(prepareEntries).mockResolvedValue({
      entries: [],
      errors: [],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('fetchAndParseFiles', () => {
    const mockRepository = {
      databaseName: 'test-db',
      branch: 'main',
    };

    const mockFetchDefaultBranchName = vi.fn().mockResolvedValue('main');

    const mockFetchLastCommit = vi.fn().mockResolvedValue({
      hash: 'abc123',
      message: 'Test commit',
    });

    const mockFetchFileList = vi.fn().mockResolvedValue([]);
    const mockFetchFileContents = vi.fn().mockResolvedValue({});
    const mockLog = vi.fn();

    beforeEach(() => {
      mockMetaDB.entries.mockResolvedValue([]);
      mockCacheDB.entries.mockResolvedValue([]);
      vi.mocked(createFileList).mockReturnValue({
        count: 0,
        entryFiles: [],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [],
      });
      vi.mocked(createDebugLogger).mockReturnValue(mockLog);
    });

    it('should set branch name if not provided', async () => {
      const repository = { ...mockRepository, branch: '' };

      await fetchAndParseFiles({
        repository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockFetchDefaultBranchName).toHaveBeenCalled();
      expect(repository.branch).toBe('main');
    });

    it('should read the databases while the branch and commit are being fetched', async () => {
      await fetchAndParseFiles({
        repository: { ...mockRepository, branch: '' },
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // The reads are issued up front rather than after the network round trips…
      expect(mockCacheDB.entries).toHaveBeenCalledBefore(mockFetchDefaultBranchName);
      expect(mockCacheDB.entries).toHaveBeenCalledBefore(mockFetchLastCommit);
      // …but one store at a time, as two instances opening a brand-new database together race to
      // create their stores
      expect(mockCacheDB.entries).toHaveBeenCalledBefore(mockMetaDB.entries);
      expect(mockMetaDB.entries).toHaveBeenCalledOnce();
    });

    it('should not open the meta store until the file cache has been read', async () => {
      const { promise, resolve } = Promise.withResolvers();

      mockCacheDB.entries.mockReturnValue(promise);

      const run = fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      await vi.waitFor(() => {
        expect(mockFetchLastCommit).toHaveBeenCalled();
      });
      expect(mockMetaDB.entries).not.toHaveBeenCalled();

      resolve([]);
      await run;

      expect(mockMetaDB.entries).toHaveBeenCalledOnce();
    });

    it('should run the access check alongside the commit request', async () => {
      const { promise, resolve } = Promise.withResolvers();
      const checkAccess = vi.fn(() => promise);

      const run = fetchAndParseFiles({
        repository: mockRepository,
        checkAccess,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // The check is started first, and the commit request isn’t held back by it
      await vi.waitFor(() => {
        expect(mockFetchLastCommit).toHaveBeenCalled();
      });
      expect(checkAccess).toHaveBeenCalledBefore(mockFetchLastCommit);
      expect(mockFetchFileList).not.toHaveBeenCalled();

      resolve(undefined);
      await run;

      expect(mockFetchFileList).toHaveBeenCalled();
    });

    it('should run the access check alongside the branch request', async () => {
      const { promise, resolve } = Promise.withResolvers();
      const checkAccess = vi.fn(() => promise);

      const run = fetchAndParseFiles({
        repository: { ...mockRepository, branch: '' },
        checkAccess,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // The branch request isn’t held back by the check, but the commit request needs the branch,
      // which is only used once the check has passed
      await vi.waitFor(() => {
        expect(mockFetchDefaultBranchName).toHaveBeenCalled();
      });
      expect(checkAccess).toHaveBeenCalledBefore(mockFetchDefaultBranchName);
      expect(mockFetchLastCommit).not.toHaveBeenCalled();

      resolve(undefined);
      await run;

      expect(mockFetchLastCommit).toHaveBeenCalled();
      expect(mockFetchFileList).toHaveBeenCalled();
    });

    it('should check the branch access once the branch is known, before showing the data', async () => {
      const { promise, resolve } = Promise.withResolvers();
      const checkBranchAccess = vi.fn(() => promise);

      const run = fetchAndParseFiles({
        repository: { ...mockRepository, branch: '' },
        checkBranchAccess,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // The check starts once the branch is resolved, and the file list isn’t held back by it…
      await vi.waitFor(() => {
        expect(mockFetchFileList).toHaveBeenCalled();
      });
      expect(mockFetchLastCommit).toHaveBeenCalledBefore(checkBranchAccess);
      // …but the data isn’t shown until it’s done
      expect(repositoryHead.current).toBe('');

      resolve(undefined);
      await run;

      expect(repositoryHead.current).toBe('abc123');
    });

    it('should report the access error when the branch request fails as well', async () => {
      mockFetchDefaultBranchName.mockRejectedValueOnce(new Error('Repository not found'));

      // A repository that can’t be read has no branches to list, so the access error is the cause
      await expect(
        fetchAndParseFiles({
          repository: { ...mockRepository, branch: '' },
          checkAccess: vi.fn().mockRejectedValue(new Error('Not a collaborator')),
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
        }),
      ).rejects.toThrow('Not a collaborator');

      expect(mockFetchLastCommit).not.toHaveBeenCalled();
    });

    it('should report the access error when the commit request fails as well', async () => {
      const unhandled = vi.fn();

      process.on('unhandledRejection', unhandled);
      mockFetchLastCommit.mockRejectedValueOnce(new Error('Branch not found'));

      await expect(
        fetchAndParseFiles({
          repository: mockRepository,
          checkAccess: vi.fn().mockRejectedValue(new Error('Not a collaborator')),
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
        }),
      ).rejects.toThrow('Not a collaborator');

      // A missing branch is usually a symptom of no access, so that error is the one to show, and
      // the other rejection must not leak
      await new Promise((r) => {
        setTimeout(r, 0);
      });
      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
      expect(mockFetchFileList).not.toHaveBeenCalled();
    });

    it('should report a commit error once the access check has passed', async () => {
      mockFetchLastCommit.mockRejectedValueOnce(new Error('Branch not found'));

      await expect(
        fetchAndParseFiles({
          repository: mockRepository,
          checkAccess: vi.fn().mockResolvedValue(undefined),
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
        }),
      ).rejects.toThrow('Branch not found');
    });

    it('should record the publish hint based on the commit message', async () => {
      mockFetchLastCommit.mockResolvedValue({
        hash: 'abc123',
        message: '[skip ci] Test commit',
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(setLastCommitPublishHint).toHaveBeenCalledWith(false);
    });

    it('should record the publish hint for a skip marker away from the start', async () => {
      mockFetchLastCommit.mockResolvedValue({
        hash: 'abc123',
        message: 'Merge pull request #1 from foo/bar\n\nUpdate posts [ci skip]',
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(setLastCommitPublishHint).toHaveBeenCalledWith(false);
    });

    it('should update stores with empty data when no files found', async () => {
      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(allEntries.current).toEqual([]);
      expect(allAssets.current).toEqual([]);
      expect(gitConfigFiles.current).toEqual([]);
      expect(dataLoaded.current).toEqual(true);
      expect(repositoryHead.current).toEqual('abc123');
      expect(mockLog).toHaveBeenLastCalledWith('The site data is ready: no files to load');
    });

    it('should record the head once the stores reflect the commit', async () => {
      const entryFile = { path: 'posts/a.md', name: 'a.md', sha: 'sha1', size: 10, type: 'entry' };

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: [entryFile],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [entryFile],
      });
      vi.mocked(prepareEntries).mockImplementation(async () => {
        // Still the previous head while the files are being parsed
        expect(repositoryHead.current).toBe('');

        return { entries: [{ id: 'a', locales: { en: { path: 'posts/a.md' } } }], errors: [] };
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(repositoryHead.current).toBe('abc123');
    });

    it('should drop the data when it has been discarded while loading, e.g. on sign-out', async () => {
      const entryFile = { path: 'posts/a.md', name: 'a.md', sha: 'sha1', size: 10, type: 'entry' };

      dataLoaded.current = false;
      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: [entryFile],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [entryFile],
      });
      vi.mocked(prepareEntries).mockImplementation(async () => {
        // The user signs out while the files are being parsed
        dataGeneration.current += 1;

        return { entries: [{ id: 'a', locales: { en: { path: 'posts/a.md' } } }], errors: [] };
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // Nothing is left for the next user: the stores and the head are as the sign-out left them,
      // so the next sign-in loads from scratch, and nothing is cached for the discarded session
      expect(allEntries.current).toEqual([]);
      expect(dataLoaded.current).toBe(false);
      expect(repositoryHead.current).toBe('');
      expect(mockMetaDB.set).not.toHaveBeenCalled();
      expect(mockCacheDB.saveEntries).not.toHaveBeenCalled();
      expect(mockLog).toHaveBeenLastCalledWith('Discarded: the site data was reset while loading');
    });

    it('should not repeat the access check on a later fetch', async () => {
      const mockCheckAccess = vi.fn().mockResolvedValue(undefined);

      repositoryHead.current = 'abc123';

      await fetchAndParseFiles({
        repository: mockRepository,
        checkAccess: mockCheckAccess,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockCheckAccess).not.toHaveBeenCalled();
    });

    it('should use the last commit the caller has just fetched, rather than fetch it again', async () => {
      repositoryHead.current = 'abc123';

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        lastCommit: { hash: 'def456', message: 'Newer commit' },
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockFetchLastCommit).not.toHaveBeenCalled();
      expect(repositoryHead.current).toBe('def456');
    });

    it('should fetch the last commit anyway while the branch is still unknown', async () => {
      await fetchAndParseFiles({
        repository: { ...mockRepository, branch: '' },
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        lastCommit: { hash: 'def456', message: 'Newer commit' },
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockFetchLastCommit).toHaveBeenCalled();
      expect(repositoryHead.current).toBe('abc123');
    });

    it('should not repeat the branch access check on a later fetch', async () => {
      const checkBranchAccess = vi.fn().mockResolvedValue(undefined);

      repositoryHead.current = 'abc123';

      await fetchAndParseFiles({
        repository: mockRepository,
        checkBranchAccess,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(checkBranchAccess).not.toHaveBeenCalled();
    });

    it('should carry the unchanged entries and assets over on a later fetch', async () => {
      const entryFile = { path: 'posts/a.md', name: 'a.md', sha: 'sha1', size: 10, type: 'entry' };

      const changedFile = {
        path: 'posts/b.md',
        name: 'b.md',
        sha: 'sha2-new',
        size: 10,
        type: 'entry',
      };

      const assetFile = { path: 'img/a.png', name: 'a.png', sha: 'sha3', size: 20, type: 'asset' };
      const oldEntry = { id: 'a', locales: { en: { path: 'posts/a.md' } } };
      const oldChangedEntry = { id: 'b', locales: { en: { path: 'posts/b.md' } } };
      const oldAsset = { path: 'img/a.png', sha: 'sha3', blobURL: 'blob:1' };
      const newEntry = { id: 'a2', locales: { en: { path: 'posts/a.md' } } };
      const newChangedEntry = { id: 'b2', locales: { en: { path: 'posts/b.md' } } };

      allEntries.current = [oldEntry, oldChangedEntry];
      allAssets.current = [oldAsset];

      vi.mocked(createFileList).mockReturnValue({
        count: 3,
        entryFiles: [entryFile, changedFile],
        assetFiles: [assetFile],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [entryFile, changedFile, assetFile],
      });
      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [newEntry, newChangedEntry],
        errors: [],
      });
      // The previous fetch, which the stores reflect: `b.md` has a different SHA now
      setLoadedFiles([entryFile, { ...changedFile, sha: 'sha2-old' }, assetFile]);
      mockCacheDB.entries.mockResolvedValue([
        ['posts/a.md', { sha: 'sha1', size: 10, text: 'a', meta: {} }],
        ['posts/b.md', { sha: 'sha2-old', size: 10, text: 'b', meta: {} }],
        ['img/a.png', { sha: 'sha3', size: 20, meta: {} }],
      ]);
      mockFetchFileContents.mockResolvedValue({
        'posts/b.md': { sha: 'sha2-new', size: 10, text: 'b2', meta: {} },
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockFetchFileContents).toHaveBeenCalledWith([changedFile], 'abc123');
      expect(allEntries.current[0]).toBe(oldEntry);
      expect(allEntries.current[1]).toEqual({ ...newChangedEntry, id: 'b' });
      expect(allAssets.current[0]).toBe(oldAsset);
    });

    describe('file cache refreshed by another tab', () => {
      const folder = { collectionName: 'posts' };
      const fileA = { path: 'posts/a.md', name: 'a.md', sha: 'a1', type: 'entry', folder };
      const fileB = { path: 'posts/b.md', name: 'b.md', sha: 'b1', type: 'entry', folder };
      const asset = { path: 'img/a.png', name: 'a.png', sha: 'i1', type: 'asset' };
      const newFileB = { ...fileB, sha: 'b2' };
      const newAsset = { ...asset, sha: 'i2' };

      /**
       * Make an entry stored in the given file.
       * @param {string} id Entry ID.
       * @param {string} path File path.
       * @param {number} [arrayIndex] Position, if the file stores all the entries.
       * @returns {any} Entry.
       */
      const entry = (id, path, arrayIndex) => ({
        id,
        arrayIndex,
        locales: { _default: { path } },
      });

      /**
       * Set up the file list the next fetch gets, and the file cache.
       * @param {any[]} files Files.
       * @param {Record<string, string>} [cachedSHAs] SHAs in the cache, if they differ.
       */
      const setFiles = (files, cachedSHAs = {}) => {
        vi.mocked(createFileList).mockImplementation(() => {
          const list = files.map((file) => ({ ...file }));

          return {
            count: list.length,
            entryFiles: list.filter(({ type }) => type === 'entry'),
            assetFiles: list.filter(({ type }) => type === 'asset'),
            configFiles: [],
            assetMetadataFiles: [],
            entryTemplateFiles: [],
            allFiles: list,
          };
        });
        mockCacheDB.entries.mockResolvedValue(
          files.map(({ path, sha, type }) => [
            path,
            {
              sha: cachedSHAs[path] ?? sha,
              size: 10,
              meta: {},
              ...(type !== 'asset' && { text: `${path} ${sha}` }),
            },
          ]),
        );
      };

      /**
       * Run a fetch.
       * @returns {Promise<void>} Result.
       */
      const run = () =>
        fetchAndParseFiles({
          repository: mockRepository,
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
        });

      /**
       * Load the site data for the first time, filling the stores with the given entries.
       * @param {any[]} files Files.
       * @param {any[]} entries Entries.
       */
      const load = async (files, entries) => {
        setFiles(files);
        vi.mocked(prepareEntries).mockResolvedValue({ entries, errors: [] });
        await run();
        vi.mocked(prepareEntries).mockClear();
        // The other tab has fetched the new head as well, and recorded it
        repositoryHead.current = 'old-head';
        mockMetaDB.entries.mockResolvedValue([['last_commit_hash', 'abc123']]);
      };

      beforeEach(() => {
        mockFetchFileContents.mockResolvedValue({});
      });

      it('should reparse an entry and replace an asset the stores are behind on', async () => {
        const oldA = entry('a', 'posts/a.md');

        await load([fileA, fileB, asset], [oldA, entry('b', 'posts/b.md')]);

        const [oldAsset] = allAssets.current;
        const parsedB = entry('b-new', 'posts/b.md');

        setFiles([fileA, newFileB, newAsset]);
        vi.mocked(prepareEntries).mockResolvedValue({ entries: [parsedB], errors: [] });
        await run();

        expect(vi.mocked(prepareEntries).mock.calls[0][0]).toEqual([
          expect.objectContaining({ path: 'posts/b.md', text: 'posts/b.md b2' }),
        ]);
        expect(allEntries.current[0]).toBe(oldA);
        expect(allEntries.current[1]).toEqual({ ...parsedB, id: 'b' });
        expect(allAssets.current[0]).not.toBe(oldAsset);
        expect(allAssets.current[0].sha).toBe('i2');
        expect(getLoadedSha('posts/b.md')).toBe('b2');
      });

      it('should keep an unchanged file even if the cache holds another SHA', async () => {
        const oldA = entry('a', 'posts/a.md');

        await load([fileA], [oldA]);

        const parsedA = entry('a-new', 'posts/a.md');

        setFiles([fileA], { 'posts/a.md': 'a2' });
        vi.mocked(prepareEntries).mockResolvedValue({ entries: [parsedA], errors: [] });
        await run();

        expect(allEntries.current[0]).toBe(oldA);
      });

      it('should replace the entries of a file storing all of them', async () => {
        const file = { ...fileA, path: 'data/posts.json', name: 'posts.json' };
        const path = 'data/posts.json';

        await load([file], [entry('0', path, 0), entry('1', path, 1)]);

        const parsed = [
          { ...entry('new-0', path, 0), slug: 'changed-0' },
          { ...entry('new-1', path, 1), slug: 'changed-1' },
        ];

        setFiles([{ ...file, sha: 'a2' }]);
        vi.mocked(prepareEntries).mockResolvedValue({ entries: parsed, errors: [] });
        await run();

        expect(allEntries.current).toEqual([
          { ...parsed[0], id: '0' },
          { ...parsed[1], id: '1' },
        ]);
      });

      it('should not count a file the user has saved as changed', async () => {
        await load([fileA], [entry('a', 'posts/a.md')]);

        const savedEntry = entry('a', 'posts/a.md');

        updateSavedStores({
          changes: [{ action: 'update', path: 'posts/a.md', data: 'saved' }],
          savedEntries: [savedEntry],
          savedAssets: [],
          files: { 'posts/a.md': { sha: 'a2' } },
        });
        setFiles([{ ...fileA, sha: 'a2' }]);
        vi.mocked(prepareEntries).mockResolvedValue({ entries: [], errors: [] });
        await run();

        expect(allEntries.current[0]).toBe(savedEntry);
      });
    });

    it('looks up the default branch a change set goes to', async () => {
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

      const repository = /** @type {any} */ ({ ...mockRepository, branch: 'cms/=changes/a' });

      graphqlVars.branch = 'cms/=changes/a';
      // Like the real one, record the branch found as the one being worked on
      mockFetchDefaultBranchName.mockImplementationOnce(async () => {
        repository.branch = 'main';
        graphqlVars.branch = 'main';

        return 'main';
      });

      await fetchAndParseFiles({
        repository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });
      changeSet.current = undefined;

      expect(repository.baseBranch).toBe('main');
      expect(repository.branch).toBe('cms/=changes/a');
      expect(graphqlVars.branch).toBe('cms/=changes/a');
    });

    describe('incremental parse on a later fetch', () => {
      const fileA = {
        path: 'posts/a.md',
        name: 'a.md',
        sha: 'sha1',
        size: 10,
        type: 'entry',
        folder: { collectionName: 'posts' },
      };

      const fileB = {
        path: 'posts/b.md',
        name: 'b.md',
        sha: 'sha2-new',
        size: 10,
        type: 'entry',
        folder: { collectionName: 'posts' },
      };

      const oldEntryA = { id: 'a', locales: { _default: { path: 'posts/a.md' } } };
      const oldEntryB = { id: 'b', locales: { _default: { path: 'posts/b.md' } } };
      const newEntryA = { id: 'a2', locales: { _default: { path: 'posts/a.md' } } };
      const newEntryB = { id: 'b2', locales: { _default: { path: 'posts/b.md' } } };

      /**
       * Run a fetch with the given repository.
       * @param {object} [repository] Repository.
       * @returns {Promise<void>} Result.
       */
      const run = (repository = mockRepository) =>
        fetchAndParseFiles({
          repository,
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
        });

      /**
       * Load the site data for the first time, which records what the entries are parsed for, then
       * set things up for a later fetch in which `b.md` has changed.
       */
      const loadThenPush = async () => {
        vi.mocked(createFileList).mockReturnValue({
          count: 1,
          entryFiles: [fileA],
          assetFiles: [],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles: [fileA],
        });
        mockCacheDB.entries.mockResolvedValue([]);
        mockFetchFileContents.mockResolvedValue({});
        await run();
        vi.mocked(prepareEntries).mockClear();

        repositoryHead.current = 'old-head';
        allEntries.current = [oldEntryA, oldEntryB];
        vi.mocked(createFileList).mockReturnValue({
          count: 2,
          entryFiles: [fileA, fileB],
          assetFiles: [],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles: [fileA, fileB],
        });
        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'a', meta: {} }],
          ['posts/b.md', { sha: 'sha2-old', size: 10, text: 'b', meta: {} }],
        ]);
        mockFetchFileContents.mockResolvedValue({
          'posts/b.md': { sha: 'sha2-new', size: 10, text: 'b2', meta: {} },
        });
      };

      it('should only parse the changed files, keeping the other entries as they are', async () => {
        await loadThenPush();
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [newEntryB],
          errors: [new Error('b')],
        });

        await run();

        expect(prepareEntries).toHaveBeenCalledOnce();
        expect(vi.mocked(prepareEntries).mock.calls[0][0].map(({ path }) => path)).toEqual([
          'posts/b.md',
        ]);
        expect(allEntries.current).toHaveLength(2);
        expect(allEntries.current[0]).toBe(oldEntryA);
        expect(allEntries.current[1]).toEqual({ ...newEntryB, id: 'b' });
        expect(entryParseErrors.current).toEqual([new Error('b')]);
      });

      it('should parse every file again once the configuration has changed', async () => {
        await loadThenPush();
        cmsConfigVersion.current = 'config-hash-2';
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [newEntryA, newEntryB],
          errors: [],
        });

        await run();

        expect(vi.mocked(prepareEntries).mock.calls[0][0].map(({ path }) => path)).toEqual([
          'posts/a.md',
          'posts/b.md',
        ]);
        expect(allEntries.current[0]).toBe(oldEntryA);
        expect(allEntries.current[1]).toEqual({ ...newEntryB, id: 'b' });
      });

      it('should parse every file for another repository', async () => {
        await loadThenPush();
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [newEntryA, newEntryB],
          errors: [],
        });

        await run({ ...mockRepository, databaseName: 'other-db' });

        expect(vi.mocked(prepareEntries).mock.calls[0][0]).toHaveLength(2);
      });

      it('should parse every file on a fresh start, such as after signing in again', async () => {
        await loadThenPush();
        repositoryHead.current = '';
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [newEntryA, newEntryB],
          errors: [],
        });

        await run();

        expect(vi.mocked(prepareEntries).mock.calls[0][0]).toHaveLength(2);
      });

      it('should parse every file when the store holds no entries', async () => {
        await loadThenPush();
        allEntries.current = [];
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [newEntryA, newEntryB],
          errors: [],
        });

        await run();

        expect(vi.mocked(prepareEntries).mock.calls[0][0]).toHaveLength(2);
        expect(allEntries.current).toEqual([newEntryA, newEntryB]);
      });
    });

    it('should fetch and process entries, assets, and config files', async () => {
      const mockEntryFiles = [
        { path: 'posts/post1.md', name: 'post1.md', sha: 'entry1', size: 1024, type: 'entry' },
      ];

      const mockAssetFiles = [
        { path: 'images/image1.jpg', name: 'image1.jpg', sha: 'asset1', size: 2048, type: 'asset' },
      ];

      const mockConfigFiles = [
        { path: '.gitignore', name: '.gitignore', sha: 'config1', size: 512, type: 'config' },
      ];

      const allFilesArray = [...mockEntryFiles, ...mockAssetFiles, ...mockConfigFiles];

      vi.mocked(createFileList).mockReturnValue({
        count: 3,
        entryFiles: mockEntryFiles,
        assetFiles: mockAssetFiles,
        configFiles: mockConfigFiles,
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: allFilesArray,
      });

      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [{ path: 'posts/post1.md', title: 'Post 1' }],
        errors: [],
      });

      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(prepareEntries).toHaveBeenCalled();
      // The contents are read at the commit the file list comes from
      expect(mockFetchFileContents).toHaveBeenCalledWith(allFilesArray, 'abc123');
      // The asset is in the list for its metadata only; its contents are not downloaded
      expect(mockLog).toHaveBeenCalledWith('Fetched the contents of 2 files');
    });

    describe('deferred metadata', () => {
      const meta = {
        commitAuthor: { name: 'Author', email: 'a@example.com', id: 1, login: 'author' },
        commitDate: new Date('2024-01-01T00:00:00Z'),
      };

      /** @type {any} */
      let entryFile;
      /** @type {any} */
      let assetFile;
      /** @type {any} */
      let entry;

      /**
       * Load the site data with the mocked functions.
       * @param {any} [fetchFileMetadata] Function for the separate metadata pass, if any.
       * @returns {Promise<void>} Loading.
       */
      const load = (fetchFileMetadata) =>
        fetchAndParseFiles({
          repository: mockRepository,
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
          fetchFileMetadata,
        });

      beforeEach(() => {
        // Fresh objects each time: restoring the cache assigns onto the file items in place
        entryFile = { path: 'posts/a.md', name: 'a.md', sha: 'sha1', size: 10, type: 'entry' };
        assetFile = { path: 'img/a.png', name: 'a.png', sha: 'sha2', size: 20, type: 'asset' };
        entry = { id: 'a', locales: { en: { path: 'posts/a.md' } } };

        vi.mocked(createFileList).mockReturnValue({
          count: 2,
          entryFiles: [entryFile],
          assetFiles: [assetFile],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles: [entryFile, assetFile],
        });
        vi.mocked(prepareEntries).mockResolvedValue({ entries: [entry], errors: [] });
        mockFetchFileContents.mockResolvedValue({
          'posts/a.md': { sha: 'sha1', size: 10, text: 'text', meta: undefined },
          'img/a.png': { sha: 'sha2', size: 20, meta: undefined },
        });
        // The cache is read again before it’s completed, so what’s saved has to be there
        mockCacheDB.saveEntries.mockImplementation(async (/** @type {any} */ records) => {
          const cached = new Map([...(await mockCacheDB.entries()), ...records]);

          mockCacheDB.entries.mockResolvedValue([...cached]);
        });
        allEntries.current = [];
        allAssets.current = [];
      });

      it('should show the contents first, then fill in the metadata and cache it', async () => {
        /** @type {any[]} */
        const order = [];
        const { promise, resolve } = Promise.withResolvers();

        const fetchFileMetadata = vi.fn(async () => {
          order.push(['metadata requested', dataLoaded.current]);

          return promise;
        });

        const run = load(fetchFileMetadata);

        await vi.waitFor(() => {
          expect(fetchFileMetadata).toHaveBeenCalledWith([entryFile, assetFile]);
        });

        // The stores were populated before the metadata was even requested…
        expect(order).toEqual([['metadata requested', true]]);
        expect(allEntries.current[0].commitDate).toBeUndefined();
        // …and so was the cache, with the text, in case the load is interrupted from here on
        expect(mockCacheDB.saveEntries).toHaveBeenCalledOnce();
        expect(mockCacheDB.saveEntries).toHaveBeenCalledWith([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: undefined }],
          ['img/a.png', { sha: 'sha2', size: 20, text: undefined, meta: undefined }],
        ]);

        resolve({ 'posts/a.md': meta, 'img/a.png': meta });
        await run;

        expect(allEntries.current[0].commitDate).toBe(meta.commitDate);
        expect(allAssets.current[0].commitDate).toBe(meta.commitDate);
        // Cached again once complete, as it’s the metadata that marks a file as fetched
        expect(mockCacheDB.saveEntries).toHaveBeenCalledTimes(2);
        expect(mockCacheDB.saveEntries).toHaveBeenLastCalledWith([
          ['posts/a.md', expect.objectContaining({ text: 'text', meta })],
          ['img/a.png', expect.objectContaining({ meta })],
        ]);
      });

      it('should only fetch the metadata of a file whose text is already cached', async () => {
        const fetchFileMetadata = vi.fn().mockResolvedValue({
          'posts/a.md': meta,
          'img/a.png': meta,
        });

        // Cached by a run that was interrupted before its metadata pass finished
        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'cached text', meta: undefined }],
        ]);

        await load(fetchFileMetadata);

        // The text isn’t requested again, and an asset has none to request
        expect(mockFetchFileContents).not.toHaveBeenCalled();
        // The metadata is requested for both
        expect(fetchFileMetadata).toHaveBeenCalledWith([entryFile, assetFile]);
        expect(prepareEntries).toHaveBeenCalledWith(
          [expect.objectContaining({ path: 'posts/a.md', text: 'cached text' })],
          { parsedFileMap: expect.any(Map) },
        );
        expect(mockCacheDB.saveEntries).toHaveBeenLastCalledWith([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'cached text', meta }],
          ['img/a.png', { sha: 'sha2', size: 20, text: undefined, meta }],
        ]);
      });

      it('should keep the contents usable when the metadata cannot be fetched', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        await load(vi.fn().mockRejectedValue(new Error('rate limited')));

        expect(dataLoaded.current).toBe(true);
        expect(allEntries.current).toEqual([entry]);
        expect(consoleError).toHaveBeenCalledWith(
          'Failed to fetch the commit metadata.',
          expect.any(Error),
        );
        // Still cached without metadata; such a file is fetched again next time
        expect(mockCacheDB.saveEntries).toHaveBeenCalledWith([
          ['posts/a.md', expect.objectContaining({ meta: undefined })],
          ['img/a.png', expect.objectContaining({ meta: undefined })],
        ]);
        expect(mockLog).toHaveBeenLastCalledWith(
          'Cached 2 files without their metadata; they are fetched again next time',
        );

        consoleError.mockRestore();
      });

      it('should still fill in the metadata when the contents fail to be cached first', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        // Something left from an earlier commit, whose deletion fails the first time only
        mockCacheDB.entries.mockResolvedValue([['old.md', { sha: 'old', text: 'old' }]]);
        mockCacheDB.deleteEntries.mockRejectedValueOnce(new Error('Delete failed'));

        await load(vi.fn().mockResolvedValue({ 'posts/a.md': meta, 'img/a.png': meta }));

        expect(consoleError).toHaveBeenCalledWith(
          'Failed to cache the contents.',
          expect.any(Error),
        );
        expect(allEntries.current[0].commitDate).toBe(meta.commitDate);
        expect(allAssets.current[0].commitDate).toBe(meta.commitDate);
        // Written again with the metadata, which succeeds this time, so the commit is recorded
        expect(mockCacheDB.deleteEntries).toHaveBeenCalledTimes(2);
        expect(mockMetaDB.saveEntries).toHaveBeenCalled();

        consoleError.mockRestore();
      });

      it('should trace each step of the loading in the console', async () => {
        const fetchFileMetadata = vi.fn().mockResolvedValue({
          'posts/a.md': meta,
          'img/a.png': meta,
        });

        vi.mocked(describeFileList).mockReturnValue('1 entry files, 1 asset files, 0 config files');

        await fetchAndParseFiles({
          repository: { ...mockRepository, service: 'github', owner: 'owner', repo: 'repo' },
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: mockFetchFileContents,
          fetchFileMetadata,
        });

        expect(createDebugLogger).toHaveBeenCalledWith('Loading site data');
        expect(mockLog.mock.calls.map(([message]) => message)).toEqual([
          'Started: github owner/repo',
          'Fetched the last commit on main: abc123',
          'Read the file cache: 0 files',
          'Fetched the file list: 1 entry files, 1 asset files, 0 config files',
          'Restored 0 files from the cache; fetching 2 files',
          'Fetched the contents of 1 files',
          'Parsed 1 entries (0 errors)',
          'The site data is ready',
          'Cached the contents of 2 files',
          'Fetched the commit metadata of 2 files',
          'Cached 2 files with their metadata',
        ]);
      });

      it('should look up cached metadata without an author again, but not the contents', async () => {
        const staleMeta = { commitAuthor: undefined, commitDate: new Date('2023-01-01') };
        const parsed = { key: 'key', content: { title: 'A' } };

        const fetchFileMetadata = vi.fn().mockResolvedValue({
          'posts/a.md': meta,
          'img/a.png': meta,
        });

        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: staleMeta, parsed }],
          ['img/a.png', { sha: 'sha2', size: 20, meta: staleMeta }],
        ]);
        // As parsed from the cached file
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [{ ...entry, ...staleMeta }],
          errors: [],
        });

        /** @type {any} */
        let firstSaved;

        // Copied, as the objects are completed with the looked-up metadata afterwards
        mockCacheDB.saveEntries.mockImplementationOnce(async (/** @type {any} */ entries) => {
          firstSaved = structuredClone(entries);
        });

        await load(fetchFileMetadata);

        expect(mockFetchFileContents).not.toHaveBeenCalled();
        expect(fetchFileMetadata).toHaveBeenCalledWith([entryFile, assetFile]);

        // The cached metadata is kept while it’s looked up, in case that’s interrupted
        expect(firstSaved).toEqual([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: staleMeta, parsed }],
          ['img/a.png', { sha: 'sha2', size: 20, text: undefined, meta: staleMeta }],
        ]);
        // The store and the cache are repaired
        expect(allEntries.current[0].commitAuthor).toBe(meta.commitAuthor);
        expect(allAssets.current[0].commitAuthor).toBe(meta.commitAuthor);
        expect(mockCacheDB.saveEntries).toHaveBeenLastCalledWith([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta, parsed }],
          ['img/a.png', { sha: 'sha2', size: 20, text: undefined, meta }],
        ]);
      });

      it('should not put back a file saved or deleted while the metadata is fetched', async () => {
        const staleMeta = { commitAuthor: undefined, commitDate: new Date('2023-01-01') };
        const saved = { sha: 'sha3', size: 12, text: 'new text', meta };

        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: staleMeta }],
          ['img/a.png', { sha: 'sha2', size: 20, meta: staleMeta }],
        ]);

        await load(
          vi.fn(async () => {
            // The entry is saved, and the asset is deleted
            mockCacheDB.entries.mockResolvedValue([['posts/a.md', saved]]);

            return { 'posts/a.md': meta, 'img/a.png': meta };
          }),
        );

        // Only cached before the metadata was fetched
        expect(mockCacheDB.saveEntries).toHaveBeenCalledOnce();
        expect(await mockCacheDB.entries()).toEqual([['posts/a.md', saved]]);
        expect(mockMetaDB.saveEntries).toHaveBeenCalled();
      });

      it.each([
        ['cannot be fetched', () => Promise.reject(new Error('rate limited'))],
        ['has no history', () => Promise.resolve({})],
      ])('should keep the cached date when the metadata %s', async (_, fetchMetadata) => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const staleMeta = { commitAuthor: undefined, commitDate: new Date('2023-01-01') };

        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: staleMeta }],
          ['img/a.png', { sha: 'sha2', size: 20, meta: staleMeta }],
        ]);
        // As parsed from the cached file
        vi.mocked(prepareEntries).mockResolvedValue({
          entries: [{ ...entry, ...staleMeta }],
          errors: [],
        });

        await load(vi.fn(fetchMetadata));

        expect(allEntries.current[0].commitDate).toBe(staleMeta.commitDate);
        expect(allAssets.current[0].commitDate).toBe(staleMeta.commitDate);
        // Cached as before, so it’s looked up again next time
        expect(mockCacheDB.saveEntries).toHaveBeenLastCalledWith([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: staleMeta }],
          ['img/a.png', { sha: 'sha2', size: 20, text: undefined, meta: staleMeta }],
        ]);
        consoleError.mockRestore();
      });

      it.each([
        ['without a metadata pass', undefined],
        // As loaded offline from GitLab or Gitea/Forgejo, with a stand-in for the pass
        ['without a date either', vi.fn()],
      ])('should leave cached metadata without an author alone %s', async (_, fetchMetadata) => {
        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta: {} }],
          ['img/a.png', { sha: 'sha2', size: 20, meta: {} }],
        ]);

        await load(fetchMetadata);

        expect(mockFetchFileContents).not.toHaveBeenCalled();
        expect(mockCacheDB.saveEntries).not.toHaveBeenCalled();

        if (fetchMetadata) {
          expect(fetchMetadata).not.toHaveBeenCalled();
        }
      });

      it('should not request the metadata when every file was cached', async () => {
        const fetchFileMetadata = vi.fn();

        mockCacheDB.entries.mockResolvedValue([
          ['posts/a.md', { sha: 'sha1', size: 10, text: 'text', meta }],
          ['img/a.png', { sha: 'sha2', size: 20, meta }],
        ]);

        await load(fetchFileMetadata);

        expect(mockFetchFileContents).not.toHaveBeenCalled();
        expect(fetchFileMetadata).not.toHaveBeenCalled();
      });
    });

    it('should handle entries with parsing errors', async () => {
      const mockEntryFiles = [{ path: 'posts/bad.md', name: 'bad.md', sha: 'bad1', size: 512 }];
      const mockAssetFiles = [];
      const mockConfigFiles = [];
      const allFilesArray = mockEntryFiles;

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: mockEntryFiles,
        assetFiles: mockAssetFiles,
        configFiles: mockConfigFiles,
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: allFilesArray,
      });

      const parseError = new Error('Invalid YAML');

      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [],
        errors: [parseError],
      });

      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(entryParseErrors.current).toEqual([parseError]);
    });

    it('should skip fetching file contents when all files are cached', async () => {
      const mockEntryFiles = [
        { path: 'posts/post1.md', name: 'post1.md', sha: 'entry1', size: 1024 },
      ];

      const allFilesArray = mockEntryFiles;

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: mockEntryFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: allFilesArray.map((file) => ({ ...file, meta: { cached: true } })),
      });

      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [],
        errors: [],
      });

      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockFetchFileContents).not.toHaveBeenCalled();
    });

    it('should signal once the fetched files have been cached', async () => {
      vi.mocked(createFileList).mockReturnValue({
        count: 0,
        entryFiles: [],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [],
      });
      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      const revision = fileCacheRevision.current;

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(fileCacheRevision.current).toBe(revision + 1);
    });

    it('should call updateCache with correct parameters', async () => {
      const mockEntryFiles = [
        { path: 'posts/post1.md', name: 'post1.md', sha: 'entry1', size: 1024 },
      ];

      const allFilesArray = mockEntryFiles;

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: mockEntryFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: allFilesArray,
      });

      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [],
        errors: [],
      });

      const fetchedContent = {
        'posts/post1.md': { sha: 'entry1', text: '# Post 1' },
      };

      mockFetchFileContents.mockResolvedValue(fetchedContent);
      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockCacheDB.saveEntries).toHaveBeenCalledWith(
        expect.arrayContaining([['posts/post1.md', expect.objectContaining({ sha: 'entry1' })]]),
      );
    });

    it('should restore cached data before fetching new content', async () => {
      const mockEntryFiles = [
        { path: 'posts/post1.md', name: 'post1.md', sha: 'entry1', size: 1024 },
        { path: 'posts/post2.md', name: 'post2.md', sha: 'entry2', size: 2048 },
      ];

      const allFilesArray = mockEntryFiles;

      vi.mocked(createFileList).mockReturnValue({
        count: 2,
        entryFiles: mockEntryFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: allFilesArray,
      });

      vi.mocked(prepareEntries).mockResolvedValue({
        entries: [{ path: 'posts/post1.md', title: 'Post 1', text: 'cached content' }],
        errors: [],
      });

      // Simulate cache with post1 but not post2
      mockCacheDB.entries.mockResolvedValue([
        ['posts/post1.md', { sha: 'entry1', text: 'cached content', meta: { cached: true } }],
      ]);

      mockMetaDB.entries.mockResolvedValue([]);
      mockFetchFileContents.mockResolvedValue({
        'posts/post2.md': { sha: 'entry2', text: 'new content' },
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      // post2 should be fetched since it's not cached
      expect(mockFetchFileContents).toHaveBeenCalled();
      expect(mockFetchFileContents).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ path: 'posts/post2.md' })]),
        'abc123',
      );
    });

    it('should cache the content parsed from the fetched and cached files', async () => {
      const mockEntryFiles = [
        { path: 'posts/post1.md', name: 'post1.md', sha: 'entry1', size: 1024 },
        { path: 'posts/post2.md', name: 'post2.md', sha: 'entry2', size: 2048 },
      ];

      vi.mocked(createFileList).mockReturnValue({
        count: 2,
        entryFiles: mockEntryFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: mockEntryFiles.map((file) => ({ ...file })),
      });

      const parsed1 = { key: 'key', content: { title: 'Post 1' } };
      const parsed2 = { key: 'key', content: { title: 'Post 2' } };

      // Both files are parsed: post1 has been cached without its parsed content
      vi.mocked(prepareEntries).mockImplementation(async (_files, { parsedFileMap } = {}) => {
        parsedFileMap?.set('posts/post1.md', parsed1);
        parsedFileMap?.set('posts/post2.md', parsed2);

        return { entries: [], errors: [] };
      });

      const meta = { commitAuthor: undefined, commitDate: undefined };

      mockCacheDB.entries.mockResolvedValue([
        ['posts/post1.md', { sha: 'entry1', size: 1024, text: 'cached content', meta }],
      ]);
      mockMetaDB.entries.mockResolvedValue([]);
      mockFetchFileContents.mockResolvedValue({
        'posts/post2.md': { sha: 'entry2', size: 2048, text: 'new content', meta },
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockCacheDB.saveEntries).toHaveBeenCalledWith([
        [
          'posts/post2.md',
          { sha: 'entry2', size: 2048, text: 'new content', meta, parsed: parsed2 },
        ],
        [
          'posts/post1.md',
          { sha: 'entry1', size: 1024, text: 'cached content', meta, parsed: parsed1 },
        ],
      ]);
    });

    it('should record the publish hint as true when the commit carries no skip marker', async () => {
      mockFetchLastCommit.mockResolvedValue({
        hash: 'abc123',
        message: 'Regular commit message',
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(setLastCommitPublishHint).toHaveBeenCalledWith(true);
    });

    it('should not record the commit if the file contents fail to load', async () => {
      const allFiles = [{ path: 'a.md', name: 'a.md', sha: 'new-sha', type: 'entry' }];

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: allFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles,
      });
      // The cache holds the previous commit’s version of the file
      mockCacheDB.entries.mockResolvedValue([['a.md', { sha: 'old-sha', text: 'old', meta: {} }]]);
      mockMetaDB.entries.mockResolvedValue([['last_commit_hash', 'old-hash']]);

      await expect(
        fetchAndParseFiles({
          repository: mockRepository,
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: vi.fn().mockRejectedValue(new Error('Network error')),
        }),
      ).rejects.toThrow('Network error');

      // Otherwise the next fetch for the same commit would restore the stale cached file list
      expect(mockMetaDB.saveEntries).not.toHaveBeenCalled();
    });

    it('should record the commit once the file contents have been cached', async () => {
      const allFiles = [{ path: 'a.md', name: 'a.md', sha: 'new-sha', type: 'entry' }];

      vi.mocked(createFileList).mockReturnValue({
        count: 1,
        entryFiles: allFiles,
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles,
      });
      mockFetchLastCommit.mockResolvedValue({ hash: 'abc123', message: 'Test commit' });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: vi.fn().mockResolvedValue({
          'a.md': { sha: 'new-sha', text: 'new', meta: {} },
        }),
      });

      expect(mockCacheDB.saveEntries).toHaveBeenCalledBefore(mockMetaDB.saveEntries);
      expect(mockMetaDB.saveEntries).toHaveBeenCalledWith(
        Object.entries({
          last_config_hash: lastConfigHash,
          last_commit_hash: 'abc123',
          branch: mockRepository.branch,
          branch_overridden: false,
          owner: expect.any(String),
          git_config_fetched: true,
          asset_metadata_fetched: true,
          entry_templates_fetched: true,
        }),
      );
    });

    it('should record the user who has fetched the files, not one signing in since', async () => {
      user.account = /** @type {any} */ ({ backendName: 'github', id: 1, login: 'alice' });
      mockFetchLastCommit.mockImplementation(async () => {
        user.account = /** @type {any} */ ({ backendName: 'github', id: 2, login: 'mallory' });

        return { hash: 'abc123', message: '' };
      });

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockMetaDB.saveEntries).toHaveBeenCalledWith(
        expect.arrayContaining([['owner', JSON.stringify(['github', 1, 'alice'])]]),
      );
      user.account = undefined;
    });

    it('should cache meta database hash after fetching files', async () => {
      const lastHash = 'hash123abc';

      mockFetchLastCommit.mockResolvedValue({
        hash: lastHash,
        message: 'Test commit',
      });

      vi.mocked(createFileList).mockReturnValue({
        count: 0,
        entryFiles: [],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [],
      });

      mockCacheDB.entries.mockResolvedValue([]);
      mockMetaDB.entries.mockResolvedValue([]);

      await fetchAndParseFiles({
        repository: mockRepository,
        fetchDefaultBranchName: mockFetchDefaultBranchName,
        fetchLastCommit: mockFetchLastCommit,
        fetchFileList: mockFetchFileList,
        fetchFileContents: mockFetchFileContents,
      });

      expect(mockMetaDB.saveEntries).toHaveBeenCalledWith(
        expect.arrayContaining([
          ['last_commit_hash', lastHash],
          ['last_config_hash', lastConfigHash],
        ]),
      );
    });

    describe('files deleted from the repository', () => {
      /**
       * Fetch the files of the repository.
       * @returns {Promise<void>} Result.
       */
      const runFetch = () =>
        fetchAndParseFiles({
          repository: mockRepository,
          fetchDefaultBranchName: mockFetchDefaultBranchName,
          fetchLastCommit: mockFetchLastCommit,
          fetchFileList: mockFetchFileList,
          fetchFileContents: vi.fn().mockResolvedValue({}),
        });

      beforeEach(() => {
        // Created for each test, as the cached data is restored into the list in place
        const allFiles = [{ path: 'a.md', name: 'a.md', sha: 'sha-a', type: 'entry' }];

        mockFetchLastCommit.mockResolvedValue({ hash: 'abc123', message: 'Test commit' });
        mockMetaDB.entries.mockResolvedValue([['last_commit_hash', 'old-hash']]);
        // `b.md` has been deleted from the repository since it was cached
        mockCacheDB.entries.mockResolvedValue([
          ['a.md', { sha: 'sha-a', text: 'a', meta: {} }],
          ['b.md', { sha: 'sha-b', text: 'b', meta: {} }],
        ]);
        vi.mocked(createFileList).mockReturnValue({
          count: 1,
          entryFiles: allFiles,
          assetFiles: [],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles,
        });
      });

      it('should only record the commit once the deleted files are gone from the cache', async () => {
        const { promise, resolve } = Promise.withResolvers();

        mockCacheDB.deleteEntries.mockReturnValue(promise);

        const run = runFetch();

        await vi.waitFor(() => {
          expect(mockCacheDB.deleteEntries).toHaveBeenCalledWith(['b.md']);
        });
        // The stores are up to date while the cache is still being updated
        expect(repositoryHead.current).toBe('abc123');
        await Promise.resolve();
        await Promise.resolve();
        expect(mockMetaDB.saveEntries).not.toHaveBeenCalled();

        resolve(undefined);
        await run;

        expect(mockMetaDB.saveEntries).toHaveBeenCalledWith(
          expect.arrayContaining([['last_commit_hash', 'abc123']]),
        );
      });

      it('should not record the commit if the deleted files fail to leave the cache', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        mockCacheDB.deleteEntries.mockRejectedValue(new Error('Delete failed'));

        // The site data is usable without the cache, so the load doesn’t fail
        await expect(runFetch()).resolves.toBeUndefined();

        expect(repositoryHead.current).toBe('abc123');
        expect(dataLoaded.current).toBe(true);
        // Otherwise the next fetch for the same commit would restore the deleted file
        expect(mockMetaDB.saveEntries).not.toHaveBeenCalled();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Failed to update the file cache.',
          expect.any(Error),
        );

        consoleErrorSpy.mockRestore();
      });

      it('should not record the commit if the fetched files fail to be cached', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        mockCacheDB.entries.mockResolvedValue([]);
        mockCacheDB.saveEntries.mockRejectedValue(new Error('Quota exceeded'));

        await expect(runFetch()).resolves.toBeUndefined();

        expect(mockMetaDB.saveEntries).not.toHaveBeenCalled();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Failed to update the file cache.',
          expect.any(Error),
        );

        consoleErrorSpy.mockRestore();
      });

      it('should still load if the commit fails to be recorded', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        mockMetaDB.saveEntries.mockRejectedValue(new Error('Quota exceeded'));

        await expect(runFetch()).resolves.toBeUndefined();

        expect(dataLoaded.current).toBe(true);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Failed to update the file cache.',
          expect.any(Error),
        );

        consoleErrorSpy.mockRestore();
      });

      it('should load without the cache if it can’t be read', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        mockCacheDB.entries.mockRejectedValue(new Error('Internal error opening backing store'));

        await expect(runFetch()).resolves.toBeUndefined();

        expect(repositoryHead.current).toBe('abc123');
        expect(dataLoaded.current).toBe(true);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Failed to read the file cache.',
          expect.any(Error),
        );

        consoleErrorSpy.mockRestore();
      });

      it('should clear the cache before recording the commit when no files are left', async () => {
        vi.mocked(createFileList).mockReturnValue({
          count: 0,
          entryFiles: [],
          assetFiles: [],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles: [],
        });

        await runFetch();

        expect(mockCacheDB.deleteEntries).toHaveBeenCalledWith(['a.md', 'b.md']);
        expect(mockCacheDB.deleteEntries).toHaveBeenCalledBefore(mockMetaDB.saveEntries);
        expect(mockMetaDB.saveEntries).toHaveBeenCalledWith(
          expect.arrayContaining([['last_commit_hash', 'abc123']]),
        );
      });

      it('should not record the commit when no files are left and the cache fails to be cleared', async () => {
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        vi.mocked(createFileList).mockReturnValue({
          count: 0,
          entryFiles: [],
          assetFiles: [],
          configFiles: [],
          assetMetadataFiles: [],
          entryTemplateFiles: [],
          allFiles: [],
        });
        mockCacheDB.deleteEntries.mockRejectedValue(new Error('Delete failed'));

        await expect(runFetch()).resolves.toBeUndefined();

        expect(dataLoaded.current).toBe(true);
        expect(mockMetaDB.saveEntries).not.toHaveBeenCalled();

        consoleErrorSpy.mockRestore();
      });
    });
  });
});
