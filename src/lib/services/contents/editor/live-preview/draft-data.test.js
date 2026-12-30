// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getVisibleValueSnapshot } from '$lib/services/contents/draft/conditions';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { getMovedFolders } from '$lib/services/contents/draft/save/moved-folders';
import {
  buildEntryMessage,
  buildRenderMessage,
  getPreviewData,
  splitChanges,
} from '$lib/services/contents/editor/live-preview/draft-data';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { combineArrayFileChanges } from '$lib/services/contents/file/array';
import { getGitHash } from '$lib/services/utils/file';

vi.mock('$lib/services/contents/draft/conditions', () => ({ getVisibleValueSnapshot: vi.fn() }));
vi.mock('$lib/services/contents/draft/pending-entries', () => ({
  getReferencedPendingEntrySet: vi.fn(({ pendingEntries }) => new Set(pendingEntries.slice(0, 1))),
}));
vi.mock('$lib/services/contents/draft/save/moved-folders', async (importOriginal) => ({
  ...(await importOriginal()),
  getMovedFolders: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/save/changes', () => ({ createSavingEntryData: vi.fn() }));
vi.mock('$lib/services/contents/draft/slugs', () => ({ getSlugs: vi.fn(() => ({})) }));
vi.mock('$lib/services/contents/entry/site-path', () => ({ getSitePath: vi.fn() }));
vi.mock('$lib/services/contents/file/array', () => ({ combineArrayFileChanges: vi.fn() }));
vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  ...(await importOriginal()),
  getGitHash: vi.fn(),
}));

const BLOB = 'blob:http://localhost:3000/00000000-0000-0000-0000-00000000000';
const file = new File(['a'], 'a.png');

const savingEntry = {
  slug: 'hello',
  locales: {
    en: { slug: 'hello', path: 'posts/hello.md', content: { title: 'Hello' } },
    fr: { path: 'posts/hello.fr.md', content: {} },
  },
};

const draft = /** @type {any} */ ({
  collection: { _i18n: { defaultLocale: 'en' } },
  collectionName: 'posts',
  isNew: true,
  isIndexFile: false,
  files: { [`${BLOB}1`]: { file }, [`${BLOB}2`]: { file }, [`${BLOB}3`]: {} },
});

beforeEach(() => {
  vi.mocked(createSavingEntryData).mockResolvedValue(
    /** @type {any} */ ({ savingEntry, changes: [], savingAssets: [] }),
  );
  vi.mocked(combineArrayFileChanges).mockImplementation(async (changes) => ({
    changes,
    arrayFileUpdates: [],
  }));
  vi.mocked(getSitePath).mockReturnValue('/blog/hello/');
  vi.mocked(getMovedFolders).mockReturnValue(new Map([['a', 'b']]));
});

describe('getPreviewData()', () => {
  test.each(['//example.com/a', '/\\example.com/a', '/\t/example.com/a'])(
    'keeps the path %j on the site',
    async (sitePath) => {
      vi.mocked(getSitePath).mockReturnValue(sitePath);

      expect((await getPreviewData({ draft, locale: 'en' })).url).toBe('/example.com/a');
    },
  );
});

describe('splitChanges()', () => {
  test('separates text files and new files', () => {
    expect(
      splitChanges(
        /** @type {any} */ ([
          { action: 'create', path: 'a.md', data: 'A' },
          { action: 'delete', path: 'b.md' },
          { action: 'move', path: 'c.md', previousPath: 'd.md', data: 'C' },
          { action: 'create', path: 'a.png', data: file },
          { action: 'move', path: 'e.png', previousPath: 'f.png' },
        ]),
      ),
    ).toEqual({
      files: [
        { path: 'a.md', content: 'A' },
        { path: 'b.md', content: null },
        { path: 'd.md', content: null },
        { path: 'c.md', content: 'C' },
        { path: 'f.png', content: null },
      ],
      assets: [{ path: 'a.png', file }],
    });
  });
});

describe('getPreviewData()', () => {
  test('works out a save without any of its effects', async () => {
    const data = await getPreviewData({ draft, locale: 'en' });

    expect(createSavingEntryData).toHaveBeenCalledWith({
      draft,
      slugs: {},
      runPreSave: false,
      dryRun: true,
      reusedAssets: [],
    });
    expect(data).toMatchObject({
      collection: 'posts',
      locale: 'en',
      slug: 'hello',
      path: 'posts/hello.md',
      url: '/blog/hello/',
      isNew: true,
      movedFolders: new Map(),
    });
    expect(buildRenderMessage(data)).toEqual({
      type: 'sveltia-cms:render',
      path: 'posts/hello.md',
      url: '/blog/hello/',
      files: [],
      assets: [],
    });
  });

  test('includes the entries created from a Relation field', async () => {
    const image = new File(['b'], 'b.png');

    const pendingEntries = [
      {
        entry: { id: 'new' },
        changes: [
          { action: 'create', path: 'authors/new.md', data: 'name: New' },
          { action: 'create', path: 'authors/b.png', data: image },
        ],
      },
      // Not referenced
      {
        entry: { id: 'other' },
        changes: [{ action: 'create', path: 'authors/other.md', data: 'name: Other' }],
      },
    ];

    const { files, assets } = await getPreviewData({
      draft: { ...draft, pendingEntries },
      locale: 'en',
    });

    expect(files).toEqual([{ path: 'authors/new.md', content: 'name: New' }]);
    // The same object, not a copy, so its blob URL is kept between updates
    expect(assets[0].file).toBe(image);
  });

  test('lists the stored files referred to instead of new ones', async () => {
    const reused = { blobURL: `${BLOB}1`, path: 'a.png', sha: 'sha' };

    vi.mocked(createSavingEntryData).mockImplementationOnce(async ({ reusedAssets }) => {
      reusedAssets?.push(/** @type {any} */ (reused));

      return /** @type {any} */ ({ savingEntry, changes: [], savingAssets: [] });
    });

    expect((await getPreviewData({ draft, locale: 'en' })).savingAssets).toEqual([reused]);
  });

  test('uses the file config, the entry’s slug and the folders it leaves', async () => {
    const data = await getPreviewData({
      draft: {
        ...draft,
        collectionFile: { _i18n: { defaultLocale: 'en' } },
        fileName: 'about',
        originalEntry: {},
      },
      locale: 'fr',
    });

    expect(data).toMatchObject({
      file: 'about',
      slug: 'hello',
      movedFolders: new Map([['a', 'b']]),
    });
  });
});

describe('buildEntryMessage()', () => {
  test('gives the values with the new files they refer to', async () => {
    vi.mocked(getVisibleValueSnapshot).mockReturnValue({
      'image.0': `${BLOB}1`,
      'image.1': `${BLOB}2`,
      'image.2': `${BLOB}3`,
      title: 'T',
      count: 1,
    });
    vi.mocked(getGitHash).mockResolvedValue('sha');

    const data = /** @type {any} */ ({
      collection: 'posts',
      file: 'about',
      locale: 'en',
      slug: 's',
      path: 'p',
      isNew: false,
      files: [],
      savingAssets: [{ blobURL: `${BLOB}1`, path: 'a.png', sha: 'sha' }],
    });

    const message = await buildEntryMessage({ draft, data });

    expect(message).toMatchObject({
      type: 'sveltia-cms:entry',
      version: 1,
      file: 'about',
      data: { title: 'T', image: [`${BLOB}1`, `${BLOB}2`, `${BLOB}3`] },
      assets: [
        { path: 'a.png', url: `${BLOB}1`, file },
        { path: 'a.png', url: `${BLOB}2`, file },
      ],
    });
  });

  test('leaves out a file that isn’t saved, and copes with no values', async () => {
    vi.mocked(getVisibleValueSnapshot).mockReturnValueOnce({ image: `${BLOB}1` });
    vi.mocked(getGitHash).mockResolvedValue('other');

    const data = /** @type {any} */ ({ locale: 'en', savingAssets: [], files: [] });

    expect((await buildEntryMessage({ draft, data })).assets).toEqual([]);
    vi.mocked(getVisibleValueSnapshot).mockReturnValueOnce(/** @type {any} */ (undefined));
    expect((await buildEntryMessage({ draft, data })).data).toEqual({});
  });
});

describe('messages with the `root_dir` option', () => {
  test('give the paths from the repository root', async () => {
    const upload = new Blob(['x']);

    const data = /** @type {any} */ ({
      path: 'a.md',
      url: '/a/',
      files: [{ path: 'a.md', content: 'A' }],
      assets: [{ path: 'a.png', file: upload }],
      savingAssets: [{ path: 'b.png', blobURL: `${BLOB}1` }],
    });

    const expected = {
      path: 'site/a.md',
      files: [{ path: 'site/a.md', content: 'A' }],
    };

    cmsConfig.current = /** @type {any} */ ({ backend: { root_dir: 'site' } });
    vi.mocked(getVisibleValueSnapshot).mockReturnValueOnce({ image: `${BLOB}1` });
    vi.mocked(getGitHash).mockResolvedValue('sha');

    expect(buildRenderMessage(data)).toMatchObject({
      ...expected,
      assets: [{ path: 'site/a.png', file: upload }],
    });
    expect(
      await buildEntryMessage({
        draft: /** @type {any} */ ({ files: { [`${BLOB}1`]: { file: upload } } }),
        data,
      }),
    ).toMatchObject({
      ...expected,
      assets: [{ path: 'site/b.png', url: `${BLOB}1`, file: upload }],
    });

    cmsConfig.current = undefined;
  });
});
