// @vitest-environment happy-dom
/**
 * The `companion_files` option: operations on an entry as a whole cover all its files.
 */
import { File as NodeFile } from 'node:buffer';

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { allAssets } from '$lib/services/assets/state';
import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import {
  countEntries,
  getExistingCompanionFileEntries,
} from '$lib/services/contents/collection/companions';
import { deleteEntries } from '$lib/services/contents/collection/data/delete';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { saveEntryUpdates } from '$lib/services/contents/collection/entries/save';
import {
  restoreBackupIfNeeded,
  restoreDialogState,
  saveBackup,
} from '$lib/services/contents/draft/backup';
import { createDraft } from '$lib/services/contents/draft/create';
import { duplicateDraft } from '$lib/services/contents/draft/create/duplicate';
import { getHostDraft } from '$lib/services/contents/draft/host-draft';
import { getReferencedPendingEntrySetOfFiles } from '$lib/services/contents/draft/pending-entries';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { getAssociatedAssets, getEntriesRelativeAssets } from '$lib/services/contents/entry/assets';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import {
  addPendingEntries,
  createPendingEntry,
} from '$lib/services/contents/fields/relation/quick-add/create';
import { getQuickAddHost } from '$lib/services/contents/fields/relation/quick-add/host';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(async ({ savingEntries = [] }) => ({
    savedEntries: savingEntries,
    commit: { sha: 'x', files: {} },
  })),
}));

const { backups, copy } = vi.hoisted(() => {
  /**
   * Copy a backup, keeping its files as they are, which `structuredClone` can’t do here.
   * @param {any} value Value.
   * @returns {any} Copy.
   */
  const clone = (value) => {
    if (Array.isArray(value)) {
      return value.map(clone);
    }

    return Object.prototype.toString.call(value) === '[object Object]'
      ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]))
      : value;
  };

  return { backups: /** @type {Map<string, any>} */ (new Map()), copy: clone };
});

vi.mock('$lib/services/contents/draft/backup/storage', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  isBackupAvailable: () => true,
  putBackup: vi.fn(async (backup) => {
    backups.set(`${backup.collectionName}/${backup.slug}`, copy(backup));
  }),
  getBackup: vi.fn(async (name, slug) => copy(backups.get(`${name}/${slug}`) ?? null)),
  deleteBackup: vi.fn(async (name, slug) => {
    backups.delete(`${name}/${slug}`);
  }),
}));

const COMPANION = {
  name: 'validity',
  path: '{{slug}}/validity',
  extension: 'yaml',
  format: 'yaml',
  i18n: true,
  fields: [
    { name: 'office', widget: 'string', i18n: true },
    { name: 'photo', widget: 'image', required: false, i18n: 'duplicate' },
    {
      name: 'owner',
      widget: 'relation',
      required: false,
      collection: 'people',
      value_field: 'name',
    },
    { name: 'code', widget: 'uuid', required: false },
    {
      name: 'related',
      widget: 'relation',
      required: false,
      collection: 'application',
      value_field: '{{slug}}',
    },
  ],
};

const COLLECTION = {
  name: 'application',
  folder: 'content/application',
  path: '{{slug}}/index',
  create: true,
  delete: true,
  media_folder: '',
  public_folder: '',
  i18n: true,
  fields: [
    { name: 'title', widget: 'string', i18n: true },
    {
      name: 'owner',
      widget: 'relation',
      required: false,
      collection: 'people',
      value_field: 'name',
    },
  ],
  companion_files: [
    COMPANION,
    {
      name: 'notes',
      path: '{{slug}}/notes',
      fields: [{ name: 'memo', widget: 'string', required: false, default: 'none' }],
    },
  ],
};

const PEOPLE = {
  name: 'people',
  folder: 'content/people',
  create: true,
  slug: '{{name}}',
  fields: [{ name: 'name', widget: 'string' }],
};

const CONFIG = {
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
  collections: [COLLECTION, PEOPLE],
};

/** @type {Record<string, string>} */
const FILES = {
  'content/application/alpha/index.en.md': '---\ntitle: Alpha\n---\n',
  'content/application/alpha/index.fr.md': '---\ntitle: Alfa\n---\n',
  'content/application/alpha/validity.en.yaml': 'office: Geneva\nphoto: seal.png\ncode: abc\n',
  'content/application/alpha/validity.fr.yaml': 'office: Genève\nphoto: seal.png\n',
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
 * Find a main entry.
 * @param {string} slug Slug.
 * @returns {any} Entry.
 */
const mainEntry = (slug) =>
  allEntries.current.find(
    ({ slug: s, locales }) => s === slug && !!locales.en?.path.endsWith('/index.en.md'),
  );

/**
 * Open an entry in the editor.
 * @param {string} [slug] Slug of an existing entry. A new entry if omitted.
 * @returns {{ entryDraft: EntryDraftState, draft: any }} Editor state and main draft.
 */
const open = (slug) => {
  const entryDraft = new EntryDraftState();

  const draft = createDraft({
    entryDraft,
    collection: /** @type {any} */ (getCollection('application')),
    originalEntry: slug ? mainEntry(slug) : undefined,
  });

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
  // The editor marks the main draft along with the one being edited
  getHostDraft(draft).interacted = true;
  (draft.currentValues.en ?? draft.currentValues._default)[key] = value;
};

/**
 * Change the slug of an existing entry.
 * @param {any} draft Draft.
 * @param {string} slug Slug.
 */
const rename = (draft, slug) => {
  draft.interacted = true;
  draft.currentSlugs = { _: slug };
};

/**
 * Get what has been committed.
 * @returns {{ changes: Record<string, any>, args: any }} Changes keyed by path, and arguments.
 */
const committed = () => {
  const [args] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));

  return {
    changes: Object.fromEntries(args.changes.map((/** @type {any} */ c) => [c.path, c])),
    args,
  };
};

/**
 * Add an asset stored next to an entry.
 * @param {string} path File path.
 */
const addAsset = (path) => {
  allAssets.current = [
    ...allAssets.current,
    /** @type {any} */ ({
      path,
      name: path.split('/').pop(),
      sha: path,
      size: 1,
      kind: 'image',
      file: new File(['x'], 'x.png'),
      folder: {
        collectionName: 'application',
        internalPath: 'content/application',
        publicPath: '',
        entryRelative: true,
        hasTemplateTags: false,
      },
    }),
  ];
};

/**
 * Set up the site.
 * @param {Record<string, string>} [files] Files.
 */
const setUp = async (files = FILES) => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig(/** @type {any} */ (CONFIG));
  expect(cmsConfigErrors.current).toEqual([]);
  cmsConfigVersion.current = 'v1';
  user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
  allAssets.current = [];
  backups.clear();
  setEntries([]);
  await load(files);
  selectedCollection.current = getCollection('application');
  vi.mocked(saveChanges).mockClear();
  // The blob URLs of the environment don’t look like a browser’s
  vi.spyOn(URL, 'createObjectURL').mockImplementation(
    () => `blob:${window.location.origin}/${crypto.randomUUID()}`,
  );
};

const DIR = 'content/application';

describe('companion files: rename', () => {
  beforeEach(() => setUp());

  test('moves every existing file, without creating a missing one', async () => {
    addAsset(`${DIR}/alpha/seal.png`);

    const { draft } = open('alpha');

    rename(draft, 'beta');
    await saveEntry({ draft });

    const { changes, args } = committed();

    expect(Object.keys(changes).sort()).toEqual([
      `${DIR}/beta/index.en.md`,
      `${DIR}/beta/index.fr.md`,
      `${DIR}/beta/seal.png`,
      `${DIR}/beta/validity.en.yaml`,
      `${DIR}/beta/validity.fr.yaml`,
    ]);
    expect(changes[`${DIR}/beta/validity.en.yaml`]).toMatchObject({
      action: 'move',
      previousPath: `${DIR}/alpha/validity.en.yaml`,
    });
    expect(changes[`${DIR}/beta/validity.fr.yaml`].data).toContain('office: Genève');
    expect(changes[`${DIR}/beta/seal.png`].previousPath).toBe(`${DIR}/alpha/seal.png`);
    expect(args.savingEntries).toHaveLength(2);
  });

  test('keeps edits made to a companion file', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'validity'), 'office', 'Basel');
    rename(draft, 'beta');
    await saveEntry({ draft });
    expect(committed().changes[`${DIR}/beta/validity.en.yaml`].data).toContain('office: Basel');
  });

  test('moves a file someone else has changed or added, as it is stored now', async () => {
    const { draft } = open('alpha');

    rename(draft, 'beta');
    await load({
      ...FILES,
      [`${DIR}/alpha/validity.en.yaml`]: 'office: Zug\n',
      [`${DIR}/alpha/notes.md`]: '---\nmemo: theirs\n---\n',
    });
    await saveEntry({ draft, overwrite: true });

    const { changes } = committed();

    expect(changes[`${DIR}/beta/validity.en.yaml`].data).toContain('office: Zug');
    expect(changes[`${DIR}/beta/notes.md`]).toMatchObject({
      action: 'move',
      previousPath: `${DIR}/alpha/notes.md`,
    });
    expect(changes[`${DIR}/beta/notes.md`].data).toContain('memo: theirs');
  });

  test('writes edits to a file someone else has added', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'notes'), 'memo', 'mine');
    rename(draft, 'beta');
    await load({ ...FILES, [`${DIR}/alpha/notes.md`]: '---\nmemo: theirs\n---\n' });
    await saveEntry({ draft, overwrite: true });
    expect(committed().changes[`${DIR}/beta/notes.md`].data).toContain('memo: mine');
  });

  test('rewrites references held by another entry’s companion file', async () => {
    await load({
      ...FILES,
      [`${DIR}/alpha/validity.en.yaml`]: 'office: Geneva\nrelated: alpha\n',
      [`${DIR}/gamma/index.en.md`]: '---\ntitle: Gamma\n---\n',
      [`${DIR}/gamma/validity.en.yaml`]: 'office: Bern\nrelated: alpha\n',
    });

    const { draft } = open('alpha');

    rename(draft, 'beta');
    await saveEntry({ draft });

    const { changes, args } = committed();

    expect(changes[`${DIR}/gamma/validity.en.yaml`].data).toContain('related: beta');
    expect(args.changes.filter((/** @type {any} */ { path }) => path.includes('alpha'))).toEqual(
      [],
    );
  });

  test('reports a failure to move the assets', async () => {
    addAsset(`${DIR}/alpha/seal.png`);

    const { draft } = open('alpha');

    rename(draft, 'beta');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.defineProperty(allAssets.current[0], 'path', {
      // eslint-disable-next-line jsdoc/require-jsdoc
      get: () => {
        throw new Error('broken');
      },
    });
    await expect(saveEntry({ draft })).rejects.toThrow('saving_failed');
  });

  test('writes the files anew when someone else has deleted the entry', async () => {
    const { draft } = open('alpha');

    rename(draft, 'beta');
    await load({});
    await saveEntry({ draft, overwrite: true });

    const { changes } = committed();

    expect(Object.keys(changes).sort()).toEqual([
      `${DIR}/beta/index.en.md`,
      `${DIR}/beta/index.fr.md`,
      `${DIR}/beta/validity.en.yaml`,
      `${DIR}/beta/validity.fr.yaml`,
    ]);
    expect(changes[`${DIR}/beta/validity.en.yaml`].action).toBe('create');
  });
});

describe('companion files: delete', () => {
  beforeEach(() => setUp());

  test('deletes every file in one commit, counting entries', async () => {
    const entry = mainEntry('alpha');

    await deleteEntries([entry]);

    const { changes } = committed();

    expect(Object.keys(changes).sort()).toEqual(Object.keys(FILES).sort());
    expect(allEntries.current).toEqual([]);
  });

  test('covers the assets only the companion files have', async () => {
    addAsset(`${DIR}/alpha/seal.png`);

    const entry = mainEntry('alpha');
    const collectionName = 'application';

    const paths = getEntriesRelativeAssets({ entries: [entry], collectionName })
      .flat()
      .map(({ path }) => path);

    expect(paths).toEqual([`${DIR}/alpha/seal.png`]);
    expect(
      getAssociatedAssets({ entry, collectionName, relative: true, mainFileOnly: true }).map(
        ({ path }) => path,
      ),
    ).toEqual([`${DIR}/alpha/seal.png`]);
  });

  test('leaves an asset another entry’s companion file uses', async () => {
    await load({
      ...FILES,
      [`${DIR}/alpha/validity.en.yaml`]: 'office: Geneva\nphoto: ../gamma/seal.png\n',
      [`${DIR}/alpha/validity.fr.yaml`]: 'office: Genève\nphoto: ../gamma/seal.png\n',
      [`${DIR}/gamma/index.en.md`]: '---\ntitle: Gamma\n---\n',
      [`${DIR}/gamma/validity.en.yaml`]: 'office: Bern\nphoto: seal.png\n',
    });
    addAsset(`${DIR}/gamma/seal.png`);

    const assets = getEntriesRelativeAssets({
      entries: [mainEntry('alpha')],
      collectionName: 'application',
    });

    expect(assets).toEqual([[]]);
  });

  test('doesn’t rewrite references in the companion files being deleted', async () => {
    await load({
      ...FILES,
      [`${DIR}/alpha/validity.en.yaml`]: 'office: Geneva\nowner: ann\n',
      'content/people/ann.md': '---\nname: ann\n---\n',
    });

    const collection = /** @type {any} */ (getCollection('people'));
    const ann = allEntries.current.find(({ slug }) => slug === 'ann');

    expect(
      planCascadeDelete({ collection, entries: [/** @type {any} */ (ann)] }).targets,
    ).toHaveLength(1);
  });

  test('counts the files of an entry as one', () => {
    const entry = mainEntry('alpha');
    const [companion] = getExistingCompanionFileEntries('application', [entry]);

    expect(countEntries([entry, companion])).toBe(1);
    expect(countEntries([companion])).toBe(1);
  });

  test('counts entries in the result of a bulk rewrite', async () => {
    const entry = mainEntry('alpha');
    const [companion] = getExistingCompanionFileEntries('application', [entry]);

    const count = await saveEntryUpdates({
      changes: [{ action: 'update', slug: 'alpha', path: 'x', data: '' }],
      savingEntries: [entry, companion],
      collection: /** @type {any} */ (getCollection('application')),
    });

    expect(count).toBe(1);
  });
});

describe('companion files: duplicate', () => {
  beforeEach(() => setUp());

  test('copies the values of every file', async () => {
    addAsset(`${DIR}/alpha/seal.png`);

    const { entryDraft, draft } = open('alpha');

    draft.activeFile = 'validity';

    const next = /** @type {any} */ (await duplicateDraft(entryDraft));
    const validity = file(next, 'validity');

    expect(next.activeFile).toBe('validity');
    expect(next.isNew).toBe(true);
    expect(validity.isNew).toBe(true);
    expect(validity.originalEntry).toBeUndefined();
    expect(validity.currentValues.fr.office).toBe('Genève');
    expect(validity.currentValues.en.code).not.toBe('abc');
    expect(Object.keys(validity.files)).toHaveLength(1);
    expect(Object.values(validity.slugEditor)).not.toContain(true);
    expect(getHostDraft(validity)).toStrictEqual(next);
    expect(validity.pendingEntries).toStrictEqual(next.pendingEntries);
    // A file the original doesn’t have starts from its defaults
    expect(file(next, 'notes').currentValues._default.memo).toBe('none');

    type(next, 'title', 'Copy');
    await saveEntry({ draft: next });

    const { changes } = committed();

    expect(Object.keys(changes).sort()).toEqual(
      expect.arrayContaining([
        `${DIR}/copy/index.en.md`,
        `${DIR}/copy/seal.png`,
        `${DIR}/copy/validity.en.yaml`,
        `${DIR}/copy/validity.fr.yaml`,
        `${DIR}/copy/notes.md`,
      ]),
    );
    expect(changes[`${DIR}/copy/validity.en.yaml`].data).toContain('photo: seal.png');
  });

  test('is dropped when aborted while copying', async () => {
    const { entryDraft } = open('alpha');
    const controller = new AbortController();
    const promise = duplicateDraft(entryDraft, { signal: controller.signal });

    queueMicrotask(() => controller.abort());
    expect(await promise).toBeUndefined();
  });
});

describe('companion files: backups', () => {
  beforeEach(() => setUp());

  /**
   * Restore the backup of an entry into a new draft.
   * @param {string} [slug] Slug.
   * @returns {Promise<any>} Draft.
   */
  const restore = async (slug) => {
    const { draft } = open(slug);

    await restoreBackupIfNeeded({ draft, confirmed: true });

    return draft;
  };

  test('backs up and restores a change made to a companion file only', async () => {
    const { draft } = open('alpha');
    const url = `blob:${window.location.origin}/00000000-0000-0000-0000-000000000001`;

    type(file(draft, 'validity'), 'office', 'Basel');
    file(draft, 'validity').files[url] = { file: new NodeFile(['x'], 'new.png') };
    type(file(draft, 'validity'), 'photo', url);
    await saveBackup(draft);

    const [backup] = [...backups.values()];

    expect(backup.companionFiles.map((/** @type {any} */ f) => f.name)).toEqual(['validity']);

    const restored = await restore('alpha');

    expect(file(restored, 'validity').currentValues.en.office).toBe('Basel');
    expect(Object.keys(file(restored, 'validity').files)).toHaveLength(1);
    expect(file(restored, 'validity').pendingEntries).toStrictEqual(restored.pendingEntries);
    expect(restored.interacted).toBe(true);

    await saveEntry({ draft: restored });
    expect(backups.size).toBe(0);
  });

  test('keeps a backup of every file of a new entry, and drops it once unchanged', async () => {
    const { draft } = open();

    type(draft, 'title', 'New');
    await saveBackup(draft);
    expect([...backups.values()][0].companionFiles).toHaveLength(2);
  });

  test('restores a backup without companion files, or with one that’s gone', async () => {
    const { draft } = open('alpha');

    type(draft, 'title', 'Edited');
    await saveBackup(draft);

    const [backup] = [...backups.values()];

    expect(backup.companionFiles).toBeUndefined();
    expect((await restore('alpha')).currentValues.en.title).toBe('Edited');

    backup.companionFiles = [{ name: 'gone' }];
    expect((await restore('alpha')).currentValues.en.title).toBe('Edited');

    // The configuration has changed since the backup was made
    cmsConfigVersion.current = 'v2';

    const { draft: next } = open('alpha');
    const promise = restoreBackupIfNeeded({ draft: next, confirmed: true });

    await vi.waitFor(() => expect(restoreDialogState.current.show).toBe(true));
    expect(restoreDialogState.current.outdated).toBe(true);
    restoreDialogState.current.resolve?.(true);
    await promise;
    expect(next.currentValues.en.title).toBe('Edited');
  });

  test('adapts the companion files to a changed configuration', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'validity'), 'office', 'Basel');
    await saveBackup(draft);

    const [backup] = [...backups.values()];

    backup.companionFiles.push({ ...backup.companionFiles[0], name: 'gone' });
    cmsConfigVersion.current = 'v2';

    const { draft: next } = open('alpha');
    const promise = restoreBackupIfNeeded({ draft: next, confirmed: true });

    await vi.waitFor(() => expect(restoreDialogState.current.show).toBe(true));
    restoreDialogState.current.resolve?.(true);
    await promise;
    expect(file(next, 'validity').currentValues.en.office).toBe('Basel');
  });

  test('flags a file someone else has added since the backup', async () => {
    const { draft } = open('alpha');

    type(file(draft, 'notes'), 'memo', 'mine');
    await saveBackup(draft);
    await load({ ...FILES, [`${DIR}/alpha/notes.md`]: '---\nmemo: theirs\n---\n' });

    const restored = await restore('alpha');

    expect(file(restored, 'notes').originalEntry).toBeUndefined();
    await expect(saveEntry({ draft: restored })).rejects.toThrow();
  });
});

describe('restoring a backup of a changed entry', () => {
  beforeEach(() => setUp());

  test('keeps the versions the edits were made to, so saving asks first', async () => {
    const { draft } = open('alpha');

    type(draft, 'title', 'Mine');
    type(file(draft, 'validity'), 'office', 'Basel');
    await saveBackup(draft);
    await load({
      ...FILES,
      [`${DIR}/alpha/index.en.md`]: '---\ntitle: Theirs\n---\n',
      [`${DIR}/alpha/validity.en.yaml`]: 'office: Zug\n',
    });

    const { draft: restored } = open('alpha');

    await restoreBackupIfNeeded({ draft: restored, confirmed: true });

    expect(restored.originalEntry.locales.en.content.title).toBe('Alpha');
    expect(file(restored, 'validity').originalEntry.locales.en.content.office).toBe('Geneva');
    await expect(saveEntry({ draft: restored })).rejects.toThrow();
    expect(saveChanges).not.toHaveBeenCalled();
  });
});

describe('companion files: entries created from a Relation field', () => {
  beforeEach(() => setUp());

  test('are saved with the entry, whichever file refers to them', async () => {
    const { draft } = open('alpha');
    const validity = file(draft, 'validity');
    const host = getQuickAddHost(validity);

    expect(host.collectionName).toBe('application');
    expect(host.entryIds).toEqual([draft.id]);

    const quickAdd = createDraft({
      entryDraft: new EntryDraftState(),
      collection: /** @type {any} */ (getCollection('people')),
    });

    type(quickAdd, 'name', 'bob');

    const pending = await createPendingEntry({
      draft: quickAdd,
      parentDraft: validity,
      fieldConfig: /** @type {any} */ (COMPANION.fields[2]),
    });

    addPendingEntries(validity, [pending]);
    expect(draft.pendingEntries).toHaveLength(1);
    validity.interacted = true;
    validity.currentValues.en.owner = 'bob';
    expect(getReferencedPendingEntrySetOfFiles(draft).size).toBe(1);

    await saveEntry({ draft });
    expect(Object.keys(committed().changes)).toContain('content/people/bob.md');
  });
});
