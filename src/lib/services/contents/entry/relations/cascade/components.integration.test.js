/* eslint-disable jsdoc/require-jsdoc */

// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { collectors } from '$lib/services/config';
import { parseRichTextFieldConfig } from '$lib/services/config/parser/fields/rich-text';
import { isConfigReadonly } from '$lib/services/config/readonly';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import {
  planCascadeDelete,
  planCascadeDeleteOrThrow,
} from '$lib/services/contents/entry/relations/cascade/delete';
import {
  buildCascadeChanges,
  collectRenameTargets,
  planCascadeRename,
} from '$lib/services/contents/entry/relations/cascade/update';
import { isWorkflowEnabled } from '$lib/services/workflow';
import {
  AUTHOR_CARD,
  BOX,
  HTML_CARD,
  MENTION,
  registerComponents,
} from '$lib/test/component-references';
import { createCollectors } from '$lib/test/config-parser';
import { createMockEntry } from '$lib/test/factories';

const i18n = {
  i18nEnabled: false,
  allLocales: ['_default'],
  initialLocales: ['_default'],
  defaultLocale: '_default',
  canonicalSlug: { key: 'translationKey' },
};

const localized = {
  ...i18n,
  i18nEnabled: true,
  allLocales: ['en', 'fr'],
  initialLocales: ['en', 'fr'],
  defaultLocale: 'en',
};

const body = { name: 'body', label: 'Body', widget: 'markdown' };
/** @type {Record<string, any>} */
const collections = {};

const resetCollections = () => {
  Object.assign(collections, {
    authors: {
      name: 'authors',
      label: 'Authors',
      _type: 'entry',
      fields: [{ name: 'title', widget: 'string' }],
      _i18n: i18n,
      _file: { format: 'yaml-frontmatter', extension: 'md' },
    },
    posts: {
      name: 'posts',
      label: 'Posts',
      _type: 'entry',
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'writer', widget: 'relation', collection: 'authors', required: false },
        body,
      ],
      _i18n: i18n,
      _file: { format: 'yaml-frontmatter', extension: 'md' },
    },
  });
};

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en' }),
);

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: {} }, collectors: {} }));

vi.mock('$lib/services/config/readonly', () => ({ isConfigReadonly: vi.fn(() => false) }));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getCollection: vi.fn((name) => collections[name]),
  getCollectionLabel: vi.fn(({ label, name }) => label ?? name),
}));

vi.mock('$lib/services/contents/collection/entries', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getEntriesByCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/companions', () => ({
  getExistingCompanionFileEntries: vi.fn(() => []),
  getMainEntry: vi.fn(),
}));

vi.mock('$lib/services/contents/entry/collections', () => ({
  getAssociatedCollections: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/entry/summary', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getEntrySummary: vi.fn((_collection, { slug }) => slug),
}));

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));

vi.mock('$lib/services/workflow', () => ({
  getPublishedVersion: vi.fn(() => undefined),
  isWorkflowEnabled: vi.fn(() => false),
}));

/** A component with a list of authors. */
const AUTHORS = {
  id: 'authors',
  label: 'Authors',
  fields: [
    {
      name: 'authors',
      label: 'Names',
      widget: 'relation',
      collection: 'authors',
      multiple: true,
      min: 1,
    },
  ],
  pattern: /^::authors\[(?<list>[^\]]*)\]$/m,
  fromBlock: (/** @type {any} */ match) => ({
    authors: match.groups.list.split(',').filter(Boolean),
  }),
  toBlock: (/** @type {any} */ { authors = [] }) => `::authors[${authors.join(',')}]`,
};

/** A component whose source encodes the value, so it can’t be edited in place. */
const ENCODED = {
  id: 'encoded',
  label: 'Encoded',
  fields: [{ name: 'author', label: 'Author', widget: 'relation', collection: 'authors' }],
  pattern: /^::enc\[(?<code>[^\]]*)\]$/m,
  fromBlock: (/** @type {any} */ { groups }) => ({ author: atob(groups.code) }),
  toBlock: (/** @type {any} */ { author = '' }) => `::enc[${btoa(author)}]`,
};

/** A component with a label beside the value. */
const LABELED = {
  id: 'labeled',
  label: 'Labeled',
  fields: [
    { name: 'label', widget: 'string', required: false },
    { name: 'author', label: 'Author', widget: 'relation', collection: 'authors' },
  ],
  pattern: /^::labeled\{label="(?<label>[^"]*)" author="(?<author>[^"]*)"\}$/m,
  toBlock: (/** @type {any} */ { label = '', author = '' }) =>
    `::labeled{label="${label}" author="${author}"}`,
};

/** A component referencing an author and a tag, which can go by the same slug. */
const BYLINE = {
  id: 'byline',
  label: 'Byline',
  fields: [
    { name: 'tag', label: 'Tag', widget: 'relation', collection: 'tags' },
    { name: 'author', label: 'Author', widget: 'relation', collection: 'authors', required: false },
  ],
  pattern: /^::byline\[(?<tag>[\w-]*)\|(?<author>[\w-]*)\]$/m,
  toBlock: (/** @type {any} */ { tag = '', author = '' }) => `::byline[${tag}|${author}]`,
};

/** A component writing the value twice, only one of which is read back. */
const PROFILE_LINK = {
  id: 'profile-link',
  label: 'Profile Link',
  fields: [{ name: 'author', label: 'Author', widget: 'relation', collection: 'authors' }],
  pattern: /^<a data-author="(?<author>[^"]*)" href="[^"]*">Profile<\/a>$/m,
  toBlock: (/** @type {any} */ { author = '' }) =>
    `<a data-author="${author}" href="/authors/${author}">Profile</a>`,
  htmlSelector: 'a[data-author]',
  fromBlockHTML: (/** @type {HTMLElement} */ element) => ({ author: element.dataset.author }),
  toBlockHTML: (/** @type {any} */ { author = '' }) =>
    `<a data-author="${author}" href="/authors/${author}">Profile</a>`,
};

/**
 * Create an author entry.
 * @param {string} slug Slug.
 * @returns {any} Entry.
 */
const author = (slug) =>
  createMockEntry({ slug, folder: 'content/authors', content: { _default: { title: slug } } });

/**
 * Create a post.
 * @param {string} slug Slug.
 * @param {string} text Body.
 * @param {Record<string, any>} [content] Other values.
 * @returns {any} Entry.
 */
const post = (slug, text, content = {}) =>
  createMockEntry({
    slug,
    folder: 'content/posts',
    content: { _default: { title: slug, body: text, ...content } },
  });

/** @type {any[]} */
let posts = [];

/**
 * Register the RichText field of the posts, as the configuration parser does.
 * @param {any} [field] Field configuration.
 */
const setUp = (field = body) => {
  collections.posts.fields = collections.posts.fields.map((/** @type {any} */ f) =>
    f.name === field.name ? field : f,
  );
  parseRichTextFieldConfig({
    config: field,
    context: /** @type {any} */ ({ collection: collections.posts, typedKeyPath: field.name }),
    collectors,
  });
};

/**
 * Rename an author.
 * @param {string} from Old slug.
 * @param {string} to New slug.
 * @returns {ReturnType<typeof planCascadeRename>} Plan.
 */
const rename = (from = 'jane', to = 'joan') =>
  planCascadeRename({
    collection: collections.authors,
    originalEntry: author(from),
    savingEntry: author(to),
  });

/**
 * Get the new body of the only target.
 * @param {Pick<ReturnType<typeof planCascadeRename>, 'targets'>} plan Plan.
 * @param {string} [locale] Locale.
 * @returns {string} Body.
 */
const bodyOf = (plan, locale = '_default') =>
  /** @type {any} */ (plan.targets[0].entry.locales[locale].content).body;

/**
 * Rename in a single post.
 * @param {string} text Body.
 * @param {string} [from] Old slug.
 * @param {string} [to] New slug.
 * @returns {string | undefined} New body, or `undefined` if refused.
 */
const renameBody = (text, from, to) => {
  posts = [post('a', text)];

  const plan = rename(from, to);

  return plan.failures.length ? undefined : bodyOf(plan);
};

/**
 * Delete an author.
 * @param {string} [slug] Slug.
 * @returns {ReturnType<typeof planCascadeDelete>} Plan.
 */
const remove = (slug = 'jane') =>
  planCascadeDelete({ collection: collections.authors, entries: [author(slug)] });

beforeEach(() => {
  resetCollections();
  Object.assign(collectors, createCollectors());
  customComponentRegistry.clear();
  fieldConfigCacheMap.clear();
  posts = [];
  vi.mocked(isConfigReadonly).mockReturnValue(false);
  vi.mocked(isWorkflowEnabled).mockReturnValue(false);
  vi.mocked(getEntriesByCollection).mockImplementation((name) =>
    name === 'posts' ? posts : [author('jane'), author('john'), author('1')],
  );
});

describe('renaming', () => {
  test('edits the instances in place, leaving everything else as it is', () => {
    registerComponents(AUTHOR_CARD, MENTION);
    setUp();

    const text = [
      'jane said:  ',
      '',
      '::author[jane]',
      '',
      '- hi @(jane) and @(john)',
      '- jane',
      '',
      '::author[john]',
      '',
      '::author[jane]',
    ].join('\n');

    expect(renameBody(text)).toBe(
      text.replaceAll('[jane]', '[joan]').replace('@(jane)', '@(joan)'),
    );
  });

  test('keeps the indentation of an instance, and CRLF line endings become LF', () => {
    registerComponents({ ...AUTHOR_CARD, pattern: /^ *::author\[(?<author>[\w-]*)\]$/m });
    setUp();

    expect(renameBody('text\r\n\r\n  ::author[jane]\r\n')).toBe('text\n\n  ::author[joan]\n');
  });

  test('picks the occurrence that is the value', () => {
    registerComponents(LABELED);
    setUp();

    expect(renameBody('::labeled{label="jane" author="jane"}')).toBe(
      '::labeled{label="jane" author="joan"}',
    );
    expect(renameBody('::labeled{label="1" author="1"}', '1', '2')).toBe(
      '::labeled{label="1" author="2"}',
    );
    expect(renameBody('::labeled{label="x1 10" author="1"}', '1', '2')).toBe(
      '::labeled{label="x1 10" author="2"}',
    );
  });

  test('updates several values in one instance', () => {
    registerComponents(AUTHORS);
    setUp();

    expect(renameBody('::authors[jane,john,jane]')).toBe('::authors[joan,john,joan]');
  });

  test('updates nested components from the inside out', () => {
    registerComponents(AUTHOR_CARD, BOX, MENTION);
    setUp();

    expect(renameBody('<box>\n::author[jane]\n\nby @(jane)\n</box>')).toBe(
      '<box>\n::author[joan]\n\nby @(joan)\n</box>',
    );
  });

  test('writes an instance again with `toBlock` when it can’t be edited in place', () => {
    registerComponents(ENCODED);
    setUp();

    expect(renameBody(`a\n\n::enc[${btoa('jane')}]\n\nb`)).toBe(`a\n\n::enc[${btoa('joan')}]\n\nb`);
  });

  test('updates an MDX component', () => {
    registerComponents({
      id: 'chip',
      label: 'Chip',
      jsx: { name: 'Chip', inline: true },
      fields: [{ name: 'author', widget: 'relation', collection: 'authors' }],
    });
    collections.posts._file = { format: 'yaml-frontmatter', extension: 'mdx' };
    setUp({ name: 'body', widget: 'markdown', jsx: true });

    expect(renameBody('a <Chip author="jane" /> b')).toBe('a <Chip author="joan" /> b');
    // The editor doesn’t load a value with broken syntax, which is refused
    posts = [post('a', 'a <Chip author="jane" /> {')];
    expect(rename().failures).toHaveLength(1);
  });

  test('updates an HTML value', () => {
    registerComponents(HTML_CARD);
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(renameBody('<p>jane</p>\n<x-card data-author="jane"></x-card>')).toBe(
      '<p>jane</p>\n<x-card data-author="joan"></x-card>',
    );
  });

  test('writes an HTML element again with `toBlockHTML`', () => {
    registerComponents({
      ...HTML_CARD,
      fromBlockHTML: (/** @type {HTMLElement} */ el) => ({ author: atob(el.dataset.a ?? '') }),
      toBlockHTML: (/** @type {any} */ { author: a }) => `<x-card data-a="${btoa(a)}"></x-card>`,
    });
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(renameBody(`<p>a</p><x-card data-a="${btoa('jane')}"></x-card>`)).toBe(
      `<p>a</p><x-card data-a="${btoa('joan')}"></x-card>`,
    );
    // Something `toBlockHTML` doesn’t write would be lost
    expect(renameBody(`<x-card data-a="${btoa('jane')}" class="big"></x-card>`)).toBeUndefined();
  });

  test('refuses a component whose `toBlock` throws, or gives another output each time', () => {
    registerComponents({
      ...ENCODED,
      toBlock: () => {
        throw new Error('no');
      },
    });
    setUp();
    expect(renameBody(`::enc[${btoa('jane')}]`)).toBeUndefined();

    let count = 0;

    registerComponents({
      ...ENCODED,
      pattern: /^::enc\[(?<code>[^\]]*)\](?:\{(?<n>\d+)\})?$/m,
      toBlock: (/** @type {any} */ { author: a }) => {
        count += 1;

        return `::enc[${btoa(a)}]{${count}}`;
      },
    });
    expect(renameBody(`::enc[${btoa('jane')}]{9}`)).toBeUndefined();

    registerComponents({ ...ENCODED, toBlock: () => undefined });
    expect(renameBody(`::enc[${btoa('jane')}]`)).toBeUndefined();
  });

  test('refuses a rewrite that loses something', () => {
    registerComponents({ ...ENCODED, pattern: /^::enc\[(?<code>[^\]]*)\](?:\{\w+\})?$/m });
    setUp();

    expect(renameBody(`::enc[${btoa('jane')}]{extra}`)).toBeUndefined();
  });

  test('updates values that depend on the locale', () => {
    collections.posts._i18n = localized;
    registerComponents({
      ...AUTHOR_CARD,
      pattern: /^::author\[(?<author>[\w/-]*)\]$/m,
      fields: [{ ...AUTHOR_CARD.fields[0], value_field: '{{locale}}/{{slug}}' }],
    });
    setUp({ name: 'body', widget: 'markdown', i18n: true });
    posts = [
      createMockEntry({
        slug: 'a',
        folder: 'content/posts',
        content: {
          en: { body: '::author[en/jane]' },
          fr: { body: '::author[fr/jane]' },
        },
      }),
    ];

    const plan = rename();

    expect(plan.failures).toEqual([]);
    expect(bodyOf(plan, 'en')).toBe('::author[en/joan]');
    expect(bodyOf(plan, 'fr')).toBe('::author[fr/joan]');
  });

  test('gives one target to an entry with both kinds of references', () => {
    registerComponents(AUTHOR_CARD);
    setUp();
    collectors.relationFields.add(
      /** @type {any} */ ({
        fieldConfig: collections.posts.fields[1],
        context: { collection: collections.posts, typedKeyPath: 'writer' },
      }),
    );
    posts = [post('a', '::author[jane]', { writer: 'jane' })];

    const plan = rename();

    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0].entry.locales._default.content).toEqual({
      title: 'a',
      writer: 'joan',
      body: '::author[joan]',
    });
    expect(
      collectRenameTargets({
        collection: collections.authors,
        originalEntry: author('jane'),
        savingEntry: author('joan'),
        components: false,
      })[0].entry.locales._default.content?.body,
    ).toBe('::author[jane]');
  });

  test('does nothing when the slug doesn’t change or nothing can reference the entry', () => {
    registerComponents(AUTHOR_CARD);
    setUp();
    posts = [post('a', '::author[jane]')];

    expect(rename('jane', 'jane')).toEqual({ targets: [], failures: [] });
    collections.posts.fields[2] = { name: 'body', widget: 'markdown', editor_components: [] };
    collectors.richTextFields.clear();
    expect(rename()).toEqual({ targets: [], failures: [] });
  });

  test('throws naming the entries that can’t be updated', async () => {
    registerComponents({ ...ENCODED, toBlock: () => undefined });
    setUp();
    posts = [post('a', `::enc[${btoa('jane')}]`)];

    await expect(
      buildCascadeChanges({
        collection: collections.authors,
        originalEntry: author('jane'),
        savingEntry: author('joan'),
      }),
    ).rejects.toThrow('cannot_rename_component_referenced_entry');
  });

  test('refuses a read-only entry holding only a component reference', async () => {
    registerComponents(AUTHOR_CARD);
    setUp();
    posts = [post('a', '::author[jane]')];
    vi.mocked(isConfigReadonly).mockImplementation((args) => args?.collection?.name === 'posts');

    await expect(
      buildCascadeChanges({
        collection: collections.authors,
        originalEntry: author('jane'),
        savingEntry: author('joan'),
      }),
    ).rejects.toThrow('cannot_rename_referenced_entry');
  });

  test('refuses a reference in a file holding all entries, with Editorial Workflow', () => {
    registerComponents({
      ...AUTHOR_CARD,
      fields: [{ ...AUTHOR_CARD.fields[0], required: false }],
    });
    setUp();
    posts = [{ ...post('a', '::author[jane]'), arrayIndex: 0 }];

    expect(rename().targets).toHaveLength(1);
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);

    const plan = rename();

    expect(plan.targets).toEqual([]);
    expect(plan.failures).toHaveLength(1);
    expect(remove().blockers).toEqual([
      expect.objectContaining({
        messages: ['cannot_update_component_reference'],
      }),
    ]);
  });
});

describe('the updater', () => {
  const numeric = {
    ...AUTHOR_CARD,
    fields: [{ ...AUTHOR_CARD.fields[0], required: false }],
    pattern: /^::author\[(?<author>\d*)\]$/m,
    fromBlock: (/** @type {any} */ { groups }) => ({
      author: groups.author ? Number(groups.author) : '',
    }),
  };

  test('keeps the type of a number', () => {
    registerComponents(numeric);
    setUp();

    expect(renameBody('::author[1]\n\n::author[]', '1', '2')).toBe('::author[2]\n\n::author[]');
    // `toBlock` writes `null` for the cleared number, which is read as another value
    posts = [post('a', '::author[1]')];
    expect(remove('1').targets[0].entry.locales._default.content?.body).toBe('::author[]');
  });

  test('writes several values the text doesn’t hold as they are', () => {
    registerComponents({
      id: 'pair',
      label: 'Pair',
      fields: ['first', 'second'].map((name) => ({ ...AUTHOR_CARD.fields[0], name })),
      pattern: /^::pair\[(?<first>[^\]]*)\]\[(?<second>[^\]]*)\]$/m,
      fromBlock: (/** @type {any} */ { groups }) => ({
        first: atob(groups.first),
        second: atob(groups.second),
      }),
      toBlock: (/** @type {any} */ { first, second }) => `::pair[${btoa(first)}][${btoa(second)}]`,
    });
    setUp();

    expect(renameBody(`::pair[${btoa('jane')}][${btoa('jane')}]`)).toBe(
      `::pair[${btoa('joan')}][${btoa('joan')}]`,
    );
  });

  test('leaves alone an instance `fromBlock` throws on', () => {
    registerComponents({
      ...AUTHOR_CARD,
      fromBlock: (/** @type {any} */ { groups }) => {
        if (groups.author === 'boom') {
          throw new Error('Boom');
        }

        return { author: groups.author };
      },
    });
    setUp();

    expect(renameBody('::author[boom]\n\n::author[jane]')).toBe('::author[boom]\n\n::author[joan]');
  });

  test('refuses a nested component that can’t be updated', () => {
    registerComponents(BOX, { ...ENCODED, toBlock: () => undefined });
    setUp();

    expect(renameBody(`<box>\n::enc[${btoa('jane')}]\n</box>`)).toBeUndefined();
  });

  test('refuses a rewrite that would be read as another component', () => {
    registerComponents(
      { id: 'vip', label: 'VIP', fields: [], pattern: /@\(joan\)/, toBlock: () => '@(joan)' },
      MENTION,
    );
    setUp();

    expect(renameBody('hi @(jane)')).toBeUndefined();
  });

  describe('in an HTML value', () => {
    const html = { name: 'body', widget: 'richtext', format: 'html' };

    const encoded = {
      ...HTML_CARD,
      fromBlockHTML: (/** @type {HTMLElement} */ el) => ({ author: atob(el.dataset.a ?? '') }),
      toBlockHTML: (/** @type {any} */ { author: a }) => `<x-card data-a="${btoa(a)}"></x-card>`,
    };

    const source = `<x-card data-a="${btoa('jane')}"></x-card>`;

    test.each([
      ['not a string', () => undefined],
      ['two elements', () => '<x-card></x-card><x-card></x-card>'],
      ['text around the element', () => 'a <x-card></x-card>'],
      ['another element', () => '<p></p>'],
      ['another value', () => `<x-card data-a="${btoa('john')}"></x-card>`],
    ])('refuses a `toBlockHTML` giving %s', (_label, toBlockHTML) => {
      registerComponents({ ...encoded, toBlockHTML });
      setUp(html);

      expect(renameBody(source)).toBeUndefined();
    });

    test('refuses a rewrite that changes another instance', () => {
      registerComponents({
        ...encoded,
        fromBlockHTML: (/** @type {HTMLElement} */ el) => ({
          author: atob(el.dataset.a ?? ''),
          previous: el.previousElementSibling?.getAttribute('data-a') ?? '',
        }),
        toBlockHTML: (/** @type {any} */ { author: a }) => `<x-card data-a="${btoa(a)}"></x-card>`,
      });
      setUp(html);

      expect(renameBody(`${source}<x-card data-a="${btoa('john')}"></x-card>`)).toBeUndefined();
    });

    test('updates a component holding HTML, or refuses it', () => {
      const box = {
        id: 'html-box',
        label: 'HTML Box',
        fields: [{ ...html, label: 'Body' }],
        pattern: /^<x-box>(?<body>.*)<\/x-box>$/m,
        toBlock: (/** @type {any} */ { body: b }) => `<x-box>${b}</x-box>`,
        htmlSelector: 'x-box',
        fromBlockHTML: (/** @type {HTMLElement} */ el) => ({ body: el.innerHTML }),
        toBlockHTML: (/** @type {any} */ { body: b }) => `<x-box>${b}</x-box>`,
      };

      registerComponents(box, HTML_CARD);
      setUp(html);
      expect(renameBody('<x-box><x-card data-author="jane"></x-card></x-box>')).toBe(
        '<x-box><x-card data-author="joan"></x-card></x-box>',
      );

      registerComponents({
        ...HTML_CARD,
        toBlockHTML: () => undefined,
        fromBlockHTML: encoded.fromBlockHTML,
      });
      expect(renameBody(`<x-box>${source}</x-box>`)).toBeUndefined();
    });

    test('clears a value, and removes an item from a list', () => {
      registerComponents({ ...HTML_CARD, fields: [{ ...HTML_CARD.fields[0], required: false }] });
      setUp(html);
      posts = [post('a', '<x-card data-author="jane"></x-card>')];
      expect(remove().targets[0].entry.locales._default.content?.body).toBe(
        '<x-card data-author=""></x-card>',
      );

      registerComponents({
        ...AUTHORS,
        htmlSelector: 'x-list',
        fromBlockHTML: (/** @type {HTMLElement} */ el) => ({
          authors: (el.dataset.list ?? '').split(',').filter(Boolean),
        }),
        toBlockHTML: (/** @type {any} */ { authors }) =>
          `<x-list data-list="${authors.join(',')}"></x-list>`,
      });
      collectors.richTextFields.clear();
      setUp(html);
      posts = [post('a', '<x-list data-list="jane,john"></x-list>')];
      expect(remove().targets[0].entry.locales._default.content?.body).toBe(
        '<x-list data-list="john"></x-list>',
      );
    });

    test('names the instances in blockers', () => {
      registerComponents(HTML_CARD);
      setUp(html);
      posts = [
        post('a', '<x-card data-author="john"></x-card><x-card data-author="jane"></x-card>'),
      ];

      expect(remove().blockers).toEqual([expect.objectContaining({ keyPath: 'body:1:author' })]);
    });
  });

  test('leaves the component references out when asked to', () => {
    registerComponents(AUTHOR_CARD);
    setUp();
    posts = [post('a', '::author[jane]')];

    expect(
      planCascadeDelete({
        collection: collections.authors,
        entries: [author('jane')],
        components: false,
      }),
    ).toEqual({ targets: [], blockers: [] });
  });
});

describe('deleting', () => {
  test('blocks when a required field would be left empty', () => {
    registerComponents(AUTHOR_CARD);
    setUp();
    posts = [post('a', 'x\n\n::author[jane]\n\n::author[john]\n\n::author[jane]')];

    const { blockers } = remove();

    expect(blockers).toEqual([
      expect.objectContaining({
        fieldLabel: 'Body › Author Card › Author',
        keyPath: 'body:0:author',
        messages: ['validation.value_missing'],
      }),
      expect.objectContaining({ keyPath: 'body:2:author' }),
    ]);
    expect(() =>
      planCascadeDeleteOrThrow(
        { collection: collections.authors, entries: [author('jane')] },
        'Blocked',
      ),
    ).toThrow('Blocked');
  });

  test('clears an optional field', () => {
    registerComponents({
      ...AUTHOR_CARD,
      fields: [{ ...AUTHOR_CARD.fields[0], required: false }],
    });
    setUp();
    posts = [post('a', '::author[jane]\n\nby jane')];

    const plan = remove();

    expect(plan.blockers).toEqual([]);
    expect(plan.targets[0].entry.locales._default.content?.body).toBe('::author[]\n\nby jane');
  });

  test('drops an item from a list, checking the item count', () => {
    registerComponents({ ...AUTHORS, fields: [{ ...AUTHORS.fields[0], min: 2 }] });
    setUp();
    posts = [post('a', '::authors[jane,john,1]'), post('b', '::authors[jane,john]')];

    const plan = remove();

    expect(plan.targets[0].entry.locales._default.content?.body).toBe('::authors[john,1]');
    expect(plan.blockers).toEqual([
      expect.objectContaining({
        entry: expect.objectContaining({ slug: 'b' }),
        keyPath: 'body:0:authors',
        messages: ['validation.range_underflow.select'],
      }),
    ]);
  });

  test('blocks a reference that can’t be removed, and a read-only entry', () => {
    registerComponents({ ...MENTION, fields: [{ ...MENTION.fields[0], required: false }] });
    setUp();
    posts = [post('a', 'hi @(jane)')];

    expect(remove().blockers).toEqual([
      expect.objectContaining({ messages: ['cannot_update_component_reference'] }),
    ]);
    expect(remove().targets).toEqual([]);

    vi.mocked(isConfigReadonly).mockImplementation((args) => args?.collection?.name === 'posts');

    expect(remove().blockers).toEqual([
      expect.objectContaining({ messages: ['readonly_reference'] }),
    ]);
  });

  test('clears a nested reference', () => {
    registerComponents(
      { ...AUTHOR_CARD, fields: [{ ...AUTHOR_CARD.fields[0], required: false }] },
      BOX,
    );
    setUp();
    posts = [post('a', '<box>\n::author[jane]\n</box>')];

    expect(remove().targets[0].entry.locales._default.content?.body).toBe(
      '<box>\n::author[]\n</box>',
    );
  });

  test('looks at no body when nothing can reference the entry', () => {
    registerComponents(AUTHOR_CARD);
    posts = [post('a', '::author[jane]')];

    expect(remove()).toEqual({ targets: [], blockers: [] });
  });
});

describe('a component with Relation fields pointing at different collections', () => {
  beforeEach(() => {
    collections.tags = { ...collections.authors, name: 'tags', label: 'Tags' };
    registerComponents(BYLINE);
    setUp();
  });

  test('only updates the reference to the renamed entry, not another entry sharing its slug', () => {
    expect(renameBody('::byline[jane|jane]')).toBe('::byline[jane|joan]');
    expect(renameBody('::byline[jane|john]\n\n::byline[x|jane]')).toBe(
      '::byline[jane|john]\n\n::byline[x|joan]',
    );
  });

  test('only removes the reference to the deleted entry', () => {
    posts = [post('a', '::byline[jane|jane]')];

    const plan = remove();

    expect(plan.blockers).toEqual([]);
    expect(bodyOf(plan)).toBe('::byline[jane|]');

    posts = [post('a', '::byline[jane|john]')];

    expect(remove()).toEqual({ targets: [], blockers: [] });
  });
});

describe('a component writing the value more than once', () => {
  beforeEach(() => {
    registerComponents(PROFILE_LINK);
  });

  test('updates every copy in Markdown', () => {
    setUp();

    expect(renameBody('Text\n\n<a data-author="jane" href="/authors/jane">Profile</a>')).toBe(
      'Text\n\n<a data-author="joan" href="/authors/joan">Profile</a>',
    );
  });

  test('updates every copy in HTML', () => {
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(renameBody('<p>Text</p><a data-author="jane" href="/authors/jane">Profile</a>')).toBe(
      '<p>Text</p><a data-author="joan" href="/authors/joan">Profile</a>',
    );
  });
});

describe('a component with two rich text fields', () => {
  const COLUMNS = {
    id: 'columns',
    label: 'Columns',
    fields: [
      { name: 'left', widget: 'markdown' },
      { name: 'right', widget: 'markdown' },
    ],
    pattern: /^<cols>\n(?<left>[\s\S]*?)\n---\n(?<right>[\s\S]*?)\n<\/cols>$/m,
    toBlock: (/** @type {any} */ { left = '', right = '' }) =>
      `<cols>\n${left}\n---\n${right}\n</cols>`,
  };

  test('checks the instance in each field on its own', () => {
    registerComponents(AUTHORS, COLUMNS);
    setUp();
    posts = [post('a', '<cols>\n::authors[jane,john]\n---\n::authors[jane]\n</cols>')];

    expect(remove().blockers).toEqual([
      expect.objectContaining({
        keyPath: 'body:1:authors',
        messages: ['validation.value_missing'],
      }),
    ]);
  });

  test('handles lists of different lengths', () => {
    registerComponents(
      {
        id: 'team',
        label: 'Team',
        fields: [
          {
            name: 'rows',
            widget: 'list',
            fields: [
              { name: 'author', widget: 'relation', collection: 'authors', required: false },
            ],
          },
        ],
        pattern: /^::team\[(?<list>[^\]]*)\]$/m,
        fromBlock: (/** @type {any} */ match) => ({
          rows: match.groups.list.split(',').map((/** @type {string} */ slug) => ({
            author: slug,
          })),
        }),
        toBlock: (/** @type {any} */ { rows = [] }) =>
          `::team[${rows.map((/** @type {any} */ row) => row.author).join(',')}]`,
      },
      COLUMNS,
    );
    setUp();
    posts = [post('a', '<cols>\n::team[jane]\n---\n::team[john,x,jane]\n</cols>')];

    const plan = remove();

    expect(plan.blockers).toEqual([]);
    expect(bodyOf(plan)).toBe('<cols>\n::team[]\n---\n::team[john,x,]\n</cols>');
  });
});

describe('a value that could break out of the component', () => {
  const REF = {
    id: 'ref',
    label: 'Reference',
    fields: [{ name: 'author', label: 'Author', widget: 'relation', collection: 'authors' }],
    pattern: /^{{<\s*ref\s+(?<author>.+?)\s*>}}$/m,
    toBlock: (/** @type {any} */ props) => `{{< ref ${props.author ?? ''} >}}`,
  };

  test('is refused if it has syntax characters the old one doesn’t have', () => {
    registerComponents(REF);
    setUp();

    expect(renameBody('{{< ref jane >}}', 'jane', 'x >}} <img src=x>')).toBeUndefined();
    expect(renameBody('{{< ref jane >}}', 'jane', 'jane-(2)')).toBeUndefined();
    expect(renameBody('{{< ref jane-(1) >}}', 'jane-(1)', 'jane-(2)')).toBe('{{< ref jane-(2) >}}');
  });

  test('is refused in HTML as well', () => {
    registerComponents({
      ...HTML_CARD,
      fromBlockHTML: (/** @type {HTMLElement} */ element) => ({ author: element.innerHTML }),
      toBlockHTML: (/** @type {any} */ props) => `<x-card>${props.author ?? ''}</x-card>`,
    });
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(
      renameBody('<x-card>jane</x-card>', 'jane', '<img src="x" onerror="alert(1)">'),
    ).toBeUndefined();
    expect(renameBody('<x-card>jane</x-card>')).toBe('<x-card>joan</x-card>');
  });

  test('is refused if it has them in another order, or adds an argument', () => {
    registerComponents(REF);
    setUp();

    expect(renameBody('{{< ref "a=b" >}}', '"a=b"', 'x" onclick="y=1')).toBeUndefined();
    expect(renameBody('{{< ref "a=b" >}}', '"a=b"', '"a=c"')).toBe('{{< ref "a=c" >}}');
    expect(renameBody('{{< ref jane >}}', 'jane', 'john extra')).toBeUndefined();
    expect(renameBody('{{< ref jane doe >}}', 'jane doe', 'jane-doe')).toBe('{{< ref jane-doe >}}');
  });

  test('is refused if it adds a scheme to a URL', () => {
    registerComponents({
      ...REF,
      pattern: /^\[Profile\]\((?<author>[^)]*)\)$/m,
      toBlock: (/** @type {any} */ props) => `[Profile](${props.author ?? ''})`,
    });
    setUp();

    expect(renameBody('[Profile](jane)', 'jane', 'data:text/html,x')).toBeUndefined();
    expect(renameBody('[Profile](jane)', 'jane', 'javascript&colon;alert%281%29')).toBeUndefined();
    expect(renameBody('[Profile](jane)')).toBe('[Profile](joan)');
  });
});

describe('the rest of an HTML value', () => {
  beforeEach(() => {
    registerComponents(HTML_CARD);
    setUp({ name: 'body', widget: 'richtext', format: 'html' });
  });

  test('is kept as it’s written', () => {
    const before = '<P class=\'a\'>A&nbsp;&copy;<br/>jane</P><x-card data-author="john"></x-card>';
    const after = '<table><tr><td>1</table><video controls></video>';

    expect(renameBody(`${before}<x-card data-author="jane"></x-card>${after}`)).toBe(
      `${before}<x-card data-author="joan"></x-card>${after}`,
    );
  });

  test('isn’t confused by the same HTML in a comment, which is refused', () => {
    const card = '<x-card data-author="jane"></x-card>';

    expect(renameBody(`${card}<!-- ${card} -->`)).toBe(
      `<x-card data-author="joan"></x-card><!-- ${card} -->`,
    );
    expect(renameBody(`<!-- ${card} -->${card}`)).toBeUndefined();
  });

  test('is refused if an instance is written in a way that can’t be found', () => {
    expect(renameBody("<x-card data-author='jane'  ></x-card>")).toBeUndefined();
    // One that isn’t changed doesn’t matter
    expect(
      renameBody('<x-card data-author=\'john\'></x-card><x-card data-author="jane"></x-card>'),
    ).toBe('<x-card data-author=\'john\'></x-card><x-card data-author="joan"></x-card>');
  });

  test('updates many references without reading the whole value for each', () => {
    const decoys = '<i>jane</i>'.repeat(49);
    const cards = '<x-card data-author="jane"></x-card>'.repeat(300);

    expect(renameBody(`${decoys}${cards}`)).toBe(`${decoys}${cards.replaceAll('jane', 'joan')}`);
  });
});

describe('a component written in another way than its output', () => {
  test('is refused if the old value would be left in a place that isn’t read', () => {
    registerComponents(PROFILE_LINK);
    setUp();

    // The title would be lost, and the URL left as it is
    expect(
      renameBody('<a data-author="jane" href="/authors/jane?title=Dr">Profile</a>'),
    ).toBeUndefined();
    expect(renameBody('<a data-author="jane" href="/about?x=1">Profile</a>')).toBe(
      '<a data-author="joan" href="/about?x=1">Profile</a>',
    );
  });

  test('is refused in HTML as well', () => {
    registerComponents(PROFILE_LINK);
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(
      renameBody('<a data-author="jane" href="/authors/jane?title=Dr">Profile</a>'),
    ).toBeUndefined();
  });

  test('is found in HTML as the component writes it', () => {
    registerComponents({
      ...HTML_CARD,
      toBlockHTML: (/** @type {any} */ { author: a = '' }) => `<x-card open data-author="${a}"/>`,
    });
    setUp({ name: 'body', widget: 'richtext', format: 'html' });

    expect(renameBody('<x-card open data-author="jane"/>')).toBe(
      '<x-card open="" data-author="joan"></x-card>',
    );
  });

  test('is refused if a long line has too many references', () => {
    registerComponents(MENTION);
    setUp();

    expect(renameBody('hi @(jane) there '.repeat(8000))).toBeUndefined();
    expect(renameBody('hi @(jane) there\n\n'.repeat(1000))).toBe(
      'hi @(joan) there\n\n'.repeat(1000),
    );
  });

  test('is refused if looking for the value takes too long', () => {
    registerComponents({
      ...LABELED,
      toBlock: () => '',
      pattern: /^::labeled\{label="(?<label>[^"]*)" author="(?<author>[^"]*)"\}$/m,
    });
    setUp();

    const label = `${'jane '.repeat(40)}${'x'.repeat(600_000)}`;

    expect(renameBody(`::labeled{label="${label}" author="jane"}`)).toBeUndefined();
    expect(renameBody(`::labeled{label="${'jane '.repeat(40)}" author="jane"}`)).toBeDefined();
  });
});

describe('a component whose output can’t be used', () => {
  const HTML_FIELD = { name: 'body', widget: 'richtext', format: 'html' };

  const fail = () => {
    throw new Error('no');
  };

  test('is still edited in place', () => {
    registerComponents({ ...AUTHOR_CARD, toBlock: fail });
    setUp();

    expect(renameBody('::author[jane]')).toBe('::author[joan]');
  });

  test('is refused if only one of the values can be edited in place', () => {
    registerComponents({
      ...AUTHOR_CARD,
      fields: [
        AUTHOR_CARD.fields[0],
        { name: 'editor', label: 'Editor', widget: 'relation', collection: 'authors' },
      ],
      pattern: /^::pair\[(?<code>[^|]*)\|(?<editor>[^\]]*)\]$/m,
      fromBlock: (/** @type {any} */ { groups }) => ({
        author: atob(groups.code),
        editor: groups.editor,
      }),
      toBlock: fail,
    });
    setUp();

    expect(renameBody(`::pair[${btoa('jane')}|jane]`)).toBeUndefined();
  });

  test('blocks removing an item from a list', () => {
    registerComponents({ ...AUTHORS, toBlock: fail });
    setUp();
    posts = [post('a', '::authors[jane,john]')];

    expect(remove().blockers).toEqual([
      expect.objectContaining({ messages: ['cannot_update_component_reference'] }),
    ]);
  });

  test('blocks removing an item from a list in HTML', () => {
    registerComponents({
      ...AUTHORS,
      htmlSelector: 'x-authors',
      fromBlockHTML: (/** @type {HTMLElement} */ element) => ({
        authors: element.title.split(',').filter(Boolean),
      }),
      toBlockHTML: fail,
    });
    setUp(HTML_FIELD);
    posts = [post('a', '<x-authors title="jane,john"></x-authors>')];

    expect(remove().blockers).toEqual([
      expect.objectContaining({ messages: ['cannot_update_component_reference'] }),
    ]);
  });

  test('is refused if `toBlock` fails on what is read back', () => {
    let calls = 0;

    registerComponents({
      ...ENCODED,
      toBlock: (/** @type {any} */ { author: slug = '' }) => {
        calls += 1;

        return calls > 2 ? fail() : `::enc[${btoa(slug)}]`;
      },
    });
    setUp();

    expect(renameBody(`::enc[${btoa('jane')}]`)).toBeUndefined();
  });

  test('is refused in HTML if it’s not a string and the HTML can’t be found', () => {
    registerComponents({ ...HTML_CARD, toBlockHTML: () => undefined });
    setUp(HTML_FIELD);

    expect(renameBody("<x-card data-author='jane'></x-card>")).toBeUndefined();
  });

  test('is edited in place in HTML if writing it again gives something else', () => {
    registerComponents({
      ...HTML_CARD,
      toBlockHTML: (/** @type {any} */ { author: slug }) =>
        slug === 'jane'
          ? '<x-card data-author="jane"></x-card>'
          : '<x-card data-author=""></x-card>',
    });
    setUp(HTML_FIELD);

    expect(renameBody('<x-card data-author="jane"></x-card>')).toBe(
      '<x-card data-author="joan"></x-card>',
    );
  });
});

describe('a component whose `toBlockHTML` returns an element', () => {
  const HTML_FIELD = { name: 'body', widget: 'richtext', format: 'html' };

  test('is updated in every place the value is in', () => {
    registerComponents({
      ...PROFILE_LINK,
      toBlockHTML: (/** @type {any} */ props) => {
        const element = document.createElement('a');

        element.setAttribute('data-author', props.author ?? '');
        element.setAttribute('href', `/authors/${props.author ?? ''}`);
        element.textContent = 'Profile';

        return element;
      },
    });
    setUp(HTML_FIELD);

    expect(renameBody('<p>A</p><a data-author="jane" href="/authors/jane">Profile</a>')).toBe(
      '<p>A</p><a data-author="joan" href="/authors/joan">Profile</a>',
    );
  });

  test('has an item removed from a list', () => {
    registerComponents({
      ...AUTHORS,
      htmlSelector: 'x-authors',
      fromBlockHTML: (/** @type {HTMLElement} */ element) => ({
        authors: element.title.split(',').filter(Boolean),
      }),
      toBlockHTML: (/** @type {any} */ { authors = [] }) => {
        const element = document.createElement('x-authors');

        element.title = authors.join(',');

        return element;
      },
    });
    setUp(HTML_FIELD);
    posts = [post('a', '<x-authors title="jane,john"></x-authors>')];

    const plan = remove();

    expect(plan.blockers).toEqual([]);
    expect(bodyOf(plan)).toBe('<x-authors title="john"></x-authors>');
  });
});
