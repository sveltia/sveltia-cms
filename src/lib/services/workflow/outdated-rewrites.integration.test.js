// @vitest-environment happy-dom
/**
 * Bringing the rewrites of other entries in a pull request up to date before publishing, through
 * the real save, publish check and publish. Only the backend and the file cache are faked, over an
 * in-memory history of the configured branch.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { updateSlugs } from '$lib/services/contents/editor/slug';
import { prepareEntries } from '$lib/services/contents/file/process';
import { fileStates } from '$lib/services/contents/file/state';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { publishWorkflowEntry } from '$lib/services/workflow/publish';
import { deleteWorkflowEntry } from '$lib/services/workflow/removal';
import { verifyReviewedEntry, verifyShownEntry } from '$lib/services/workflow/verify-entry';
import { initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { EntryDraft, UnpublishedEntry } from '$lib/types/private';
 */

const git = vi.hoisted(() => ({
  /** Files at each commit of the configured branch. */
  history: /** @type {Map<string, string>[]} */ ([]),
  /** Files on the workflow branch. */
  branch: /** @type {Map<string, string>} */ (new Map()),
  /** Files of the configured branch as the CMS has read them. */
  cache: new Map(),
  /** Commits made to the workflow branch. */
  commits: /** @type {any[][]} */ ([]),
  /** Commit the workflow branch was created from. */
  mergeBase: 0,
  /** File modes on the workflow branch, if not regular. */
  modes: new Map(),
  hooks: /** @type {any[]} */ ([]),
  workflow: /** @type {any} */ ({}),
  service: /** @type {any} */ ({}),
}));

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

vi.mock('$lib/services/api/events', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  callEventHooks: vi.fn(async (args) => {
    await Promise.all(git.hooks.map((hook) => hook(args)));
  }),
}));

// There’s no IndexedDB to keep the draft backups in
vi.mock('$lib/services/contents/draft/backup/storage', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getBackup: vi.fn(async () => undefined),
  deleteBackup: vi.fn(),
}));

vi.mock('$lib/services/deployments/resolve', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  followMergedCommit: vi.fn(),
}));

vi.mock('$lib/services/contents/file/text', () => ({
  /**
   * Read a published file from the fake cache.
   * @param {string} path Path.
   * @returns {Promise<string | undefined>} Text.
   */
  readFileText: async (path) => git.cache.get(path)?.text,
}));

// The chunk also has the components of the workflow, which are of no use here
vi.mock('$lib/chunks/workflow', async () => ({
  ...(await import('$lib/services/workflow/rename-changes')),
  ...(await import('$lib/services/workflow/save')),
}));

vi.mock('$lib/services/backends', () => ({
  backendName: { current: 'test-repo' },
  validBackendNames: ['test-repo'],
  unsupportedBackends: {},
  backend: { current: git.service },
}));

/**
 * Get the head commit of the configured branch.
 * @returns {Map<string, string>} Files.
 */
const getHead = () => /** @type {Map<string, string>} */ (git.history.at(-1));

Object.assign(git.workflow, {
  /**
   * Get the head commit of the branch.
   * @returns {Promise<string>} SHA.
   */
  fetchBranchHead: async () => `head-${git.commits.length}`,
  savePullRequest: vi.fn(async ({ changes, branch, pullRequest }) => {
    changes.forEach((/** @type {any} */ { action, path, previousPath, data }) => {
      if (previousPath) {
        git.branch.delete(previousPath);
      }

      if (action === 'delete') {
        git.branch.delete(path);
      } else {
        git.branch.set(path, data);
      }
    });

    git.commits.push(changes);

    return {
      commit: { sha: `head-${git.commits.length}`, date: new Date(), files: {} },
      pullRequest: pullRequest ?? { number: 1, branch, status: 'pending_review', files: [] },
    };
  }),
  fetchMergeState: vi.fn(async () => {
    const base = git.history[git.mergeBase];

    return {
      headSHA: `head-${git.commits.length}`,
      onConfiguredBranches: true,
      complete: true,
      mergeBaseSHA: `main-${git.mergeBase}`,
      files: [...new Set([...base.keys(), ...git.branch.keys()])]
        .filter((path) => base.get(path) !== git.branch.get(path))
        .map((path) => {
          if (!git.branch.has(path)) {
            return { path, status: 'removed' };
          }

          return {
            path,
            status: base.has(path) ? 'modified' : 'added',
            mode: git.modes.get(path) ?? '100644',
          };
        }),
    };
  }),
  /**
   * Compare the branch with the configured one.
   * @param {any} args Arguments.
   * @returns {Promise<{ identical: string[], missing: string[] }>} Paths.
   */
  fetchUnchangedPaths: async ({ paths }) => ({
    identical: paths.filter(
      (/** @type {string} */ path) =>
        git.branch.has(path) && getHead().get(path) === git.branch.get(path),
    ),
    missing: paths.filter(
      (/** @type {string} */ path) => !git.branch.has(path) && !getHead().has(path),
    ),
  }),
  updateStatus: vi.fn(async (pullRequest, status) => ({ ...pullRequest, status })),
  publish: vi.fn(),
});

Object.assign(git.service, {
  name: 'test-repo',
  isGit: true,
  workflow: git.workflow,
  /**
   * Get the head commit of the configured branch.
   * @returns {Promise<string>} SHA.
   */
  fetchBranchHeadSHA: vi.fn(async () => `main-${git.history.length - 1}`),
  fetchFilesAtCommit: vi.fn(async (sha, paths) =>
    paths.map((/** @type {string} */ path) =>
      git.history[Number(sha.replace('main-', ''))].get(path),
    ),
  ),
  fetchFileCommits: vi.fn(async (paths) =>
    git.history
      .map((files, index) => ({ files, index, sha: `main-${index}` }))
      .filter(({ files, index }) =>
        paths.some(
          (/** @type {string} */ path) => files.get(path) !== git.history[index - 1]?.get(path),
        ),
      )
      .reverse(),
  ),
});

const body = { name: 'body', widget: 'richtext', required: false };
const title = { name: 'title' };

/**
 * Create a Relation field.
 * @param {string} name Name.
 * @param {boolean} [required] Whether it’s required.
 * @returns {object} Field.
 */
const relation = (name, required = false) => ({
  name,
  widget: 'relation',
  collection: 'pages',
  value_field: '{{slug}}',
  required,
});

const CONFIG = {
  publish_mode: 'editorial_workflow',
  i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'pages',
      folder: 'pages',
      create: true,
      preview_path: 'pages/{{year}}/{{slug}}',
      preview_path_date_field: 'date',
      fields: [
        title,
        { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD' },
        relation('related'),
        body,
      ],
    },
    {
      name: 'site',
      i18n: true,
      files: [
        {
          name: 'news',
          file: 'news.{{locale}}.md',
          i18n: true,
          fields: [
            { ...title, i18n: true },
            { ...body, i18n: true },
          ],
        },
        {
          name: 'home',
          file: 'home.md',
          fields: [title, relation('main', true), relation('extra'), body],
        },
      ],
    },
    {
      name: 'docs',
      folder: 'docs',
      create: true,
      preview_path: 'docs/{{dirname}}',
      nested: { depth: 10 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [title, body],
    },
  ],
};

/**
 * Get the text of a file as the CMS writes it.
 * @param {string[]} frontMatter Front matter lines.
 * @param {string} content Body.
 * @returns {string} Text.
 */
const file = (frontMatter, content) => `---\n${frontMatter.join('\n')}\n---\n\n${content}\n`;
/**
 * Get a link to the page.
 * @param {string} slug Slug.
 * @param {number} [year] Year.
 * @returns {string} Link.
 */
const link = (slug, year = 2020) => `[Drill](/pages/${year}/${slug})`;
const PAGE = 'pages/drill.md';
const LINKER = 'pages/other.md';
const HOME = 'home.md';
const DATE = 'date: 2019-01-01';

/**
 * Get the text of the linking page.
 * @param {string} slug Slug it links and refers to.
 * @param {object} [options] Options.
 * @param {string} [options.name] Title.
 * @param {string} [options.more] More text.
 * @param {number} [options.year] Year in the link.
 * @returns {string} Text.
 */
const linker = (slug, { name = 'Other', more = '', year = 2020 } = {}) =>
  file([`title: ${name}`, DATE, `related: ${slug}`], `${link(slug, year)}${more}`);

const FILES = {
  [PAGE]: file(['title: Drill', 'date: 2020-05-01'], 'Drill'),
  [LINKER]: linker('drill'),
  [HOME]: file(['title: Home', 'main: other'], link('drill')),
};

/**
 * Load the head of the configured branch the way a backend does.
 */
const load = async () => {
  const files = getHead();

  const { entryFiles } = createFileList(
    [...files].map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: path,
      size: text.length,
    })),
  );

  const { entries } = await prepareEntries(
    entryFiles.map((entryFile) => ({ ...entryFile, text: files.get(entryFile.path) })),
  );

  // Keep the IDs, as a reload does
  const ids = new Map(
    allEntries.current.flatMap(({ id, locales }) =>
      Object.values(locales).map(({ path }) => /** @type {const} */ ([path, id])),
    ),
  );

  setEntries(
    entries.map((entry) => ({
      ...entry,
      id: ids.get(Object.values(entry.locales)[0].path) ?? entry.id,
    })),
  );
  _resetEntriesByCollectionCache();
  git.cache.clear();
  files.forEach((text, path) => {
    git.cache.set(path, { text, sha: path });
  });
};

/**
 * Publish a change to the configured branch.
 * @param {Record<string, string | null>} changes Text of each file, or `null` to delete it.
 * @param {object} [options] Options.
 * @param {boolean} [options.reload] Whether the CMS has read it.
 */
const publishChange = async (changes, { reload = true } = {}) => {
  const files = new Map(getHead());

  Object.entries(changes).forEach(([path, text]) => {
    if (text === null) {
      files.delete(path);
    } else {
      files.set(path, text);
    }
  });

  git.history.push(files);

  if (reload) {
    await load();
  }
};

/**
 * Start over with the given published files.
 * @param {Record<string, string>} files Text of each file.
 */
const start = async (files) => {
  allEntries.current = [];
  allUnpublishedEntries.current = [];
  git.history = [new Map(Object.entries(files))];
  git.branch = new Map(Object.entries(files));
  git.commits = [];
  await load();
};

/**
 * Get the entry in the pull request.
 * @returns {UnpublishedEntry} Entry.
 */
const getUnpublished = () => allUnpublishedEntries.current[0];

/**
 * Save an entry to the pull request.
 * @param {object} args Arguments.
 * @param {string} [args.collectionName] Collection.
 * @param {string} [args.entrySlug] Slug of the published entry.
 * @param {string} [args.slug] New slug.
 * @param {string} [args.path] New folder, for a nested entry.
 * @param {Record<string, string>} [args.values] Field values.
 */
const save = async ({ collectionName = 'pages', entrySlug = 'drill', slug, path, values = {} }) => {
  const draft = /** @type {EntryDraft} */ (
    createDraft({
      entryDraft: new EntryDraftState(),
      collection: /** @type {any} */ (getCollection(collectionName)),
      originalEntry:
        getUnpublished() ?? allEntries.current.find((entry) => entry.slug === entrySlug),
    })
  );

  draft.interacted = true;
  Object.assign(draft.currentValues._default, values);

  if (slug) {
    updateSlugs({ draft, slugs: { _: slug } });
  }

  if (path) {
    draft.currentPath = path;
  }

  await saveEntry({ draft });
};

/**
 * Edit files on the workflow branch outside the CMS, and have the CMS read them.
 * @param {Record<string, string>} files Text of each file.
 */
const editBranch = (files) => {
  const entry = getUnpublished();
  const { pullRequest } = entry.workflow;
  const branchFiles = new Map(pullRequest.files.map((f) => [f.path, f]));

  Object.entries(files).forEach(([path, text]) => {
    git.branch.set(path, text);
    branchFiles.set(path, { path, sha: '', size: text.length, text, deleted: false });
  });

  allUnpublishedEntries.current = [
    {
      ...entry,
      workflow: {
        ...entry.workflow,
        pullRequest: { ...pullRequest, files: [...branchFiles.values()] },
      },
    },
  ];
};

/**
 * Publish the entry in the pull request.
 * @returns {ReturnType<typeof publishWorkflowEntry>} Result.
 */
const publish = () => publishWorkflowEntry(getUnpublished());

/**
 * Check that publishing is refused, and leaves the branch alone.
 * @param {any} paths Paths it’s refused for, or a matcher.
 */
const expectRefused = async (paths) => {
  const count = git.commits.length;

  await expect(publish()).rejects.toMatchObject({
    message: 'publish_refused',
    cause: { reason: 'other_changes', paths },
  });
  expect(git.commits).toHaveLength(count);
  expect(git.workflow.publish).not.toHaveBeenCalled();
};

/**
 * Check that the entry is published, pinned to the last commit.
 */
const expectPublished = async () => {
  await publish();
  expect(git.workflow.publish).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ headSHA: `head-${git.commits.length}` }),
  );
};

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig(/** @type {any} */ (CONFIG));
  expect(cmsConfigErrors.current).toEqual([]);
  user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
  git.mergeBase = 0;
  git.modes.clear();
  git.hooks.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await start(FILES);
});

describe('publishing a renamed page after a linking entry is published with another change', () => {
  beforeEach(async () => {
    await save({ slug: 'saw' });
    expect(git.branch.get(LINKER)).toBe(linker('saw'));
    expect(git.branch.get(HOME)).toContain(link('saw'));
  });

  test('works out the link and the reference again', async () => {
    const states = new Map(fileStates);

    await publishChange({ [LINKER]: linker('drill', { name: 'Changed', more: '\n\nMore' }) });
    await expectPublished();

    expect(git.commits).toHaveLength(2);
    expect(git.commits[1]).toEqual([
      expect.objectContaining({
        action: 'update',
        path: LINKER,
        data: linker('saw', { name: 'Changed', more: '\n\nMore' }),
      }),
    ]);
    expect([...fileStates.keys()].filter((key) => !states.has(key) && key.includes(':'))).toEqual(
      [],
    );
  });

  test('brings a file of a file collection up to date', async () => {
    const more = `${link('drill')} and [again](/pages/2020/drill#x)`;

    await publishChange({ [HOME]: file(['title: New', 'main: other'], more) });
    await expectPublished();
    expect(git.branch.get(HOME)).toBe(
      file(['title: New', 'main: other'], more.replaceAll('drill', 'saw')),
    );
  });

  test('puts the published text back once the entry has no link left', async () => {
    const text = file(['title: Home', 'main: other'], 'No link');

    await publishChange({ [HOME]: text });
    await expectPublished();
    expect(git.branch.get(HOME)).toBe(text);
  });

  test('brings a file put back to its published text up to date again', async () => {
    const home = file(['title: Home', 'main: other'], 'No link');

    git.workflow.publish.mockRejectedValueOnce(new Error('Not mergeable'));
    await publishChange({ [HOME]: home });
    await expect(publish()).rejects.toThrow('Not mergeable');
    expect(git.branch.get(HOME)).toBe(home);
    git.workflow.publish.mockClear();

    await publishChange({ [HOME]: file(['title: Third', 'main: other'], link('drill')) });
    await expectPublished();
    expect(git.branch.get(HOME)).toBe(file(['title: Third', 'main: other'], link('saw')));
  });

  test('doesn’t bring back a linking entry deleted since', async () => {
    await publishChange({ [LINKER]: null });
    await expectPublished();
    expect(git.commits[1]).toEqual([{ action: 'delete', slug: 'saw', path: LINKER }]);
    expect(git.branch.has(LINKER)).toBe(false);
  });

  test('brings a file up to date again after another change', async () => {
    git.workflow.publish.mockRejectedValueOnce(new Error('Not mergeable'));
    await publishChange({ [LINKER]: linker('drill', { name: 'Second' }) });
    await expect(publish()).rejects.toThrow('Not mergeable');
    expect(git.branch.get(LINKER)).toBe(linker('saw', { name: 'Second' }));
    git.workflow.publish.mockClear();

    await publishChange({ [LINKER]: linker('drill', { name: 'Third' }) });
    await expectPublished();
    expect(git.branch.get(LINKER)).toBe(linker('saw', { name: 'Third' }));
  });

  test('accepts the rewrite of an earlier version of the CMS', async () => {
    // The reference has been updated, but not the link
    const older = linker('saw').replace('/2020/saw', '/2020/drill');

    editBranch({ [LINKER]: older });
    await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
    await expectPublished();
    expect(git.branch.get(LINKER)).toBe(linker('saw', { name: 'Changed' }));
  });

  test('keeps the comment and the format of the file', async () => {
    const text = `---\n# Note\n\ntitle: Home\nmain: other\n---\n\n${link('drill')}\n`;

    await start({ ...FILES, [HOME]: text });
    await save({ slug: 'saw' });
    expect(git.branch.get(HOME)).toBe(text.replace('drill)', 'saw)'));

    // The comment is gone from the published file, but the version the branch has is known by it
    await publishChange({ [HOME]: FILES[HOME] });
    await expectPublished();
    expect(git.branch.get(HOME)).toBe(FILES[HOME].replace('drill)', 'saw)'));
  });

  test('commits it along with what a hook changes, a new URL included', async () => {
    git.hooks.push(async (/** @type {any} */ { type, entry }) => {
      if (type === 'prePublish' && entry.slug === 'saw') {
        entry.locales._default.content.date = '2022-01-01';
      }
    });
    await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
    await expectPublished();

    expect(git.commits).toHaveLength(2);
    expect(git.commits[1].map(({ path }) => path).sort()).toEqual([HOME, LINKER, 'pages/saw.md']);
    expect(git.branch.get(LINKER)).toBe(linker('saw', { name: 'Changed', year: 2022 }));
    expect(git.branch.get(HOME)).toContain(link('saw', 2022));
  });

  test('commits nothing when a hook stops the publish', async () => {
    git.hooks.push(async () => {
      throw new Error('Not today');
    });
    await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
    await expect(publish()).rejects.toThrow('Not today');
    expect(git.commits).toHaveLength(1);
  });

  describe('refuses', () => {
    test('too many outdated files', async () => {
      const paths = [...Array(51).keys()].map((index) => `pages/other-${index}.md`);

      await start({
        ...FILES,
        ...Object.fromEntries(paths.map((path) => [path, linker('drill')])),
      });
      await save({ slug: 'saw' });
      await publishChange(
        Object.fromEntries(paths.map((path) => [path, linker('drill', { name: 'Changed' })])),
      );
      git.service.fetchFilesAtCommit.mockClear();
      await expectRefused(expect.arrayContaining(paths));
      expect(git.service.fetchFilesAtCommit).not.toHaveBeenCalled();
    });

    test('a pull request without looking into every file once one has an edit', async () => {
      const paths = [...Array(10).keys()].map((index) => `pages/other-${index}.md`);

      await start({
        ...FILES,
        ...Object.fromEntries(paths.map((path) => [path, linker('drill')])),
      });
      await save({ slug: 'saw' });
      editBranch(
        Object.fromEntries(paths.map((path) => [path, linker('saw', { more: '\n\nEdit' })])),
      );
      git.service.fetchFilesAtCommit.mockClear();
      await expectRefused(expect.arrayContaining(paths));

      const readPaths = git.service.fetchFilesAtCommit.mock.calls.flatMap(
        (/** @type {any[]} */ args) => args[1],
      );

      expect(new Set(readPaths).size).toBe(5);
    });

    test('a file with an edit on the branch', async () => {
      editBranch({ [LINKER]: linker('saw', { more: '\n\nEdit' }) });
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });

    test('everything when only one of the files is outdated', async () => {
      editBranch({ [HOME]: file(['title: Edit', 'main: other'], link('saw')) });
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER, HOME]);
    });

    test('a version older than the merge base put back on the branch', async () => {
      await start({ ...FILES, [LINKER]: linker('drill', { name: 'Ancient' }) });
      await publishChange({ [LINKER]: linker('drill') });
      git.branch = new Map(getHead());
      git.mergeBase = 1;
      await save({ slug: 'saw' });
      editBranch({ [LINKER]: linker('saw', { name: 'Ancient' }) });
      await expectRefused([LINKER]);

      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });

    test('a file of a deleted entry with an edit on the branch', async () => {
      editBranch({ [LINKER]: linker('saw', { more: '\n\nEdit' }) });
      await publishChange({ [LINKER]: null });
      await expectRefused([LINKER]);
    });

    test('a file that isn’t a regular one', async () => {
      git.modes.set(LINKER, '120000');
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });

    test('a file when the CMS hasn’t read the latest published version', async () => {
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await publishChange({ [LINKER]: linker('drill', { name: 'Newer' }) }, { reload: false });
      await expectRefused([LINKER]);
    });

    test('a file when the CMS hasn’t noticed that the entry is back', async () => {
      await publishChange({ [LINKER]: null });
      await publishChange({ [LINKER]: linker('drill') }, { reload: false });
      await expectRefused([LINKER]);
    });

    test('a file whose published version can’t be read as an entry', async () => {
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await publishChange({ [LINKER]: '---\ntitle: [\n---\n' }, { reload: false });
      await expectRefused([LINKER]);
    });

    test('a file when the merge base is unknown', async () => {
      const state = await git.workflow.fetchMergeState();

      git.workflow.fetchMergeState.mockResolvedValueOnce({ ...state, mergeBaseSHA: undefined });
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });

    test('a file when the head of the configured branch is unknown', async () => {
      git.service.fetchBranchHeadSHA.mockResolvedValueOnce(undefined);
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });

    test('a file on a backend that can’t read earlier versions', async () => {
      const { fetchFilesAtCommit } = git.service;

      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      git.service.fetchFilesAtCommit = undefined;
      await expectRefused([LINKER]);
      git.service.fetchFilesAtCommit = fetchFilesAtCommit;
    });

    test('a file with an edit on a backend that can’t list the versions', async () => {
      const { fetchFileCommits } = git.service;

      editBranch({ [LINKER]: linker('saw', { more: '\n\nEdit' }) });
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      git.service.fetchFileCommits = undefined;
      await expectRefused([LINKER]);
      git.service.fetchFileCommits = fetchFileCommits;
    });

    test('a published file the branch has moved elsewhere', async () => {
      const path = 'pages/third.md';
      const state = await git.workflow.fetchMergeState();

      await publishChange({ [path]: file(['title: Third', DATE], 'Third') });
      git.workflow.fetchMergeState.mockResolvedValueOnce({
        ...state,
        files: [
          ...state.files,
          { path: HOME, previousPath: path, status: 'renamed', mode: '100644' },
        ],
      });
      await expectRefused([path]);
    });

    test('a file when the versions can’t be read', async () => {
      git.service.fetchFilesAtCommit.mockRejectedValueOnce(new Error('Offline'));
      await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
      await expectRefused([LINKER]);
    });
  });

  test('tells whether it can be merged as it is', async () => {
    await publishChange({ [LINKER]: linker('drill', { name: 'Changed' }) });
    expect(await verifyShownEntry(git.workflow, getUnpublished())).toMatchObject({
      outdated: { mergeable: true },
    });

    // Not the rewrite of the version at the merge base
    editBranch({ [LINKER]: linker('saw', { name: 'Changed' }) });
    await publishChange({ [LINKER]: linker('drill', { name: 'Newer' }) });
    expect(await verifyShownEntry(git.workflow, getUnpublished())).toMatchObject({
      outdated: { mergeable: false },
    });
  });

  // A branch merged since can bring any text into the history of the configured branch
  test('doesn’t approve a text that has only been in the history', async () => {
    await publishChange({ [LINKER]: linker('drill', { name: 'Never published' }) });
    await publishChange({ [LINKER]: linker('drill', { name: 'Published' }) });
    editBranch({ [LINKER]: linker('saw', { name: 'Never published' }) });

    const entry = getUnpublished();

    await expect(
      verifyReviewedEntry(git.workflow, entry, entry.workflow.pullRequest.headSHA),
    ).rejects.toThrow('publish_refused');

    // Publishing replaces it
    await expectPublished();
    expect(git.branch.get(LINKER)).toBe(linker('saw', { name: 'Published' }));
  });

  // The branch doesn’t have the file, so there’s nothing for the check to compare
  test('leaves an entry that only got a link since as it is (known issue)', async () => {
    const path = 'pages/new.md';

    await publishChange({ [path]: file(['title: New', DATE], link('drill')) });
    await expectPublished();
    expect(git.commits).toHaveLength(1);
    expect(git.branch.has(path)).toBe(false);
  });
});

describe('publishing a renamed page after an entry with several locales is published again', () => {
  const EN = 'news.en.md';
  const FR = 'news.fr.md';
  /**
   * Get the text of a file.
   * @param {string} name Title.
   * @param {string} [content] Body.
   * @returns {string} Text.
   */
  const news = (name, content = 'None') => file([`title: ${name}`], content);

  beforeEach(async () => {
    await start({ ...FILES, [EN]: news('A', link('drill')), [FR]: news('B') });
    await save({ slug: 'saw' });
    expect(git.commits[0].map(({ path }) => path)).toContain(EN);
  });

  test('updates the file of a locale that only got a link since', async () => {
    await publishChange({ [EN]: news('New', link('drill')), [FR]: news('B', link('drill')) });
    await expectPublished();
    expect(git.branch.get(EN)).toBe(news('New', link('saw')));
    expect(git.branch.get(FR)).toBe(news('B', link('saw')));
  });

  test('updates the files of several locales', async () => {
    await start({ ...FILES, [EN]: news('A', link('drill')), [FR]: news('B', link('drill')) });
    await save({ slug: 'saw' });
    await publishChange({ [EN]: news('C', link('drill')), [FR]: news('D', link('drill')) });
    await expectPublished();
    expect(git.branch.get(EN)).toBe(news('C', link('saw')));
    expect(git.branch.get(FR)).toBe(news('D', link('saw')));
  });

  test('leaves the file of a locale without a link alone', async () => {
    await publishChange({ [EN]: news('New', link('drill')), [FR]: news('C') });
    await expectPublished();
    expect(git.commits[1].map(({ path }) => path)).toEqual([EN]);
  });
});

describe('publishing a deletion after a referencing entry is published with another change', () => {
  /**
   * Get the text of the home page.
   * @param {string} name Title.
   * @param {string} main Slug the required field refers to.
   * @param {string} extra Slug the optional field refers to.
   * @returns {string} Text.
   */
  const home = (name, main, extra) =>
    file([`title: ${name}`, `main: ${main}`, `extra: ${extra}`], 'Home');

  beforeEach(async () => {
    await start({ ...FILES, [HOME]: home('Home', 'other', 'drill') });

    const collection = /** @type {any} */ (getCollection('pages'));
    const entry = /** @type {any} */ (allEntries.current.find(({ slug }) => slug === 'drill'));

    await deleteWorkflowEntry(entry, collection);
    expect(git.branch.get(HOME)).toBe(home('Home', 'other', "''"));
  });

  test('removes the reference from the entry as it’s published now', async () => {
    await publishChange({ [HOME]: home('Changed', 'other', 'drill') });
    expect(await verifyShownEntry(git.workflow, getUnpublished())).toMatchObject({
      outdated: { mergeable: false },
    });
    await expectPublished();
    expect(git.commits).toHaveLength(2);
    expect(git.branch.get(HOME)).toBe(home('Changed', 'other', "''"));
  });

  test('is refused if a field that can’t be empty refers to the entry now', async () => {
    await publishChange({ [HOME]: home('Changed', 'drill', 'drill') });
    await expectRefused([HOME]);
  });
});

describe('publishing a moved page after a page below it is published with another change', () => {
  const PARENT = 'docs/a/_index.md';
  const CHILD = 'docs/a/b/_index.md';

  /**
   * Get the text of the page below.
   * @param {string} dir Folder.
   * @param {string} [name] Title.
   * @returns {string} Text.
   */
  const child = (dir, name = 'Child') =>
    file(
      [...(dir === 'z' ? ['aliases:', '  - /docs/a/b'] : []), `title: ${name}`],
      `[Up](/docs/${dir})`,
    );

  test('moves the page as it’s published now', async () => {
    await start({ [PARENT]: file(['title: Parent'], 'Parent'), [CHILD]: child('a') });
    await save({ collectionName: 'docs', entrySlug: 'a/_index', path: 'z' });
    expect(git.branch.get('docs/z/b/_index.md')).toBe(child('z'));

    await publishChange({ [CHILD]: child('a', 'Changed') });
    await expectPublished();
    expect(git.branch.get('docs/z/b/_index.md')).toBe(child('z', 'Changed'));
    expect(git.branch.has(CHILD)).toBe(false);
  });
});
