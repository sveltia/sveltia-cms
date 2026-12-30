// @vitest-environment happy-dom
/**
 * Renaming an entry stored as a regular file in a collection with nested entries.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetByPath } from '$lib/services/assets';
import { getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { getSlugDirPath } from '$lib/services/contents/draft/slugs';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { validateDraft } from '$lib/services/contents/draft/validate';
import { getTakenSlugs } from '$lib/services/contents/draft/validate/slugs';
import { canUpdateSlug, updateSlugs } from '$lib/services/contents/editor/slug';
import { getSlugEditError, getSlugEditRows } from '$lib/services/contents/editor/slug-form';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { registerComponents } from '$lib/test/component-references';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';

/**
 * @import { Entry, EntryDraft } from '$lib/types/private';
 */

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(async ({ savingEntries }) => ({
    savedEntries: savingEntries,
    commit: { sha: 'x', files: {} },
  })),
}));

/**
 * File path of an entry in each i18n structure.
 * @type {Record<string, (subPath: string, locale: string) => string>}
 */
const LAYOUTS = {
  /**
   * Get the path with the files of each locale next to one another.
   * @param {string} subPath Sub path.
   * @param {string} locale Locale.
   * @returns {string} File path.
   */
  multiple_files: (subPath, locale) => `pages/${subPath}.${locale}.md`,
  /**
   * Get the path with the files of each locale in a folder for each locale.
   * @param {string} subPath Sub path.
   * @param {string} locale Locale.
   * @returns {string} File path.
   */
  multiple_folders: (subPath, locale) => `pages/${locale}/${subPath}.md`,
  /**
   * Get the path with the files of each locale in a folder for each locale at the root.
   * @param {string} subPath Sub path.
   * @param {string} locale Locale.
   * @returns {string} File path.
   */
  multiple_root_folders: (subPath, locale) => `${locale}/pages/${subPath}.md`,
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
 * Load a configuration with a nested collection.
 * @param {object} [options] Options.
 * @param {string} [options.structure] I18n structure. Default: `multiple_files`.
 * @param {string[]} [options.locales] Locales. Default: `uk` and `en`.
 * @param {Record<string, any>} [options.collection] Collection options to add.
 */
const init = async ({
  structure = 'multiple_files',
  locales = ['uk', 'en'],
  collection = {},
} = {}) => {
  await initTestConfig(
    /** @type {any} */ ({
      i18n: { structure, locales, default_locale: 'uk' },
      collections: [
        {
          name: 'pages',
          folder: 'pages',
          create: true,
          i18n: true,
          nested: { depth: 3, subfolders: false },
          meta: { path: { widget: 'select', label: 'Category' } },
          fields: [
            { name: 'title', i18n: true },
            {
              name: 'related',
              widget: 'relation',
              collection: 'pages',
              value_field: '{{slug}}',
              required: false,
            },
          ],
          ...collection,
        },
      ],
    }),
  );
  expect(cmsConfigErrors.current).toEqual([]);
};

/**
 * Open an entry.
 * @param {string} path Path of one of its files.
 * @returns {Promise<EntryDraft>} Draft.
 */
const open = async (path) => {
  const { allEntries } = await import('$lib/services/contents');

  const originalEntry = allEntries.current.find(({ locales }) =>
    Object.values(locales).some((locale) => locale.path === path),
  );

  expect(originalEntry).toBeDefined();

  const draft = /** @type {EntryDraft} */ (
    createDraft({
      entryDraft: new EntryDraftState(),
      collection: /** @type {any} */ (getCollection('pages')),
      originalEntry,
    })
  );

  draft.interacted = true;

  return draft;
};

/**
 * Save an entry and get the changes made to the files.
 * @param {EntryDraft} draft Draft.
 * @returns {Promise<string[]>} Changes.
 */
const save = async (draft) => {
  await saveEntry({ draft });

  const [args] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

  return args.changes
    .map((/** @type {any} */ { action, path, previousPath }) =>
      [action, previousPath, path].filter(Boolean).join(' '),
    )
    .sort();
};

/**
 * Get an entry written by the last save.
 * @param {string} [name] File name of the entry. Default: the entry saved from the draft.
 * @returns {Entry} Entry.
 */
const getSavedEntry = (name) => {
  const [{ savingEntries }] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

  return savingEntries.find(
    (/** @type {Entry} */ { slug }) => !name || slug.split('/').pop() === name,
  );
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
 * Find the file the Cover field of an entry leads to.
 * @param {Entry} entry Entry.
 * @param {string} [locale] Locale.
 * @returns {string | undefined} File path.
 */
const findCover = (entry, locale = 'uk') =>
  getAssetByPath({
    value: /** @type {string} */ (entry.locales[locale].content?.cover),
    entry,
    collectionName: 'pages',
    locale,
  })?.path;

/**
 * Get the error the Slug panel shows for a name typed in.
 * @param {EntryDraft} draft Draft.
 * @param {string} text Name.
 * @param {string} [locale] Locale of the slug.
 * @returns {string | undefined} Error message.
 */
const getError = (draft, text, locale = '_') =>
  getSlugEditError({
    draft,
    ownFolderPaths: undefined,
    takenFolderNames: {},
    takenSlugs: getTakenSlugs(draft),
    locale,
    text,
  });

/**
 * Get the names the Slug panel offers to edit.
 * @param {EntryDraft} draft Draft.
 * @returns {string[][]} Locales and names.
 */
const getRows = (draft) =>
  getSlugEditRows({ draft, ownFolderPaths: undefined }).map(({ locale, value }) => [locale, value]);

describe('renaming a nested entry stored as a regular file', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    vi.mocked(saveChanges).mockClear();
  });

  describe.each(Object.entries(LAYOUTS))('with the `%s` structure', (structure, getPath) => {
    beforeEach(async () => {
      await init({ structure });
      await load({
        [getPath('tools/drill', 'uk')]: '---\ntitle: Дриль\n---\n',
        [getPath('tools/drill', 'en')]: '---\ntitle: Drill\n---\n',
        [getPath('tools/saw', 'uk')]: '---\ntitle: Пила\nrelated: tools/drill\n---\n',
        [getPath('tools/saw', 'en')]: '---\ntitle: Saw\n---\n',
        [getPath('garden/rake', 'uk')]: '---\ntitle: Граблі\n---\n',
        [getPath('garden/rake', 'en')]: '---\ntitle: Rake\n---\n',
      });
    });

    test('renames the files of every locale in place, along with the references', async () => {
      const draft = await open(getPath('tools/drill', 'en'));

      expect(canUpdateSlug(draft)).toBe(true);
      expect(getRows(draft)).toEqual([['_', 'drill']]);

      updateSlugs({ draft, slugs: { _: 'Power Drill' } });

      expect(draft.currentSlugs).toEqual({ _: 'tools/power-drill' });
      expect(getRows(draft)).toEqual([['_', 'power-drill']]);
      expect(await save(draft)).toEqual(
        [
          `move ${getPath('tools/drill', 'uk')} ${getPath('tools/power-drill', 'uk')}`,
          `move ${getPath('tools/drill', 'en')} ${getPath('tools/power-drill', 'en')}`,
          `update ${getPath('tools/saw', 'uk')}`,
          `update ${getPath('tools/saw', 'en')}`,
        ].sort(),
      );

      const [{ changes }] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

      expect(
        changes.find((/** @type {any} */ { path }) => path === getPath('tools/saw', 'uk')).data,
      ).toContain('related: tools/power-drill');
    });

    test('renames and moves the entry in the same save', async () => {
      const draft = await open(getPath('tools/drill', 'en'));

      updateSlugs({ draft, slugs: { _: 'hoe' } });
      draft.currentPath = 'garden';

      expect(await save(draft)).toEqual(
        expect.arrayContaining([
          `move ${getPath('tools/drill', 'uk')} ${getPath('garden/hoe', 'uk')}`,
          `move ${getPath('tools/drill', 'en')} ${getPath('garden/hoe', 'en')}`,
        ]),
      );
    });

    test('keeps the name of an entry that is only moved', async () => {
      const draft = await open(getPath('tools/drill', 'en'));

      draft.currentPath = 'garden';

      expect(await save(draft)).toEqual(
        expect.arrayContaining([
          `move ${getPath('tools/drill', 'uk')} ${getPath('garden/drill', 'uk')}`,
          `move ${getPath('tools/drill', 'en')} ${getPath('garden/drill', 'en')}`,
        ]),
      );
    });
  });

  describe('checking the name', () => {
    beforeEach(async () => {
      await init({ collection: { slug: { pattern: ['^[a-z -]+$', 'Letters only'] } } });
      await load({
        'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n',
        'pages/tools/drill.en.md': '---\ntitle: Drill\n---\n',
        'pages/tools/saw.uk.md': '---\ntitle: Пила\n---\n',
        'pages/tools/saw.en.md': '---\ntitle: Saw\n---\n',
        'pages/garden/rake.uk.md': '---\ntitle: Граблі\n---\n',
        'pages/garden/rake.en.md': '---\ntitle: Rake\n---\n',
        'pages/hammer.uk.md': '---\ntitle: Молоток\n---\n',
      });
    });

    test('refuses a name taken in the same folder only', async () => {
      const draft = await open('pages/tools/drill.en.md');

      expect(getError(draft, 'saw')).toBeTruthy();
      expect(getError(draft, 'rake')).toBeUndefined();
      expect(getError(draft, 'hammer')).toBeUndefined();
      expect(getError(draft, 'drill')).toBeUndefined();

      // The names in the folder the entry is moved to count instead
      draft.currentPath = 'garden';
      expect(getError(draft, 'saw')).toBeUndefined();
      expect(getError(draft, 'rake')).toBeTruthy();

      draft.currentPath = '';
      expect(getError(draft, 'hammer')).toBeTruthy();
    });

    test('compares the names in the collection folder', async () => {
      const draft = await open('pages/hammer.uk.md');

      expect(getError(draft, 'saw')).toBeUndefined();

      updateSlugs({ draft, slugs: { _: 'mallet' } });
      expect(draft.currentSlugs).toEqual({ _: 'mallet' });
      expect(await save(draft)).toEqual(['move pages/hammer.uk.md pages/mallet.uk.md']);
    });

    test('refuses a slash, and a name not matching the `pattern` option', async () => {
      const draft = await open('pages/tools/drill.en.md');

      expect(getError(draft, 'garden/drill')).toBeTruthy();
      expect(getError(draft, '')).toBeTruthy();
      expect(getError(draft, 'drill2')).toBe('Letters only');
    });

    test('validates the name rather than the path on save', async () => {
      const draft = await open('pages/tools/drill.en.md');

      updateSlugs({ draft, slugs: { _: 'power drill' } });
      expect((await validateDraft({ draft })).valid).toBe(true);

      updateSlugs({ draft, slugs: { _: 'drill2' } });
      expect((await validateDraft({ draft })).valid).toBe(false);
    });

    test('refuses to move the renamed entry over another one', async () => {
      const draft = await open('pages/tools/drill.en.md');

      updateSlugs({ draft, slugs: { _: 'rake' } });
      expect((await validateDraft({ draft })).valid).toBe(true);

      draft.currentPath = 'garden';
      expect((await validateDraft({ draft })).validities.uk._path.duplicateError).toBe(true);
    });
  });

  describe('with localized slugs', () => {
    beforeEach(async () => {
      await init({ collection: { slug: { template: '{{title}}', i18n: true } } });
      await load({
        // The folder is named after this entry in each locale
        'pages/tools.uk.md': '---\ntitle: Tools\ntranslationKey: tools\n---\n',
        'pages/equipment.en.md': '---\ntitle: Equipment\ntranslationKey: tools\n---\n',
        'pages/tools/dryl.uk.md': '---\ntitle: Дриль\ntranslationKey: tools/dryl\n---\n',
        'pages/equipment/drill.en.md': '---\ntitle: Drill\ntranslationKey: tools/dryl\n---\n',
        'pages/tools/pyla.uk.md': '---\ntitle: Пила\ntranslationKey: tools/pyla\n---\n',
        'pages/equipment/saw.en.md': '---\ntitle: Saw\ntranslationKey: tools/pyla\n---\n',
        // Stored in a folder that wasn’t localized at the time
        'pages/tools/lom.uk.md': '---\ntitle: Лом\ntranslationKey: tools/lom\n---\n',
        'pages/tools/crowbar.en.md': '---\ntitle: Crowbar\ntranslationKey: tools/lom\n---\n',
        'pages/tools/klyuch.uk.md': '---\ntitle: Ключ\ntranslationKey: tools/klyuch\n---\n',
      });
    });

    test('renames the file of a single locale', async () => {
      const draft = await open('pages/tools/dryl.uk.md');

      expect(getRows(draft)).toEqual([
        ['uk', 'dryl'],
        ['en', 'drill'],
      ]);
      expect(getError(draft, 'pyla', 'uk')).toBeTruthy();
      // The name is taken in the other locale only
      expect(getError(draft, 'pyla', 'en')).toBeUndefined();

      updateSlugs({ draft, slugs: { en: 'Power Drill' } });

      expect(await save(draft)).toEqual([
        'move pages/equipment/drill.en.md pages/equipment/power-drill.en.md',
        'update pages/tools/dryl.uk.md',
      ]);
    });

    test('links the files by the new name of the default locale', async () => {
      const draft = await open('pages/tools/dryl.uk.md');

      updateSlugs({ draft, slugs: { uk: 'perforator' } });

      expect(await save(draft)).toEqual([
        'move pages/tools/dryl.uk.md pages/tools/perforator.uk.md',
        'update pages/equipment/drill.en.md',
      ]);

      const [{ changes }] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

      changes.forEach((/** @type {any} */ { data }) => {
        expect(data).toContain('translationKey: tools/perforator');
      });
    });

    test('keeps a renamed file in its folder even if it isn’t the localized one', async () => {
      const draft = await open('pages/tools/lom.uk.md');

      updateSlugs({ draft, slugs: { en: 'lever' } });

      expect(await save(draft)).toEqual([
        'move pages/tools/crowbar.en.md pages/tools/lever.en.md',
        'update pages/tools/lom.uk.md',
      ]);
    });

    test('files a locale just enabled in the localized folder', async () => {
      const draft = await open('pages/tools/klyuch.uk.md');

      expect(getSlugDirPath(draft, 'en')).toBe('equipment');
    });
  });

  describe('without the path editor', () => {
    test('refuses a name taken in the folder of another locale', async () => {
      await init({
        collection: { meta: undefined, slug: { template: '{{title}}', i18n: true } },
        locales: ['uk', 'en', 'fr'],
      });
      await load({
        // Without the default locale, the slug is shared by the other ones
        'pages/tools/drill.en.md': '---\ntitle: Drill\ntranslationKey: x\n---\n',
        'pages/outils/perceuse.fr.md': '---\ntitle: Perceuse\ntranslationKey: x\n---\n',
        'pages/outils/scie.fr.md': '---\ntitle: Scie\ntranslationKey: y\n---\n',
      });

      const draft = await open('pages/tools/drill.en.md');

      expect(Object.keys(draft.originalSlugs)).toEqual(['_']);
      updateSlugs({ draft, slugs: { _: 'scie' } });
      expect((await validateDraft({ draft })).validities.fr._slug.duplicateError).toBe(true);

      updateSlugs({ draft, slugs: { _: 'marteau' } });
      expect((await validateDraft({ draft })).valid).toBe(true);
      expect(await save(draft)).toEqual([
        'move pages/outils/perceuse.fr.md pages/outils/marteau.fr.md',
        'move pages/tools/drill.en.md pages/tools/marteau.en.md',
      ]);
    });

    test('refuses a name another locale’s file has in the same folder', async () => {
      await init({ collection: { meta: undefined } });
      await load({
        // The slugs aren’t localized, but the property linking localized files is there
        'pages/tools/drill.uk.md': '---\ntitle: Дриль\ntranslationKey: tools/drill\n---\n',
        'pages/tools/drill.en.md': '---\ntitle: Drill\ntranslationKey: tools/drill\n---\n',
        'pages/tools/saw.en.md': '---\ntitle: Saw\n---\n',
      });

      const draft = await open('pages/tools/drill.uk.md');

      updateSlugs({ draft, slugs: { uk: 'saw' } });
      expect((await validateDraft({ draft })).validities.en._slug.duplicateError).toBe(true);
    });

    test('keeps the folder', async () => {
      await init({ collection: { meta: undefined } });
      await load({
        'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n',
        'pages/tools/drill.en.md': '---\ntitle: Drill\n---\n',
      });

      const draft = await open('pages/tools/drill.en.md');

      updateSlugs({ draft, slugs: { _: 'saw' } });

      expect(await save(draft)).toEqual([
        'move pages/tools/drill.en.md pages/tools/saw.en.md',
        'move pages/tools/drill.uk.md pages/tools/saw.uk.md',
      ]);
    });

    test('doesn’t fill the `path` option again', async () => {
      await init({ collection: { meta: undefined, path: '{{year}}/{{slug}}' } });
      await load({ 'pages/tools/2020/drill.uk.md': '---\ntitle: Дриль\n---\n' });

      const draft = await open('pages/tools/2020/drill.uk.md');

      expect(canUpdateSlug(draft)).toBe(true);
      updateSlugs({ draft, slugs: { _: 'saw' } });

      expect(await save(draft)).toEqual([
        'move pages/tools/2020/drill.uk.md pages/tools/2020/saw.uk.md',
      ]);
    });

    test('keeps the folder a `path` option with more segments made', async () => {
      await init({ collection: { meta: undefined, path: '{{year}}/{{slug}}' } });
      await load({
        'pages/2020/drill.uk.md': '---\ntitle: Дриль\n---\n',
        'pages/2020/saw.uk.md': '---\ntitle: Пила\n---\n',
        'pages/2021/rake.uk.md': '---\ntitle: Граблі\n---\n',
      });

      const draft = await open('pages/2020/drill.uk.md');

      // The slug is only the file name here
      expect(draft.originalSlugs).toEqual({ _: 'drill' });
      expect(getTakenSlugs(draft)).toEqual({ _: ['saw'] });
      updateSlugs({ draft, slugs: { _: 'hoe' } });

      expect(await save(draft)).toEqual(['move pages/2020/drill.uk.md pages/2020/hoe.uk.md']);
    });
  });

  test('isn’t offered for a file whose name is fixed', async () => {
    // Made from more than the slug, so the renamed file wouldn’t be part of the collection
    await init({ collection: { path: '{{slug}}/index' } });
    await load({ 'pages/tools/drill/index.uk.md': '---\ntitle: Дриль\n---\n' });
    expect(canUpdateSlug(await open('pages/tools/drill/index.uk.md'))).toBe(false);

    // A folder’s own index file
    await init({ collection: { meta: { path: { index_file: 'index' } } } });
    await load({
      'pages/tools/index.uk.md': '---\ntitle: Інструменти\n---\n',
      'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n',
    });
    expect(canUpdateSlug(await open('pages/tools/index.uk.md'))).toBe(false);
    expect(canUpdateSlug(await open('pages/tools/drill.uk.md'))).toBe(true);
  });

  test('isn’t offered where a file can be either an index file or a regular one', async () => {
    await init({ collection: { nested: { depth: 3 }, meta: undefined } });
    await load({ 'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n' });
    expect(canUpdateSlug(await open('pages/tools/drill.uk.md'))).toBe(false);
  });

  test('follows the `editable` option', async () => {
    await init({ collection: { slug: { template: '{{title}}', editable: ['create'] } } });
    await load({ 'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n' });
    expect(canUpdateSlug(await open('pages/tools/drill.uk.md'))).toBe(false);
  });

  test('updates the references where the slug is only the file name', async () => {
    await init({ collection: { meta: undefined, path: '{{year}}/{{slug}}' } });
    await load({
      'pages/2020/drill.uk.md': '---\ntitle: Дриль\n---\n',
      'pages/2020/saw.uk.md': '---\ntitle: Пила\nrelated: drill\n---\n',
    });

    const draft = await open('pages/2020/drill.uk.md');

    updateSlugs({ draft, slugs: { _: 'hoe' } });
    await save(draft);

    // The same as the slug the entry gets when it’s read back
    expect(getSavedEntry()).toMatchObject({
      slug: 'hoe',
      subPath: '2020/hoe',
      locales: { uk: { slug: 'hoe' } },
    });
    expect(getSavedEntry('saw').locales.uk.content?.related).toBe('hoe');
  });

  describe('with links in a body', () => {
    const body = { name: 'body', widget: 'richtext', required: false, i18n: true };

    // The previous URL is also kept as a redirect
    test.each([
      { kind: 'nested', dir: 'tools/', options: {} },
      { kind: 'flat', dir: '', options: { nested: undefined, meta: undefined } },
    ])('updates those by the site URL in a $kind collection', async (args) => {
      const { dir, options } = args;
      /**
       * Get the links to a page. A relative link to the file is left alone.
       * @param {string} name File name without the extension.
       * @returns {string} Markdown.
       */
      const getLink = (name) => `[Drill](/${dir}${name}) and [file](./drill.uk.md)`;

      await init({
        collection: {
          preview_path: '{{slug}}',
          fields: [{ name: 'title', i18n: true }, body],
          ...options,
        },
      });
      await load({
        [`pages/${dir}drill.uk.md`]: `---\ntitle: Дриль\n---\nSee ${getLink('drill')}\n`,
        [`pages/${dir}saw.uk.md`]: `---\ntitle: Пила\n---\nLike ${getLink('drill')}\n`,
        [`pages/${dir}hoe.uk.md`]: '---\ntitle: Сапа\n---\nSee [Drill](./drill.uk.md)\n',
      });

      const draft = await open(`pages/${dir}drill.uk.md`);

      updateSlugs({ draft, slugs: { _: 'power-drill' } });

      expect(await save(draft)).toEqual([
        `move pages/${dir}drill.uk.md pages/${dir}power-drill.uk.md`,
        `update pages/${dir}saw.uk.md`,
      ]);

      const { content } = getSavedEntry().locales.uk;

      expect(content?.body).toBe(`See ${getLink('power-drill')}`);
      expect(content?.['aliases.0']).toBe(`/${dir}drill`);
      expect(getSavedEntry('saw').locales.uk.content?.body).toBe(`Like ${getLink('power-drill')}`);
    });

    test('updates the references made by an editor component', async () => {
      registerComponents({
        id: 'page-link',
        label: 'Page Link',
        fields: [{ name: 'page', label: 'Page', widget: 'relation', collection: 'pages' }],
        pattern: /^::page\[(?<page>[\w/-]*)\]$/m,
        /**
         * Create the text of the component.
         * @param {{ page?: string }} props Values.
         * @returns {string} Text.
         */
        toBlock: ({ page = '' }) => `::page[${page}]`,
      });
      await init({ collection: { fields: [{ name: 'title', i18n: true }, body] } });
      await load({
        'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n',
        'pages/tools/saw.uk.md': '---\ntitle: Пила\n---\n::page[tools/drill]\n',
      });

      const draft = await open('pages/tools/drill.uk.md');

      updateSlugs({ draft, slugs: { _: 'power-drill' } });
      expect(await save(draft)).toEqual([
        'move pages/tools/drill.uk.md pages/tools/power-drill.uk.md',
        'update pages/tools/saw.uk.md',
      ]);
      expect(getSavedEntry('saw').locales.uk.content?.body).toBe('::page[tools/power-drill]');
    });
  });

  describe('with entry-relative media', () => {
    const fields = [
      { name: 'title', i18n: true },
      { name: 'cover', widget: 'image', required: false, i18n: true },
    ];

    describe('in a folder shared by the entries', () => {
      const assets = ['pages/tools/drill.png', 'pages/tools/saw.png', 'pages/tools/drill/bit.png'];

      beforeEach(async () => {
        await init({ collection: { media_folder: '', public_folder: '', fields } });
        await load({
          'pages/tools/drill.uk.md': '---\ntitle: Дриль\ncover: drill.png\n---\n',
          'pages/tools/drill.en.md': '---\ntitle: Drill\ncover: drill.png\n---\n',
          'pages/tools/saw.uk.md': '---\ntitle: Пила\ncover: saw.png\n---\n',
          'pages/tools/drill/bit.uk.md': '---\ntitle: Свердло\ncover: bit.png\n---\n',
          'pages/garden/rake.uk.md': '---\ntitle: Граблі\n---\n',
        });
        loadAssets(assets);
      });

      test('leaves the media in place on a rename', async () => {
        const draft = await open('pages/tools/drill.uk.md');
        const { originalEntry: saw } = await open('pages/tools/saw.uk.md');

        updateSlugs({ draft, slugs: { _: 'power-drill' } });

        // Neither the media nor another entry is written
        expect(await save(draft)).toEqual([
          'move pages/tools/drill.en.md pages/tools/power-drill.en.md',
          'move pages/tools/drill.uk.md pages/tools/power-drill.uk.md',
        ]);

        const entry = getSavedEntry();

        expect(findCover(entry, 'uk')).toBe('pages/tools/drill.png');
        expect(findCover(entry, 'en')).toBe('pages/tools/drill.png');
        expect(findCover(/** @type {Entry} */ (saw))).toBe('pages/tools/saw.png');
      });

      // The files can belong to any of the entries in the folder, so none is taken along
      test.each([undefined, 'power-drill'])(
        'leaves the media behind on a move with the name %s',
        async (name) => {
          const draft = await open('pages/tools/drill.uk.md');

          if (name) {
            updateSlugs({ draft, slugs: { _: name } });
          }

          draft.currentPath = 'garden';

          expect(await save(draft)).toEqual([
            `move pages/tools/drill.en.md pages/garden/${name ?? 'drill'}.en.md`,
            `move pages/tools/drill.uk.md pages/garden/${name ?? 'drill'}.uk.md`,
          ]);

          const entry = getSavedEntry();

          expect(entry.locales.uk.content?.cover).toBe('drill.png');
          expect(findCover(entry)).toBeUndefined();
        },
      );
    });

    // The folder isn’t renamed, in any collection. The path relative to the entry still leads to
    // the file on the site, but the CMS looks for it in the folder with the new slug
    test.each([
      { kind: 'nested', dir: 'tools/', options: {} },
      { kind: 'flat', dir: '', options: { nested: undefined, meta: undefined } },
    ])(
      'leaves a folder with the slug in place in a $kind collection (known issue)',
      async (args) => {
        const { dir, options } = args;
        const cover = `${dir}drill/x.png`;

        await init({
          collection: { media_folder: '{{slug}}', public_folder: '{{slug}}', fields, ...options },
        });
        await load({
          [`pages/${dir}drill.uk.md`]: `---\ntitle: Дриль\ncover: ${cover}\n---\n`,
          [`pages/${dir}saw.uk.md`]: '---\ntitle: Пила\n---\n',
        });
        loadAssets([`pages/${dir}${cover}`]);

        const draft = await open(`pages/${dir}drill.uk.md`);

        expect(findCover(/** @type {Entry} */ (draft.originalEntry))).toBe(`pages/${dir}${cover}`);
        updateSlugs({ draft, slugs: { _: 'power-drill' } });
        expect(await save(draft)).toEqual([
          `move pages/${dir}drill.uk.md pages/${dir}power-drill.uk.md`,
        ]);
        expect(getSavedEntry().locales.uk.content?.cover).toBe(cover);
        expect(findCover(getSavedEntry())).toBeUndefined();
      },
    );

    describe('in a folder of the entry’s own', () => {
      const bitCover = '/media/drill/bit/y.png';

      beforeEach(async () => {
        await init({
          structure: 'multiple_folders',
          collection: {
            path: '{{year}}/{{slug}}',
            media_folder: '',
            public_folder: '/media/{{slug}}',
            fields: [...fields, { ...fields[1], name: 'related_cover' }],
          },
        });
        await load({
          'pages/uk/2020/drill.md': `---\ntitle: Дриль\ncover: /media/drill/x.png\nrelated_cover: ${bitCover}\n---\n`,
          'pages/uk/2020/drill/bit.md':
            '---\ntitle: Свердло\ncover: /media/2020/drill/bit/y.png\n---\n',
          'pages/uk/2021/saw.md': '---\ntitle: Пила\n---\n',
        });
        loadAssets([
          'pages/uk/2020/drill/x.png',
          'pages/uk/2020/drill/images/z.png',
          'pages/uk/2020/drill/bit/y.png',
          'pages/uk/2020/drill/bit/images/z.png',
        ]);
      });

      test('leaves the media of a page the collection filters out', async () => {
        await init({
          structure: 'multiple_folders',
          collection: {
            path: '{{year}}/{{slug}}',
            media_folder: '',
            filter: { field: 'title', value: 'Дриль' },
            fields,
          },
        });
        await load({
          'pages/uk/2020/drill.md': '---\ntitle: Дриль\n---\n',
          'pages/uk/2020/drill/bit.md': '---\ntitle: Свердло\n---\n',
        });
        loadAssets(['pages/uk/2020/drill/x.png', 'pages/uk/2020/drill/bit/y.png']);

        const draft = await open('pages/uk/2020/drill.md');

        updateSlugs({ draft, slugs: { _: 'power-drill' } });
        expect(await save(draft)).toEqual([
          'move pages/uk/2020/drill.md pages/uk/2020/power-drill.md',
          'move pages/uk/2020/drill/x.png pages/uk/2020/power-drill/x.png',
        ]);
      });

      test.each([
        { action: 'rename', name: 'power-drill', path: undefined, to: '2020/power-drill' },
        { action: 'move', name: undefined, path: '2021', to: '2021/drill' },
        { action: 'rename and move', name: 'power-drill', path: '2021', to: '2021/power-drill' },
      ])('takes it along on a $action, but not the media of a page below', async (args) => {
        const { name, path, to } = args;
        const draft = await open('pages/uk/2020/drill.md');
        const { originalEntry: bit } = await open('pages/uk/2020/drill/bit.md');

        if (name) {
          updateSlugs({ draft, slugs: { _: name } });
        }

        if (path) {
          draft.currentPath = path;
        }

        expect(await save(draft)).toEqual([
          `move pages/uk/2020/drill.md pages/uk/${to}.md`,
          `move pages/uk/2020/drill/images/z.png pages/uk/${to}/images/z.png`,
          `move pages/uk/2020/drill/x.png pages/uk/${to}/x.png`,
        ]);

        const { content } = getSavedEntry().locales.uk;

        expect(content?.cover).toBe(`/media/${name ?? 'drill'}/x.png`);

        // The file hasn’t moved, so neither has the reference to it
        expect(content?.related_cover).toBe(bitCover);

        loadAssets([`pages/uk/${to}/x.png`, 'pages/uk/2020/drill/bit/y.png']);
        expect(findCover(getSavedEntry())).toBe(`pages/uk/${to}/x.png`);
        expect(findCover(/** @type {Entry} */ (bit))).toBe('pages/uk/2020/drill/bit/y.png');
      });
    });
  });
});
