// @vitest-environment happy-dom
/**
 * Saving a nested entry moved with the path editor, when entries below it refer to it.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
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
  name: 'pages',
  folder: 'content/pages',
  create: true,
  nested: { depth: 100 },
  meta: { path: { widget: 'string', index_file: 'index' } },
  fields: [
    { name: 'title', widget: 'string' },
    {
      name: 'parent',
      widget: 'relation',
      collection: 'pages',
      value_field: '{{slug}}',
      required: false,
    },
  ],
};

/** @type {Record<string, string>} */
const FILES = {
  'content/pages/guide/index.md': '---\ntitle: Guide\n---\n',
  'content/pages/guide/intro/index.md': '---\ntitle: Intro\nparent: guide\n---\n',
};

/**
 * Load files the way a backend does.
 * @param {Record<string, string>} files File contents keyed by path.
 * @returns {Promise<any[]>} Entries.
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

  return entries;
};

describe('moving a nested entry referred to by an entry below it', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ ({ collections: [COLLECTION] }));
    expect(cmsConfigErrors.current).toEqual([]);
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    setEntries([]);
    vi.mocked(saveChanges).mockClear();
  });

  test('writes a single move holding the new reference', async () => {
    const entries = await load(FILES);

    const originalEntry = entries.find(({ locales }) =>
      locales._default.path.endsWith('guide/index.md'),
    );

    const entryDraft = new EntryDraftState();
    const collection = /** @type {any} */ (getCollection('pages'));
    const draft = /** @type {any} */ (createDraft({ entryDraft, collection, originalEntry }));

    draft.currentPath = 'manual';
    draft.interacted = true;

    await saveEntry({ draft });

    const [args] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));
    const changes = args.changes.filter((/** @type {any} */ { path }) => path.includes('intro'));

    expect(changes).toEqual([
      expect.objectContaining({
        action: 'move',
        path: 'content/pages/manual/intro/index.md',
        previousPath: 'content/pages/guide/intro/index.md',
        data: expect.stringContaining('parent: manual'),
      }),
    ]);
    expect(
      args.savingEntries.filter((/** @type {any} */ { slug }) => slug.includes('intro')),
    ).toHaveLength(1);
  });

  // How the files of a pull request are reproduced when it’s published
  test('updates the references without being given the updated entries', async () => {
    const entries = await load(FILES);
    const originalEntry = /** @type {any} */ (entries.find(({ slug }) => slug === 'guide/index'));

    const { changes } = await buildNestedMoveChanges({
      collection: /** @type {any} */ (getCollection('pages')),
      originalEntry,
      savingEntry: {
        ...originalEntry,
        slug: 'manual/index',
        subPath: 'manual/index',
        locales: {
          _default: {
            ...originalEntry.locales._default,
            slug: 'manual/index',
            path: 'content/pages/manual/index.md',
          },
        },
      },
    });

    expect(changes).toEqual([
      expect.objectContaining({
        action: 'move',
        path: 'content/pages/manual/intro/index.md',
        data: expect.stringContaining('parent: manual'),
      }),
    ]);
  });
});
