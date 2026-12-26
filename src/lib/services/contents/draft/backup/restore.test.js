// @ts-nocheck
// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/services/contents/draft/asset-metadata', () => ({
  // The edits that can still be saved
  getSavableAssetMetadata: vi.fn((_draft, assetMetadata) =>
    Object.fromEntries(
      Object.entries(assetMetadata).filter(([path]) => !path.startsWith('unsavable/')),
    ),
  ),
}));
vi.mock('@sveltia/utils/file', () => ({
  getBlobRegex: vi.fn((flags = '') => new RegExp('\\bblob:http://localhost/[\\w-]+\\b', flags)),
}));
vi.mock('$lib/services/assets/info', () => ({
  // The real helper wraps an SVG image; the URL is all that matters here
  createDisplayBlobURL: vi.fn(async (/** @type {Blob} */ blob) => URL.createObjectURL(blob)),
}));
vi.mock('$lib/services/contents/draft/create/proxy.svelte', () => ({
  createProxy: vi.fn(({ target }) => target),
}));
vi.mock('$lib/services/contents/draft/create/versioned-map.svelte', () => ({
  createValueMap: vi.fn((target) => target),
}));
vi.mock('$lib/services/contents/collection/entries/reorder/config', () => ({
  getOrderFieldKey: vi.fn(() => undefined),
}));

// Loaded transitively, and a `.svelte.js` module compiles differently for the client runtime this
// test uses, so leaving it in would mis-merge its coverage with that of the Node-environment tests
vi.mock('$lib/services/user/env.svelte', () => ({
  env: {},
  initUserEnvDetection: vi.fn(),
}));

const { restoreBackup } = await import('$lib/services/contents/draft/backup/restore');

describe('draft/backup/restore', () => {
  describe('restoreBackup', () => {
    /**
     * Creates a mock draft with an update function that calls its callback.
     * @param {object} [override] Override properties for the draft.
     * @returns {object} Mock draft.
     */
    const createMockDraft = (override = {}) => ({
      collectionName: 'posts',
      fileName: undefined,
      currentLocales: { en: true },
      currentSlugs: { en: 'my-post' },
      currentValues: { en: {} },
      originalValues: {},
      files: {},
      ...override,
    });

    /** @type {any} */
    let updatedDraft;
    /** @type {import('vitest').MockInstance} */
    let createObjectURL;

    beforeEach(() => {
      updatedDraft = createMockDraft();

      // Restoring a backup regenerates a blob URL for every file. happy-dom’s `createObjectURL()`
      // returns a random URL, so it’s stubbed with predictable ones that are unique per call
      let count = 0;

      createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        count += 1;

        return `blob:http://localhost/restored-${count}`;
      });
    });

    afterEach(() => {
      createObjectURL.mockRestore();
    });

    it('should restore backup to entry draft without errors', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'Restored Title' } },
        files: {},
      };

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('should restore the pending entries, or none for an older backup', async () => {
      const pendingEntry = {
        collectionName: 'tags',
        entry: { id: 'new', slug: 'svelte', subPath: 'svelte', locales: {} },
        changes: [],
        savingAssets: [],
        values: ['svelte'],
      };

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { 'tags.0': 'svelte' } },
        files: {},
      };

      updatedDraft = createMockDraft({ pendingEntries: [] });
      await restoreBackup({
        backup: { ...backup, pendingEntries: [pendingEntry] },
        draft: updatedDraft,
      });
      expect(updatedDraft.pendingEntries).toEqual([pendingEntry]);

      updatedDraft = createMockDraft({ pendingEntries: [] });
      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.pendingEntries).toEqual([]);
    });

    it('should remember that the values came from the URL', async () => {
      const backup = {
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'a' } },
        files: {},
      };

      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.prefilled).toBeUndefined();

      await restoreBackup({ backup: { ...backup, prefilled: true }, draft: updatedDraft });
      expect(updatedDraft.prefilled).toBe(true);

      // A backup can’t undo it
      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.prefilled).toBe(true);
    });

    it('should restore the metadata edits of the assets, or none for an older backup', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { image: '/barn.jpg' } },
        files: {},
      };

      const assetMetadata = { 'static/barn.jpg': { credit: 'Photo by Joe', alt: {} } };

      updatedDraft = createMockDraft({ assetMetadata: {} });
      await restoreBackup({
        backup: {
          ...backup,
          assetMetadata: { ...assetMetadata, 'unsavable/a.jpg': { credit: 'A', alt: {} } },
        },
        draft: updatedDraft,
      });
      // Only those that can still be saved
      expect(updatedDraft.assetMetadata).toEqual(assetMetadata);

      updatedDraft = createMockDraft({ assetMetadata: { 'static/a.jpg': {} } });
      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.assetMetadata).toEqual({});
    });

    describe('base entry', () => {
      const baseEntry = {
        id: 'posts/my-post',
        slug: 'my-post',
        locales: { en: { slug: 'my-post', path: 'posts/my-post.md', content: { title: 'A' } } },
      };

      /**
       * Create a backup made from {@link baseEntry}.
       * @param {object} [override] Override properties for the backup.
       * @returns {object} Backup.
       */
      const createBackup = (override = {}) => ({
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true, ja: false },
        currentSlugs: {},
        currentValues: { en: { title: 'Mine' } },
        files: {},
        baseEntry: structuredClone(baseEntry),
        ...override,
      });

      it('puts the draft back on the version the backup was made from, if it has changed', async () => {
        // Someone else has since changed the title and added a Japanese file. Saving the restored
        // edits over the draft made from that version would silently undo the change, so the draft
        // is put back on the backup’s version, which makes the editor report the change and the
        // save ask before overwriting it
        const newerEntry = {
          ...baseEntry,
          locales: {
            en: { ...baseEntry.locales.en, content: { title: 'Theirs' } },
            ja: { slug: 'my-post', path: 'posts/my-post.ja.md', content: { title: 'Ja' } },
          },
        };

        const backup = createBackup();

        updatedDraft = createMockDraft({
          originalEntry: newerEntry,
          originalLocales: { en: true, ja: true },
          currentLocales: { en: true, ja: true },
        });

        await restoreBackup({ backup, draft: updatedDraft });

        expect(updatedDraft.originalEntry).toBe(backup.baseEntry);
        // The Japanese file wasn’t there when the backup was made, so a save leaves it alone
        // rather than deleting it
        expect(updatedDraft.originalLocales).toEqual({ en: true, ja: false });
        expect(updatedDraft.currentLocales).toEqual({ en: true, ja: false });
      });

      it('leaves the draft on the entry if it hasn’t changed since', async () => {
        const originalEntry = structuredClone(baseEntry);
        const originalLocales = { en: true, ja: false };

        updatedDraft = createMockDraft({ originalEntry, originalLocales });

        await restoreBackup({ backup: createBackup(), draft: updatedDraft });

        expect(updatedDraft.originalEntry).toBe(originalEntry);
        expect(updatedDraft.originalLocales).toBe(originalLocales);
      });

      it('leaves the draft alone for a backup without a base entry', async () => {
        // A backup of a new entry, or one taken before the base entry was stored
        const originalEntry = { ...baseEntry, locales: {} };

        updatedDraft = createMockDraft({ originalEntry, originalLocales: { en: true } });

        await restoreBackup({
          backup: createBackup({ baseEntry: undefined }),
          draft: updatedDraft,
        });

        expect(updatedDraft.originalEntry).toBe(originalEntry);

        // A new entry has nothing to compare
        updatedDraft = createMockDraft({ originalEntry: undefined });

        await restoreBackup({ backup: createBackup(), draft: updatedDraft });

        expect(updatedDraft.originalEntry).toBeUndefined();
      });
    });

    it('should restore the folder chosen with the path editor', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'pages',
        slug: 'about',
        currentLocales: { en: true },
        currentSlugs: {},
        currentPath: 'company/archive',
        currentValues: { en: { title: 'About' } },
        files: {},
      };

      updatedDraft = createMockDraft({ originalPath: 'company', currentPath: 'company' });
      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.currentPath).toBe('company/archive');

      // An older backup has no folder, so the entry stays where it is
      updatedDraft = createMockDraft({ originalPath: 'company', currentPath: 'company' });
      await restoreBackup({ backup: { ...backup, currentPath: undefined }, draft: updatedDraft });
      expect(updatedDraft.currentPath).toBe('company');

      updatedDraft = createMockDraft({ originalPath: 'company', currentPath: 'company' });
      await restoreBackup({ backup: { ...backup, pathPicked: true }, draft: updatedDraft });
      expect(updatedDraft.pathPicked).toBe(true);

      // A backup without the flag counts as not picked
      await restoreBackup({ backup, draft: updatedDraft });
      expect(updatedDraft.pathPicked).toBeUndefined();
    });

    it('should update currentLocales and currentSlugs from backup', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true, fr: false },
        currentSlugs: { en: 'restored-post' },
        currentValues: { en: { title: 'Restored' } },
        files: {},
      };

      updatedDraft = createMockDraft();

      await restoreBackup({ backup, draft: updatedDraft });

      expect(updatedDraft.currentLocales).toEqual({ en: true, fr: false });
      expect(updatedDraft.currentSlugs).toEqual({ en: 'restored-post' });
    });

    it('should handle backup with blob URLs in values', async () => {
      const testFile = new File(['file content'], 'image.png', { type: 'image/png' });

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { content: 'blob:http://localhost/abc123' } },
        files: { 'blob:http://localhost/abc123': { file: testFile, folder: undefined } },
      };

      await restoreBackup({ backup, draft: updatedDraft });

      // The old blob URL is dead once the page has been reloaded, so the file gets a new one, and
      // the value and the draft’s file map are updated to match
      expect(createObjectURL).toHaveBeenCalledWith(testFile);
      expect(updatedDraft.currentValues.en.content).toBe('blob:http://localhost/restored-1');
      expect(updatedDraft.files).toEqual({
        'blob:http://localhost/restored-1': { file: testFile, folder: undefined },
      });
    });

    it('should create the blob URLs for display, keeping the files for the upload', async () => {
      const { createDisplayBlobURL } = await import('$lib/services/assets/info');
      const svgFile = new File(['<svg><script/></svg>'], 'image.svg', { type: 'image/svg+xml' });

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { image: 'blob:http://localhost/abc123' } },
        files: { 'blob:http://localhost/abc123': { file: svgFile, folder: undefined } },
      };

      await restoreBackup({ backup, draft: updatedDraft });

      // The file can be an SVG image copied from the repository, which must not run script on the
      // CMS origin if its URL is opened in a new tab
      expect(createDisplayBlobURL).toHaveBeenCalledExactlyOnceWith(svgFile);
      expect(updatedDraft.currentValues.en.image).toBe('blob:http://localhost/restored-1');
      expect(updatedDraft.files['blob:http://localhost/restored-1'].file).toBe(svgFile);
    });

    it('should handle blob URL where value is already in fileURLs cache', async () => {
      const sharedFile = new File(['shared'], 'shared.txt');

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: {
          en: {
            image1: 'blob:http://localhost/abc123',
            image2: 'blob:http://localhost/def456',
          },
        },
        files: {
          'blob:http://localhost/abc123': { file: sharedFile, folder: undefined },
          'blob:http://localhost/def456': { file: sharedFile, folder: undefined },
        },
      };

      await restoreBackup({ backup, draft: updatedDraft });

      // One file, one new URL, however many values refer to it
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(updatedDraft.currentValues.en).toEqual({
        image1: 'blob:http://localhost/restored-1',
        image2: 'blob:http://localhost/restored-1',
      });
      expect(Object.keys(updatedDraft.files)).toEqual(['blob:http://localhost/restored-1']);
    });

    it('should skip blob URLs whose cache entry has no file property (legacy format)', async () => {
      const testFile = new File(['test content'], 'test.txt', { type: 'text/plain' });

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { content: 'Image: blob:http://localhost/legacy123' } },
        // Legacy format: files is a direct File object instead of { file, folder }
        files: { 'blob:http://localhost/legacy123': testFile },
      };

      /** @type {any} */
      updatedDraft = createMockDraft();

      await restoreBackup({ backup, draft: updatedDraft });

      // Legacy format is no longer migrated — the blob URL is skipped entirely
      expect(Object.keys(updatedDraft.files)).toHaveLength(0);
    });

    it('should skip blob URLs that have no matching file in cache', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { content: 'Image: blob:http://localhost/missing123' } },
        files: {}, // No file for the blob URL
      };

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('should handle multiple blob URLs in same content string', async () => {
      const file1 = new File(['test1'], 'test1.txt');
      const file2 = new File(['test2'], 'test2.txt');

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: {
          en: {
            content: 'Image1: blob:http://localhost/abc123 Image2: blob:http://localhost/def456',
          },
        },
        files: {
          'blob:http://localhost/abc123': { file: file1, folder: undefined },
          'blob:http://localhost/def456': { file: file2, folder: undefined },
        },
      };

      await restoreBackup({ backup, draft: updatedDraft });

      expect(updatedDraft.currentValues.en.content).toBe(
        'Image1: blob:http://localhost/restored-1 Image2: blob:http://localhost/restored-2',
      );
      expect(updatedDraft.files).toEqual({
        'blob:http://localhost/restored-1': { file: file1, folder: undefined },
        'blob:http://localhost/restored-2': { file: file2, folder: undefined },
      });
    });

    it('should replace existing locale values when locale already has content', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'New Title', body: 'New Body' } },
        files: {},
      };

      const existingLocaleContent = { title: 'Old Title', body: 'Old Body', extra: 'drop' };

      updatedDraft = createMockDraft({
        currentValues: { en: existingLocaleContent },
        originalValues: { en: { title: 'Original' } },
      });

      await restoreBackup({ backup, draft: updatedDraft });

      // The content is updated in place, as the draft holds a proxy around it
      expect(updatedDraft.currentValues.en).toBe(existingLocaleContent);
      expect(updatedDraft.currentValues.en).toEqual({ title: 'New Title', body: 'New Body' });
    });

    // https://github.com/sveltia/sveltia-cms/issues/985
    it('should drop the stale keys of shifted list items', async () => {
      // The entry as loaded from the file: three items, the first with the longest nested list
      const loadedContent = {
        'releases.0.version': '3',
        'releases.0.features.0': 'A1',
        'releases.0.features.1': 'A2',
        'releases.0.features.2': 'A3',
        'releases.1.version': '2',
        'releases.1.features.0': 'B1',
        'releases.2.version': '1',
        'releases.2.features.0': 'C1',
      };

      // The backup taken after the first item was removed, so every key has shifted up
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'release-notes',
        slug: 'release-notes',
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: {
          en: {
            'releases.0.version': '2',
            'releases.0.features.0': 'B1',
            'releases.1.version': '1',
            'releases.1.features.0': 'C1',
          },
        },
        files: {},
      };

      updatedDraft = createMockDraft({
        collectionName: 'release-notes',
        fileName: 'release-notes',
        currentValues: { en: loadedContent },
        originalValues: { en: structuredClone(loadedContent) },
      });

      await restoreBackup({ backup, draft: updatedDraft });

      // Neither `releases.0.features.1`/`.2` nor the third item survive the restoration
      expect(updatedDraft.currentValues.en).toEqual(backup.currentValues.en);
    });

    it('should create proxy for locale that does not yet have content', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true, fr: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { fr: { title: 'Titre en Français' } },
        files: {},
      };

      // Draft only has 'en' locale currently
      updatedDraft = createMockDraft({
        currentValues: { en: {} }, // no 'fr' locale
        originalValues: {},
      });

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('should initialize originalValues for locales that previously had none', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true, fr: true },
        currentSlugs: { en: 'my-post' },
        currentValues: { en: { title: 'English' }, fr: { title: 'French' } },
        files: {},
      };

      updatedDraft = createMockDraft({
        currentValues: { en: {}, fr: {} },
        originalValues: { en: {} }, // fr has no originalValues
      });

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('should handle file collection with fileName', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'pages',
        slug: '',
        currentLocales: { en: true },
        currentSlugs: {},
        currentValues: { en: { title: 'About Page' } },
        files: {},
      };

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('should skip non-string values in currentValues during restore', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: {
          en: {
            title: 'Text Value', // string — processed
            count: 42, // number — skipped (not a string)
            active: true, // boolean — skipped
            tags: ['a', 'b'], // array — skipped
          },
        },
        files: {},
      };

      await expect(restoreBackup({ backup, draft: updatedDraft })).resolves.toBeUndefined();
    });

    it('replaces a null optional object field with an empty object when child values exist', async () => {
      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        currentValues: {
          en: {
            title: 'Restored Title',
            author: null,
            'author.name': 'Alice',
            'author.role': 'Editor',
          },
        },
        files: {},
      };

      updatedDraft = createMockDraft();

      await restoreBackup({ backup, draft: updatedDraft });

      expect(updatedDraft.currentValues.en.author).toEqual({});
      expect(updatedDraft.currentValues.en['author.name']).toBe('Alice');
    });

    it('reconciles a stale order field with the live entry value when originalEntry exists', async () => {
      const { getOrderFieldKey } =
        await import('$lib/services/contents/collection/entries/reorder/config');

      vi.mocked(getOrderFieldKey).mockReturnValueOnce('order');

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: 'my-post',
        currentLocales: { en: true },
        currentSlugs: { en: 'my-post' },
        // Backup has stale order value 3
        currentValues: { en: { title: 'Old Title', order: 3 } },
        files: {},
      };

      updatedDraft = createMockDraft({
        collection: { reorder: true },
        originalEntry: { locales: { en: { content: { title: 'Old Title', order: 7 } } } },
      });

      await restoreBackup({ backup, draft: updatedDraft });

      // The restored order should use the live value (7), not the stale backup value (3)
      expect(updatedDraft.currentValues.en.order).toBe(7);
    });

    it('removes the order field when originalEntry does not exist (new entry)', async () => {
      const { getOrderFieldKey } =
        await import('$lib/services/contents/collection/entries/reorder/config');

      vi.mocked(getOrderFieldKey).mockReturnValueOnce('order');

      const backup = {
        timestamp: new Date(),
        cmsConfigVersion: 'v1.0.0',
        collectionName: 'posts',
        slug: '',
        currentLocales: { en: true },
        currentSlugs: { en: '' },
        // Backup has an order value from a previous save attempt
        currentValues: { en: { title: 'New Post', order: 2 } },
        files: {},
      };

      updatedDraft = createMockDraft({
        collection: { reorder: true },
        originalEntry: undefined, // new entry — no live order
        currentValues: { en: {} },
        originalValues: { en: {} },
      });

      await restoreBackup({ backup, draft: updatedDraft });

      const capturedValueMap = backup.currentValues.en;

      // The order field should be removed so assignManualSortOrder can recompute it at save time
      expect('order' in capturedValueMap).toBe(false);
    });
  });
});
