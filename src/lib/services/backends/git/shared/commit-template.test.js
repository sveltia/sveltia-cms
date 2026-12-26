// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import {
  fillEntryTemplate,
  fillTemplate,
  fillTemplateSafely,
  truncateText,
} from '$lib/services/backends/git/shared/commit-template';
import { getCollection } from '$lib/services/contents/collection';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

const VALUES = { slug: 'my-slug', collection: 'Product', path: 'content/products/my-slug.md' };

/**
 * Fill a template with the values of an entry of the given collection.
 * @param {string} template Template.
 * @param {Record<string, any>} [content] Entry content in the default locale.
 * @param {Record<string, any>} [options] Other arguments.
 * @returns {string} Message.
 */
const fill = (template, content = {}, options = {}) =>
  fillEntryTemplate({
    template,
    values: VALUES,
    collection: getCollection('products'),
    entry: createMockEntry({
      slug: 'my-slug',
      folder: 'content/products',
      content: { _default: content },
    }),
    ...options,
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    collections: /** @type {any} */ ([
      {
        name: 'products',
        folder: 'content/products',
        index_file: true,
        fields: [
          { name: 'title', widget: 'string' },
          { name: 'sku', widget: 'string' },
          { name: 'color', widget: 'select', options: [{ label: 'Bright Red', value: 'red' }] },
          { name: 'maker', widget: 'relation', collection: 'makers' },
          { name: 'released', widget: 'datetime' },
          { name: 'body', widget: 'richtext' },
          { name: 'address', widget: 'object', fields: [{ name: 'city', widget: 'string' }] },
        ],
      },
      { name: 'makers', folder: 'content/makers', fields: [{ name: 'name', widget: 'string' }] },
      {
        name: 'pages',
        i18n: true,
        files: [
          {
            name: 'about',
            file: 'data/about.{{locale}}.json',
            i18n: true,
            fields: [{ name: 'title', widget: 'string', i18n: true }],
          },
        ],
      },
    ]),
    i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
  });

  setEntries([
    createMockEntry({
      slug: 'acme',
      folder: 'content/makers',
      content: { _default: { name: 'Acme Co.' } },
    }),
  ]);
});

describe('truncateText()', () => {
  test('cuts long text to the length with an ellipsis', () => {
    expect(truncateText('abcde', 5)).toBe('abcde');
    expect(truncateText('abcdef', 5)).toBe('abcd…');
    expect(truncateText('abc def', 5)).toBe('abc…');
  });
});

describe('fillTemplate()', () => {
  test('fills known placeholders only, in a single pass', () => {
    expect(fillTemplate('{{a}} {{b}} {{c}}', { a: '$& {{b}}', b: 'B' })).toBe('$& {{b}} B {{c}}');
  });
});

describe('fillEntryTemplate()', () => {
  test('fills field tags along with the other placeholders', () => {
    const content = { title: 'Lamp', sku: 'lp-1', color: 'red', maker: 'acme' };

    expect(
      fill(
        '{{collection}} “{{fields.title}}” ({{fields.sku | upper}}) {{fields.color}} ' +
          '{{fields.maker}} {{fields.color.@value}} {{slug}} {{title}} {{author-name}}',
        content,
      ),
    ).toBe('Product “Lamp” (LP-1) Bright Red Acme Co. red my-slug {{title}} {{author-name}}');
  });

  test('reads nested fields and applies date transformations', () => {
    expect(
      fill("{{fields.address.city}} {{fields.released | date('YYYY')}}", {
        'address.city': 'Kyoto',
        released: '2024-03-05',
      }),
    ).toBe('Kyoto 2024');
  });

  test('leaves empty and missing fields empty, to which `default` applies', () => {
    expect(fill('[{{fields.title}}{{fields.sku}}{{fields.nope}}]')).toBe('[]');
    expect(fill("{{fields.title | default('Untitled')}}")).toBe('Untitled');
    expect(fill("[{{fields.released | date('YYYY')}}]")).toBe('[]');
  });

  test('resolves tags nested in transformation arguments', () => {
    expect(
      fill("{{fields.title | default('{{slug}} {{fields.sku}} {{collection}} {{nope}}')}}", {
        sku: 'A1',
      }),
    ).toBe('my-slug A1 Product {{nope}}');
  });

  test('keeps Markdown and HTML as plain text', () => {
    expect(fill('{{fields.title}} / {{fields.body}}', { title: '<b>A</b>', body: '**x**' })).toBe(
      '<b>A</b> / **x**',
    );
  });

  test('leaves escaped tags and tags without a field prefix as they are', () => {
    expect(fill('\\{{fields.title}} {{fields}} {{ slug', { title: 'A' })).toBe(
      '\\{{fields.title}} {{fields}} {{ slug',
    );
  });

  test('keeps a value on one line, without replacement patterns or placeholders', () => {
    expect(
      fill('{{fields.title}}\n\nbody', {
        title: '  $& {{slug}}\r\n\nSigned-off-by: x\u0085y\t ',
      }),
    ).toBe('$& {{slug}} Signed-off-by: x y\n\nbody');
  });

  test('cuts a long value', () => {
    expect(fill('{{fields.title}}', { title: 'a'.repeat(200) })).toBe(`${'a'.repeat(99)}…`);
    expect(fill('{{fields.title}}', { title: 'a'.repeat(100) })).toBe('a'.repeat(100));
  });

  test('removes the brackets of skip-CI markers in values', () => {
    expect(
      fill('{{fields.title}}', { title: 'A [Skip CI] [[no-ci]] [cf-pages-skip] [skip_ci]' }),
    ).toBe('A Skip CI no-ci cf-pages-skip skip_ci');
    // A marker that only shows up once the value is on one line
    expect(fill('{{fields.title}}', { title: '[skip\nci]' })).toBe('skip ci');
  });

  test('removes a marker formed with the text around a value or by two values', () => {
    expect(fill('[{{fields.title}}]', { title: 'skip ci' })).toBe('skip ci');
    expect(fill('{{fields.title}}{{fields.sku}}', { title: '[skip-', sku: 'ci]' })).toBe('skip-ci');
    expect(fill('[{{fields.title}} {{fields.sku}}]', { title: 'ci', sku: 'skip' })).toBe('ci skip');
  });

  test('keeps a marker written in the template', () => {
    expect(fill('[skip ci] {{fields.title}}', { title: 'A' })).toBe('[skip ci] A');
  });

  test('gives empty values without an entry or a collection', () => {
    expect(fill('[{{fields.title}}]', {}, { entry: undefined })).toBe('[]');
    expect(fill('[{{fields.title}}]', {}, { collection: undefined })).toBe('[]');
  });

  test('takes the values of a collection file in its default locale or another', () => {
    const args = {
      collection: getCollection('pages'),
      fileName: 'about',
    };

    /**
     * Get an entry of the file with the given content.
     * @param {Record<string, any>} content Content by locale.
     * @returns {any} Entry.
     */
    const entry = (content) => createMockEntry({ slug: 'about', folder: 'data', content });

    expect(
      fill(
        '{{fields.title}}',
        {},
        { ...args, entry: entry({ fr: { title: 'B' }, en: { title: 'A' } }) },
      ),
    ).toBe('A');
    expect(fill('{{fields.title}}', {}, { ...args, entry: entry({ fr: { title: 'B' } }) })).toBe(
      'B',
    );
    expect(fill('[{{fields.title}}]', {}, { ...args, entry: entry({}) })).toBe('[]');
  });
});

describe('fillTemplateSafely', () => {
  test('keeps untrusted values on one line without skip-CI markers', () => {
    expect(fillTemplateSafely('Delete {{path}}', { path: 'a/[skip\u00a0 ci]\n.png' })).toBe(
      'Delete a/skip ci .png',
    );
    // Formed with the template text, or nested
    expect(fillTemplateSafely('[skip {{x}}] [[{{y}}]]', { x: 'ci', y: 'no ci' })).toBe(
      'skip ci no ci',
    );
  });

  test('leaves the template, trusted values and unknown placeholders as they are', () => {
    expect(
      fillTemplateSafely(
        '[skip ci] {{message}} {{other}} {{by}}',
        { by: '{{message}}' },
        { message: 'Line\n\n[ci skip]' },
      ),
    ).toBe('[skip ci] Line\n\n[ci skip] {{other}} {{message}}');
  });

  test('inserts a value that isn’t a string as text', () => {
    expect(fillTemplateSafely('Delete {{path}}', /** @type {any} */ ({ path: undefined }))).toBe(
      'Delete undefined',
    );
  });
});

describe('fillEntryTemplate with untrusted plain values', () => {
  test('cleans them along with the field values', () => {
    expect(
      fillEntryTemplate({
        template: '{{slug}} {{fields.title}} {{path}}',
        values: { slug: '[skip ci]', path: 'a\nb' },
      }),
    ).toBe('skip ci  a b');
  });
});
