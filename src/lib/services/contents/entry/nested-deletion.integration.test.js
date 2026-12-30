// @vitest-environment happy-dom
/**
 * Deleting an entry stored as a regular file in a collection with nested entries, which has other
 * entries stored in the folder it owns.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetByPath } from '$lib/services/assets';
import { getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import {
  _resetEntriesByCollectionCache,
  getEntriesByCollection,
} from '$lib/services/contents/collection/entries';
import {
  getAssociatedAssets,
  getEntriesRelativeAssets,
  getEntryRelativeAssets,
} from '$lib/services/contents/entry/assets';
import { prepareEntries } from '$lib/services/contents/file/process';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';

/**
 * @import { Asset, Entry } from '$lib/types/private';
 */

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

/**
 * Locales of the collection.
 */
const LOCALES = ['uk', 'en'];

/**
 * Folder holding the entries of a locale in each i18n structure giving each locale a folder.
 * @type {Record<string, (locale: string) => string>}
 */
const LAYOUTS = {
  /**
   * Get the folder of a locale inside the collection folder.
   * @param {string} locale Locale.
   * @returns {string} Folder path.
   */
  multiple_folders: (locale) => `pages/${locale}`,
  /**
   * Get the collection folder inside a folder of a locale at the root.
   * @param {string} locale Locale.
   * @returns {string} Folder path.
   */
  multiple_root_folders: (locale) => `${locale}/pages`,
};

/**
 * Load files the way a backend does.
 * @param {Record<string, string>} files File contents keyed by path.
 */
const load = async (files) => {
  const { entryFiles } = createFileList(
    Object.entries(files).map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: path,
      size: text.length,
    })),
  );

  const { entries } = await prepareEntries(
    entryFiles.map((file) => ({ ...file, text: files[file.path] })),
  );

  setEntries(entries);
  _resetEntriesByCollectionCache();
};

/**
 * Load a configuration with a nested collection storing media with the entries.
 * @param {string} structure I18n structure.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.collection] Collection options to add.
 * @param {Record<string, any>[]} [options.others] Collections to add.
 */
const init = async (structure, { collection = {}, others = [] } = {}) => {
  await initTestConfig(
    /** @type {any} */ ({
      i18n: { structure, locales: LOCALES, default_locale: 'uk' },
      collections: [
        {
          name: 'pages',
          folder: 'pages',
          create: true,
          i18n: true,
          nested: { depth: 3, subfolders: false },
          meta: { path: { widget: 'select', label: 'Category' } },
          path: '{{year}}/{{slug}}',
          media_folder: '',
          public_folder: '',
          fields: [
            { name: 'title', i18n: true },
            { name: 'cover', widget: 'image', required: false, i18n: true },
          ],
          ...collection,
        },
        ...others,
      ],
    }),
  );
  expect(cmsConfigErrors.current).toEqual([]);
};

/**
 * Load files stored with the entries.
 * @param {string[]} paths File paths.
 */
const loadAssets = (paths) => {
  const folder = getAssetFolder({ collectionName: 'pages' });

  setAssets(
    /** @type {any[]} */ (
      paths.map((path) => {
        const name = /** @type {string} */ (path.split('/').pop());

        return { path, name, sha: path, size: 1, kind: 'image', folder, file: new File([], name) };
      })
    ),
  );
};

/**
 * Get an entry by the path of one of its files.
 * @param {string} path File path.
 * @returns {Promise<Entry>} Entry.
 */
const getEntry = async (path) => {
  const { allEntries } = await import('$lib/services/contents');

  const entry = allEntries.current.find(({ locales }) =>
    Object.values(locales).some((locale) => locale.path === path),
  );

  expect(entry).toBeDefined();

  return /** @type {Entry} */ (entry);
};

/**
 * Get the sorted paths of the given assets.
 * @param {Asset[]} assets Assets.
 * @returns {string[]} Paths.
 */
const toPaths = (assets) => assets.map(({ path }) => path).sort();

describe.each(Object.entries(LAYOUTS))(
  'deleting a nested entry with the `%s` structure',
  (structure, getRoot) => {
    /**
     * Get the paths of the given files in every locale folder.
     * @param {string[]} subPaths Paths relative to the folder of a locale.
     * @returns {string[]} File paths, sorted.
     */
    const inEveryLocale = (...subPaths) =>
      LOCALES.flatMap((locale) => subPaths.map((path) => `${getRoot(locale)}/${path}`)).sort();

    const drillFiles = inEveryLocale('2020/drill.md');
    const drillAssets = inEveryLocale('2020/drill/x.png', '2020/drill/images/z.png');

    const bitAssets = inEveryLocale(
      '2020/drill/bit/photo.jpg',
      '2020/drill/bit/y.png',
      '2020/drill/bit/images/z.png',
    );

    /**
     * Get the entries of the test.
     * @returns {Promise<{ drill: Entry, bit: Entry }>} Entries.
     */
    const getEntries = async () => ({
      drill: await getEntry(`${getRoot('uk')}/2020/drill.md`),
      bit: await getEntry(`${getRoot('uk')}/2020/drill/bit.md`),
    });

    /**
     * Load the entries, with the Cover field of the parent entry pointing to the given file.
     * @param {string} [cover] Field value.
     */
    const loadEntries = async (cover = 'x.png') => {
      await load(
        Object.fromEntries(
          LOCALES.flatMap((locale) => [
            [`${getRoot(locale)}/2020/drill.md`, `---\ntitle: Drill\ncover: ${cover}\n---\n`],
            [`${getRoot(locale)}/2020/drill/bit.md`, '---\ntitle: Bit\ncover: y.png\n---\n'],
          ]),
        ),
      );
      loadAssets([...drillAssets, ...bitAssets]);
    };

    beforeEach(async () => {
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      await init(structure);
      await loadEntries();
    });

    test('takes its own files only', async () => {
      const { drill } = await getEntries();

      expect(toPaths(getEntryRelativeAssets({ entry: drill, collectionName: 'pages' }))).toEqual(
        drillAssets,
      );
    });

    test('takes the files of the sub-page only when that one is deleted', async () => {
      const { bit } = await getEntries();

      expect(toPaths(getEntryRelativeAssets({ entry: bit, collectionName: 'pages' }))).toEqual(
        bitAssets,
      );
    });

    test('takes the files of each entry when both are deleted', async () => {
      const { drill, bit } = await getEntries();

      expect(
        getEntriesRelativeAssets({ entries: [drill, bit], collectionName: 'pages' }).map(toPaths),
      ).toEqual([drillAssets, bitAssets]);
    });

    test('keeps a file of the sub-page that a field refers to', async () => {
      await loadEntries('bit/photo.jpg');

      const { drill } = await getEntries();

      LOCALES.forEach((locale) => {
        expect(
          getAssetByPath({
            value: 'bit/photo.jpg',
            entry: drill,
            collectionName: 'pages',
            locale,
          })?.path,
        ).toBe(`${getRoot(locale)}/2020/drill/bit/photo.jpg`);
      });

      // The reference is still found when the files aren’t collected to be removed
      expect(toPaths(getAssociatedAssets({ entry: drill, collectionName: 'pages' }))).toEqual(
        inEveryLocale('2020/drill/bit/photo.jpg'),
      );
      expect(toPaths(getEntryRelativeAssets({ entry: drill, collectionName: 'pages' }))).toEqual(
        drillAssets,
      );
    });

    test.each([
      {
        reason: 'the collection filters out',
        options: { collection: { filter: { field: 'title', value: 'Drill' } } },
      },
      {
        reason: 'a file collection claims',
        options: {
          others: [
            {
              name: 'extras',
              i18n: true,
              files: [
                {
                  name: 'bit',
                  file: `${getRoot('{{locale}}')}/2020/drill/bit.md`,
                  i18n: true,
                  fields: [{ name: 'title', i18n: true }],
                },
              ],
            },
          ],
        },
      },
    ])('keeps the files of a sub-page that $reason', async ({ options }) => {
      await init(structure, options);
      await loadEntries();

      // The sub-page isn’t listed in the collection
      expect(getEntriesByCollection('pages').map(({ subPath }) => subPath)).toEqual(['2020/drill']);

      const drill = await getEntry(`${getRoot('uk')}/2020/drill.md`);

      expect(toPaths(getEntryRelativeAssets({ entry: drill, collectionName: 'pages' }))).toEqual(
        drillAssets,
      );
    });

    test('allows the same removals when the deletion is published', async () => {
      const { drill } = await getEntries();

      const unpublished = /** @type {any} */ ({
        ...drill,
        workflow: {
          collectionName: 'pages',
          previousPaths: [],
          status: 'pending_deletion',
          pullRequest: { branch: 'cms/pages/2020/drill', headSHA: 'abc', files: [] },
        },
      });

      const removed = [
        ...drillFiles,
        ...toPaths(getEntryRelativeAssets({ entry: drill, collectionName: 'pages' })),
      ];

      const others = [...inEveryLocale('2020/drill/bit.md'), ...bitAssets];

      expect(removed.sort()).toEqual([...drillFiles, ...drillAssets].sort());
      expect(
        await findUnexpectedChanges(
          unpublished,
          [...removed, ...others].map((path) => ({ path, status: 'removed' })),
        ),
      ).toEqual(others);
    });
  },
);
