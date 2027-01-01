// @vitest-environment happy-dom
/**
 * Values the editor has a field for but doesn’t show, or may not show in full: those of hidden
 * fields, of custom controls, and of another type or shape than the field holds.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';
import { initTestConfig, setEntries } from '$lib/test/config';
import { createEntry } from '$lib/test/workflow';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));
vi.mock('$lib/services/workflow/companion-entries', () => ({
  getCompanionEntryItems: vi.fn(() => []),
}));

const inner = [
  { name: 'open', widget: 'boolean' },
  { name: 'secret', widget: 'hidden', default: 's' },
  { name: 'cond', widget: 'string', condition: { field: 'open', value: true } },
  { name: 'score', widget: 'rating' },
];

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'show', widget: 'boolean', i18n: 'duplicate' },
  { name: 'secret', widget: 'hidden', default: 's', i18n: true },
  { name: 'bare', widget: 'hidden' },
  { name: 'literal', widget: 'hidden', default: 'p-{{locale | upper}}', i18n: true },
  { name: 'stamp', widget: 'hidden', default: '{{datetime}}' },
  { name: 'id', widget: 'hidden', default: 'x.{{uuid_short}}', i18n: 'duplicate' },
  { name: 'who', widget: 'hidden', default: '{{author-login}}' },
  { name: 'nested', widget: 'hidden', default: "{{nothing | default('{{author-name}}')}}" },
  { name: 'formatted', widget: 'hidden', default: "{{datetime | date('YYYY')}}" },
  { name: 'cond', widget: 'string', i18n: true, condition: { field: 'show', value: true } },
  {
    name: 'box',
    widget: 'object',
    condition: { field: 'show', value: true },
    fields: [
      { name: 'a', widget: 'string' },
      { name: 'list', widget: 'list', fields: [{ name: 'b', widget: 'string' }] },
    ],
  },
  { name: 'obj', widget: 'object', fields: structuredClone(inner) },
  { name: 'rows', widget: 'list', fields: structuredClone(inner) },
  {
    name: 'one',
    widget: 'list',
    field: { name: 'v', widget: 'hidden', default: 'v' },
  },
  {
    name: 'only',
    widget: 'list',
    field: { name: 'v', widget: 'string', condition: { field: 'show', value: true } },
  },
  { name: 'blocks', widget: 'list', types: [{ name: 't', fields: structuredClone(inner) }] },
  {
    name: 'calc',
    widget: 'compute',
    value: '{{fields.title | upper}}',
    i18n: true,
  },
  { name: 'code_id', widget: 'compute', value: 'n-{{uuid_short}}' },
  { name: 'made', widget: 'compute', value: '{{locale}}@{{datetime}}' },
  { name: 'by', widget: 'compute', value: '{{author-name}}' },
  { name: 'mixed', widget: 'compute', value: '{{datetime}} {{fields.title}}' },
  { name: 'score', widget: 'rating' },
  { name: 'mystery', widget: 'mystery' },
  { name: 'custom_list', widget: 'list', field: { name: 'r', widget: 'rating' } },
  { name: 'flag', widget: 'boolean' },
  { name: 'amount', widget: 'number' },
  { name: 'ratio', widget: 'number', value_type: 'float/string' },
  { name: 'text', widget: 'string' },
  { name: 'long', widget: 'text' },
  { name: 'when', widget: 'datetime' },
  { name: 'day', widget: 'datetime', type: 'date' },
  { name: 'time', widget: 'datetime', type: 'time' },
  { name: 'fmt', widget: 'datetime', format: 'DD.MM.YYYY' },
  { name: 'size', widget: 'select', options: [1, 2] },
  { name: 'kind', widget: 'select', options: [{ label: 'A', value: 'a' }] },
  { name: 'kinds', widget: 'select', multiple: true, options: ['a', 'b'] },
  { name: 'ref', widget: 'relation', collection: 'pages', value_field: 'title' },
  { name: 'uid', widget: 'uuid' },
  { name: 'color', widget: 'color' },
  { name: 'alpha', widget: 'color', enableAlpha: true },
  { name: 'spot', widget: 'map' },
  { name: 'kv', widget: 'keyvalue' },
  { name: 'snippet', widget: 'code' },
  { name: 'image', widget: 'image' },
];

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  media_folder: 'media',
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: [
    { name: 'posts', folder: 'content/posts', create: true, i18n: true, fields },
    {
      name: 'pages',
      folder: 'content/pages',
      create: true,
      fields: [{ name: 'title', widget: 'string' }],
    },
    {
      name: 'grouped',
      folder: 'content/grouped',
      create: true,
      i18n: true,
      field_groups: [
        { name: 'shown', fields: [{ name: 'title', widget: 'string', i18n: true }] },
        {
          name: 'old',
          hidden: true,
          fields: [
            { name: 'label', widget: 'string', default: 'L' },
            { name: 'done', widget: 'boolean' },
            { name: 'items', widget: 'list', field: { name: 'n', widget: 'string' } },
            { name: 'uid', widget: 'uuid' },
          ],
        },
      ],
    },
  ],
};

/**
 * Make an entry with the given content in each locale.
 * @param {Record<string, any>} en Default locale’s content.
 * @param {Record<string, any>} [fr] Other locale’s content.
 * @returns {any} Entry.
 */
const create = (en, fr) => {
  const entry = createEntry('hello');

  return {
    ...entry,
    locales: Object.fromEntries(
      Object.entries({ en, ...(fr ? { fr } : {}) }).map(([locale, content]) => [
        locale,
        { slug: 'hello', path: `content/posts/hello.${locale}.md`, content },
      ]),
    ),
  };
};

/**
 * Publish a version of the entry.
 * @param {Record<string, any>} [en] Default locale’s content.
 * @param {Record<string, any>} [fr] Other locale’s content.
 */
const publish = (en, fr) => {
  const entry = en ? create(en, fr) : undefined;

  if (entry) {
    delete entry.workflow;
  }

  setEntries(entry ? [entry] : []);
};

/**
 * Get the listed changes.
 * @param {Record<string, any>} en Default locale’s content.
 * @param {Record<string, any>} [fr] Other locale’s content.
 * @returns {string[]} Keys and values, with a `?` for a value that may not be fully shown.
 */
const list = (en, fr) => {
  const { changes, failed } = getUndescribedChanges(create(en, fr));

  expect(failed).toBe(false);

  return changes.map(
    ({ key, value, partial, locale }) =>
      `${partial ? '?' : ''}${locale === 'French' ? 'fr:' : ''}${key}=${value}`,
  );
};

describe('getUndescribedChanges, for fields the editor doesn’t show', () => {
  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    customFieldTypeRegistry.set('rating', /** @type {any} */ ({ control: {} }));
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
  });

  test('lists the changed, added and removed values of Hidden fields', () => {
    publish(
      {
        secret: 'old',
        bare: 'b',
        'obj.secret': 'a',
        'rows.0.secret': 'a',
        'one.0': 'a',
        'blocks.0.type': 't',
        'blocks.0.secret': 'a',
      },
      { secret: 'old' },
    );

    expect(
      list(
        {
          secret: 'new',
          'obj.secret': 'b',
          'rows.0.secret': 'b',
          'one.0': 'b',
          'blocks.0.type': 't',
          'blocks.0.secret': 'b',
        },
        {},
      ),
    ).toEqual([
      'secret="new"',
      'obj.secret="b"',
      'rows.0.secret="b"',
      'one.0="b"',
      'blocks.0.secret="b"',
      'bare=undefined',
      'fr:secret=undefined',
    ]);
    // A Hidden field with an object value, and values of any shape below it
    publish({});
    expect(list({ 'bare.a.b': 'x', 'secret.c': 'y' })).toEqual(['bare.a.b="x"', 'secret.c="y"']);
  });

  test('stays quiet about Hidden values gone along with what holds them', () => {
    publish(
      {
        'obj.open': false,
        'obj.secret': 'x',
        'rows.0.open': false,
        'rows.0.secret': 'x',
        'rows.1.open': false,
        'rows.1.secret': 'y',
        'blocks.0.type': 't',
        'blocks.0.secret': 'x',
      },
      { secret: 'x' },
    );

    expect(
      list({
        obj: null,
        'rows.0.open': false,
        'rows.0.secret': 's',
      }),
    ).toEqual([]);
    // The hidden value alone taken out of an object
    publish({ 'obj.secret': 'x' });
    expect(list({ obj: {} })).toEqual(['obj.secret=undefined']);
  });

  test('stays quiet about what a save writes to a Hidden field', () => {
    publish();
    expect(
      list(
        {
          secret: 's',
          literal: 'p-EN',
          stamp: '2026-01-02T03:04:00.000Z',
          id: 'x.0123456789ab',
          'obj.secret': 's',
          'one.0': 'v',
        },
        { secret: 's', literal: 'p-FR', id: 'x.0123456789ab' },
      ),
    ).toEqual([]);
  });

  test('lists a Hidden value a template can’t produce, or could produce with any text', () => {
    publish();
    expect(
      list({
        secret: 't',
        literal: 'p-FR',
        stamp: '2026-01-02T03:04:00.000Z and more',
        id: 'x.hello',
        who: 'someone',
        nested: 'Name',
        formatted: '2026',
      }),
    ).toEqual([
      'secret="t"',
      'literal="p-FR"',
      'stamp="2026-01-02T03:04:00.000Z and more"',
      'id="x.hello"',
      'who="someone"',
      'nested="Name"',
      'formatted="2026"',
    ]);
    // Of the right shape, but nothing writes over a value that’s there
    publish({ stamp: '2020-01-02T03:04:00.000Z', 'one.0': 'x' });
    expect(list({ stamp: '2026-01-02T03:04:00.000Z', 'one.0': 'v' })).toEqual([
      'stamp="2026-01-02T03:04:00.000Z"',
    ]);
  });

  describe('with a value made from the author', () => {
    /**
     * Get the keys of the listed changes.
     * @param {any} author Author of the pull request.
     * @param {Record<string, any>} content Content.
     * @returns {string[]} Keys.
     */
    const keys = (author, content) => {
      const entry = create(content);

      entry.workflow.pullRequest.author = author;

      return getUndescribedChanges(entry).changes.map(({ key }) => key);
    };

    const ann = { name: 'Ann (A+)', email: '', login: 'Ann' };

    beforeEach(() => {
      user.account = undefined;
      publish();
    });

    afterAll(() => {
      user.account = undefined;
    });

    test('stays quiet about the author of the pull request', () => {
      expect(keys(ann, { who: 'Ann', nested: 'Ann (A+)', by: 'Ann (A+)' })).toEqual([]);
    });

    test('lists anyone else, and any other text', () => {
      expect(keys(ann, { who: 'Bob', nested: 'Ann (AA)', by: 'Ann (A+) and more' })).toEqual([
        'who',
        'nested',
        'by',
      ]);
      expect(keys(ann, { who: 'ann' })).toEqual(['who']);
      // Neither is known
      expect(keys(undefined, { who: 'Ann' })).toEqual(['who']);
      expect(keys(undefined, { who: '' })).toEqual(['who']);
    });

    test('lists the signed-in user unless the pull request is theirs', () => {
      user.account = /** @type {any} */ ({
        name: 'Ann Real',
        email: 'ann@example.com',
        login: 'ann',
      });
      expect(keys({ ...ann, login: 'mallory' }, { nested: 'Ann Real' })).toEqual(['nested']);
      expect(keys({ ...ann, login: undefined }, { nested: 'Ann Real' })).toEqual(['nested']);
      // The account tells what the Git service leaves out
      expect(keys(ann, { nested: 'Ann Real' })).toEqual([]);
      expect(keys(ann, { nested: 'Ann (A+)' })).toEqual([]);
    });

    test('lists a published value changed to the author', () => {
      publish({ who: 'Bob' });
      expect(keys(ann, { who: 'Ann' })).toEqual(['who']);
    });
  });

  test('lists a published Hidden value set back to what a new entry gets', () => {
    publish({ secret: 'old', literal: 'old', 'obj.secret': 'old' }, { secret: 'old' });
    expect(list({ secret: 's', literal: 'p-EN', 'obj.secret': 's' }, { secret: 's' })).toEqual([
      'secret="s"',
      'literal="p-EN"',
      'obj.secret="s"',
      'fr:secret="s"',
    ]);
  });

  test('lists the values of fields whose condition isn’t met', () => {
    publish({
      show: true,
      cond: 'a',
      'box.a': 'a',
      'obj.open': true,
      'obj.cond': 'a',
      'rows.0.open': true,
      'rows.0.cond': 'a',
      'blocks.0.type': 't',
      'blocks.0.open': true,
      'blocks.0.cond': 'a',
      'only.0': 'a',
    });

    // The controlling values are flipped, and the dependent ones changed, at once
    expect(
      list({
        show: false,
        cond: 'b',
        'box.a': 'b',
        'box.list.0.b': 'b',
        'obj.open': false,
        'obj.cond': 'b',
        'rows.0.open': false,
        'rows.0.cond': 'b',
        'blocks.0.type': 't',
        'blocks.0.open': false,
        'blocks.0.cond': 'b',
        'only.0': 'b',
      }),
    ).toEqual([
      'cond="b"',
      'box.a="b"',
      'box.list.0.b="b"',
      'obj.cond="b"',
      'rows.0.cond="b"',
      'blocks.0.cond="b"',
      'only.0="b"',
    ]);
    // Turned off, which removes the dependent values
    expect(
      list({
        show: false,
        box: {},
        'obj.open': false,
        'rows.0.open': false,
        'blocks.0.type': 't',
        'blocks.0.open': false,
        'only.0': null,
      }),
    ).toEqual([]);
    // Turned on, along with new values, which are shown
    publish({ show: false });
    expect(list({ show: true, cond: 'b', 'box.a': 'b', 'only.0': 'b' })).toEqual([]);
    // Another locale follows the default one’s value
    publish({ show: false }, {});
    expect(list({ show: false }, { cond: 'x' })).toEqual(['fr:cond="x"']);
  });

  test('lists a Compute value other than the one a save writes', () => {
    publish();
    expect(list({ title: 'a', calc: 'A', code_id: 'n-0123456789ab' }, { calc: '' })).toEqual([]);
    expect(list({ title: 'a', calc: 'B', code_id: 'n-evil' })).toEqual([
      'calc="B"',
      'code_id="n-evil"',
    ]);
    publish({ title: 'a', calc: 'A', 'obj.secret': 's' });
    expect(list({ title: 'a' })).toEqual(['calc=undefined']);
    expect(list({ title: 'a', 'calc.x': 'A', 'obj.secret': 's' })).toEqual([
      'calc.x="A"',
      'calc=undefined',
    ]);
  });

  test('matches a Compute value with the time or author by its shape only', () => {
    publish();
    expect(list({ made: 'en@2026-01-02T03:04:00.000Z' })).toEqual([]);
    expect(
      list({ made: 'fr@2026-01-02T03:04:00.000Z', by: 'me', mixed: '2026-01-02T03:04:00.000Z x' }),
    ).toEqual([
      'made="fr@2026-01-02T03:04:00.000Z"',
      'by="me"',
      'mixed="2026-01-02T03:04:00.000Z x"',
    ]);
    publish({ 'one.0': 'v' });
    expect(list({})).toEqual([]);
  });

  test('lists the values of custom controls as ones that may not be fully shown', () => {
    publish({ score: 1, 'custom_list.0': 2 });
    expect(
      list({
        score: 2,
        'mystery.a': 'x',
        'custom_list.0': 1,
        'obj.score.deep': 1,
        'rows.0.score': 1,
        'blocks.0.type': 't',
        'blocks.0.score': 1,
      }),
    ).toEqual([
      '?score=2',
      '?mystery.a="x"',
      '?custom_list.0=1',
      '?obj.score.deep=1',
      '?rows.0.score=1',
      '?blocks.0.score=1',
    ]);
    expect(list({})).toEqual(['?score=undefined', '?custom_list.0=undefined']);
  });

  test('lists values of another type or shape than the control shows', () => {
    publish();

    const content = {
      flag: 'true',
      amount: 'many',
      ratio: '0x10',
      text: 'two\nlines',
      long: 5,
      when: 'tomorrow',
      day: '2026-01-02T10:00:00Z',
      time: '12:00 then',
      fmt: 'first of May',
      size: '1',
      kind: 'b',
      'kinds.0': 'c',
      ref: true,
      uid: false,
      color: 'red',
      alpha: 'rgb(0 0 0)',
      spot: '{"type":"Point","coordinates":[0,0],"note":"x"}',
      'kv.0': 'a',
      'kv.1': 'b',
      'snippet.code': 1,
      image: 3,
    };

    expect(list(content).map((item) => item.slice(0, item.indexOf('=')))).toEqual(
      Object.keys(content),
    );
    expect(
      list({
        color: '#00000080',
        spot: '{"type":"LineString","coordinates":[]}',
        amount: 1.5e300,
        kinds: 'a',
      }),
    ).toEqual([
      'color="#00000080"',
      'spot="{\\"type\\":\\"LineString\\",\\"coordinates\\":[]}"',
      'kinds="a"',
    ]);
    expect(list({ spot: 'x', when: 1, text: Number.NaN })).toEqual([
      'spot="x"',
      'when=1',
      'text=NaN',
    ]);
  });

  test('stays quiet about values the control shows as they are', () => {
    publish();

    [
      {
        flag: false,
        amount: 5,
        ratio: '1.50',
        text: 5,
        long: 'a\nb',
        when: '2026-01-02 10:00:00 +0900',
        day: '2026-01-02',
        time: '12:00:00',
        fmt: '31.01.2026',
        size: 2,
        kind: 'a',
        'kinds.0': 'b',
        ref: 5,
        uid: 'abc',
        color: '#000000ff',
        alpha: '#00000080',
        spot: '{"type":"Point","coordinates":[1,2]}',
        'snippet.code': 'x',
        'snippet.lang': 'js',
        image: '/a.png',
      },
      { text: true, amount: '12', when: '2026-01-02T10:00:00.000+09:00', day: '', time: '' },
      { flag: null, amount: null, kind: '', kinds: [], when: '', color: '', spot: '' },
      { kv: {}, 'kv.0': 'a', 'kv.1': 2, day: '2026-01-02T00:00:00.000Z', amount: '' },
    ].forEach((content) => {
      expect(list(content)).toEqual([]);
    });
  });

  test('says whether the diff shows the change of a value that may not be fully shown', () => {
    publish({ score: 1 });
    expect(getUndescribedChanges(create({ score: '1' })).changes).toEqual([
      expect.objectContaining({ partial: true, unseen: false }),
    ]);
  });

  test('lists what only a field of a hidden group holds', () => {
    publish();

    /**
     * Make an entry of the collection with field groups.
     * @param {Record<string, any>} content Content.
     * @returns {any} Entry.
     */
    const entry = (content) => {
      const result = create(content);

      result.workflow.collectionName = 'grouped';

      return result;
    };

    /**
     * Get the listed keys.
     * @param {Record<string, any>} content Content.
     * @returns {string[]} Keys.
     */
    const keys = (content) => getUndescribedChanges(entry(content)).changes.map(({ key }) => key);

    expect(
      keys({
        title: 't',
        label: 'L',
        done: false,
        items: [],
        uid: '0f8e5c1a-9d3b-4f6a-8c2e-1b7d9a4e6f30',
      }),
    ).toEqual([]);
    expect(keys({ label: 'M', done: true, 'items.0': 'x', uid: 'text' })).toEqual([
      'label',
      'done',
      'items.0',
      'uid',
    ]);

    // Set back to the default value, or emptied, once published
    const published = entry({ label: 'M', done: true, uid: 'text' });

    delete published.workflow;
    setEntries([published]);
    expect(keys({ label: 'L', done: false, uid: '' })).toEqual(['label', 'done', 'uid']);
  });
});
