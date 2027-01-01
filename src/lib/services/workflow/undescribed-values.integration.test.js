// @vitest-environment happy-dom
/**
 * Marking an entry ready approves values no configured field describes, which neither the editor
 * nor the board shows, so the changes to them are listed first. A value the CMS writes itself isn’t
 * one.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { getLocaleDiffs as getReviewDiffs } from '$lib/services/contents/entry/revisions/view';
import { arrayFileItems, prepareEntries } from '$lib/services/contents/file/process';
import { allUnpublishedEntries, getPublishedVersion } from '$lib/services/workflow';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { needsReadyConfirmation } from '$lib/services/workflow/ready-confirmation';
import { getReviewFiles } from '$lib/services/workflow/reviews/files';
import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'markdown', i18n: true },
];

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('single_file'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      create: true,
      i18n: true,
      index_file: { name: '_index', fields: [{ name: 'intro', widget: 'string', i18n: true }] },
      fields: [
        ...fields,
        { name: 'seo', widget: 'object', fields: [{ name: 'description', widget: 'string' }] },
        { name: 'authors', widget: 'list', fields: [{ name: 'name', widget: 'string' }] },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'hero', fields: [{ name: 'heading', widget: 'string' }] }],
        },
        { name: 'summary', widget: 'string', i18n: true },
        {
          name: 'intro',
          widget: 'object',
          i18n: true,
          fields: [
            { name: 'text', widget: 'string', i18n: true },
            { name: 'anchor', widget: 'string' },
            { name: 'tone', widget: 'string', i18n: 'duplicate' },
          ],
        },
        { name: 'pairs', widget: 'keyvalue', i18n: 'duplicate_keys' },
      ],
      companion_files: [
        {
          name: 'meta',
          label: 'Metadata',
          path: '{{slug}}/meta',
          extension: 'yaml',
          format: 'yaml',
          i18n: true,
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
      ],
    },
    {
      name: 'pages',
      label_singular: 'Page',
      folder: 'content/pages',
      create: true,
      i18n: true,
      fields,
    },
    {
      name: 'notes',
      folder: 'content/notes',
      create: true,
      i18n: { structure: /** @type {const} */ ('single_file_default_root') },
      fields,
    },
    {
      name: 'blog',
      folder: 'content/blog',
      create: true,
      i18n: { structure: /** @type {const} */ ('multiple_files') },
      slug: '{{title | localize}}',
      preview_path: 'blog/{{slug}}',
      permalink_field: true,
      fields,
    },
    {
      name: 'events',
      folder: 'content/events',
      create: true,
      i18n: {
        structure: /** @type {const} */ ('multiple_files'),
        canonical_slug: { value: '{{year}}-{{slug}}' },
      },
      slug: '{{title | localize}}',
      fields: [...fields, { name: 'date', widget: 'datetime', i18n: 'duplicate' }],
    },
    {
      name: 'guides',
      folder: 'content/guides',
      create: true,
      i18n: { structure: /** @type {const} */ ('multiple_files') },
      slug: '{{title | localize}}',
      nested: { depth: 3 },
      meta: { path: { widget: 'string', index_file: 'index' } },
      fields,
    },
    {
      name: 'docs',
      folder: 'content/docs',
      create: true,
      reorder: true,
      fields: [{ name: 'title', widget: 'string' }],
    },
  ],
};

/**
 * Get the text of a file holding every locale.
 * @param {string} title Title.
 * @param {string} [en] Text added to the default locale’s values.
 * @param {string} [fr] Text added to the other locale’s values.
 * @returns {string} Text.
 */
const md = (title, en = '', fr = '') =>
  `---\nen:\n  title: ${title}\n  body: Body\n${en}` +
  `fr:\n  title: ${title}\n  body: Corps\n${fr}---\n`;

/** @type {Record<string, string>} */
const PUBLISHED = {
  'content/posts/hello.md': md('Hello', '  layout: post\n  published: false\n'),
  'content/posts/_index.md': '---\nen:\n  intro: Hi\nfr:\n  intro: Salut\n---\n',
  'content/posts/hello/meta.yaml': 'en:\n  title: Meta\nfr:\n  title: Méta\n',
  'content/pages/about.md': md('About'),
  'content/notes/first.md':
    '---\nlang:\n  - en\n  - fr\ntitle: First\nfr:\n  title: Premier\n---\n',
  'content/blog/hi.en.md': '---\ntitle: Hi\ntranslationKey: hi\npermalink: /blog/hi\n---\n',
  'content/blog/salut.fr.md':
    '---\ntitle: Salut\ntranslationKey: hi\npermalink: /blog/salut\n---\n',
  'content/docs/intro.md': '---\ntitle: Intro\norder: 1\n---\n',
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
 * Open a pull request changing the given files.
 * @param {Record<string, string>} files Text of each file.
 * @param {string} [branch] Branch.
 * @returns {Promise<any>} Entry.
 */
const open = async (files, branch = 'cms/posts/hello') => {
  const { entries } = await convertPullRequest(
    /** @type {any} */ ({
      number: 1,
      branch,
      headSHA: 'head',
      status: 'draft',
      files: Object.entries(files).map(([path, text]) => ({ ...toItem(path, text), text })),
    }),
  );

  allUnpublishedEntries.current = entries;

  return entries[0];
};

/**
 * List the changes of a pull request.
 * @param {Record<string, string>} files Text of each file.
 * @param {string} [branch] Branch.
 * @returns {Promise<string[]>} One line for each.
 */
const list = async (files, branch) => {
  const { changes, failed } = getUndescribedChanges(await open(files, branch));

  expect(failed).toBe(false);

  return changes.map(
    ({ source, locale, key, value }) =>
      `${[source, locale, key].filter(Boolean).join(' ')}=${value ?? '(removed)'}`,
  );
};

describe('values no configured field describes', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
    allUnpublishedEntries.current = [];
    arrayFileItems.clear();

    const { entryFiles } = createFileList(
      Object.entries(PUBLISHED).map(([path, text]) => toItem(path, text)),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({ ...file, text: PUBLISHED[file.path] })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  });

  test('ignores the values that are as published', async () => {
    const files = { 'content/posts/hello.md': md('New', '  layout: post\n  published: false\n') };
    const entry = await open(files);

    expect(getUndescribedChanges(entry)).toEqual({ changes: [], failed: false });
    expect(needsReadyConfirmation(entry, 'pending_publish')).toBe(false);
  });

  test('lists added, changed and removed values, their type told apart', async () => {
    const files = {
      'content/posts/hello.md': md(
        'Hello',
        '  redirect_to: https://example.com/\n  published: "false"\n  __sc_x: 1\n',
      ),
    };

    expect(await list(files)).toEqual([
      'English redirect_to="https://example.com/"',
      'English published="false"',
      'English __sc_x=1',
      'English layout=(removed)',
    ]);
    expect(needsReadyConfirmation(allUnpublishedEntries.current[0], 'pending_publish')).toBe(true);
    expect(needsReadyConfirmation(allUnpublishedEntries.current[0], 'pending_review')).toBe(false);
  });

  test('lists a property of an object or list item that no subfield describes', async () => {
    const more =
      '  layout: post\n  published: false\n' +
      '  seo:\n    description: D\n    redirect: x\n' +
      '  authors:\n    - name: A\n      url: y\n' +
      '  blocks:\n    - type: hero\n      heading: H\n      onclick: z\n';

    expect(await list({ 'content/posts/hello.md': md('Hello', more) })).toEqual([
      'English seo.redirect="x"',
      'English authors.0.url="y"',
      'English blocks.0.onclick="z"',
    ]);
  });

  test('lists empty values and an added list or object', async () => {
    const more =
      '  layout: post\n  published: false\n  a: null\n  b: []\n  c:\n    d:\n      - e\n';

    expect(await list({ 'content/posts/hello.md': md('Hello', more) })).toEqual([
      'English a=null',
      'English b=[]',
      'English c.d.0="e"',
    ]);
  });

  test('lists every value of a new entry, with the index file’s own fields', async () => {
    const files = { 'content/posts/new.md': md('New', '  layout: evil\n') };

    expect(await list(files, 'cms/posts/new')).toEqual(['English layout="evil"']);

    const index = {
      'content/posts/_index.md': '---\nen:\n  intro: Yo\n  title: T\nfr:\n  intro: Salut\n---\n',
    };

    expect(await list(index, 'cms/posts/_index')).toEqual(['English title="T"']);
  });

  test('lists a body in a collection without a body field, not an empty one', async () => {
    expect(
      await list(
        { 'content/docs/intro.md': '---\ntitle: Intro\norder: 2\n---\n' },
        'cms/docs/intro',
      ),
    ).toEqual([]);
    expect(
      await list(
        { 'content/docs/intro.md': '---\ntitle: Intro\norder: 1\n---\n\n<script>x</script>\n' },
        'cms/docs/intro',
      ),
    ).toEqual(['body="<script>x</script>"']);
    expect(
      await list(
        { 'content/docs/intro.md': '---\ntitle: Intro\norder: first\n---\n' },
        'cms/docs/intro',
      ),
    ).toEqual(['order="first"']);
  });

  test('ignores the locale list of a single file with the default locale at the root', async () => {
    const saved = '---\nlang:\n  - en\n  - fr\ntitle: Second\nfr:\n  title: Second\n---\n';
    const tampered = '---\nlang:\n  - en\n  - evil\ntitle: First\nfr:\n  title: Premier\n---\n';

    expect(await list({ 'content/notes/second.md': saved }, 'cms/notes/second')).toEqual([]);
    expect(await list({ 'content/notes/first.md': tampered }, 'cms/notes/first')).toEqual([
      'English lang.1="evil"',
    ]);
  });

  test('ignores the canonical slug, permalink and aliases written by a save', async () => {
    const files = {
      'content/blog/hello.en.md':
        '---\ntitle: Hello\ntranslationKey: hello\npermalink: /blog/hello\naliases:\n  - /blog/hi\n---\n',
      'content/blog/bonjour.fr.md':
        '---\ntitle: Bonjour\ntranslationKey: hello\npermalink: /blog/bonjour\naliases:\n  - /blog/salut\n---\n',
    };

    const entry = await open(files, 'cms/blog/hello');

    expect(getPublishedVersion(entry)).toBeUndefined();

    const renamed = {
      ...entry,
      workflow: {
        ...entry.workflow,
        previousPaths: ['content/blog/hi.en.md', 'content/blog/salut.fr.md'],
      },
    };

    expect(getPublishedVersion(renamed)?.slug).toBe('hi');
    expect(getUndescribedChanges(renamed)).toEqual({ changes: [], failed: false });
  });

  test('lists a canonical-slug-collection value the CMS doesn’t write', async () => {
    const files = {
      'content/blog/hi.en.md':
        '---\ntitle: Hi\ntranslationKey: hi\npermalink: /admin\naliases:\n  - /login\n---\n',
    };

    expect(await list(files, 'cms/blog/hi')).toEqual([
      'English permalink="/admin"',
      'English aliases.0="/login"',
    ]);
  });

  test('lists the values of a companion file and a companion entry', async () => {
    const files = {
      'content/posts/hello.md': md('Hello 2', '  layout: post\n  published: false\n'),
      'content/posts/hello/meta.yaml': 'en:\n  title: Meta\n  layout: evil\nfr:\n  title: Méta\n',
      'content/pages/about.md': md('About', '  layout: evil\n'),
    };

    expect(await list(files)).toEqual([
      'Metadata English layout="evil"',
      'workflow.companion_entry English layout="evil"',
    ]);
  });

  test('agrees with the Review dialog about the top-level values', async () => {
    const entry = await open({
      'content/posts/hello.md': md('Hello', '  layout: post\n  published: false\n  x: 1\n'),
    });

    const collection = /** @type {any} */ (getCollection('posts'));

    const [main] = getReviewFiles({
      draft: /** @type {any} */ ({ collection, fields: collection.fields }),
      entry,
      publishedEntry: getPublishedVersion(entry),
    });

    const { getLocaleDiffs } = await import('$lib/services/contents/entry/revisions/view');

    const others = getLocaleDiffs({
      draft: /** @type {any} */ ({
        collection,
        collectionName: 'posts',
        fields: collection.fields,
        defaultLocale: 'en',
      }),
      from: main.from,
      to: main.to,
    }).flatMap(({ others: values }) => values.map(({ keyPath }) => keyPath));

    expect(others).toEqual(['x']);
    expect(getUndescribedChanges(entry).changes.map(({ key }) => key)).toEqual(others);
  });

  /**
   * List the changes to the entry’s file when values are added to the published ones.
   * @param {string} [en] Text added to the default locale’s values.
   * @param {string} [fr] Text added to the other locale’s values.
   * @returns {Promise<string[]>} Changes.
   */
  const listAdded = (en = '', fr = '') =>
    list({
      'content/posts/hello.md': md('Hello', `  layout: post\n  published: false\n${en}`, fr),
    });

  test('lists a value in a language whose editor doesn’t show the field', async () => {
    const fr =
      '  seo:\n    description: EVIL\n  authors:\n    - name: EVIL\n' +
      '  intro:\n    text: T\n    anchor: EVIL\n    tone: calm\n  blocks: []\n';

    expect(await listAdded('', fr)).toEqual([
      'French seo.description="EVIL"',
      'French authors.0.name="EVIL"',
      'French intro.anchor="EVIL"',
      'French blocks=[]',
    ]);
  });

  test('lists a pair the default language doesn’t have, whose keys are duplicated', async () => {
    const pairs = '  pairs:\n    a: x\n';

    expect(await listAdded(pairs, `${pairs}    evil: EVIL\n`)).toEqual([
      'French pairs.evil="EVIL"',
    ]);
  });

  test('lists a value that doesn’t have the shape of its field', async () => {
    expect(
      await listAdded(
        '  summary:\n    html: EVIL\n  authors:\n    x: EVIL\n  blocks:\n    - EVIL\n' +
          '  seo: EVIL\n',
      ),
    ).toEqual([
      'English summary.html="EVIL"',
      'English authors.x="EVIL"',
      'English blocks.0="EVIL"',
      'English seo="EVIL"',
    ]);
    expect(await listAdded('  authors:\n    - EVIL\n  summary: []\n')).toEqual([
      'English authors.0="EVIL"',
      'English summary=[]',
    ]);
  });

  test('lists the properties of an item of an unknown type or no type', async () => {
    expect(
      await listAdded('  blocks:\n    - type: evil\n      heading: EVIL\n    - heading: EVIL\n'),
    ).toEqual([
      'English blocks.0.type="evil"',
      'English blocks.0.heading="EVIL"',
      'English blocks.1.heading="EVIL"',
    ]);
  });

  test('lists a long value whole', async () => {
    const value = `${'a'.repeat(5000)}END`;

    expect(await listAdded(`  x: ${value}\n`)).toEqual([`English x="${value}"`]);
  });

  test('lists a value of a canonical slug or a language the CMS doesn’t write', async () => {
    const files = {
      'content/blog/hi.en.md': '---\ntitle: Hi\ntranslationKey: admin\npermalink: /blog/hi\n---\n',
    };

    expect(await list(files, 'cms/blog/hi')).toEqual(['English translationKey="admin"']);
  });

  test('ignores the canonical slug of a template or a nested collection', async () => {
    /**
     * Get the file of an event.
     * @param {string} key Canonical slug.
     * @returns {Record<string, string>} File.
     */
    const event = (key) => ({
      'content/events/party.en.md': `---\ntitle: Party\ndate: 2026-05-01T00:00:00Z\ntranslationKey: ${key}\n---\n`,
    });

    expect(await list(event('2026-party'), 'cms/events/party')).toEqual([]);
    expect(await list(event('party'), 'cms/events/party')).toEqual(['translationKey="party"']);

    expect(
      await list(
        { 'content/guides/a/index.en.md': '---\ntitle: A\ntranslationKey: a/index\n---\n' },
        'cms/guides/a',
      ),
    ).toEqual([]);
  });

  test('ignores the canonical slug of an entry without the default language', async () => {
    const files = { 'content/blog/seul.fr.md': '---\ntitle: Seul\ntranslationKey: seul\n---\n' };

    expect(await list(files, 'cms/blog/seul')).toEqual([]);
  });

  test('tells apart large numbers and sets, and shows characters that can’t be seen', async () => {
    /**
     * Get the file of the page.
     * @param {string} more Text added to the front matter.
     * @returns {Record<string, string>} File.
     */
    const intro = (more) => ({
      'content/docs/intro.md': `---\ntitle: Intro\norder: 1\n${more}---\n`,
    });

    const published = intro('id: 12345678901234567001\ntags: !!set\n  ? a\n');
    const text = published['content/docs/intro.md'];
    const { entryFiles } = createFileList([toItem('content/docs/intro.md', text)]);
    const { entries } = await prepareEntries(entryFiles.map((file) => ({ ...file, text })));

    setEntries(entries);
    _resetEntriesByCollectionCache();

    // The two numbers are read as the same one
    expect(
      await list(intro('id: 12345678901234567002\ntags: !!set\n  ? b\n'), 'cms/docs/intro'),
    ).toEqual(['id=12345678901234567000', 'tags=Set ["b"]']);
    expect(
      await list(
        intro(
          'id: 12345678901234567001\ntags: !!set\n  ? a\n"a.b": "\\u202Ex\\u200B"\n' +
            '"\\u202Ey\\\\z": 1\nconstructor: 2\n',
        ),
        'cms/docs/intro',
      ),
    ).toEqual([
      // Once two numbers have been read as one, whether it has changed can’t be told
      'id=12345678901234567000',
      '"a.b"="\\u202Ex\\u200B"',
      '"\\u202Ey\\\\z"=1',
      'constructor=2',
    ]);
  });

  test('tells the Review dialog which changes it doesn’t show', async () => {
    const entry = await open({
      'content/posts/hello.md': md(
        'Hello',
        '  layout: post\n  published: "false"\n  x: 1\n  y:\n  tags: !!set\n    ? a\n',
      ),
    });

    const entryDraft = new EntryDraftState();

    createDraft({
      entryDraft,
      collection: /** @type {any} */ (getCollection('posts')),
      originalEntry: entry,
    });

    const [{ draft, from, to }] = getReviewFiles({
      draft: /** @type {any} */ (entryDraft.current),
      entry,
      publishedEntry: getPublishedVersion(entry),
    });

    const [{ others }] = getReviewDiffs({ draft, from, to });
    const { changes } = getUndescribedChanges(entry);
    const unseen = changes.filter((change) => change.unseen).map(({ key }) => key);
    const seen = changes.filter((change) => !change.unseen).map(({ key }) => key);

    // The diff tells a value from one of another type, and a property without a value from none,
    // but not what’s in a set
    expect(unseen).toEqual(['tags']);
    expect(seen).toEqual(expect.arrayContaining(['published', 'x', 'y']));
    expect(others.map(({ keyPath }) => keyPath)).toEqual(expect.arrayContaining(seen));
  });

  test('the editor shows a duplicated value of its own, and drops an extra key', async () => {
    const pairs = '  pairs:\n    a: x\n';
    /**
     * Get the values of the object.
     * @param {string} tone Tone.
     * @returns {string} Text.
     */
    const intro = (tone) => `  intro:\n    tone: ${tone}\n`;

    const entry = await open({
      'content/posts/hello.md': md(
        'Hello',
        `${intro('calm')}${pairs}`,
        `${intro('loud')}${pairs}    evil: EVIL\n`,
      ),
    });

    const entryDraft = new EntryDraftState();

    createDraft({
      entryDraft,
      collection: /** @type {any} */ (getCollection('posts')),
      originalEntry: entry,
    });

    const french = /** @type {any} */ (entryDraft.current).currentValues.fr;

    expect(french['intro.tone']).toBe('loud');
    expect(french['pairs.evil']).toBeUndefined();
  });

  /**
   * Publish the given files instead.
   * @param {Record<string, string>} files Text of each file.
   */
  const publish = async (files) => {
    const { entryFiles } = createFileList(
      Object.entries(files).map(([path, text]) => toItem(path, text)),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({ ...file, text: files[file.path] })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  };

  test.each([
    ['a set in an Object field', 'seo: !!set\n    ? evil\n', 'seo=Set ["evil"]'],
    ['an ordered map in an Object field', 'seo: !!omap\n    - a: EVIL\n', 'seo=Map [["a","EVIL"]]'],
    ['a set in a List field', 'authors: !!set\n    ? evil\n', 'authors=Set ["evil"]'],
    ['an ordered map in a List field', 'authors: !!omap\n    - a: x\n', 'authors=Map [["a","x"]]'],
    ['an ordered map in a KeyValue field', 'pairs: !!omap\n    - a: x\n', 'pairs=Map [["a","x"]]'],
    ['a set in a String field', 'summary: !!set\n    ? evil\n', 'summary=Set ["evil"]'],
    ['a set as a List item', 'authors:\n    - !!set\n      ? evil\n', 'authors.0=Set ["evil"]'],
    [
      'an ordered map as a variable type item',
      'blocks:\n    - !!omap\n      - type: hero\n',
      'blocks.0=Map [["type","hero"]]',
    ],
    [
      'a set inside an ordered map',
      'seo:\n    description: !!omap\n      - a: !!set\n          ? evil\n',
      'seo.description=Map [["a",["evil"]]]',
    ],
  ])('lists %s', async (_name, added, change) => {
    expect(await listAdded(`  ${added}`)).toEqual([`English ${change}`]);
  });

  test('lists a value replaced with an ordered map, and a removed set', async () => {
    const from = '  layout: post\n  published: false\n';
    const extra = '  extra:\n    a: 1\n';

    await publish({ 'content/posts/hello.md': md('Hello', from + extra) });

    expect(await listAdded('  extra: !!omap\n    - a: 1\n')).toEqual([
      'English extra=Map [["a",1]]',
      'English extra.a=(removed)',
    ]);

    await publish({
      'content/posts/hello.md': md('Hello', `${from}  seo: !!set\n    ? a\n`),
    });

    expect(await listAdded()).toEqual(['English seo=(removed)']);
  });

  test('ignores what a save removes along with a language, and lists the rest', async () => {
    const english = '---\ntitle: Hi 2\ntranslationKey: hi\npermalink: /blog/hi\n---\n';

    await publish({
      'content/blog/hi.en.md': PUBLISHED['content/blog/hi.en.md'],
      'content/blog/salut.fr.md':
        '---\ntitle: Salut\ntranslationKey: hi\npermalink: /blog/salut\n' +
        'aliases:\n  - /old\nlayout: wide\n---\n',
    });

    // The French file is deleted by the pull request
    const { entries } = await convertPullRequest(
      /** @type {any} */ ({
        number: 1,
        branch: 'cms/blog/hi',
        headSHA: 'head',
        status: 'draft',
        files: [
          { ...toItem('content/blog/salut.fr.md', ''), deleted: true },
          { ...toItem('content/blog/hi.en.md', english), text: english },
        ],
      }),
    );

    allUnpublishedEntries.current = entries;

    expect(getUndescribedChanges(entries[0]).changes.map(({ key }) => key)).toEqual(['layout']);
  });

  test('doesn’t take a property named with an empty string for one the CMS writes', async () => {
    /**
     * Get the text of the page.
     * @param {string} more Text added to the front matter.
     * @returns {string} Text.
     */
    const intro = (more) => `---\ntitle: Intro\norder: 1\n${more}---\n`;

    expect(await list({ 'content/docs/intro.md': intro('"": intro\n') }, 'cms/docs/intro')).toEqual(
      ['""="intro"'],
    );

    await publish({ 'content/docs/intro.md': intro('"": x\n') });

    expect(await list({ 'content/docs/intro.md': intro('') }, 'cms/docs/intro')).toEqual([
      '""=(removed)',
    ]);
  });

  test('tells a name with a dot apart from a property within another', async () => {
    expect(await listAdded('  "a.b": 1\n  a:\n    b: 2\n  \'"c"\': 3\n  " d": 4\n')).toEqual([
      'English "a.b"=1',
      'English a.b=2',
      'English "\\"c\\""=3',
      'English " d"=4',
    ]);
  });

  test('what a save of the CMS writes lists nothing', async () => {
    const collection = /** @type {any} */ (getCollection('posts'));

    const published = /** @type {any} */ (
      await open({ 'content/posts/hello.md': PUBLISHED['content/posts/hello.md'] })
    );

    const entry = structuredClone(published);

    entry.locales.en.content.title = 'Changed';

    const text = await formatEntryData({
      draft: {
        collection,
        collectionName: 'posts',
        collectionFile: undefined,
        fields: collection.fields,
        isIndexFile: false,
      },
      config: collection,
      _file: collection._file,
      entry,
    });

    expect(await list({ 'content/posts/hello.md': text })).toEqual([]);
  });
});
