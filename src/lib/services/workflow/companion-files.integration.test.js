// @vitest-environment happy-dom
/**
 * The `companion_files` option with Editorial Workflow: the files of an entry share one pull
 * request.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetUsedEntries } from '$lib/services/assets/details';
import { allAssetFolders } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import {
  getCompanionFileEntries,
  getExistingCompanionFileEntries,
} from '$lib/services/contents/collection/companions';
import {
  _resetEntriesByCollectionCache,
  getEntriesByCollection,
} from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import {
  allUnpublishedEntries,
  getPublishedVersion,
  isWorkflowDraft,
} from '$lib/services/workflow';
import { getFileCollections } from '$lib/services/workflow/change-set-stages';
import { getChangeSetContents } from '$lib/services/workflow/change-sets';
import { detectWorkflowConflict } from '$lib/services/workflow/conflict';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { getExternallyReviewedChanges } from '$lib/services/workflow/external-review';
import { loadUnpublishedEntries, reloadUnpublishedEntries } from '$lib/services/workflow/load';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { deleteWorkflowEntry } from '$lib/services/workflow/removal';
import { getReviewFiles } from '$lib/services/workflow/reviews/files';
import { getFieldTarget } from '$lib/services/workflow/reviews/view';
import { settlePublishedEntry } from '$lib/services/workflow/unpublished-store';
import { validateWorkflowEntry } from '$lib/services/workflow/validate';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const { service } = vi.hoisted(() => ({
  service: {
    savePullRequest: vi.fn(),
    fetchPullRequests: /** @type {any} */ (undefined),
    updateStatus: vi.fn(),
    fetchBranchHead: vi.fn(),
  },
}));

vi.mock('$lib/services/backends', async (importOriginal) => ({
  ...(await importOriginal()),
  backend: { current: { workflow: service, repository: {} } },
}));
vi.mock('$lib/services/workflow/service', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getWorkflowService: () => service,
}));
vi.mock('$lib/services/workflow/operations', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  saveWorkflowChanges: async (/** @type {any} */ args) =>
    (await import('$lib/services/workflow/save')).saveWorkflowChanges(args),
  // eslint-disable-next-line jsdoc/require-jsdoc
  buildRenameChanges: async (/** @type {any} */ args) =>
    (await import('$lib/services/workflow/rename-changes')).buildRenameChanges(args),
  reloadUnpublishedEntries: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/backup/storage', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  isBackupAvailable: () => false,
  putBackup: vi.fn(),
  getBackup: vi.fn(async () => null),
  deleteBackup: vi.fn(),
}));

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'application',
      folder: 'content/application',
      path: '{{slug}}/index',
      create: true,
      delete: true,
      media_folder: '',
      public_folder: '',
      i18n: true,
      fields: [{ name: 'title', widget: 'string', i18n: true }],
      companion_files: [
        {
          name: 'validity',
          path: '{{slug}}/validity',
          extension: 'yaml',
          format: 'yaml',
          i18n: true,
          fields: [
            { name: 'office', widget: 'string', i18n: true },
            { name: 'photo', widget: 'image', required: false, i18n: 'duplicate' },
          ],
        },
        {
          name: 'notes',
          path: '{{slug}}/notes',
          fields: [{ name: 'memo', widget: 'string', required: false }],
        },
      ],
    },
  ],
};

const DIR = 'content/application';

/** @type {Record<string, string>} */
const PUBLISHED = {
  [`${DIR}/alpha/index.en.md`]: '---\ntitle: Alpha\n---\n',
  [`${DIR}/alpha/index.fr.md`]: '---\ntitle: Alfa\n---\n',
  [`${DIR}/alpha/validity.en.yaml`]: 'office: Geneva\n',
  [`${DIR}/alpha/validity.fr.yaml`]: 'office: Genève\n',
  [`${DIR}/beta/index.en.md`]: '---\ntitle: Beta\n---\n',
};

/** @type {Record<string, string>} */
const PUBLISHED_BETA = {
  [`${DIR}/beta/index.fr.md`]: '---\ntitle: Bêta\n---\n',
  [`${DIR}/beta/validity.en.yaml`]: 'office: Basel\n',
  [`${DIR}/beta/validity.fr.yaml`]: 'office: Bâle\n',
};

/**
 * Make a file list item as a backend does.
 * @param {string} path Path.
 * @param {string} text Text.
 * @returns {any} Item.
 */
const toItem = (path, text) => ({
  path,
  name: path.split('/').pop(),
  sha: `${path}:${text}`,
  size: text.length,
});

/**
 * Load the published files.
 * @param {Record<string, string>} files Files.
 */
const load = async (files) => {
  const { entryFiles } = createFileList(
    Object.entries(files).map(([path, text]) => toItem(path, text)),
  );

  const { entries } = await prepareEntries(
    entryFiles.map((file) => ({ ...file, text: files[file.path] })),
  );

  setEntries(entries);
  _resetEntriesByCollectionCache();
};

/**
 * Make a pull request.
 * @param {string} slug Slug the branch is named after.
 * @param {Record<string, string | null>} files Text of each file, or `null` for a deleted one.
 * @param {Record<string, string>} [renames] Previous path of each renamed file.
 * @returns {any} Pull request.
 */
const toPullRequest = (slug, files, renames = {}) => ({
  number: 1,
  branch: `cms/application/${slug}`,
  headSHA: 'head',
  status: 'draft',
  files: Object.entries(files).map(([path, text]) =>
    text === null
      ? { path, name: path.split('/').pop(), sha: '', size: 0, deleted: true }
      : { ...toItem(path, text), text, previousPath: renames[path] },
  ),
});

/**
 * Get the values of the companion files of an entry.
 * @param {any} entry Entry.
 * @returns {Record<string, any>} Content of each locale of the `validity` file.
 */
const getValidity = (entry) =>
  Object.fromEntries(
    Object.entries(getCompanionFileEntries('application', entry)[0].entry?.locales ?? {}).map(
      ([locale, { content }]) => [locale, content.office],
    ),
  );

/**
 * Convert a pull request and put its entries in the store.
 * @param {any} pullRequest Pull request.
 * @returns {Promise<any[]>} Entries.
 */
const open = async (pullRequest) => {
  const { entries } = await convertPullRequest(pullRequest);

  allUnpublishedEntries.current = entries;

  return entries;
};

/**
 * Open the editor on an entry.
 * @param {any} originalEntry Entry.
 * @returns {{ entryDraft: EntryDraftState, draft: any }} Draft.
 */
const edit = (originalEntry) => {
  const entryDraft = new EntryDraftState();

  createDraft({
    entryDraft,
    collection: /** @type {any} */ (getCollection('application')),
    originalEntry,
  });

  return { entryDraft, draft: entryDraft.current };
};

/**
 * Get the draft of the `validity` file.
 * @param {any} draft Main draft.
 * @returns {any} Draft.
 */
const validityDraft = (draft) => draft.companionFiles[0].draft;

/**
 * Get the paths written and removed by the last commit.
 * @returns {string[]} Actions and paths.
 */
const getCommitted = () =>
  service.savePullRequest.mock.lastCall?.[0].changes.map(
    (/** @type {any} */ { action, path }) => `${action} ${path}`,
  );

beforeEach(async () => {
  let head = 0;

  service.savePullRequest.mockImplementation(async ({ changes, branch, pullRequest }) => {
    head += 1;

    return {
      commit: { sha: `commit-${head}`, date: new Date(), files: {} },
      pullRequest: pullRequest ?? { number: 1, branch, status: 'draft', files: [], headSHA: '' },
      changes,
    };
  });
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig(/** @type {any} */ (CONFIG));
  expect(cmsConfigErrors.current).toEqual([]);
  cmsConfigVersion.current = 'x';
  user.account = /** @type {any} */ ({ name: 'Tester' });
  selectedCollection.current = getCollection('application');
  allUnpublishedEntries.current = [];
  allAssets.current = [];
  await load(PUBLISHED);
});

describe('reading a pull request', () => {
  test('keeps the entry of the branch on the board with a new entry riding along', async () => {
    const [entry, ...others] = await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n',
        [`${DIR}/gamma/index.en.md`]: '---\ntitle: Gamma\n---\n',
      }),
    );

    expect([entry.slug, ...others.map(({ slug }) => slug)]).toEqual(['alpha', 'gamma']);
    expect(getValidity(entry)).toEqual({ en: 'Bern', fr: 'Genève' });
  });

  test('shows the main entry of a pull request changing only a companion file', async () => {
    const [entry, ...others] = await open(
      toPullRequest('alpha', { [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n' }),
    );

    expect(others).toEqual([]);
    expect(entry.slug).toBe('alpha');
    expect(entry.locales.en.content.title).toBe('Alpha');
    expect(entry.workflow.collectionName).toBe('application');
    expect(entry.workflow.companions).toBeUndefined();
    expect(getValidity(entry)).toEqual({ en: 'Bern', fr: 'Genève' });
    // The other file stays as published
    expect(getCompanionFileEntries('application', entry)[1].entry).toBeUndefined();
    expect(
      await findUnexpectedChanges(entry, [
        { path: `${DIR}/alpha/validity.en.yaml`, status: 'modified', mode: '100644' },
      ]),
    ).toEqual([]);
    // A file that hasn’t been read isn’t accounted for
    expect(
      await findUnexpectedChanges(entry, [
        { path: `${DIR}/alpha/validity.fr.yaml`, status: 'modified', mode: '100644' },
        { path: `${DIR}/alpha/notes.md`, status: 'added', mode: '100644' },
        { path: `${DIR}/beta/validity.en.yaml`, status: 'removed' },
      ]),
    ).toEqual([`${DIR}/alpha/notes.md`, `${DIR}/beta/validity.en.yaml`]);
  });

  test('keeps a new entry along with all of its files', async () => {
    const [entry, ...others] = await open(
      toPullRequest('gamma', {
        [`${DIR}/gamma/index.en.md`]: '---\ntitle: Gamma\n---\n',
        [`${DIR}/gamma/validity.en.yaml`]: 'office: Basel\n',
        [`${DIR}/gamma/notes.md`]: '---\nmemo: Hi\n---\n',
        // Those of another entry are rewrites
        [`${DIR}/beta/notes.md`]: '---\nmemo: Yo\n---\n',
      }),
    );

    expect(others).toEqual([]);
    expect(getValidity(entry)).toEqual({ en: 'Basel' });
    expect(entry.workflow.companionFiles.map((/** @type {any} */ f) => f.name)).toEqual([
      'validity',
      'notes',
    ]);
  });

  // With another canonical slug, a file can be an entry of its own beside a published one, and has
  // the same slug if that one doesn’t have the locale
  test.each([
    ['changes', { [`${DIR}/beta/validity.en.yaml`]: 'office: Bern\n' }, 'modified'],
    ['adds a locale to', { [`${DIR}/beta/validity.fr.yaml`]: 'office: Berne\n' }, 'added'],
    ['deletes', { [`${DIR}/beta/notes.md`]: null }, 'removed'],
  ])(
    'refuses a new entry that %s the companion file of a published entry with the same slug',
    async (_label, files, status) => {
      const published = {
        ...PUBLISHED,
        [`${DIR}/beta/validity.en.yaml`]: 'office: Basel\n',
        [`${DIR}/beta/notes.md`]: '---\nmemo: Hi\n---\n',
      };

      const main = { [`${DIR}/beta/index.fr.md`]: '---\ntitle: Bonjour\ntranslationKey: x\n---\n' };
      const [path] = Object.keys(files);

      await load(published);

      const [entry, ...others] = await open(toPullRequest('hello', { ...main, ...files }));

      expect(others).toEqual([]);
      expect(entry.slug).toBe('beta');
      expect(getCompanionFileEntries('application', entry).map((file) => file.entry)).toEqual([
        undefined,
        undefined,
      ]);
      expect(
        await findUnexpectedChanges(entry, [
          { path: `${DIR}/beta/index.fr.md`, status: 'added', mode: '100644' },
          { path, status: /** @type {any} */ (status), mode: '100644' },
        ]),
      ).toEqual([path]);

      // Once both are published, the files are still those of the entry in the default locale
      await load({ ...main, ...published });

      const [beta, other] = ['en', 'fr'].map(
        (locale) =>
          /** @type {any} */ (
            allEntries.current.find(
              (e) => e.locales[locale]?.path === `${DIR}/beta/index.${locale}.md`,
            )
          ),
      );

      expect(Object.keys(other.locales)).toEqual(['fr']);
      expect(getExistingCompanionFileEntries('application', [other])).toEqual([]);
      expect(getExistingCompanionFileEntries('application', [beta])).toHaveLength(2);
    },
  );

  test('tells the files of two entries apart when a localized slug is that of the other', async () => {
    await load({
      [`${DIR}/about/index.en.md`]: '---\ntitle: A\ntranslationKey: a\n---\n',
      [`${DIR}/a-propos/index.fr.md`]: '---\ntitle: A\ntranslationKey: a\n---\n',
      [`${DIR}/over/index.en.md`]: '---\ntitle: B\ntranslationKey: b\n---\n',
      [`${DIR}/about/index.fr.md`]: '---\ntitle: B\ntranslationKey: b\n---\n',
      [`${DIR}/about/validity.fr.yaml`]: 'office: Berne\n',
    });

    const [about, over] = ['about', 'over'].map(
      (slug) =>
        /** @type {any} */ (
          allEntries.current.find((e) => e.locales.en?.path === `${DIR}/${slug}/index.en.md`)
        ),
    );

    expect(getValidity(about)).toEqual({});
    expect(getValidity(over)).toEqual({ fr: 'Berne' });

    const path = `${DIR}/about/validity.fr.yaml`;
    const [entry, ...others] = await open(toPullRequest('over', { [path]: 'office: Genève\n' }));

    expect(others).toEqual([]);
    expect(entry.slug).toBe('over');
    expect(getValidity(entry)).toEqual({ fr: 'Genève' });
    expect(
      await findUnexpectedChanges(entry, [{ path, status: 'modified', mode: '100644' }]),
    ).toEqual([]);
  });

  test.each([
    ['changed', PUBLISHED_BETA, 'modified'],
    ['added', {}, 'added'],
  ])(
    'refuses the companion file of another entry %s with a shared canonical slug',
    async (_label, published, status) => {
      await load({ ...PUBLISHED, ...published });

      const own = `${DIR}/alpha/validity.en.yaml`;
      const other = `${DIR}/beta/validity.fr.yaml`;

      const [entry] = await open(
        toPullRequest('alpha', {
          [own]: 'office: Bern\ntranslationKey: k\n',
          [other]: 'office: Berne\ntranslationKey: k\n',
        }),
      );

      expect(entry.slug).toBe('alpha');
      expect(getValidity(entry)).toEqual({ en: 'Bern', fr: 'Genève' });
      expect(
        await findUnexpectedChanges(entry, [
          { path: own, status: 'modified', mode: '100644' },
          { path: other, status: /** @type {any} */ (status), mode: '100644' },
        ]),
      ).toEqual([other]);
    },
  );

  test('refuses a file that can’t be read, rather than showing the published one', async () => {
    const [en, fr] = ['en', 'fr'].map((locale) => `${DIR}/alpha/validity.${locale}.yaml`);
    // The site can still be able to read the file
    const text = 'top: &a\n  self: *a\noffice: Hidden\n';

    vi.spyOn(console, 'error').mockImplementation(() => {});

    const [entry] = await open(toPullRequest('alpha', { [en]: 'office: Bern\n', [fr]: text }));

    expect(getValidity(entry)).toEqual({ en: 'Bern' });
    expect(
      await findUnexpectedChanges(entry, [
        { path: en, status: 'modified', mode: '100644' },
        { path: fr, status: 'modified', mode: '100644' },
      ]),
    ).toEqual([fr]);
  });

  test('finds the published files of a renamed entry', async () => {
    const [entry, ...others] = await open(
      toPullRequest(
        'alpha',
        {
          [`${DIR}/delta/index.en.md`]: '---\ntitle: Alpha\n---\n',
          [`${DIR}/delta/index.fr.md`]: '---\ntitle: Alfa\n---\n',
          [`${DIR}/delta/validity.en.yaml`]: 'office: Geneva\n',
          [`${DIR}/delta/validity.fr.yaml`]: 'office: Genève\n',
        },
        {
          [`${DIR}/delta/index.en.md`]: `${DIR}/alpha/index.en.md`,
          [`${DIR}/delta/index.fr.md`]: `${DIR}/alpha/index.fr.md`,
          [`${DIR}/delta/validity.en.yaml`]: `${DIR}/alpha/validity.en.yaml`,
          [`${DIR}/delta/validity.fr.yaml`]: `${DIR}/alpha/validity.fr.yaml`,
        },
      ),
    );

    expect(others).toEqual([]);
    expect(entry.slug).toBe('delta');

    const [version] = entry.workflow.companionFiles;

    expect(version.entry.id).toBe(
      getCompanionFileEntries(
        'application',
        allEntries.current.find(
          ({ slug, locales }) => slug === 'alpha' && 'fr' in locales && !!locales.fr.content.title,
        ) ?? entry,
      )[0].entry?.id ?? version.entry.id,
    );
    expect(version.previousPaths).toEqual([
      `${DIR}/alpha/validity.en.yaml`,
      `${DIR}/alpha/validity.fr.yaml`,
    ]);
    expect(getValidity(entry)).toEqual({ en: 'Geneva', fr: 'Genève' });

    settlePublishedEntry(entry, { deletion: false });

    const paths = allEntries.current.flatMap((e) => Object.values(e.locales).map((l) => l.path));

    expect(paths.filter((path) => path.startsWith(`${DIR}/alpha/`))).toEqual([]);
    expect(paths).toContain(`${DIR}/delta/validity.fr.yaml`);
    expect(allEntries.current.every((e) => !('workflow' in e))).toBe(true);
  });

  test('leaves out a companion file the pull request deletes', async () => {
    const [entry] = await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: null,
        [`${DIR}/alpha/validity.fr.yaml`]: null,
      }),
    );

    expect(entry.workflow.companionFiles).toMatchObject([{ name: 'validity', entry: undefined }]);
    expect(getValidity(entry)).toEqual({});
    settlePublishedEntry(entry, { deletion: false });
    expect(getValidity(allEntries.current.find(({ slug }) => slug === 'alpha'))).toEqual({});
  });

  test('takes the slug of another entry for a branch named otherwise', async () => {
    const [entry] = await open(
      toPullRequest('something', { [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n' }),
    );

    expect(entry.slug).toBe('alpha');
  });
});

describe('validation', () => {
  test('checks the companion files of an entry outside the editor', async () => {
    const [entry] = await open(
      toPullRequest('alpha', { [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n' }),
    );

    expect(await validateWorkflowEntry({ entry })).toBe(true);

    const [incomplete] = await open(
      toPullRequest('alpha', { [`${DIR}/alpha/validity.en.yaml`]: 'office: ""\n' }),
    );

    expect(await validateWorkflowEntry({ entry: incomplete })).toBe(false);
  });
});

describe('saving', () => {
  // eslint-disable-next-line jsdoc/require-jsdoc
  const published = () =>
    /** @type {any} */ (allEntries.current.find(({ slug }) => slug === 'alpha'));

  test('commits only the companion file changed, then keeps it on later saves', async () => {
    const { draft } = edit(published());

    validityDraft(draft).currentValues.en.office = 'Bern';

    const saved = /** @type {any} */ (await saveEntry({ draft }));

    expect(getCommitted()).toEqual([`update ${DIR}/alpha/validity.en.yaml`, expect.any(String)]);
    expect(saved.workflow.companionFiles).toMatchObject([{ name: 'validity', previousPaths: [] }]);
    expect(getValidity(saved)).toEqual({ en: 'Bern', fr: 'Genève' });
    expect(saved.locales.en.content.title).toBe('Alpha');
    expect(getValidity(published())).toEqual({ en: 'Geneva', fr: 'Genève' });

    const next = edit(saved).draft;

    expect(validityDraft(next).currentValues.en.office).toBe('Bern');
    next.currentValues.en.title = 'Alpha 2';

    const again = /** @type {any} */ (await saveEntry({ draft: next }));

    expect(getCommitted()).toEqual([
      `update ${DIR}/alpha/index.en.md`,
      `update ${DIR}/alpha/index.fr.md`,
    ]);
    expect(getValidity(again)).toEqual({ en: 'Bern', fr: 'Genève' });
  });

  test('tells a companion file is in a pull request, whatever the publish mode', async () => {
    const [collection] = CONFIG.collections;

    // Like an entry a contributor has edited in a collection that isn’t reviewed otherwise
    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [{ ...collection, publish_mode: 'simple' }],
      }),
    );
    await load(PUBLISHED);

    const { draft: unreviewed } = edit(allEntries.current.find(({ slug }) => slug === 'beta'));

    expect(isWorkflowDraft(unreviewed)).toBe(false);
    expect(isWorkflowDraft(validityDraft(unreviewed))).toBe(false);

    const [entry] = await open(
      toPullRequest('alpha', { [`${DIR}/alpha/index.en.md`]: '---\ntitle: Alpha 2\n---\n' }),
    );

    const { draft } = edit(entry);

    expect(isWorkflowDraft(draft)).toBe(true);
    // The pull request holds neither the published file nor the one that isn’t there yet
    expect(isWorkflowDraft(validityDraft(draft))).toBe(true);
    expect(isWorkflowDraft(draft.companionFiles[1].draft)).toBe(true);
  });

  test('writes the main file again when nothing has changed', async () => {
    const { draft } = edit(published());

    await saveEntry({ draft });
    expect(getCommitted()).toContain(`update ${DIR}/alpha/index.en.md`);
  });

  test('moves every file when the slug is changed in a pull request', async () => {
    const { draft } = edit(published());

    validityDraft(draft).currentValues.en.office = 'Bern';

    const saved = /** @type {any} */ (await saveEntry({ draft }));
    const next = edit(saved).draft;

    next.currentSlugs = { _: 'omega' };

    const renamed = /** @type {any} */ (await saveEntry({ draft: next }));

    expect(getCommitted()).toContain(`move ${DIR}/omega/validity.en.yaml`);
    expect(renamed.slug).toBe('omega');
    expect(renamed.workflow.companionFiles[0].previousPaths).toEqual([
      `${DIR}/alpha/validity.en.yaml`,
      `${DIR}/alpha/validity.fr.yaml`,
    ]);
  });

  test('tells a companion file has been changed in the pull request', async () => {
    const { draft } = edit(published());

    validityDraft(draft).currentValues.en.office = 'Bern';

    const saved = /** @type {any} */ (await saveEntry({ draft }));
    const next = edit(saved).draft;

    service.fetchBranchHead.mockResolvedValue('moved');
    expect(await detectWorkflowConflict(next)).toBeUndefined();

    const changed = await convertPullRequest(
      toPullRequest('alpha', { [`${DIR}/alpha/validity.en.yaml`]: 'office: Lugano\n' }),
    );

    allUnpublishedEntries.current = changed.entries;
    expect(await detectWorkflowConflict(next)).toMatchObject({ type: 'modified' });
  });

  test('removes every file through the pull request', async () => {
    const { draft } = edit(published());

    validityDraft(draft).currentValues.en.office = 'Bern';
    await saveEntry({ draft });
    service.updateStatus.mockImplementation(async (pr) => ({ ...pr, status: 'pending_deletion' }));

    const removed = /** @type {any} */ (
      await deleteWorkflowEntry(
        published(),
        /** @type {any} */ (getCollection('application')),
        undefined,
      )
    );

    expect(getCommitted()).toEqual([
      `delete ${DIR}/alpha/index.en.md`,
      `delete ${DIR}/alpha/index.fr.md`,
      `delete ${DIR}/alpha/validity.en.yaml`,
      `delete ${DIR}/alpha/validity.fr.yaml`,
    ]);
    expect(removed.workflow.companionFiles).toBeUndefined();
    expect(
      await findUnexpectedChanges(
        removed,
        getCommitted().map((c) => ({ path: c.split(' ')[1], status: 'removed' })),
      ),
    ).toEqual([]);
    settlePublishedEntry(removed, { deletion: true });
    expect(allEntries.current.map(({ slug }) => slug)).toEqual(['beta']);
  });
});

describe('keeping track', () => {
  test('counts the assets used by a companion file in a pull request', async () => {
    const asset = /** @type {any} */ ({
      path: `${DIR}/alpha/seal.png`,
      name: 'seal.png',
      sha: 'seal',
      size: 1,
      kind: 'image',
      folder: allAssetFolders.current.find(
        ({ collectionName, entryRelative }) => collectionName === 'application' && entryRelative,
      ),
    });

    allAssets.current = [asset];
    await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\nphoto: seal.png\n',
      }),
    );

    const entries = await getAssetUsedEntries(asset, { includeDrafts: true });

    expect(entries).toEqual(allUnpublishedEntries.current);
  });

  test('moves the assets of a companion file along with a renamed entry', async () => {
    const asset = /** @type {any} */ ({
      path: `${DIR}/alpha/seal.png`,
      name: 'seal.png',
      sha: 'seal',
      size: 1,
      kind: 'image',
      folder: allAssetFolders.current.find(
        ({ collectionName, entryRelative }) => collectionName === 'application' && entryRelative,
      ),
    });

    allAssets.current = [asset];

    const names = ['index.en.md', 'index.fr.md', 'validity.en.yaml', 'validity.fr.yaml'];

    const [entry] = await open(
      toPullRequest(
        'alpha',
        {
          ...Object.fromEntries(
            names.map((name) => [`${DIR}/delta/${name}`, PUBLISHED[`${DIR}/alpha/${name}`]]),
          ),
          // A file the published entry doesn’t have
          [`${DIR}/delta/notes.md`]: '---\nmemo: A\n---\n',
        },
        Object.fromEntries(names.map((name) => [`${DIR}/delta/${name}`, `${DIR}/alpha/${name}`])),
      ),
    );

    entry.workflow.pullRequest.files.push({ path: `${DIR}/delta/seal.png`, sha: 'seal' });

    expect(
      await findUnexpectedChanges(entry, [
        {
          path: `${DIR}/delta/seal.png`,
          previousPath: `${DIR}/alpha/seal.png`,
          status: 'renamed',
          mode: '100644',
        },
      ]),
    ).toEqual([]);
  });

  test('gives every changed file for a review', async () => {
    const [entry] = await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n',
        [`${DIR}/alpha/notes.md`]: '---\nmemo: A\n---\n',
      }),
    );

    const { draft } = edit(entry);
    const files = getReviewFiles({ draft, entry, publishedEntry: getPublishedVersion(entry) });

    expect(files.map(({ name }) => name)).toEqual(['', 'validity', 'notes']);
    expect(files.map(({ deleted }) => deleted)).toEqual([false, false, false]);
    expect(files[1].draft).toBe(validityDraft(draft));
    expect(files[1].from?.entry?.locales.en.content.office).toBe('Geneva');
    expect(files[1].to.entry?.locales.en.content.office).toBe('Bern');
    // A new file
    expect(files[2].from).toBeUndefined();
    expect(files[2].to.entry?.slug).toBe('alpha');

    // A comment on a field leads to the tab of its file
    const comment = { path: `${DIR}/alpha/validity.en.yaml`, locale: 'en', field: 'office' };

    expect(getFieldTarget(draft, comment)).toEqual({
      locale: 'en',
      keyPath: 'office',
      file: 'validity',
    });
    expect(getFieldTarget(draft, { ...comment, field: 'title' })).toBeUndefined();
  });

  test('gives a companion file the pull request deletes for a review', async () => {
    const [entry] = await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: null,
        [`${DIR}/alpha/validity.fr.yaml`]: null,
      }),
    );

    const { draft } = edit(entry);
    const files = getReviewFiles({ draft, entry, publishedEntry: getPublishedVersion(entry) });

    expect(files).toHaveLength(2);
    expect(files[1]).toMatchObject({ name: 'validity', deleted: true });
    expect(files[1].to.entry).toBeUndefined();
    expect(files[1].entry.locales.fr.path).toBe(`${DIR}/alpha/validity.fr.yaml`);
    // Without the companion files, there’s only the main one
    expect(
      getReviewFiles({
        draft: { ...draft, companionFiles: undefined },
        entry: { ...entry, workflow: { ...entry.workflow, companionFiles: undefined } },
        publishedEntry: undefined,
      }).map(({ name, from }) => [name, from]),
    ).toEqual([['', undefined]]);
  });

  test('gives a companion file without an entry that a new entry deletes for a review', async () => {
    const path = `${DIR}/gamma/validity.en.yaml`;

    await load({ ...PUBLISHED, [path]: 'office: Basel\n' });

    const [entry] = await open(
      toPullRequest('gamma', {
        [`${DIR}/gamma/index.en.md`]: '---\ntitle: Gamma\n---\n',
        [path]: null,
      }),
    );

    const { draft } = edit(entry);
    const files = getReviewFiles({ draft, entry, publishedEntry: getPublishedVersion(entry) });

    expect(files.map(({ name, deleted }) => [name, deleted])).toEqual([
      ['', false],
      ['validity', true],
    ]);
    expect(files[1].from?.entry?.locales.en.content.office).toBe('Basel');
  });

  test('refuses a companion file of the index file, which the editor doesn’t show', async () => {
    const [collection] = CONFIG.collections;
    const path = `${DIR}/_index/validity.en.yaml`;
    const index = `${DIR}/_index.en.md`;

    await initTestConfig(
      /** @type {any} */ ({ ...CONFIG, collections: [{ ...collection, index_file: true }] }),
    );
    selectedCollection.current = getCollection('application');
    await load({ ...PUBLISHED, [index]: '---\ntitle: Index\n---\n' });

    const [entry] = await open(
      toPullRequest('_index', {
        [index]: '---\ntitle: Index 2\n---\n',
        [path]: 'office: Bern\n',
      }),
    );

    expect(entry.workflow.companionFiles).toBeUndefined();
    expect(edit(entry).draft.companionFiles).toBeUndefined();
    expect(getExistingCompanionFileEntries('application', [entry])).toEqual([]);
    expect(
      await findUnexpectedChanges(entry, [
        { path: index, status: 'modified', mode: '100644' },
        { path, status: 'added', mode: '100644' },
      ]),
    ).toEqual([path]);
    // Nothing else in the pull request leaves nothing to publish
    expect(await open(toPullRequest('_index', { [path]: 'office: Bern\n' }))).toEqual([]);
  });

  test('ignores a branch named after the internal collection of a companion file', async () => {
    expect(
      await open({
        ...toPullRequest('alpha', { [`${DIR}/alpha/validity.en.yaml`]: 'office: Bern\n' }),
        branch: 'cms/application>validity/alpha',
      }),
    ).toEqual([]);
  });

  describe('with the `slug_field` option', () => {
    /**
     * Get the text of each file written by the last commit, and the previous path of each moved
     * asset.
     * @returns {{ texts: Record<string, string>, moves: string[][], uploads: string[] }} Changes.
     */
    const getWritten = () => {
      const { changes } = /** @type {any} */ (service.savePullRequest.mock.lastCall)[0];
      const written = changes.filter((/** @type {any} */ { action }) => action !== 'delete');
      /**
       * Check if a change is to an asset.
       * @param {any} change Change.
       * @returns {boolean} Result.
       */
      const isAsset = ({ path }) => path.endsWith('.png');

      return {
        texts: Object.fromEntries(
          written
            .filter((/** @type {any} */ change) => !isAsset(change))
            .map((/** @type {any} */ { path, data }) => [path, String(data)]),
        ),
        moves: written
          .filter((/** @type {any} */ change) => isAsset(change) && change.previousPath)
          .map((/** @type {any} */ { path, previousPath }) => [previousPath, path]),
        uploads: written
          .filter((/** @type {any} */ change) => isAsset(change) && !change.previousPath)
          .map((/** @type {any} */ { path }) => path),
      };
    };

    beforeEach(async () => {
      const [collection] = CONFIG.collections;
      const [validity] = collection.companion_files;
      const photo = { name: 'photo', widget: 'image', required: false, i18n: true };

      await initTestConfig(
        /** @type {any} */ ({
          ...CONFIG,
          collections: [
            {
              ...collection,
              slug: '{{title | localize}}',
              slug_field: true,
              preview_path: '{{slug}}',
              fields: [...collection.fields, photo],
              companion_files: [{ ...validity, fields: [validity.fields[0], photo] }],
            },
          ],
        }),
      );
      expect(cmsConfigErrors.current).toEqual([]);
      selectedCollection.current = getCollection('application');
      // Written before the option was turned on
      await load({
        [`${DIR}/alpha/index.en.md`]: '---\ntitle: Alpha\ntranslationKey: alpha\n---\n',
        [`${DIR}/alfa/index.fr.md`]:
          '---\ntitle: Alfa\nphoto: seal.png\ntranslationKey: alpha\n---\n',
        [`${DIR}/alpha/validity.en.yaml`]: 'office: Geneva\n',
        [`${DIR}/alfa/validity.fr.yaml`]: 'office: Genève\nphoto: seal.png\n',
      });

      const folder = allAssetFolders.current.find(
        ({ collectionName, entryRelative }) => collectionName === 'application' && entryRelative,
      );

      allAssets.current = /** @type {any} */ (
        ['alpha', 'alfa'].map((name) => ({
          path: `${DIR}/${name}/seal.png`,
          name: 'seal.png',
          sha: name,
          size: 1,
          kind: 'image',
          folder,
          file: new File([name], 'seal.png'),
        }))
      );
    });

    test('names every file and moved image after the same plan', async () => {
      const { draft } = edit(getEntriesByCollection('application')[0]);
      const validity = validityDraft(draft);
      const url = `blob:${window.location.origin}/00000000-0000-0000-0000-000000000001`;

      draft.currentValues.en.title = 'Alpha!';
      // Another image with the same name, which takes the first free one
      validity.files[url] = {
        file: new File(['new'], 'seal.png'),
        folder: allAssets.current[0].folder,
      };
      validity.currentValues.en.photo = url;
      await saveEntry({ draft });

      const { texts, moves, uploads } = getWritten();

      expect(uploads).toEqual([`${DIR}/alpha/seal-1.png`]);
      expect(moves).toEqual([[`${DIR}/alfa/seal.png`, `${DIR}/alpha/seal-2.png`]]);
      // The main file holds the localized slug, and follows the image renamed on the way
      expect(texts[`${DIR}/alpha/index.fr.md`]).toContain('slug: alfa');
      expect(texts[`${DIR}/alpha/index.fr.md`]).toContain('photo: seal-2.png');
      // The companion files have no slug
      expect(texts[`${DIR}/alpha/validity.en.yaml`]).toBe('office: Geneva\nphoto: seal-1.png\n');
      expect(texts[`${DIR}/alpha/validity.fr.yaml`]).toBe('office: Genève\nphoto: seal-2.png\n');
    });

    test('moves the main file along when only a companion file has been changed', async () => {
      const { draft } = edit(getEntriesByCollection('application')[0]);

      validityDraft(draft).currentValues.fr.office = 'Berne';

      const saved = await saveEntry({ draft });
      const { texts, moves } = getWritten();

      expect(Object.keys(texts).sort()).toEqual([
        `${DIR}/alpha/index.en.md`,
        `${DIR}/alpha/index.fr.md`,
        `${DIR}/alpha/validity.en.yaml`,
        `${DIR}/alpha/validity.fr.yaml`,
      ]);
      expect(moves).toEqual([[`${DIR}/alfa/seal.png`, `${DIR}/alpha/seal-1.png`]]);
      expect(getValidity(saved)).toEqual({ en: 'Geneva', fr: 'Berne' });
    });
  });

  test('keeps the ID of a new companion file when the pull request is read again', async () => {
    const main = { [`${DIR}/alpha/index.en.md`]: '---\ntitle: Alpha 2\n---\n' };
    let pullRequest = toPullRequest('alpha', main);

    service.fetchPullRequests = vi.fn(async () => [pullRequest]);
    await loadUnpublishedEntries(Promise.resolve([pullRequest]));

    /**
     * Read the pull request again with a new head, and get the ID of the file added to it.
     * @param {string} headSHA Head.
     * @returns {Promise<string | undefined>} ID.
     */
    const reread = async (headSHA) => {
      pullRequest = {
        ...toPullRequest('alpha', { ...main, [`${DIR}/alpha/notes.md`]: '---\nmemo: A\n---\n' }),
        headSHA,
      };
      await reloadUnpublishedEntries({ fresh: true });

      return allUnpublishedEntries.current[0].workflow.companionFiles?.[0].entry?.id;
    };

    const first = await reread('second');

    expect(first).toBeDefined();
    expect(await reread('third')).toBe(first);
  });

  test('saves a new entry to its pull request again', async () => {
    const entryDraft = new EntryDraftState();

    createDraft({ entryDraft, collection: /** @type {any} */ (getCollection('application')) });

    const draft = /** @type {any} */ (entryDraft.current);

    draft.currentValues.en.title = 'Gamma';
    draft.currentValues.fr.title = 'Gamma';
    validityDraft(draft).currentValues.en.office = 'Bern';
    validityDraft(draft).currentValues.fr.office = 'Berne';

    const saved = /** @type {any} */ (await saveEntry({ draft }));
    const next = edit(saved).draft;

    validityDraft(next).currentValues.en.office = 'Basel';

    const again = /** @type {any} */ (await saveEntry({ draft: next }));

    expect(getValidity(again)).toEqual({ en: 'Basel', fr: 'Berne' });
    expect(
      again.workflow.companionFiles.every((/** @type {any} */ f) => !f.previousPaths.length),
    ).toBe(true);
  });

  test('saves a companion file deleted in the pull request, or not published yet', async () => {
    await open(
      toPullRequest('alpha', {
        [`${DIR}/alpha/validity.en.yaml`]: null,
        [`${DIR}/alpha/validity.fr.yaml`]: null,
        [`${DIR}/beta/notes.md`]: null,
      }),
    );

    expect(
      await findUnexpectedChanges(allUnpublishedEntries.current[0], [
        { path: `${DIR}/alpha/validity.en.yaml`, status: 'removed' },
        // Not published, so nothing is removed
        { path: `${DIR}/beta/notes.md`, status: 'removed' },
      ]),
    ).toEqual([`${DIR}/beta/notes.md`]);

    const { draft } = edit(allUnpublishedEntries.current[0]);
    const notes = draft.companionFiles[1].draft;

    draft.interacted = true;
    notes.interacted = true;
    notes.currentValues._default.memo = 'New';

    const saved = /** @type {any} */ (await saveEntry({ draft }));

    expect(getCommitted()).toContain(`create ${DIR}/alpha/notes.md`);
    expect(saved.workflow.companionFiles).toMatchObject([
      { name: 'validity', entry: undefined },
      { name: 'notes', previousPaths: [] },
    ]);
  });

  test('removes a companion file along with the only locale it has', async () => {
    const [collection] = CONFIG.collections;

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [{ ...collection, slug: '{{title | localize}}' }],
      }),
    );
    await load({
      [`${DIR}/hello/index.en.md`]: '---\ntitle: Hello\ntranslationKey: hello\n---\n',
      [`${DIR}/bonjour/index.fr.md`]: '---\ntitle: Bonjour\ntranslationKey: hello\n---\n',
      [`${DIR}/bonjour/validity.fr.yaml`]: 'office: Berne\n',
    });

    const path = `${DIR}/bonjour/validity.fr.yaml`;

    const { draft } = edit(
      allEntries.current.find(({ locales }) => locales.en?.path === `${DIR}/hello/index.en.md`),
    );

    draft.interacted = true;
    draft.currentLocales.fr = false;

    const saved = /** @type {any} */ (await saveEntry({ draft }));

    expect(getCommitted()).toContain(`delete ${path}`);
    expect(saved.workflow.companionFiles).toMatchObject([
      { name: 'validity', entry: undefined, previousPaths: [path] },
    ]);
    // It can be published before the pull request is read again
    expect(await findUnexpectedChanges(saved, [{ path, status: 'removed' }])).toEqual([]);
  });
});

describe('change sets and external review', () => {
  test('counts a companion file as its entry’s', () => {
    const path = `${DIR}/alpha/validity.en.yaml`;

    expect(getFileCollections(path)[0].collection.name).toBe('application');

    const contents = getChangeSetContents([/** @type {any} */ ({ path })], allEntries.current);

    expect(contents.entries).toHaveLength(1);
    expect(contents.entries[0].path).toBe('/collections/application/entries/alpha/index');
    expect(contents.others).toEqual([]);
    expect(
      getExternallyReviewedChanges({
        changes: [{ action: 'update', path, slug: 'alpha' }],
        ownName: 'application',
        ownPaths: [],
      }),
    ).toEqual([]);
  });
});
