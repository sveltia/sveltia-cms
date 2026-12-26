import { beforeEach, describe, expect, test, vi } from 'vitest';

import { allAssetFolders } from '$lib/services/assets/folders';
import { getCollection } from '$lib/services/contents/collection';
import { adaptBackup } from '$lib/services/contents/draft/backup/adapt';

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn(),
}));

/**
 * Create a draft made with the current configuration.
 * @param {any} [override] Properties to override.
 * @returns {any} Draft.
 */
const createDraft = (override = {}) => ({
  fields: [
    { name: 'title', widget: 'string' },
    { name: 'draft', widget: 'boolean', default: true },
  ],
  defaultLocale: 'en',
  originalLocales: { en: true, de: true, es: false },
  currentLocales: { en: true, de: true, es: false },
  originalSlugs: {},
  currentSlugs: {},
  ...override,
});

/**
 * Create a backup made with an earlier configuration.
 * @param {any} [override] Properties to override.
 * @returns {any} Backup.
 */
const createBackup = (override = {}) => ({
  collectionName: 'posts',
  currentLocales: { en: true, fr: true, de: false },
  currentSlugs: {},
  currentValues: { en: { title: 'Hello' }, fr: { title: 'Bonjour' } },
  files: {},
  ...override,
});

/**
 * Create an asset folder.
 * @param {any} [override] Properties to override.
 * @returns {any} Folder.
 */
const createFolder = (override = {}) => ({
  collectionName: undefined,
  internalPath: 'static/media',
  publicPath: '/media',
  entryRelative: false,
  hasTemplateTags: false,
  ...override,
});

beforeEach(() => {
  allAssetFolders.current = [];
});

describe('adaptBackup()', () => {
  test('leaves out a removed locale, and fills in the fields added since', () => {
    const { currentLocales, currentValues } = adaptBackup({
      backup: createBackup(),
      draft: createDraft(),
    });

    // A locale turned off in the draft stays so
    expect(currentLocales).toEqual({ en: true, de: false, es: false });
    expect(currentValues).toEqual({ en: { title: 'Hello', draft: true } });
  });

  test('moves the content to the default locale if none of the locales is left', () => {
    const { currentLocales, currentValues } = adaptBackup({
      backup: createBackup({
        currentLocales: { _default: true },
        currentValues: { _default: { title: 'Hello', draft: false } },
      }),
      draft: createDraft({ currentLocales: { en: false, de: false, es: false } }),
    });

    expect(currentLocales.en).toBe(true);
    expect(currentValues).toEqual({ en: { title: 'Hello', draft: false } });
  });

  test('copes with a draft without any content', () => {
    expect(
      adaptBackup({ backup: createBackup({ currentValues: {} }), draft: createDraft() })
        .currentValues,
    ).toEqual({});
  });

  test('keeps the slugs the entry still has', () => {
    const backup = createBackup({ currentSlugs: { _: 'a', en: 'b', fr: 'c' } });

    expect(adaptBackup({ backup, draft: createDraft() }).currentSlugs).toEqual({ _: 'a', en: 'b' });
    expect(
      adaptBackup({
        backup,
        draft: createDraft({
          originalEntry: { locales: {} },
          originalSlugs: { en: 'x', de: 'y' },
          currentSlugs: { en: 'x', de: 'y' },
        }),
      }).currentSlugs,
    ).toEqual({ en: 'b', de: 'y' });
  });

  test('keeps the path only if the collection still has the path editor', () => {
    const backup = createBackup({ currentPath: 'guides' });

    expect(adaptBackup({ backup, draft: createDraft() })).not.toHaveProperty('currentPath');
    expect(adaptBackup({ backup, draft: createDraft({ originalPath: '' }) }).currentPath).toBe(
      'guides',
    );
    expect(
      adaptBackup({ backup: createBackup(), draft: createDraft({ originalPath: '' }) }),
    ).not.toHaveProperty('currentPath');
  });

  test('keeps whether the folder was picked along with the path', () => {
    const backup = createBackup({ currentPath: 'guides', pathPicked: true });

    expect(adaptBackup({ backup, draft: createDraft() })).not.toHaveProperty('pathPicked');
    expect(adaptBackup({ backup, draft: createDraft({ originalPath: '' }) }).pathPicked).toBe(true);
  });

  test('keeps the base entry only if it’s stored at the same path', () => {
    const baseEntry = { locales: { en: { path: 'posts/a.md' } } };

    /**
     * Adapt the backup of an entry now stored at the given path.
     * @param {string} path Path.
     * @returns {any} Adapted backup.
     */
    const adapt = (path) =>
      adaptBackup({
        backup: createBackup({ baseEntry }),
        draft: createDraft({ originalEntry: { locales: { en: { path } } } }),
      });

    expect(adapt('posts/a.md').baseEntry).toBe(baseEntry);
    expect(adapt('blog/a.md')).not.toHaveProperty('baseEntry');
    expect(
      adaptBackup({
        backup: createBackup({ baseEntry }),
        draft: createDraft({ originalEntry: { locales: {} } }),
      }),
    ).not.toHaveProperty('baseEntry');
  });

  test('uploads the files to the folders configured now', () => {
    const file = new File([], 'a.png');
    const globalFolder = createFolder();
    const postsFolder = createFolder({ collectionName: 'posts', internalPath: 'static/posts' });

    const fieldFolder = createFolder({
      collectionName: 'posts',
      typedKeyPath: 'cover',
      internalPath: 'static/covers',
      isIndexFile: false,
    });

    /**
     * Get the folder a file is uploaded to.
     * @param {any} folder Folder in the backup.
     * @returns {any} Folder.
     */
    const getFolder = (folder) =>
      adaptBackup({
        backup: createBackup({ files: { 'blob:a': { file, folder, replace: true } } }),
        draft: createDraft(),
      }).files['blob:a'].folder;

    const oldField = createFolder({ ...fieldFolder, internalPath: 'old' });
    const oldPosts = createFolder({ collectionName: 'posts', internalPath: 'old' });

    // Nothing else is configured
    expect(getFolder(oldPosts)).toEqual(oldPosts);
    expect(getFolder(undefined)).toBeUndefined();

    allAssetFolders.current = [createFolder({ internalPath: undefined }), globalFolder];
    expect(getFolder(oldPosts)).toBe(globalFolder);
    expect(getFolder(createFolder({ internalPath: 'old' }))).toBe(globalFolder);

    allAssetFolders.current = [globalFolder, postsFolder];
    expect(getFolder(oldField)).toBe(postsFolder);
    expect(getFolder(createFolder({ componentName: 'youtube' }))).toBe(globalFolder);

    allAssetFolders.current = [globalFolder, postsFolder, fieldFolder];
    expect(getFolder(oldField)).toBe(fieldFolder);
  });

  test('leaves out the entries created in a collection that is gone', () => {
    const author = { collectionName: 'authors' };

    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'authors' ? /** @type {any} */ ({}) : undefined,
    );

    expect(
      adaptBackup({
        backup: createBackup({ pendingEntries: [author, { collectionName: 'gone' }] }),
        draft: createDraft(),
      }).pendingEntries,
    ).toEqual([author]);
  });
});
