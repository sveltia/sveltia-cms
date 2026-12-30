// @vitest-environment happy-dom
/**
 * A locale disabled on the main tab of an entry with localized companion files and localized slugs,
 * which would otherwise leave the companion files in that locale without a main file.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import {
  _resetEntriesByCollectionCache,
  getEntriesByCollection,
} from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { isEntryModified } from '$lib/services/contents/draft/entry-modified';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { toggleLocale } from '$lib/services/contents/draft/update/locale';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(async ({ savingEntries }) => ({
    savedEntries: savingEntries,
    commit: { sha: 'x', files: {} },
  })),
}));

const COLLECTION = {
  name: 'posts',
  folder: 'content/posts',
  path: '{{slug}}/index',
  slug: '{{title | localize}}',
  create: true,
  i18n: true,
  media_folder: '',
  public_folder: '',
  fields: [{ name: 'title', widget: 'string', i18n: true }],
  companion_files: [
    {
      name: 'meta',
      path: '{{slug}}/meta',
      extension: 'yaml',
      format: 'yaml',
      i18n: true,
      fields: [
        { name: 'note', widget: 'string', i18n: true },
        { name: 'photo', widget: 'image', required: false, i18n: true },
      ],
    },
  ],
};

const SITE = {
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
};

/** @type {Record<string, string>} */
const FILES = {
  'content/posts/hello/index.en.md': '---\ntitle: Hello\ntranslationKey: hello\n---\n',
  'content/posts/bonjour/index.fr.md': '---\ntitle: Bonjour\ntranslationKey: hello\n---\n',
  'content/posts/hello/meta.en.yaml': 'note: en\n',
  'content/posts/bonjour/meta.fr.yaml': 'note: fr\n',
  'content/posts/solo/index.en.md': '---\ntitle: Solo\ntranslationKey: solo\n---\n',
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
 * Open an entry in the editor.
 * @param {string} [slug] Slug of an existing entry. A new entry if omitted.
 * @returns {any} Main draft.
 */
const open = (slug) => {
  const originalEntry = slug
    ? allEntries.current.find(
        ({ slug: s, locales }) => s === slug && Object.values(locales)[0].path.includes('/index.'),
      )
    : undefined;

  return createDraft({
    entryDraft: new EntryDraftState(),
    collection: /** @type {any} */ (getCollection('posts')),
    originalEntry,
  });
};

/**
 * Get the file changes committed, as pairs of the action and path.
 * @returns {[string, string][]} Changes.
 */
const committed = () => {
  const [{ changes }] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

  return changes.map((/** @type {any} */ { action, path }) => [action, path]);
};

describe('a locale disabled on the main tab of an entry with companion files', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ ({ ...SITE, collections: [COLLECTION] }));
    expect(cmsConfigErrors.current).toEqual([]);
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    setEntries([]);
    await load(FILES);
    vi.mocked(saveChanges).mockClear();
  });

  test('deletes the companion file of the locale', async () => {
    const draft = open('hello');
    const meta = draft.companionFiles[0].draft;

    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['update', 'content/posts/hello/index.en.md'],
      ['delete', 'content/posts/bonjour/index.fr.md'],
      ['update', 'content/posts/hello/meta.en.yaml'],
      ['delete', 'content/posts/bonjour/meta.fr.yaml'],
    ]);
    // The live draft keeps the locale, for a retry
    expect(meta.currentLocales).toEqual({ en: true, fr: true });
  });

  test('doesn’t write the companion file of the locale for a new entry', async () => {
    const draft = open();
    const meta = draft.companionFiles[0].draft;

    draft.currentValues.en.title = 'News';
    draft.currentValues.fr.title = 'Nouvelles';
    meta.currentValues.en.note = 'en';
    // A required field, and a file that would have to be uploaded, in the dropped locale
    meta.currentValues.fr.note = '';

    const url = `blob:${window.location.origin}/00000000-0000-0000-0000-000000000001`;

    meta.files[url] = {
      file: new File(['abc'], 'photo.png', { type: 'image/png' }),
      folder: getAssetFolder({ collectionName: 'posts' }),
    };
    meta.currentValues.fr.photo = url;

    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['create', 'content/posts/news/index.en.md'],
      ['create', 'content/posts/news/meta.en.yaml'],
    ]);
  });

  test('doesn’t create a companion file for the locale of a new entry left untranslated', async () => {
    const draft = open();

    draft.currentValues.en.title = 'News';
    draft.companionFiles[0].draft.currentValues.en.note = 'en';
    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['create', 'content/posts/news/index.en.md'],
      ['create', 'content/posts/news/meta.en.yaml'],
    ]);
  });

  test('saves a companion locale enabled alone under the default slug', async () => {
    const draft = open('solo');
    const meta = draft.companionFiles[0].draft;

    // The title has been changed since the entry was created, which doesn’t change its slug
    draft.currentValues.en.title = 'Solo again';
    meta.interacted = true;

    if (!meta.currentLocales.fr) {
      toggleLocale({ draft: meta, locale: 'fr' });
    }

    meta.currentValues.en.note = 'en';
    meta.currentValues.fr.note = 'fr';

    expect(isEntryModified(draft)).toBe(true);
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['update', 'content/posts/solo/index.en.md'],
      ['create', 'content/posts/solo/meta.en.yaml'],
      ['create', 'content/posts/solo/meta.fr.yaml'],
    ]);
  });

  test('removes a companion entry whose only file is in the locale', async () => {
    await load({
      'content/posts/hello/index.en.md': FILES['content/posts/hello/index.en.md'],
      'content/posts/bonjour/index.fr.md': FILES['content/posts/bonjour/index.fr.md'],
      'content/posts/bonjour/meta.fr.yaml': FILES['content/posts/bonjour/meta.fr.yaml'],
    });

    const draft = open('hello');

    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['update', 'content/posts/hello/index.en.md'],
      ['delete', 'content/posts/bonjour/index.fr.md'],
      ['delete', 'content/posts/bonjour/meta.fr.yaml'],
    ]);
    expect(getEntriesByCollection('posts>meta')).toEqual([]);
  });

  test('deletes the file of the locale while the entry is renamed', async () => {
    const draft = /** @type {any} */ (open('hello'));

    draft.currentSlugs.en = 'hi';
    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft });

    expect(committed()).toEqual([
      ['move', 'content/posts/hi/index.en.md'],
      ['delete', 'content/posts/bonjour/index.fr.md'],
      ['move', 'content/posts/hi/meta.en.yaml'],
      ['delete', 'content/posts/bonjour/meta.fr.yaml'],
    ]);
  });

  test('deletes a file in the locale added by someone else', async () => {
    const { 'content/posts/bonjour/meta.fr.yaml': added, ...files } = FILES;

    await load(files);

    const draft = open('hello');

    await load({ ...files, 'content/posts/bonjour/meta.fr.yaml': added });
    toggleLocale({ draft, locale: 'fr' });
    await saveEntry({ draft, overwrite: true });

    expect(committed()).toContainEqual(['delete', 'content/posts/bonjour/meta.fr.yaml']);
    expect(committed()).not.toContainEqual(['update', 'content/posts/bonjour/meta.fr.yaml']);
  });
});
