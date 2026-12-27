// @vitest-environment happy-dom
/**
 * The `companion_files` option in the editor: the drafts of the files of an entry, validated and
 * saved together.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { registerEventListener } from '$lib/services/api/methods/register-event-listener';
import { eventHookRegistry } from '$lib/services/api/registries';
import { getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors } from '$lib/services/config';
import { isDraftReadonly } from '$lib/services/config/readonly';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { revokeDraftFileURLs } from '$lib/services/contents/draft';
import { createDraft, recreateDraft } from '$lib/services/contents/draft/create';
import {
  isCompanionFileToSave,
  isEntryModified,
} from '$lib/services/contents/draft/entry-modified';
import { getActiveFileDraft } from '$lib/services/contents/draft/file-drafts';
import { getHostDraft } from '$lib/services/contents/draft/host-draft';
import { saveEntry } from '$lib/services/contents/draft/save';
import {
  compareDraftWithStore,
  detectEntryConflict,
} from '$lib/services/contents/draft/save/conflict';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { updateComputedValues } from '$lib/services/contents/draft/update/compute';
import {
  countEntryInvalidFields,
  revealInvalidFields,
} from '$lib/services/contents/draft/validate/reveal';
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
  name: 'application',
  folder: 'content/application',
  path: '{{slug}}/index',
  create: true,
  index_file: true,
  media_folder: '',
  public_folder: '',
  fields: [{ name: 'title', widget: 'string' }],
  companion_files: [
    {
      name: 'validity',
      path: '{{slug}}/validity',
      extension: 'yaml',
      format: 'yaml',
      fields: [
        { name: 'office', widget: 'string' },
        { name: 'photo', widget: 'image', required: false },
      ],
    },
    {
      name: 'notes',
      path: '{{slug}}/notes',
      fields: [
        { name: 'memo', widget: 'string', required: false },
        { name: 'photo', widget: 'image', required: false },
      ],
    },
  ],
};

/** @type {Record<string, string>} */
const FILES = {
  'content/application/alpha/index.md': '---\ntitle: Alpha\n---\n',
  'content/application/alpha/validity.yaml': 'office: Geneva\n',
  'content/application/orphan/validity.yaml': 'office: Bern\n',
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

  // An entry keeps its ID when the files are refreshed
  const ids = new Map(
    allEntries.current.map(({ id, locales }) => [Object.values(locales)[0].path, id]),
  );

  setEntries(
    entries.map((entry) => ({
      ...entry,
      id: ids.get(Object.values(entry.locales)[0].path) ?? entry.id,
    })),
  );
  _resetEntriesByCollectionCache();
};

/**
 * Open an entry in the editor.
 * @param {string} [slug] Slug of an existing entry. A new entry if omitted.
 * @param {object} [args] Extra arguments of `createDraft()`.
 * @returns {{ entryDraft: EntryDraftState, draft: any }} Editor state and main draft.
 */
const open = (slug, args = {}) => {
  const entryDraft = new EntryDraftState();
  const collection = /** @type {any} */ (getCollection('application'));

  const originalEntry = slug
    ? allEntries.current.find(
        ({ slug: s, locales }) =>
          s === slug && Object.values(locales)[0].path.endsWith('/index.md'),
      )
    : undefined;

  const draft = createDraft({ entryDraft, collection, originalEntry, ...args });

  return { entryDraft, draft };
};

/**
 * Get the draft of a companion file.
 * @param {any} draft Main draft.
 * @param {string} name File name.
 * @returns {any} Draft.
 */
const file = (draft, name) =>
  draft.companionFiles.find((/** @type {any} */ f) => f.name === name).draft;

/**
 * Type a value into a field of a draft.
 * @param {any} draft Draft.
 * @param {string} key Key path.
 * @param {string} value Value.
 */
const type = (draft, key, value) => {
  draft.interacted = true;
  draft.currentValues._default[key] = value;
};

/**
 * Get what has been committed.
 * @returns {{ paths: string[], data: Record<string, any>, args: any }} Paths, file contents and
 * arguments.
 */
const committed = () => {
  const [args] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

  return {
    paths: args.changes.map((/** @type {any} */ { path }) => path),
    data: Object.fromEntries(args.changes.map((/** @type {any} */ { path, data }) => [path, data])),
    args,
  };
};

describe('companion file drafts', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ ({ collections: [COLLECTION] }));
    expect(cmsConfigErrors.current).toEqual([]);
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    setEntries([]);
    await load(FILES);
    vi.mocked(saveChanges).mockClear();
  });

  test('builds a draft for each file of an existing entry', () => {
    const { draft } = open('alpha');
    const validity = file(draft, 'validity');

    expect(draft.activeFile).toBe('');
    expect(draft.companionFiles.map((/** @type {any} */ { name, label }) => [name, label])).toEqual(
      [
        ['validity', 'validity'],
        ['notes', 'notes'],
      ],
    );
    expect(validity.isNew).toBe(false);
    expect(validity.currentValues._default.office).toBe('Geneva');
    expect(file(draft, 'notes').originalEntry).toBeUndefined();
    expect(validity.canPreview).toBe(false);
    expect(validity.canLivePreview).toBe(false);
    expect(validity.canUseAssistant).toBe(false);
    expect(Object.values(validity.slugEditor)).toEqual([false]);
    expect(getHostDraft(validity)).toStrictEqual(draft);
    expect(getHostDraft(draft)).toStrictEqual(draft);
    expect(getHostDraft(undefined)).toBeUndefined();
    expect(getActiveFileDraft(draft)).toStrictEqual(draft);
    expect(getActiveFileDraft(undefined)).toBeUndefined();
    draft.activeFile = 'validity';
    expect(getActiveFileDraft(draft)).toStrictEqual(validity);

    draft.restorePending = true;
    expect(isDraftReadonly(validity)).toBe(true);
  });

  test('keeps the view of the entry when it’s opened again', () => {
    const { entryDraft, draft } = open('alpha');

    draft.activeFile = 'validity';
    file(draft, 'validity').expanderStates._ = { x: true };

    const next = recreateDraft({
      entryDraft,
      draft: /** @type {any} */ (entryDraft.current),
      originalEntry: draft.originalEntry,
      extraValues: draft.extraValues,
    });

    expect(next.activeFile).toBe('validity');
    expect(file(next, 'validity').expanderStates._).toEqual({ x: true });
    // Values of rich text components are only carried over with the content
    expect(
      recreateDraft({ entryDraft, draft: next, originalEntry: draft.originalEntry }).activeFile,
    ).toBe('validity');
  });

  test('has no companion files for the index file', () => {
    expect(open('alpha', { isIndexFile: true }).draft.companionFiles).toBeUndefined();
  });

  test('releases the files of every draft', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const { draft } = open('alpha');

    file(draft, 'notes').files['blob:x'] = /** @type {any} */ ({});
    revokeDraftFileURLs(draft);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    revokeDraftFileURLs(null);
  });

  test('counts a change to any file that would be written', () => {
    const { entryDraft, draft } = open('alpha');

    expect(isEntryModified(undefined)).toBe(false);
    expect(isEntryModified(draft)).toBe(false);
    expect(entryDraft.modified).toBe(false);

    // A value the editor resolves in a file that isn’t there yet doesn’t count
    file(draft, 'notes').currentValues._default.memo = 'x';
    expect(isEntryModified(draft)).toBe(false);
    file(draft, 'notes').interacted = true;
    expect(isEntryModified(draft)).toBe(true);
    expect(entryDraft.modified).toBe(true);
    expect(isCompanionFileToSave({ draft: open().draft, fileDraft: draft })).toBe(true);
  });

  test('doesn’t create a missing file for its Compute fields', async () => {
    const [validity, notes] = COLLECTION.companion_files;

    await initTestConfig(
      /** @type {any} */ ({
        collections: [
          {
            ...COLLECTION,
            companion_files: [
              {
                ...validity,
                fields: [
                  ...validity.fields,
                  { name: 'title', widget: 'compute', value: 'Office: {{fields.office}}' },
                  {
                    name: 'meta',
                    widget: 'object',
                    fields: [{ name: 'code', widget: 'compute', value: 'x' }],
                  },
                  {
                    name: 'rooms',
                    widget: 'list',
                    required: false,
                    fields: [{ name: 'label', widget: 'compute', value: 'y' }],
                  },
                ],
              },
              notes,
            ],
          },
        ],
      }),
    );
    expect(cmsConfigErrors.current).toEqual([]);
    setEntries([]);
    await load({
      'content/application/alpha/index.md': FILES['content/application/alpha/index.md'],
    });

    const { entryDraft, draft } = open('alpha');
    const fileDraft = file(draft, 'validity');

    // A field added since the draft was made has no original value
    delete fileDraft.originalValues._default['meta.code'];
    updateComputedValues(fileDraft);
    expect(fileDraft.currentValues._default).toMatchObject({
      title: 'Office: ',
      'meta.code': 'x',
    });

    // A click in the tab is enough to mark the file
    fileDraft.interacted = true;
    expect(entryDraft.modified).toBe(false);

    type(draft, 'title', 'Alpha 2');
    await saveEntry({ draft });
    expect(committed().paths).toEqual(['content/application/alpha/index.md']);

    type(fileDraft, 'office', 'Bern');
    updateComputedValues(fileDraft);
    await saveEntry({ draft });
    expect(committed().data['content/application/alpha/validity.yaml']).toContain(
      "title: 'Office: Bern'",
    );
  });

  test('updates a file someone else has added when saving over it', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'notes'), 'memo', 'mine');
    await load({ ...FILES, 'content/application/alpha/notes.md': '---\nmemo: theirs\n---\n' });
    await saveEntry({ draft, overwrite: true });

    // GitLab and Gitea refuse to create a file that exists
    expect(committed().args.changes).toEqual([
      expect.objectContaining({
        action: 'update',
        path: 'content/application/alpha/notes.md',
        data: expect.stringContaining('memo: mine'),
      }),
    ]);
  });

  test('validates every file and shows one with an error', async () => {
    const { draft } = open();

    draft.currentValues._default.title = 'New';
    expect(await revealInvalidFields({ draft })).toBe(false);
    expect(draft.activeFile).toBe('validity');
    expect(countEntryInvalidFields(draft)).toBe(1);

    // The file shown keeps being shown if it has an error
    draft.currentValues._default.title = '';
    draft.activeFile = 'validity';
    expect(await revealInvalidFields({ draft })).toBe(false);
    expect(draft.activeFile).toBe('validity');
    expect(countEntryInvalidFields(draft)).toBe(2);

    type(draft, 'title', 'New');
    type(file(draft, 'validity'), 'office', 'Bern');
    expect(await revealInvalidFields({ draft })).toBe(true);
    expect(countEntryInvalidFields(draft)).toBe(0);
  });

  test('leaves a missing file that hasn’t been edited unvalidated', async () => {
    await load({
      'content/application/alpha/index.md': FILES['content/application/alpha/index.md'],
    });

    const { draft } = open('alpha');

    expect(await revealInvalidFields({ draft })).toBe(true);
    file(draft, 'validity').interacted = true;
    file(draft, 'validity').currentValues._default.photo = 'x.png';
    expect(await revealInvalidFields({ draft })).toBe(false);
  });

  test('saves every file of a new entry in one commit', async () => {
    const { draft } = open();

    type(draft, 'title', 'Second');
    type(file(draft, 'validity'), 'office', 'Chur');
    await saveEntry({ draft });

    const { paths, args } = committed();

    expect(paths).toEqual([
      'content/application/second/index.md',
      'content/application/second/validity.yaml',
      'content/application/second/notes.md',
    ]);
    expect(args.savingEntries.map((/** @type {any} */ { slug }) => slug)).toEqual([
      'second',
      'second',
      'second',
    ]);
    expect(args.options.commitType).toBe('create');
    expect(args.options.collection.name).toBe('application');
  });

  test('writes only the companion file that has changed', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'validity'), 'office', 'Basel');

    const saved = await saveEntry({ draft });
    const { paths, data, args } = committed();

    expect(paths).toEqual(['content/application/alpha/validity.yaml']);
    expect(data['content/application/alpha/validity.yaml']).toContain('office: Basel');
    expect(args.savingEntries).toHaveLength(1);
    expect(args.options.commitType).toBe('update');
    expect(args.options.entry.slug).toBe('alpha');
    // The entry in the store is still the main one
    expect(saved.id).toBe(draft.originalEntry.id);
    expect(Object.values(saved.locales)[0].path).toBe('content/application/alpha/index.md');
  });

  test('writes the main file alone when only it has changed', async () => {
    const { draft } = open('alpha');

    type(draft, 'title', 'Alpha 2');
    await saveEntry({ draft });
    expect(committed().paths).toEqual(['content/application/alpha/index.md']);
  });

  test('stores an image picked in two files once', async () => {
    const { draft } = open('alpha');
    const data = new File(['abc'], 'photo.png', { type: 'image/png' });

    ['validity', 'notes'].forEach((name, index) => {
      const fileDraft = file(draft, name);
      const url = `blob:${window.location.origin}/0000000${index}-0000-0000-0000-000000000000`;

      fileDraft.files[url] = {
        file: data,
        folder: getAssetFolder({ collectionName: 'application' }),
      };
      type(fileDraft, 'photo', url);
    });
    type(file(draft, 'validity'), 'office', 'Basel');
    await saveEntry({ draft });

    const { paths, data: contents } = committed();

    expect(paths.filter((path) => path.endsWith('.png'))).toEqual([
      'content/application/alpha/photo.png',
    ]);
    expect(contents['content/application/alpha/validity.yaml']).toContain('photo: photo.png');
    expect(contents['content/application/alpha/notes.md']).toContain('photo: photo.png');
  });

  test('writes the main file along when an event hook updates it', async () => {
    registerEventListener({
      name: 'preSave',
      // eslint-disable-next-line jsdoc/require-jsdoc
      handler: (/** @type {any} */ { entry }) => entry.get('data').set('title', 'Hooked'),
    });

    const { draft } = open('alpha');

    type(file(draft, 'validity'), 'office', 'Basel');
    await saveEntry({ draft });
    eventHookRegistry.clear();

    const { paths, data } = committed();

    expect(paths).toEqual([
      'content/application/alpha/index.md',
      'content/application/alpha/validity.yaml',
    ]);
    expect(data['content/application/alpha/index.md']).toContain('title: Hooked');
    expect(data['content/application/alpha/validity.yaml']).toContain('office: Basel');
  });

  test('reports a companion file that can’t be saved', async () => {
    const { draft } = open('alpha');
    const validity = file(draft, 'validity');

    type(validity, 'office', 'Basel');

    const url = `blob:${window.location.origin}/00000000-0000-0000-0000-000000000009`;

    validity.files[url] = { file: /** @type {any} */ (null) };
    validity.currentValues._default.photo = url;
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    await expect(saveEntry({ draft })).rejects.toThrow('saving_failed');
    expect(saveChanges).not.toHaveBeenCalled();
  });

  test('writes a companion file anew after someone else has deleted it', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'validity'), 'office', 'Basel');
    await load({
      'content/application/alpha/index.md': FILES['content/application/alpha/index.md'],
    });
    expect(compareDraftWithStore(draft)?.type).toBe('modified');
    await saveEntry({ draft, overwrite: true });
    expect(committed().paths).toEqual(['content/application/alpha/validity.yaml']);
  });

  test('reports a companion file someone else has changed or added', async () => {
    const { draft } = open('alpha');

    expect(await detectEntryConflict(draft)).toBeUndefined();

    await load({ ...FILES, 'content/application/alpha/validity.yaml': 'office: Zug\n' });
    expect(compareDraftWithStore(draft)?.entry?.id).toBe(draft.originalEntry.id);

    await load({ ...FILES, 'content/application/alpha/notes.md': '---\nmemo: a\n---\n' });
    expect(compareDraftWithStore(draft)?.type).toBe('modified');
  });

  test('keeps the slug of an orphaned companion file free', async () => {
    const { draft } = open();

    type(draft, 'title', 'Orphan');
    type(file(draft, 'validity'), 'office', 'Chur');
    await saveEntry({ draft });
    expect(committed().paths[0]).toBe('content/application/orphan-1/index.md');
  });
});
