// @ts-nocheck
/* eslint-disable jsdoc/require-jsdoc */
// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { getAssetFolder } from '$lib/services/assets/folders';
import { setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { getCollection } from '$lib/services/contents/collection';
import { buildReferenceChanges } from '$lib/services/contents/draft/save/reference-changes';
import { fileStates } from '$lib/services/contents/file/state';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { buildRenameChanges } from '$lib/services/workflow/rename-changes';
import { registerComponents } from '$lib/test/component-references';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';

const cache = vi.hoisted(() => new Map());

vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  ...(await importOriginal()),
  resolveCacheDB: () => ({ get: async (path) => cache.get(path) }),
}));

/** A component referring to a product in the body. */
const PRODUCT_CARD = {
  id: 'product-card',
  label: 'Product Card',
  fields: [{ name: 'product', label: 'Product', widget: 'relation', collection: 'products' }],
  pattern: /^::product\[(?<product>[^\]]*)\]$/m,
  fromBlock: (match) => ({ product: match.groups.product }),
  toBlock: ({ product = '' }) => `::product[${product}]`,
};

const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'products',
      folder: 'content/products',
      fields: [
        { name: 'title' },
        { name: 'related', widget: 'relation', collection: 'products', required: false },
      ],
    },
    {
      name: 'posts',
      folder: 'content/posts',
      preview_path: 'blog/{{fields.product}}/{{slug}}',
      fields: [
        { name: 'title' },
        { name: 'product', widget: 'relation', collection: 'products', required: false },
        { name: 'body', widget: 'markdown', required: false },
      ],
    },
    {
      name: 'docs',
      folder: 'content/docs',
      preview_path: 'docs/{{slug}}',
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [{ name: 'title' }],
    },
    // Nested entries with images kept beside them, referred to by an absolute path
    {
      name: 'handbook',
      folder: 'content/handbook',
      media_folder: 'images',
      public_folder: '/handbook/{{slug}}/images',
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [
        { name: 'title' },
        { name: 'cover', widget: 'image', required: false },
        { name: 'banner', widget: 'image', required: false },
      ],
    },
    // Two collections sharing a folder, only the second of which refers to a product
    { name: 'news', folder: 'content/news', fields: [{ name: 'title' }] },
    {
      name: 'reports',
      folder: 'content/news',
      preview_path: 'reports/{{fields.product}}/{{slug}}',
      fields: [
        { name: 'title' },
        { name: 'product', widget: 'relation', collection: 'products', required: false },
        { name: 'author', required: false },
      ],
    },
    {
      name: 'settings',
      files: [
        {
          name: 'home',
          file: 'content/settings/home.json',
          fields: [
            { name: 'heading' },
            { name: 'product', widget: 'relation', collection: 'products', required: false },
          ],
        },
      ],
    },
    // Nested entries whose folders are named after the title in each locale
    {
      name: 'guides',
      folder: 'content/guides',
      i18n: true,
      slug: '{{title | localize}}',
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [{ name: 'title', i18n: true }],
    },
    // Nested entries with every locale in the same file
    {
      name: 'manuals',
      folder: 'content/manuals',
      extension: 'json',
      i18n: { structure: 'single_file' },
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [{ name: 'title', i18n: true }],
    },
  ],
};

const BRANCH = 'cms/products/power-drill';

const createEntry = (name, subPath, content) => ({
  id: `${name}/${content.title}`,
  slug: subPath,
  subPath,
  locales: { _default: { slug: subPath, path: `content/${name}/${subPath}.md`, content } },
});

const getPath = (entry) => entry.locales._default.path;
const drill = createEntry('products', 'drill', { title: 'Drill' });

const hello = createEntry('posts', 'hello', {
  title: 'Hello',
  product: 'drill',
  body: '::product[drill]',
});

const bye = createEntry('posts', 'bye', { title: 'Bye', product: 'drill', body: 'Bye' });

const saveArgs = (collectionName, originalEntry, savingEntry) => ({
  collection: getCollection(collectionName),
  originalEntry,
  savingEntry,
  changes: [],
  pendingEntries: [],
  updateEntry: async (entry) => entry,
});

// Make a rename the way the first save in a pull request does, and get the entry as it then is in
// the pull request
const renameFirst = async (collectionName, published, renamed, companions = []) => {
  const { changes } = await buildReferenceChanges({
    ...saveArgs(collectionName, published, renamed),
    updateEntry: async (entry) => entry,
  });

  const files = changes.flatMap(({ path, previousPath, data }) => [
    ...(previousPath ? [{ path: previousPath, deleted: true }] : []),
    { path, text: data },
  ]);

  const entry = {
    ...renamed,
    id: 'from-the-branch',
    workflow: {
      pullRequest: { branch: BRANCH, files },
      collectionName,
      previousPaths: [getPath(published)],
      companions,
    },
  };

  allUnpublishedEntries.current = [entry];

  return { entry, changes };
};

const toText = (content) =>
  `---\n${Object.entries(content)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join('\n')}\n---\n`;

// Change a file on the branch, as an edit made in the pull request would
const setFile = (entry, path, props) => {
  const { pullRequest } = entry.workflow;

  pullRequest.files = [
    ...pullRequest.files.filter((file) => file.path !== path),
    { path, ...props },
  ];
};

const textOf = ({ changes }, path) => changes.find((change) => change.path === path)?.data;

describe('renaming an entry again in a pull request', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  });

  beforeEach(async () => {
    registerComponents(PRODUCT_CARD);
    await initTestConfig(CONFIG);
    allUnpublishedEntries.current = [];
    setEntries([drill, hello, bye]);
    cache.clear();
    fileStates.clear();
    [hello, bye].forEach((entry) => {
      cache.set(getPath(entry), { text: `published ${entry.slug}`, sha: `sha-${entry.slug}` });
      fileStates.set(getPath(entry), { leadingComment: `# ${entry.slug}` });
    });
    setLoadedFiles(
      [hello, bye].map((entry) => ({ path: getPath(entry), sha: `sha-${entry.slug}` })),
    );
  });

  const rename = (slug) => createEntry('products', slug, { title: 'Drill' });

  test('writes the references and aliases from the published version', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));
    const result = await buildRenameChanges(saveArgs('products', entry, rename('hammer-drill')));
    const text = textOf(result, getPath(hello));

    expect(text).toContain('# hello');
    expect(text).toContain('product: hammer-drill');
    // The component in the body follows as well
    expect(text).toContain('::product[hammer-drill]');
    // Only the published path is kept, not the one the entry only had in the pull request
    expect(text).toContain('/blog/drill/hello');
    expect(text).not.toContain('power-drill');
    expect(result.changes.map(({ action }) => action)).toEqual(['update', 'update']);
    // The SHAs on the configured branch aren’t those of the files on the workflow branch
    expect(result.changes.every((change) => !('previousSha' in change))).toBe(true);
    expect(result.revertedIds).toEqual([]);
  });

  test('puts the references back when the name is given back', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));
    const result = await buildRenameChanges(saveArgs('products', entry, rename('drill')));

    expect(result.changes).toEqual([
      { action: 'update', slug: 'drill', path: getPath(hello), data: 'published hello' },
      { action: 'update', slug: 'drill', path: getPath(bye), data: 'published bye' },
    ]);
  });

  test('keeps the edits of an entry edited in the pull request', async () => {
    const companions = [{ collectionName: 'posts', entry: bye, edited: true }];
    const { entry } = await renameFirst('products', drill, rename('power-drill'), companions);

    setFile(entry, getPath(bye), { text: toText({ title: 'Ciao', product: 'power-drill' }) });

    const result = await buildRenameChanges(saveArgs('products', entry, rename('drill')));
    const text = textOf(result, getPath(bye));

    expect(text).toContain('title: Ciao');
    expect(text).toContain('product: drill');
    // The alias of the published path goes away along with the rename
    expect(text).not.toContain('aliases');
    expect(textOf(result, getPath(hello))).toBe('published hello');
    expect(result.cascadeEntries.map(({ id }) => id)).toEqual([bye.id]);
    expect(result.revertedIds).toEqual([]);
  });

  test('treats an entry holding only the earlier rewrite as such after a reload', async () => {
    const { entry, changes } = await renameFirst('products', drill, rename('power-drill'));
    const text = changes.find(({ path }) => path === getPath(hello)).data;

    // The rewritten entry is listed as edited once the pull request is read again
    entry.workflow.companions = [
      {
        collectionName: 'posts',
        entry: { ...hello, locales: { _default: { ...hello.locales._default, content: {} } } },
        edited: true,
      },
    ];
    expect(entry.workflow.pullRequest.files).toContainEqual({ path: getPath(hello), text });

    const result = await buildRenameChanges(saveArgs('products', entry, rename('drill')));

    expect(textOf(result, getPath(hello))).toBe('published hello');
    expect(result.revertedIds).toEqual([hello.id]);
  });

  test('moves the entries below a nested entry along from where they are published', async () => {
    const about = createEntry('docs', 'about/_index', { title: 'About' });
    const team = createEntry('docs', 'about/team/_index', { title: 'Team' });
    const move = (folder) => createEntry('docs', `${folder}about/_index`, { title: 'About' });

    setEntries([about, team]);
    cache.set(getPath(team), { text: 'published team', sha: 'sha-team' });
    fileStates.set(getPath(team), { leadingComment: '# team' });

    const { entry } = await renameFirst('docs', about, move('contact/'));
    const result = await buildRenameChanges(saveArgs('docs', entry, move('news/')));
    const moved = 'content/docs/news/about/team/_index.md';
    const abandoned = 'content/docs/contact/about/team/_index.md';

    // The published folder is vacated on the branch already, so there’s nothing to move from
    expect(result.changes).toEqual([
      expect.objectContaining({ action: 'create', path: moved }),
      { action: 'delete', slug: 'news/about/_index', path: abandoned },
    ]);
    expect(result.changes[0]).not.toHaveProperty('previousPath');
    expect(textOf(result, moved)).toContain('# team');
    expect(textOf(result, moved)).toContain('/docs/about/team');
    expect(textOf(result, moved)).not.toContain('contact');

    // Back where it’s published, the file is restored byte for byte
    const back = await buildRenameChanges(saveArgs('docs', entry, move('')));

    expect(back.changes).toEqual([
      { action: 'create', slug: 'about/_index', path: getPath(team), data: 'published team' },
      { action: 'delete', slug: 'about/_index', path: abandoned },
    ]);
  });

  test('moves and updates the files the branch still has as they are', async () => {
    const about = createEntry('docs', 'about/_index', { title: 'About' });
    const team = createEntry('docs', 'about/team/_index', { title: 'Team' });
    const move = (folder) => createEntry('docs', `${folder}about/_index`, { title: 'About' });

    setEntries([about]);

    const { entry } = await renameFirst('docs', about, move('contact/'));
    const { entry: product } = await renameFirst('products', drill, rename('power-drill'));
    const late = createEntry('posts', 'late', { title: 'Late', product: 'drill' });

    // Entries published since the first rename aren’t changed on the branch
    setEntries([about, team, drill, late]);
    cache.set(getPath(team), { text: 'published team', sha: 'newer' });
    cache.set(getPath(late), { text: 'published late', sha: 'newer' });
    // The SHAs the stores reflect, not newer ones another tab may have cached
    setLoadedFiles([
      { path: getPath(team), sha: 'sha-team' },
      { path: getPath(late), sha: 'sha-late' },
    ]);

    allUnpublishedEntries.current = [entry];

    const moved = await buildRenameChanges(saveArgs('docs', entry, move('news/')));

    expect(moved.changes).toEqual([
      expect.objectContaining({
        action: 'move',
        previousPath: getPath(team),
        previousSha: 'sha-team',
      }),
    ]);

    allUnpublishedEntries.current = [product];

    const renamed = await buildRenameChanges(saveArgs('products', product, rename('saw')));

    expect(renamed.changes.find(({ path }) => path === getPath(late))).toMatchObject({
      action: 'update',
      previousSha: 'sha-late',
    });
  });

  test('leaves an entry removed in the pull request alone', async () => {
    const companions = [{ collectionName: 'posts', entry: hello, edited: true }];
    const { entry } = await renameFirst('products', drill, rename('power-drill'), companions);

    setFile(entry, getPath(hello), { deleted: true, text: undefined });

    const result = await buildRenameChanges(saveArgs('products', entry, rename('saw')));

    expect(result.changes.map(({ path }) => path)).toEqual([getPath(bye)]);
    expect(result.revertedIds).toEqual([]);
  });

  test('leaves the entries the save writes itself to it', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));

    setFile(entry, getPath(bye), { text: toText({ title: 'Ciao' }) });

    const result = await buildRenameChanges({
      ...saveArgs('products', entry, rename('drill')),
      pendingEntries: [bye],
    });

    expect(result.changes.map(({ path }) => path)).toEqual([getPath(hello)]);
  });

  test('keeps a listed entry the save writes itself in the pull request', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'), [
      { collectionName: 'posts', entry: hello, edited: true },
    ]);

    const args = saveArgs('products', entry, rename('drill'));

    expect((await buildRenameChanges(args)).revertedIds).toEqual([hello.id]);
    expect((await buildRenameChanges({ ...args, pendingEntries: [hello] })).revertedIds).toEqual(
      [],
    );
  });

  test('refuses to overwrite a file it can’t read', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));

    setFile(entry, getPath(hello), { text: undefined });

    await expect(buildRenameChanges(saveArgs('products', entry, rename('drill')))).rejects.toThrow(
      getPath(hello),
    );

    // A file the rename doesn’t write is left as it is
    const other = createEntry('posts', 'other', { title: 'Other' });

    setEntries([drill, hello, bye, other]);
    setFile(entry, getPath(hello), { text: toText({ title: 'Hello' }) });
    setFile(entry, getPath(other), { text: undefined });

    const result = await buildRenameChanges(saveArgs('products', entry, rename('drill')));

    expect(result.changes.map(({ path }) => path)).not.toContain(getPath(other));
  });

  // Once the pull request is read again, entries of the same collection aren’t listed, and a
  // moved file comes with the path it came from
  describe.each([{ reloaded: false }, { reloaded: true }])(
    'with an edited entry of the same collection, reloaded: $reloaded',
    ({ reloaded }) => {
      const saw = createEntry('products', 'saw', { title: 'Saw', related: 'drill' });

      const renameWithEditedSaw = async () => {
        setEntries([drill, saw]);
        cache.set(getPath(saw), { text: 'published saw', sha: 'sha-saw' });

        const companions = reloaded
          ? []
          : [{ collectionName: 'products', entry: saw, edited: true }];

        const { entry } = await renameFirst('products', drill, rename('power-drill'), companions);

        setFile(entry, getPath(saw), {
          text: toText({ title: 'Sharp', related: 'power-drill' }),
        });

        return entry;
      };

      test.each(['hammer-drill', 'drill'])('keeps its edits on a rename to %s', async (slug) => {
        const entry = await renameWithEditedSaw();
        const result = await buildRenameChanges(saveArgs('products', entry, rename(slug)));
        const written = result.changes.filter(({ path }) => path === getPath(saw));

        expect(written).toHaveLength(1);
        expect(written[0].data).toContain('title: Sharp');
        expect(written[0].data).toContain(`related: ${slug}\n`);
        expect(result.revertedIds).toEqual([]);
      });
    },
  );

  describe.each([{ reloaded: false }, { reloaded: true }])(
    'with an edited entry below a nested one, reloaded: $reloaded',
    ({ reloaded }) => {
      const about = createEntry('docs', 'about/_index', { title: 'About' });
      const team = createEntry('docs', 'about/team/_index', { title: 'Team' });
      const move = (folder) => createEntry('docs', `${folder}about/_index`, { title: 'About' });
      const oldPath = getPath(team);
      const movedPath = 'content/docs/contact/about/team/_index.md';

      const moveWithEditedTeam = async () => {
        setEntries([about, team]);
        cache.set(oldPath, { text: 'published team', sha: 'sha-team' });

        const { entry } = await renameFirst('docs', about, move('contact/'));

        setFile(entry, movedPath, {
          text: toText({ title: 'Crew', aliases: ['/docs/about/team'] }),
        });

        if (reloaded) {
          const { files } = entry.workflow.pullRequest;

          entry.workflow.pullRequest.files = files
            .filter(({ deleted }) => !deleted)
            .map((file) => (file.path === movedPath ? { ...file, previousPath: oldPath } : file));
        }

        return entry;
      };

      test('moves it again with its edits', async () => {
        const entry = await moveWithEditedTeam();
        const result = await buildRenameChanges(saveArgs('docs', entry, move('news/')));
        const path = 'content/docs/news/about/team/_index.md';

        expect(result.changes.map((change) => [change.action, change.path])).toEqual([
          ['create', path],
          ['delete', movedPath],
        ]);
        expect(textOf(result, path)).toContain('title: Crew');
        expect(textOf(result, path)).toContain('/docs/about/team');
        expect(textOf(result, path)).not.toContain('contact');
      });

      test('moves it back with its edits', async () => {
        const entry = await moveWithEditedTeam();
        const result = await buildRenameChanges(saveArgs('docs', entry, move('')));

        expect(result.changes.map((change) => [change.action, change.path])).toEqual([
          ['create', oldPath],
          ['delete', movedPath],
        ]);
        expect(textOf(result, oldPath)).toContain('title: Crew');
        expect(textOf(result, oldPath)).not.toContain('aliases');
      });
    },
  );

  describe('with entries edited in other kinds of collections', () => {
    // Rename the product once, edit the referrer on the branch, then rename the product again
    const renameWithEdit = async (referrer, path, text) => {
      setEntries([drill, referrer]);
      cache.set(path, { text: 'published', sha: 'sha' });

      const { entry } = await renameFirst('products', drill, rename('power-drill'));

      setFile(entry, path, { text });

      return buildRenameChanges(saveArgs('products', entry, rename('hammer-drill')));
    };

    test('writes a file of a file collection with its own configuration', async () => {
      const path = 'content/settings/home.json';

      const home = {
        id: 'home',
        slug: 'home',
        subPath: 'home',
        locales: {
          _default: { slug: 'home', path, content: { heading: 'Home', product: 'drill' } },
        },
      };

      const result = await renameWithEdit(
        home,
        path,
        JSON.stringify({ heading: 'Welcome', product: 'power-drill' }),
      );

      expect(result.changes.map((change) => change.path)).toEqual([path]);
      expect(JSON.parse(textOf(result, path))).toEqual({
        heading: 'Welcome',
        product: 'hammer-drill',
      });
    });

    test('updates an entry of collections sharing a folder', async () => {
      const report = createEntry('news', 'report', { title: 'Report', product: 'drill' });
      const text = toText({ title: 'Final', product: 'power-drill', author: 'Ann' });
      const result = await renameWithEdit(report, getPath(report), text);

      // Written as an entry of the collection holding the reference, whose page has moved
      expect(textOf(result, getPath(report))).toBe(
        '---\naliases:\n  - /reports/drill/report\ntitle: Final\nproduct: hammer-drill\n' +
          'author: Ann\n---\n',
      );
    });
  });

  describe('with localized folders', () => {
    const createGuide = (id, subPaths, key = subPaths.en) => ({
      id,
      slug: subPaths.en,
      subPath: subPaths.en,
      locales: Object.fromEntries(
        Object.entries(subPaths).map(([locale, subPath]) => [
          locale,
          {
            slug: subPath,
            path: `content/guides/${locale}/${subPath}.md`,
            content: { title: id, translationKey: key },
          },
        ]),
      ),
    });

    const createAbout = (en, fr) =>
      createGuide('About', { en: `${en}/_index`, fr: `${fr}/_index` });

    const about = createAbout('about', 'a-propos');
    const team = createGuide('Team', { en: 'about/team/_index', fr: 'a-propos/equipe/_index' });
    const teamPath = (locale, folder) => `content/guides/${locale}/${folder}/_index.md`;

    const start = async (renamed) => {
      setEntries([about, team]);
      cache.set(team.locales.en.path, { text: 'published en', sha: 'sha-en' });
      cache.set(team.locales.fr.path, { text: 'published fr', sha: 'sha-fr' });

      const collection = getCollection('guides');

      const { changes } = await buildReferenceChanges({
        collection,
        originalEntry: about,
        savingEntry: renamed,
      });

      const entry = {
        ...renamed,
        id: 'from-the-branch',
        workflow: {
          pullRequest: {
            branch: 'cms/guides/about',
            files: changes.flatMap(({ path, previousPath, data }) => [
              ...(previousPath ? [{ path: previousPath, deleted: true }] : []),
              { path, text: data },
            ]),
          },
          collectionName: 'guides',
          previousPaths: Object.values(about.locales).map(({ path }) => path),
        },
      };

      allUnpublishedEntries.current = [entry];

      return entry;
    };

    test('takes the files moved along with a translation off the branch', async () => {
      const entry = await start(createAbout('about', 'apropos'));

      const result = await buildRenameChanges(
        saveArgs('guides', entry, createAbout('about', 'qui-sommes-nous')),
      );

      expect(result.changes.map(({ action, path }) => [action, path])).toEqual([
        ['create', teamPath('fr', 'qui-sommes-nous/equipe')],
        ['delete', teamPath('fr', 'apropos/equipe')],
      ]);

      // Back where it’s published, the file is restored byte for byte
      const back = await buildRenameChanges(saveArgs('guides', entry, about));

      expect(back.changes).toEqual([
        {
          action: 'create',
          slug: about.slug,
          path: team.locales.fr.path,
          data: 'published fr',
        },
        { action: 'delete', slug: about.slug, path: teamPath('fr', 'apropos/equipe') },
      ]);
    });

    test('links the files of an edited entry by its published path again', async () => {
      const entry = await start(createAbout('company', 'entreprise'));
      const path = teamPath('en', 'company/team');

      setFile(entry, path, {
        text: toText({ title: 'Crew', translationKey: 'company/team/_index' }),
      });

      const result = await buildRenameChanges(saveArgs('guides', entry, about));

      expect(textOf(result, team.locales.en.path)).toContain('title: Crew');
      expect(textOf(result, team.locales.en.path)).toContain('about/team');
      expect(textOf(result, team.locales.fr.path)).toContain('about/team');
      result.changes.forEach(({ data }) => {
        expect(data ?? '').not.toContain('company');
      });
    });
  });

  test('moves an edited entry with a locale the published version doesn’t have', async () => {
    const createManual = (subPath, content) => ({
      id: `manuals/${content.en.title}`,
      slug: subPath,
      subPath,
      locales: Object.fromEntries(
        Object.entries(content).map(([locale, value]) => [
          locale,
          { slug: subPath, path: `content/manuals/${subPath}.json`, content: value },
        ]),
      ),
    });

    const createAbout = (folder) => createManual(`${folder}/_index`, { en: { title: 'About' } });
    const about = createAbout('about');
    const team = createManual('about/team/_index', { en: { title: 'Team' } });

    setEntries([about, team]);

    const text = JSON.stringify({ en: { title: 'Crew' }, fr: { title: 'Équipe' } });
    const renamed = createAbout('company');

    const entry = {
      ...renamed,
      id: 'from-the-branch',
      workflow: {
        pullRequest: {
          branch: 'cms/manuals/about',
          files: [
            { path: 'content/manuals/about/team/_index.json', deleted: true },
            { path: 'content/manuals/company/team/_index.json', text },
          ],
        },
        collectionName: 'manuals',
        previousPaths: ['content/manuals/about/_index.json'],
      },
    };

    allUnpublishedEntries.current = [entry];

    const result = await buildRenameChanges(saveArgs('manuals', entry, createAbout('firm')));

    expect(JSON.parse(textOf(result, 'content/manuals/firm/team/_index.json'))).toEqual({
      en: { title: 'Crew' },
      fr: { title: 'Équipe' },
    });
  });

  test.each([
    ['again', 'news/'],
    ['back', ''],
  ])('keeps the asset paths of an edited entry in line when it’s moved %s', async (_, folder) => {
    const move = (parent) => createEntry('handbook', `${parent}about/_index`, { title: 'About' });
    const about = move('');

    const getCover = (parent, name = 'photo') =>
      `/handbook/${parent}about/team/_index/images/${name}.png`;

    const createAsset = (parent, name, workflow) => ({
      path: `content/handbook/${parent}about/team/images/${name}.png`,
      name: `${name}.png`,
      sha: name,
      size: 1,
      kind: 'image',
      folder: getAssetFolder({ collectionName: 'handbook' }),
      ...(workflow ? { workflow } : {}),
    });

    onTestFinished(() => setAssets([]));

    const team = createEntry('handbook', 'about/team/_index', {
      title: 'Team',
      cover: getCover(''),
    });

    setEntries([about, team]);
    cache.set(getPath(team), { text: 'published team', sha: 'sha-team' });

    const { entry } = await renameFirst('handbook', about, move('contact/'));

    setFile(entry, 'content/handbook/contact/about/team/_index.md', {
      text: toText({
        title: 'Crew',
        cover: getCover('contact/'),
        banner: getCover('contact/', 'added'),
      }),
    });

    // The first move has taken the image along on the branch, where another has been added since
    setAssets([
      createAsset('', 'photo'),
      createAsset('contact/', 'photo', { branch: BRANCH }),
      createAsset('contact/', 'added', { branch: BRANCH }),
    ]);

    const result = await buildRenameChanges(saveArgs('handbook', entry, move(folder)));
    const text = textOf(result, `content/handbook/${folder}about/team/_index.md`);

    expect(text).toContain('title: Crew');
    expect(text).toContain(`cover: ${getCover(folder)}\n`);
    expect(text).toContain(`banner: ${getCover(folder, 'added')}\n`);
  });

  test('works from the draft’s copy when the store has none', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));

    allUnpublishedEntries.current = [];

    const result = await buildRenameChanges(saveArgs('products', entry, rename('drill')));

    expect(result.changes.map(({ path }) => path)).toEqual([getPath(hello), getPath(bye)]);
  });

  test('leaves other saves to the usual path', async () => {
    const { entry } = await renameFirst('products', drill, rename('power-drill'));

    // The name stays the same
    expect(
      await buildRenameChanges(saveArgs('products', entry, rename('power-drill'))),
    ).toBeUndefined();

    // The entry has never been published
    setEntries([hello]);
    expect(
      await buildRenameChanges(saveArgs('products', entry, rename('hammer-drill'))),
    ).toBeUndefined();
  });
});
