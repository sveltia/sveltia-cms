import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetBlob } from '$lib/services/assets/info';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { backend } from '$lib/services/backends';
import { changeSet } from '$lib/services/backends/branch-selection';
import { gitConfigFiles } from '$lib/services/backends/git/shared/config';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import {
  getFileListState,
  getRepositoryFileList,
  getSavedEntryFiles,
  getStorePaths,
  isRepositoryPath,
  readRepositoryAssets,
  readRepositoryFiles,
  serializeSavedEntry,
} from '$lib/services/contents/editor/live-preview/saved-files';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { resolveFileConfig } from '$lib/services/contents/file/config';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { readCacheEntries } from '$lib/services/utils/database';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));
vi.mock('$lib/services/assets/metadata', () => ({ assetMetadataFiles: { current: [] } }));
vi.mock('$lib/services/assets/state', () => ({ allAssets: { current: [] } }));
vi.mock('$lib/services/backends/git/shared/config', () => ({ gitConfigFiles: { current: [] } }));
vi.mock('$lib/services/contents/templates', () => ({ entryTemplateFiles: { current: [] } }));
vi.mock('$lib/services/contents', () => ({ allEntries: { current: [] } }));
vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFilesByEntry: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/collection/entries/field-holder', () => ({
  getEntryFields: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/draft/save/entry-file', () => ({ formatEntryData: vi.fn() }));
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({
  isSingleFileEntry: vi.fn((i18n) => !i18n.i18nEnabled),
}));
vi.mock('$lib/services/contents/entry/collections', () => ({ getAssociatedCollections: vi.fn() }));
vi.mock('$lib/services/contents/file/config', () => ({ resolveFileConfig: vi.fn() }));
vi.mock('$lib/services/utils/database', () => ({
  getRepositoryDatabase: vi.fn(),
  readCacheEntries: vi.fn(),
}));

const collection = { name: 'posts', _i18n: { i18nEnabled: false } };
const commitDate = new Date('2026-01-01');

const entry = /** @type {any} */ ({
  commitDate,
  locales: { en: { path: 'a.md' }, fr: { path: 'b.md' } },
});

/** @type {any} */
const cached = { text: 'cached', meta: { commitDate } };

beforeEach(() => {
  /** @type {any} */ (backend).current = /** @type {any} */ ({
    isGit: true,
    fetchFileText: vi.fn(),
  });
  allEntries.current = [entry];
  changeSet.current = undefined;
  vi.mocked(getAssociatedCollections).mockReturnValue([/** @type {any} */ (collection)]);
  vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
  vi.mocked(resolveFileConfig).mockReturnValue(/** @type {any} */ ({}));
  vi.mocked(formatEntryData).mockReset().mockResolvedValue('formatted');
  vi.mocked(readCacheEntries).mockResolvedValue(new Map([['a.md', cached]]));
});

describe('isRepositoryPath()', () => {
  test.each([
    ['a/b.md', true],
    ['/a', false],
    ['../a', false],
    ['a/../b', false],
    ['a//b', false],
    ['.git/config', false],
    ['a/.GIT/config', false],
    ['a\\b', false],
    ['', false],
    [1, false],
  ])('%s', (path, result) => {
    expect(isRepositoryPath(path)).toBe(result);
  });
});

describe('getSavedEntryFiles()', () => {
  test('uses the cached text, or formats the saved entry, on a Git backend', async () => {
    expect(await getSavedEntryFiles()).toEqual([
      { path: 'a.md', content: 'cached' },
      { path: 'b.md', content: 'formatted' },
    ]);
    expect(backend.current?.fetchFileText).not.toHaveBeenCalled();
  });

  test('reads the files of a local repository', async () => {
    /** @type {any} */ (backend).current = /** @type {any} */ ({
      isGit: false,
      fetchFileText: vi.fn(async (path) => {
        if (path === 'b.md') {
          throw new Error('gone');
        }

        return 'disk';
      }),
    });
    vi.mocked(formatEntryData).mockRejectedValue(new Error('x'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await getSavedEntryFiles()).toStrictEqual([
      { path: 'a.md', content: 'disk' },
      { path: 'b.md', content: undefined },
    ]);
  });

  test('reads a file of a change set from its branch', async () => {
    changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

    const fetchBlob = vi.fn(async () => new Blob(['set']));

    Object.assign(/** @type {any} */ (backend.current), { fetchBlob });

    expect(await readRepositoryFiles(['c.md'])).toEqual([{ path: 'c.md', content: 'set' }]);
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith({ path: 'c.md' });
    expect(backend.current?.fetchFileText).not.toHaveBeenCalled();
  });
});

describe('serializeSavedEntry()', () => {
  test('formats the entry like a save', async () => {
    const collectionFile = { name: 'about', _i18n: { i18nEnabled: true } };

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([/** @type {any} */ (collectionFile)]);
    expect(await serializeSavedEntry(entry, 'fr')).toBe('formatted');
    expect(vi.mocked(formatEntryData).mock.calls[0][0]).toMatchObject({
      config: collectionFile,
      locale: 'fr',
    });
  });

  test('gives up without a collection or for a shared file', async () => {
    vi.mocked(getAssociatedCollections).mockReturnValueOnce([]);
    expect(await serializeSavedEntry(entry, 'en')).toBeUndefined();
    vi.mocked(resolveFileConfig).mockReturnValueOnce(/** @type {any} */ ({ arrayFile: true }));
    expect(await serializeSavedEntry(entry, 'en')).toBeUndefined();
  });
});

describe('readRepositoryFiles()', () => {
  test('reads only paths in the repository', async () => {
    vi.mocked(/** @type {any} */ (backend.current).fetchFileText).mockImplementation(
      async (/** @type {string} */ path) => (path === 'c.md' ? 'fetched' : undefined),
    );

    expect(await readRepositoryFiles(['a.md', 'c.md', 'd.md', '../x'])).toEqual([
      { path: 'a.md', content: 'cached' },
      { path: 'c.md', content: 'fetched' },
      { path: 'd.md', content: null },
      { path: '../x', content: null },
    ]);
    // Read from the branch being worked on
    expect(backend.current?.fetchFileText).toHaveBeenCalledWith('c.md', { working: true });
    expect(backend.current?.fetchFileText).not.toHaveBeenCalledWith('../x', expect.anything());
  });
});

describe('cached text that may be outdated', () => {
  const later = new Date('2026-02-02');

  test.each([
    ['the entry is from a later commit', { commitDate: later }, cached],
    ['the entry has no commit date', { commitDate: undefined }, cached],
    ['the record has no commit date', {}, { text: 'cached' }],
  ])('isn’t used when %s', async (_name, props, record) => {
    allEntries.current = [{ ...entry, ...props }];
    vi.mocked(readCacheEntries).mockResolvedValue(new Map([['a.md', record]]));

    expect((await getSavedEntryFiles())[0]).toEqual({ path: 'a.md', content: 'formatted' });
    expect(await readRepositoryFiles(['a.md'])).toEqual([{ path: 'a.md', content: 'formatted' }]);
  });

  test('isn’t used for a shared file unless every entry is from that commit', async () => {
    const shared = { commitDate, locales: { en: { path: 'a.md' } } };

    allEntries.current = /** @type {any} */ ([shared, { ...shared, commitDate: later }]);
    vi.mocked(resolveFileConfig).mockReturnValue(/** @type {any} */ ({ arrayFile: true }));
    vi.mocked(/** @type {any} */ (backend.current).fetchFileText).mockResolvedValue('fetched');

    expect(await getSavedEntryFiles()).toEqual([{ path: 'a.md', content: 'fetched' }]);
    expect(backend.current?.fetchFileText).toHaveBeenCalledWith('a.md', { working: true });
  });

  test('leaves out a deleted entry’s file', async () => {
    allEntries.current = [];

    expect(await getSavedEntryFiles()).toEqual([]);
  });
});

describe('getRepositoryFileList()', () => {
  test('lists the entries, assets and other files the CMS loads, sorted', () => {
    allEntries.current = [entry, { ...entry }];
    allAssets.current = /** @type {any} */ ([
      { path: 'media/a.png', sha: '1' },
      { path: 'media/draft.png', workflow: { branch: 'cms/x' } },
    ]);
    gitConfigFiles.current = /** @type {any} */ ([{ path: '.gitattributes' }]);
    assetMetadataFiles.current = /** @type {any} */ ([{ path: '.sveltia/assets.json' }]);
    entryTemplateFiles.current = /** @type {any} */ ([{ path: '.sveltia/templates/a.yaml' }]);

    expect(getRepositoryFileList()).toEqual({
      paths: [
        '.gitattributes',
        '.sveltia/assets.json',
        '.sveltia/templates/a.yaml',
        'a.md',
        'b.md',
        'media/a.png',
      ],
      complete: false,
      revision: 'media/a.png 1',
    });
    expect(getFileListState()).toEqual([
      allEntries.current,
      allAssets.current,
      gitConfigFiles.current,
      assetMetadataFiles.current,
      entryTemplateFiles.current,
      repositoryHead.current,
    ]);
  });

  test('copes with a large repository', () => {
    allEntries.current = Array.from(
      { length: 5000 },
      (_, index) => /** @type {any} */ ({ locales: { en: { path: `posts/${index}.md` } } }),
    );
    allAssets.current = [];
    gitConfigFiles.current = [];
    assetMetadataFiles.current = [];
    entryTemplateFiles.current = [];

    expect(getRepositoryFileList().paths).toHaveLength(5000);
  });
});

describe('readRepositoryAssets()', () => {
  const blob = new Blob(['x']);
  const asset = /** @type {any} */ ({ path: 'media/a.png', sha: '1' });
  const fetchBlob = vi.fn();

  beforeEach(() => {
    allAssets.current = [asset];
    /** @type {any} */ (backend).current = { fetchBlob };
    vi.mocked(getAssetBlob).mockResolvedValue(blob);
  });

  test('reads an asset with the asset services, and another file by its path', async () => {
    fetchBlob.mockResolvedValue(blob);

    expect(await readRepositoryAssets(['media/a.png', 'src/site.png'])).toEqual([
      { path: 'media/a.png', file: blob },
      { path: 'src/site.png', file: blob },
    ]);
    expect(getAssetBlob).toHaveBeenCalledWith(asset);
    expect(fetchBlob).toHaveBeenCalledExactlyOnceWith({ path: 'src/site.png' });
  });

  test('reads an asset on the entry’s workflow branch with the asset services', async () => {
    const draftAsset = /** @type {any} */ ({ path: 'media/b.png', workflow: { branch: 'cms/x' } });

    allAssets.current = [draftAsset];

    const own = /** @type {any} */ ({ workflow: { pullRequest: { branch: 'cms/x' } } });

    expect(await readRepositoryAssets(['media/b.png'], new Map(), own)).toEqual([
      { path: 'media/b.png', file: blob },
    ]);
    expect(getAssetBlob).toHaveBeenLastCalledWith(draftAsset);
  });

  test('gives null for a file that can’t be read', async () => {
    vi.mocked(getAssetBlob).mockRejectedValue(new Error('no'));
    fetchBlob.mockRejectedValue(new Error('no'));

    expect(await readRepositoryAssets(['media/a.png', 'b.png', '../c.png'])).toEqual([
      { path: 'media/a.png', file: null },
      { path: 'b.png', file: null },
      { path: '../c.png', file: null },
    ]);
    expect(fetchBlob).toHaveBeenCalledOnce();

    /** @type {any} */ (backend).current = undefined;
    expect(await readRepositoryAssets(['b.png'])).toEqual([{ path: 'b.png', file: null }]);
  });
});

describe('with the `root_dir` option', () => {
  const blob = new Blob(['x']);
  const fetchBlob = vi.fn();

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ backend: { root_dir: 'site' } });
    allEntries.current = [entry];
    allAssets.current = [/** @type {any} */ ({ path: 'media/a.png' })];
    /** @type {any} */ (backend).current = { isGit: true, fetchBlob, fetchFileText: vi.fn() };
    vi.mocked(getAssetBlob).mockResolvedValue(blob);
    fetchBlob.mockReset();
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('gives and takes paths from the repository root', async () => {
    expect(getRepositoryFileList().paths).toEqual(['site/a.md', 'site/b.md', 'site/media/a.png']);
    expect((await getSavedEntryFiles()).map(({ path }) => path)).toEqual([
      'site/a.md',
      'site/b.md',
    ]);
    expect(await readRepositoryFiles(['site/a.md', 'a.md'])).toEqual([
      { path: 'site/a.md', content: 'cached' },
      // Outside the directory
      { path: 'a.md', content: null },
    ]);
    expect(await readRepositoryAssets(['site/media/a.png', 'media/a.png'])).toEqual([
      { path: 'site/media/a.png', file: blob },
      { path: 'media/a.png', file: null },
    ]);
    expect(fetchBlob).not.toHaveBeenCalled();
  });
});

describe('readRepositoryAssets() for a moved entry', () => {
  test('reads a file asked for in the new folder from the old one', async () => {
    const blob = new Blob(['x']);
    const asset = /** @type {any} */ ({ path: 'posts/old/a.png' });

    allAssets.current = [asset];
    vi.mocked(getAssetBlob).mockResolvedValue(blob);

    expect(
      await readRepositoryAssets(['posts/new/a.png'], new Map([['posts/old', 'posts/new']])),
    ).toEqual([{ path: 'posts/new/a.png', file: blob }]);
    expect(getAssetBlob).toHaveBeenCalledWith(asset);
  });

  test('reads a file renamed on the way, listed by itself', async () => {
    const asset = /** @type {any} */ ({ path: 'posts/old/a.png' });

    allAssets.current = [asset];
    vi.mocked(getAssetBlob).mockResolvedValue(new Blob(['x']));

    await readRepositoryAssets(
      ['posts/new/a-1.png'],
      new Map([
        ['posts/old/a.png', 'posts/new/a-1.png'],
        ['posts/old', 'posts/new'],
      ]),
    );
    expect(getAssetBlob).toHaveBeenCalledWith(asset);
  });
});

describe('assets of Editorial Workflow entries', () => {
  const published = { path: 'media/shared.png', sha: 'published' };
  const own = { path: 'media/own.png', workflow: { branch: 'cms/own' } };
  const ownText = { path: 'media/own.svg', workflow: { branch: 'cms/own' } };
  const added = { path: 'media/other.png', workflow: { branch: 'cms/other' } };

  const shadowed = {
    path: 'media/shared.png',
    workflow: { branch: 'cms/other', replacedAsset: published },
  };

  const draftEntry = /** @type {any} */ ({ workflow: { pullRequest: { branch: 'cms/own' } } });
  const fetchBlob = vi.fn();

  beforeEach(() => {
    allEntries.current = [];
    allAssets.current = /** @type {any} */ ([own, ownText, added, shadowed]);
    gitConfigFiles.current = [];
    assetMetadataFiles.current = [];
    entryTemplateFiles.current = [];
    /** @type {any} */ (backend).current = { isGit: true, fetchBlob };
    fetchBlob.mockRejectedValue(new Error('Not found'));
    vi.mocked(getAssetBlob).mockImplementation(
      async (/** @type {any} */ asset) => new Blob([`${asset.path} ${asset.sha ?? 'branch'}`]),
    );
  });

  test.each([
    ['the entry’s own', draftEntry, ['media/own.png', 'media/own.svg', 'media/shared.png']],
    ['a new entry', undefined, ['media/shared.png']],
  ])('lists the files of %s, and the published ones shadowed', (_name, previewed, paths) => {
    expect(getRepositoryFileList(previewed).paths).toEqual(paths);
  });

  test('tells the entry’s own version of a published file apart', () => {
    allAssets.current = /** @type {any} */ ([
      {
        path: 'media/shared.png',
        sha: 'new',
        workflow: {
          ...own.workflow,
          replacedAsset: { path: 'media/shared.png', sha: 'old' },
        },
      },
    ]);

    const ownList = getRepositoryFileList(draftEntry);
    const otherList = getRepositoryFileList();

    expect(ownList.paths).toEqual(otherList.paths);
    expect(ownList.revision).not.toBe(otherList.revision);
  });

  test('gives no file of another entry’s branch', async () => {
    const files = await readRepositoryAssets(
      ['media/own.png', 'media/other.png', 'media/shared.png'],
      new Map(),
      draftEntry,
    );

    expect(await Promise.all(files.map(({ file }) => file?.text()))).toEqual([
      'media/own.png branch',
      undefined,
      'media/shared.png published',
    ]);
  });

  test('reads a text file on the entry’s own branch from there', async () => {
    expect(await readRepositoryFiles(['media/own.svg'], draftEntry)).toEqual([
      { path: 'media/own.svg', content: 'media/own.svg branch' },
    ]);

    vi.mocked(getAssetBlob).mockRejectedValue(new Error('no'));
    expect(await readRepositoryFiles(['media/own.svg'], draftEntry)).toEqual([
      { path: 'media/own.svg', content: null },
    ]);
  });
});

describe('getRepositoryFileList() with every path listed', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ backend: {} });
    allEntries.current = /** @type {any} */ ([{ locales: { en: { path: 'new.md' } } }]);
    allAssets.current = /** @type {any} */ ([
      { path: 'media/new.png', sha: '1' },
      { path: 'media/other.png', sha: '2', workflow: { branch: 'cms/other' } },
    ]);
    gitConfigFiles.current = [];
    assetMetadataFiles.current = [];
    entryTemplateFiles.current = [];
  });

  test('merges what the stores have saved and deleted since', () => {
    const list = getRepositoryFileList(undefined, {
      paths: ['src/a.js', 'old.md', 'kept.md'],
      known: new Set(['old.md']),
      complete: true,
    });

    expect(list.paths).toEqual(['kept.md', 'media/new.png', 'new.md', 'src/a.js']);
    expect(list.complete).toBe(true);
  });

  test('isn’t complete if the listing isn’t', () => {
    const listing = { paths: [], known: new Set(), complete: false };

    expect(getRepositoryFileList(undefined, listing).complete).toBe(false);
  });

  test('gives paths from the repository root', () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { root_dir: 'site' } });

    const { paths } = getRepositoryFileList(undefined, {
      paths: ['site/a.js', 'site/old.md'],
      known: new Set(['old.md']),
      complete: false,
    });

    expect(paths).toEqual(['site/a.js', 'site/media/new.png', 'site/new.md']);
  });

  test('gives the paths the stores know', () => {
    expect([...getStorePaths()].sort()).toEqual(['media/new.png', 'media/other.png', 'new.md']);
  });
});

describe('failures to read', () => {
  const missing = Object.assign(new Error('Not found'), { cause: { status: 404 } });
  const failed = new TypeError('Failed to fetch');
  const gone = new DOMException('Gone', 'NotFoundError');

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ backend: {} });
    allEntries.current = [];
    allAssets.current = [];
  });

  test.each([
    ['a missing file', missing, 0],
    ['a missing local file', gone, 0],
    ['a network failure', failed, 2],
  ])('gives null for %s, logging only a failure', async (_name, error, count) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    /** @type {any} */ (backend).current = {
      fetchBlob: vi.fn().mockRejectedValue(error),
      fetchFileText: vi.fn().mockRejectedValue(error),
    };

    expect(await readRepositoryAssets(['a.png'])).toEqual([{ path: 'a.png', file: null }]);
    expect(await readRepositoryFiles(['a.txt'])).toEqual([{ path: 'a.txt', content: null }]);
    expect(log).toHaveBeenCalledTimes(count);
    log.mockRestore();
  });
});
