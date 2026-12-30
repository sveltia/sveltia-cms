// @vitest-environment happy-dom
/**
 * The live preview of an entry with companion files, which lists what saving it would write.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { toggleLocale } from '$lib/services/contents/draft/update/locale';
import { getPreviewData } from '$lib/services/contents/editor/live-preview/draft-data';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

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
        { name: 'tag', widget: 'relation', collection: 'tags', required: false, i18n: true },
      ],
    },
  ],
};

const TAGS = {
  name: 'tags',
  folder: 'content/tags',
  create: true,
  fields: [{ name: 'title', widget: 'string' }],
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

describe('live preview of an entry with companion files', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ ({ ...SITE, collections: [COLLECTION, TAGS] }));
    expect(cmsConfigErrors.current).toEqual([]);
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    setEntries([]);
    await load(FILES);
  });

  test('lists unsaved edits and files of a companion tab', async () => {
    const draft = /** @type {any} */ (open('hello'));
    const meta = draft.companionFiles[0].draft;
    const url = `blob:${window.location.origin}/00000000-0000-0000-0000-000000000002`;
    const file = new File(['abc'], 'photo.png', { type: 'image/png' });

    meta.files[url] = { file, folder: getAssetFolder({ collectionName: 'posts' }) };
    meta.currentValues.en.note = 'edited';
    meta.currentValues.en.photo = url;

    const data = await getPreviewData({ draft, locale: 'en' });
    const note = data.files.find(({ path }) => path === 'content/posts/hello/meta.en.yaml');

    expect(note?.content).toContain('note: edited');
    expect(note?.content).toContain('photo: photo.png');
    expect(data.assets.map(({ path }) => path)).toEqual(['content/posts/hello/photo.png']);
    expect(data.savingAssets.map(({ path }) => path)).toEqual(['content/posts/hello/photo.png']);
    // The draft is left as it is
    expect(meta.currentValues.en.photo).toBe(url);
    expect(meta.currentLocales).toEqual({ en: true, fr: true });
  });

  test('lists an entry created from a Relation field of a companion tab', async () => {
    const draft = /** @type {any} */ (open('hello'));
    const meta = draft.companionFiles[0].draft;
    const path = 'content/tags/news.md';

    /** @type {any} */
    const pendingEntry = {
      collectionName: 'tags',
      entry: { id: 'news', slug: 'news', subPath: 'news', locales: {} },
      changes: [{ action: 'create', slug: 'news', path, data: 'news' }],
      savingAssets: [],
      values: ['news'],
    };

    meta.pendingEntries.push(pendingEntry);

    // Not selected in the field
    expect((await getPreviewData({ draft, locale: 'en' })).files.map((f) => f.path)).not.toContain(
      path,
    );

    meta.currentValues.en.tag = 'news';
    draft.pendingEntries.push(pendingEntry);

    const { files } = await getPreviewData({ draft, locale: 'en' });

    expect(files.filter((f) => f.path === path)).toEqual([{ path, content: 'news' }]);
  });

  test('lists the companion files moved along and deleted with a disabled locale', async () => {
    const draft = /** @type {any} */ (open('hello'));

    draft.currentSlugs.en = 'hi';
    toggleLocale({ draft, locale: 'fr' });

    const { files } = await getPreviewData({ draft, locale: 'en' });
    const meta = files.filter(({ path }) => path.includes('meta'));

    expect(meta.map(({ path, content }) => [path, content === null])).toEqual([
      ['content/posts/hello/meta.en.yaml', true],
      ['content/posts/hi/meta.en.yaml', false],
      ['content/posts/bonjour/meta.fr.yaml', true],
    ]);
  });
});
