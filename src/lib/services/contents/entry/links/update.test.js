// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import {
  collectLinkTargets,
  createLinkUpdater,
  createOwnLinkUpdater,
  findLinkTargets,
} from '$lib/services/contents/entry/links/update';
import { initTestConfig, setEntries } from '$lib/test/config';

// The backend is a derived store, so it’s mocked
const { backend } = vi.hoisted(() => ({ backend: { current: /** @type {any} */ (undefined) } }));

vi.mock('$lib/services/backends', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  backend,
}));

const TITLE = { name: 'title' };
const BODY = { name: 'body', widget: 'markdown', required: false };
const FIELDS = [TITLE, BODY];

/** @type {any} */
const CONFIG = {
  media_folder: 'static/uploads',
  publish_mode: 'editorial_workflow',
  collections: [
    { name: 'posts', folder: 'content/posts', fields: FIELDS, preview_path: '/blog/{{slug}}' },
    {
      name: 'pages',
      folder: 'content/pages',
      fields: [
        TITLE,
        BODY,
        { name: 'note', required: false },
        {
          name: 'sections',
          widget: 'list',
          required: false,
          fields: [{ name: 'text', widget: 'richtext', required: false }],
        },
      ],
    },
    {
      name: 'locked',
      folder: 'content/locked',
      fields: FIELDS,
      readonly: true,
    },
    {
      name: 'reviewed',
      folder: 'content/reviewed',
      fields: FIELDS,
      publish_mode: { type: 'editorial_workflow', external_review: true },
    },
    {
      name: 'filtered',
      folder: 'content/filtered',
      fields: FIELDS,
      filter: { field: 'title', value: 'shown' },
    },
    {
      name: 'products',
      folder: 'content/products',
      fields: FIELDS,
      preview_path: '/products/{{slug}}',
      companion_files: [{ name: 'spec', path: '{{slug}}.spec', fields: FIELDS }],
    },
    {
      name: 'raw',
      folder: 'content/raw',
      fields: [TITLE, { name: 'url', required: false }],
      link_path: '{{fields.url}}',
    },
    // Two collections on the same folder, only the second of which has the field
    { name: 'plain', folder: 'content/shared', fields: [TITLE] },
    { name: 'rich', folder: 'content/shared', fields: FIELDS },
  ],
};

/**
 * Create a stored entry.
 * @param {string} name Collection folder name.
 * @param {string} slug Slug.
 * @param {Record<string, any>} [content] Content.
 * @returns {any} Entry.
 */
const createEntry = (name, slug, content = {}) => ({
  id: `${name}/${slug}`,
  slug,
  subPath: slug,
  locales: {
    _default: {
      slug,
      path: `content/${name}/${slug}.md`,
      content: { title: slug, ...content },
    },
  },
});

/**
 * Get the body of an entry.
 * @param {any} entry Entry.
 * @returns {string} Body.
 */
const bodyOf = (entry) => entry.locales._default.content.body;
const target = createEntry('posts', 'a', { body: 'Self: [me](/blog/a)' });
const renamed = { ...createEntry('posts', 'b', { body: bodyOf(target) }), id: target.id };
const LINK = '[a](/blog/a)';
const NEW_LINK = '[a](/blog/b)';
/**
 * Create an updater for the post being renamed.
 * @returns {ReturnType<typeof createLinkUpdater>} Updater.
 */
const createUpdater = () => createLinkUpdater([{ id: target.id, before: target, after: renamed }]);
/**
 * Get the collection of the entry being saved.
 * @param {string} [name] Name.
 * @returns {any} Collection.
 */
const saved = (name = 'posts') => getCollection(name);

beforeAll(() => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});

beforeEach(async () => {
  await initTestConfig(CONFIG);
  setEntries([target]);
});

afterEach(() => {
  backend.current = undefined;
});

describe('createLinkUpdater()', () => {
  test('is inactive when no URL changes', () => {
    const links = createLinkUpdater([]);
    const entry = createEntry('pages', 'p', { body: LINK });

    expect(links.active).toBe(false);
    expect(links.find(entry)).toBeUndefined();
    expect(links.update(entry)).toBe(entry);
  });

  test('updates a copy of the entry, keeping the rest', () => {
    const entry = createEntry('pages', 'p', {
      body: LINK,
      note: LINK,
      'sections.0.text': LINK,
      'sections.1.text': 'no link',
      unknown: LINK,
      count: 1,
    });

    const links = createUpdater();
    const update = links.find(entry);

    expect(links.active).toBe(true);
    expect(update?.context.collection.name).toBe('pages');
    expect(update?.entry.locales._default.content).toEqual({
      title: 'p',
      body: NEW_LINK,
      note: LINK,
      'sections.0.text': NEW_LINK,
      'sections.1.text': 'no link',
      unknown: LINK,
      count: 1,
    });
    expect(bodyOf(entry)).toBe(LINK);
  });

  test('finds nothing in a value with the text but no link', () => {
    const entry = createEntry('pages', 'p', { body: 'See /blog/a', note: '' });

    expect(createUpdater().find(entry)).toBeUndefined();
    expect(createUpdater().update(entry)).toBe(entry);
  });

  test('keeps a locale without a change, or without content', () => {
    const entry = createEntry('pages', 'p', { body: LINK });

    entry.locales.other = { slug: 'p', path: 'content/pages/p.other.md', content: { title: 'x' } };
    entry.locales.empty = { slug: 'p', path: 'content/pages/p.empty.md' };

    const update = createUpdater().update(entry);

    expect(bodyOf(update)).toBe(NEW_LINK);
    expect(update.locales.other).toBe(entry.locales.other);
    expect(update.locales.empty).toBe(entry.locales.empty);
  });

  test('finds the link written with a trailing slash', () => {
    const entry = createEntry('pages', 'p', { body: '[a](/blog/a/)' });

    expect(bodyOf(createUpdater().update(entry))).toBe('[a](/blog/b/)');
  });

  test.each(['/blog/%E3%81%82', '/blog/%e3%81%82', '/blog/あ'])(
    'finds the link written as %s',
    (url) => {
      const before = createEntry('posts', 'あ');
      const after = { ...createEntry('posts', 'b'), id: before.id };
      const links = createLinkUpdater([{ id: before.id, before, after }]);
      const entry = createEntry('pages', 'p', { body: `[a](${url})` });

      setEntries([before]);

      expect(bodyOf(links.update(entry))).toBe('[a](/blog/b)');
    },
  );

  test('finds a link to a URL with hyphens', () => {
    const before = createEntry('posts', 'my-first-post');
    const after = { ...createEntry('posts', 'b'), id: before.id };
    const links = createLinkUpdater([{ id: before.id, before, after }]);
    const entry = createEntry('pages', 'p', { body: '[a](/blog/my-first-post)' });

    setEntries([before]);

    expect(bodyOf(links.update(entry))).toBe('[a](/blog/b)');
  });

  test.each([
    ['two runs of letters', 'a.html', 'b.html'],
    ['no letter, digit or slash', '~', 'b'],
  ])('finds a link to a URL with %s', (_name, from, to) => {
    const before = createEntry('raw', 'r', { url: from });
    const after = createEntry('raw', 'r', { url: to });
    const links = createLinkUpdater([{ id: before.id, before, after }]);
    const entry = createEntry('pages', 'p', { body: `[a](${from})` });

    setEntries([before]);

    expect(bodyOf(links.update(entry))).toBe(`[a](${to})`);
  });

  test('looks in every collection of the entry for the field', () => {
    const entry = createEntry('shared', 's', { body: LINK });
    const update = createUpdater().find(entry);

    expect(update?.context.collection.name).toBe('rich');
    expect(bodyOf(update?.entry)).toBe(NEW_LINK);
  });

  test('leaves an entry filtered out of its collection', () => {
    const shown = createEntry('filtered', 'f', { title: 'shown', body: LINK });
    const hidden = createEntry('filtered', 'g', { title: 'hidden', body: LINK });

    expect(createUpdater().find(shown)).toBeDefined();
    expect(createUpdater().find(hidden)).toBeUndefined();
  });

  test('takes the places the entry is configured in', () => {
    const entry = createEntry('elsewhere', 'e', { body: LINK });
    const context = { collection: saved('pages'), isIndexFile: false };

    expect(createUpdater().find(entry)).toBeUndefined();
    expect(bodyOf(createUpdater().update(entry, [context]))).toBe(NEW_LINK);
  });
});

describe('collectLinkTargets()', () => {
  /**
   * Get the targets for the renamed post.
   * @param {object} [args] Arguments.
   * @returns {string[]} IDs of the targets.
   */
  const collect = (args = {}) =>
    collectLinkTargets({
      links: createUpdater(),
      collection: saved(),
      originalEntry: target,
      ...args,
    }).map(({ entry }) => entry.id);

  const page = createEntry('pages', 'p', { body: LINK });
  const locked = createEntry('locked', 'l', { body: LINK });
  const reviewed = createEntry('reviewed', 'r', { body: LINK });

  test('gives nothing when no URL changes', () => {
    setEntries([target, page]);

    expect(collect({ links: createLinkUpdater([]) })).toEqual([]);
  });

  test('gives the entries with a link, with their collection', () => {
    setEntries([target, page, createEntry('pages', 'q', { body: 'none' })]);

    const targets = collectLinkTargets({
      links: createUpdater(),
      collection: saved(),
      originalEntry: target,
    });

    expect(targets).toEqual([
      { entry: expect.anything(), collection: saved('pages'), collectionFile: undefined },
    ]);
    expect(bodyOf(targets[0].entry)).toBe(NEW_LINK);
  });

  test('leaves out the entry itself and the excluded ones', () => {
    setEntries([target, page]);

    expect(collect({ excludeIds: new Set([page.id]) })).toEqual([]);
    expect(collect()).toEqual([page.id]);
  });

  test('leaves a read-only entry alone', () => {
    setEntries([target, locked, page]);

    expect(collect()).toEqual([page.id]);
  });

  test('leaves an entry reviewed externally, unless the saved one is too', () => {
    setEntries([target, reviewed, page]);

    expect(collect()).toEqual([page.id]);
    expect(collect({ collection: saved('reviewed') })).toEqual([reviewed.id, page.id]);
  });

  test('leaves an item of an array file alone with a pull request', () => {
    const item = { ...createEntry('pages', 'i', { body: LINK }), arrayIndex: 0 };

    setEntries([target, item]);

    expect(collect()).toEqual([item.id]);

    backend.current = { workflow: {} };

    expect(collect()).toEqual([]);
  });

  test('leaves out the companion files of the saved entry, but not of others', () => {
    const product = createEntry('products', 'x');
    const own = createEntry('products', 'x', { body: '[p](/products/x)' });
    const other = createEntry('products', 'y', { body: '[p](/products/x)' });

    own.id = 'own';
    other.id = 'other';
    own.locales._default.path = 'content/products/x.spec.md';
    other.locales._default.path = 'content/products/y.spec.md';
    setEntries([product, own, other]);

    const links = createLinkUpdater([
      { id: product.id, before: product, after: createEntry('products', 'z') },
    ]);

    const targets = collectLinkTargets({
      links,
      collection: saved('products'),
      originalEntry: product,
    });

    expect(targets.map(({ entry }) => entry.id)).toEqual(['other']);
  });
});

describe('findLinkTargets()', () => {
  test('finds the entries with a link to the page of the saved entry', () => {
    const page = createEntry('pages', 'p', { body: LINK });

    setEntries([target, page]);

    const targets = findLinkTargets({
      collection: saved(),
      originalEntry: target,
      savingEntry: renamed,
    });

    expect(targets.map(({ entry }) => bodyOf(entry))).toEqual([NEW_LINK]);
  });
});

describe('createOwnLinkUpdater()', () => {
  test('does nothing for a new entry', () => {
    expect(createOwnLinkUpdater({ collection: saved(), savingEntry: renamed }).active).toBe(false);
  });

  test('updates the links of the published entry', () => {
    const links = createOwnLinkUpdater({
      collection: saved(),
      originalEntry: target,
      savingEntry: renamed,
    });

    expect(bodyOf(links.update(renamed))).toBe('Self: [me](/blog/b)');
  });

  test('updates both the published and the branch URL of an entry in a pull request', () => {
    const branchEntry = {
      ...createEntry('posts', 'c'),
      id: 'draft',
      workflow: { previousPaths: ['content/posts/a.md'] },
    };

    const links = createOwnLinkUpdater({
      collection: saved(),
      originalEntry: branchEntry,
      savingEntry: { ...renamed, id: 'draft' },
    });

    const entry = createEntry('pages', 'p', { body: '[a](/blog/a) [c](/blog/c)' });

    expect(bodyOf(links.update(entry))).toBe('[a](/blog/b) [c](/blog/b)');
  });

  test('takes an entry in a pull request without a published version as it is', () => {
    setEntries([]);

    const branchEntry = { ...createEntry('posts', 'c'), workflow: {} };

    const links = createOwnLinkUpdater({
      collection: saved(),
      originalEntry: branchEntry,
      savingEntry: renamed,
    });

    const entry = createEntry('pages', 'p', { body: '[c](/blog/c)' });

    expect(bodyOf(links.update(entry))).toBe('[c](/blog/b)');
  });
});
