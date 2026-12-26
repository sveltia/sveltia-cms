import { describe, expect, test } from 'vitest';

import { adaptRevision, getEntryContentMap, groupByTopKey } from './adapt';

/**
 * @import { Field } from '$lib/types/public';
 */

/** @type {Field[]} */
const FIELDS = [
  { name: 'title', widget: 'string' },
  { name: 'count', widget: 'number' },
  { name: 'tags', widget: 'list' },
];

describe('groupByTopKey()', () => {
  test('groups the key paths by their top-level property', () => {
    const groups = groupByTopKey({ title: 'A', 'tags.0': 'a', 'tags.1': 'b', count: 1 });

    expect([...groups.keys()]).toEqual(['title', 'tags', 'count']);
    expect(groups.get('title')).toEqual({ title: 'A' });
    expect(groups.get('tags')).toEqual({ 'tags.0': 'a', 'tags.1': 'b' });
    expect(groups.get('count')).toEqual({ count: 1 });
  });

  test('returns an empty map for empty content', () => {
    expect(groupByTopKey({}).size).toBe(0);
  });
});

describe('adaptRevision()', () => {
  test('restores the revision’s values of the fields it has', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old', count: 1, 'tags.0': 'a' } },
      currentContent: { _default: { title: 'New', count: 2, 'tags.0': 'b', 'tags.1': 'c' } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap).toEqual({ _default: { title: 'Old', count: 1, 'tags.0': 'a' } });
    expect(result.kept).toEqual({ _default: [] });
    expect(result.unconverted).toEqual({ _default: [] });
    expect(result.dropped).toEqual({ _default: [] });
  });

  test('doesn’t share objects with the given content', () => {
    const revisionContent = { _default: { title: 'Old', count: 1, tags: [] } };
    const currentContent = { _default: { title: 'New', count: 2, tags: [] } };

    const { contentMap } = adaptRevision({
      revisionContent,
      currentContent,
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    contentMap._default.title = 'Changed';

    expect(revisionContent._default.title).toBe('Old');
    expect(currentContent._default.title).toBe('New');
  });

  describe('with the subfields of an object', () => {
    const fields = /** @type {any[]} */ ([
      {
        name: 'seo',
        widget: 'object',
        i18n: true,
        fields: [
          { name: 'title', widget: 'string', i18n: true },
          { name: 'count', widget: 'number', i18n: 'duplicate' },
          { name: 'og', widget: 'object', i18n: true, fields: [{ name: 'type', i18n: true }] },
        ],
      },
    ]);

    /**
     * Restore a revision of an entry with one locale.
     * @param {Record<string, any>} revision Content of the revision.
     * @param {Record<string, any>} current Current content.
     * @returns {any} Result, for the locale.
     */
    const adapt = (revision, current) => {
      const { contentMap, kept, unconverted } = adaptRevision({
        revisionContent: { en: revision },
        currentContent: { en: current },
        fields,
        locales: ['en'],
        defaultLocale: 'en',
      });

      return { content: contentMap.en, kept: kept.en, unconverted: unconverted.en };
    };

    const current = { 'seo.title': 'New', 'seo.count': 5, 'seo.og.type': 'article' };

    test('keeps the current value of one the revision doesn’t have', () => {
      expect(adapt({ 'seo.title': 'Old' }, current)).toEqual({
        content: { 'seo.title': 'Old', 'seo.count': 5, 'seo.og.type': 'article' },
        kept: ['seo.count', 'seo.og'],
        unconverted: [],
      });
    });

    test('keeps the current value of one that can’t be converted', () => {
      expect(adapt({ ...current, 'seo.title': 'Old', 'seo.count': 'abc' }, current)).toEqual({
        content: { ...current, 'seo.title': 'Old' },
        kept: [],
        unconverted: ['seo.count'],
      });
    });

    test('leaves nothing of an object that is another type of field now', () => {
      expect(
        adapt(
          { 'seo.title': 'Old', 'seo.count.min': 1, 'seo.count.max': 2 },
          { 'seo.title': 'New', 'seo.count': 5 },
        ),
      ).toEqual({
        content: { 'seo.title': 'Old', 'seo.count': 5, 'seo.og.type': '' },
        kept: [],
        unconverted: ['seo.count'],
      });
    });

    test('restores an object that wasn’t added', () => {
      const { content, kept } = adapt({ seo: null }, current);

      expect(content.seo).toBeNull();
      expect(content).not.toHaveProperty('seo.count');
      expect(kept).toEqual([]);
    });

    test('takes the shared values from the default locale', () => {
      const { contentMap, kept } = adaptRevision({
        revisionContent: {
          en: { 'seo.title': 'Old', 'seo.count': 1 },
          fr: { 'seo.title': 'Ancien' },
        },
        currentContent: { en: { ...current }, fr: { ...current } },
        fields,
        locales: ['en', 'fr'],
        defaultLocale: 'en',
      });

      expect(contentMap.fr['seo.count']).toBe(1);
      expect(kept.fr).toEqual(['seo.og']);
    });

    test('takes a missing property as empty where empty ones aren’t saved', () => {
      const { contentMap, kept } = adaptRevision({
        revisionContent: { en: { 'seo.title': 'Old' } },
        currentContent: { en: { 'seo.title': 'New', 'seo.description': 'Text' } },
        fields: /** @type {any[]} */ ([
          {
            name: 'seo',
            widget: 'object',
            _omitEmpty: true,
            fields: [
              { name: 'title', _omitEmpty: true },
              { name: 'description', _omitEmpty: true },
            ],
          },
        ]),
        locales: ['en'],
        defaultLocale: 'en',
      });

      expect(contentMap.en['seo.description']).not.toBe('Text');
      expect(kept.en).toEqual([]);
    });

    test('restores a date saved before the field had a time zone without one', () => {
      const { contentMap, kept } = adaptRevision({
        revisionContent: { en: { 'start.datetime': '2027-03-01T10:00' } },
        currentContent: { en: { 'start.datetime': '2027-03-02T10:00', 'start.tz': 'Asia/Tokyo' } },
        fields: /** @type {any[]} */ ([
          {
            name: 'start',
            widget: 'object',
            _dateTimeFields: ['datetime', 'timezone'],
            fields: [{ name: 'datetime' }, { name: 'tz' }],
          },
        ]),
        locales: ['en'],
        defaultLocale: 'en',
      });

      // Left empty, rather than given the current date’s zone
      expect(contentMap.en['start.tz']).toBe('');
      expect(kept.en).toEqual([]);
    });
  });

  test('keeps the current value of a field the revision doesn’t have', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old' } },
      currentContent: { _default: { title: 'New', count: 5, tags: [] } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default).toMatchObject({ title: 'Old', count: 5, tags: [] });
    // An empty current value is copied, but there is nothing to tell the user about
    expect(result.kept).toEqual({ _default: ['count'] });
  });

  // Restoring can’t tell a field the revision left unset, with the `unset_optional_fields` output
  // option, from one added to the configuration after the revision was saved
  test('keeps the current value of a field the revision left unset (known issue)', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old' } },
      currentContent: { _default: { title: 'New', count: 5 } },
      fields: [FIELDS[0], { name: 'count', widget: 'number', required: false }],
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default).toEqual({ title: 'Old', count: 5 });
  });

  test('reports nothing kept for a field neither the revision nor the current entry has', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old' } },
      currentContent: { _default: { title: 'New' } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default.title).toBe('Old');
    expect(result.kept).toEqual({ _default: [] });
    expect(result.unconverted).toEqual({ _default: [] });
  });

  test('drops the revision’s properties no field describes, keeping the current ones', () => {
    const result = adaptRevision({
      revisionContent: {
        _default: {
          title: 'Old',
          removed: 'gone',
          'author.name': 'Alice',
          blank: '',
          canonical: 'same',
        },
      },
      currentContent: { _default: { title: 'New', canonical: 'same', aliases: 'x' } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default).toMatchObject({
      title: 'Old',
      canonical: 'same',
      aliases: 'x',
    });
    expect(result.contentMap._default).not.toHaveProperty('removed');
    expect(result.contentMap._default).not.toHaveProperty('author.name');
    expect(result.contentMap._default).not.toHaveProperty('blank');
    // An empty property and one the current entry holds as is aren’t worth a notice
    expect(result.dropped).toEqual({ _default: ['removed', 'author'] });
  });

  test('keeps the current value where the revision’s can’t be converted', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old', count: 'many' } },
      currentContent: { _default: { title: 'New', count: 3 } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default).toMatchObject({ title: 'Old', count: 3 });
    expect(result.unconverted).toEqual({ _default: ['count'] });
  });

  test('leaves out a value that can’t be converted if the current entry has none', () => {
    const result = adaptRevision({
      revisionContent: { _default: { title: 'Old', 'tags.foo': 'bar' } },
      currentContent: { _default: { title: 'New' } },
      fields: FIELDS,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default.title).toBe('Old');
    // Empty, as in a new entry
    expect(result.contentMap._default.tags).toEqual([]);
    expect(result.contentMap._default).not.toHaveProperty('tags.foo');
    expect(result.unconverted).toEqual({ _default: ['tags'] });
  });

  test('keeps the current value rather than the default where it can’t be converted', () => {
    const result = adaptRevision({
      revisionContent: {
        _default: { flag: 'maybe', count: 'many', yes: 'yes', price: '3', code: 'abc' },
      },
      currentContent: { _default: { flag: true, count: 5, yes: false, price: 1, code: 'x' } },
      fields: [
        // Neither is empty once the defaults are filled in
        { name: 'flag', widget: 'boolean' },
        { name: 'count', widget: 'number', default: 1 },
        // These can be converted
        { name: 'yes', widget: 'boolean' },
        { name: 'price', widget: 'number' },
        { name: 'code', widget: 'number', value_type: 'string' },
      ],
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(result.contentMap._default).toEqual({
      flag: true,
      count: 5,
      yes: true,
      price: 3,
      code: 'abc',
    });
    expect(result.unconverted).toEqual({ _default: ['flag', 'count'] });
    expect(result.kept).toEqual({ _default: [] });
  });

  test('takes the values shared by every locale from the restored default locale', () => {
    /** @type {Field[]} */
    const fields = [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'date', widget: 'string', i18n: 'duplicate' },
      { name: 'tags', widget: 'list', i18n: 'duplicate' },
      {
        name: 'seo',
        widget: 'object',
        i18n: true,
        fields: [
          { name: 'title', widget: 'string', i18n: true },
          { name: 'noindex', widget: 'boolean', i18n: 'duplicate' },
        ],
      },
    ];

    const result = adaptRevision({
      revisionContent: {
        en: { title: 'Old', date: '2024', 'tags.0': 'a', 'seo.title': 'S', 'seo.noindex': true },
        // Saved without the shared values
        fr: { title: 'Vieux', 'seo.title': 'S' },
      },
      currentContent: {
        en: {
          title: 'New',
          date: '2025',
          'tags.0': 'b',
          'tags.1': 'c',
          'seo.title': 'T',
          'seo.noindex': false,
        },
        fr: { title: 'Neuf', date: '2025', 'tags.0': 'b', 'tags.1': 'c', 'seo.title': 'T' },
        // Added since
        de: {
          title: 'Neu',
          date: '2025',
          'tags.0': 'b',
          'tags.1': 'c',
          'seo.title': 'U',
          'seo.noindex': false,
        },
      },
      fields,
      // Japanese has no content at all
      locales: ['en', 'fr', 'de', 'ja'],
      defaultLocale: 'en',
    });

    const shared = { date: '2024', 'tags.0': 'a', 'seo.noindex': true };

    expect(Object.keys(result.contentMap)).toEqual(['en', 'fr', 'de']);
    expect(result.contentMap.fr).toEqual({ title: 'Vieux', 'seo.title': 'S', ...shared });
    expect(result.contentMap.de).toEqual({ title: 'Neu', 'seo.title': 'U', ...shared });
    expect(result.kept).toEqual({ en: [], fr: [], de: [] });
  });

  test('keeps the shared values of the other locales without the default locale', () => {
    const result = adaptRevision({
      revisionContent: { fr: { title: 'Vieux' } },
      currentContent: { fr: { title: 'Neuf', date: '2025' }, de: { title: 'Neu', date: '2025' } },
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'date', widget: 'string', i18n: 'duplicate' },
      ],
      locales: ['en', 'fr', 'de'],
      defaultLocale: 'en',
    });

    expect(result.contentMap).toEqual({ fr: { title: 'Vieux', date: '2025' } });
  });

  test('keeps the default locale if the revision doesn’t have it', () => {
    const result = adaptRevision({
      revisionContent: { fr: { title: 'Vieux' } },
      currentContent: { en: { title: 'New', date: '2025' } },
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'date', widget: 'string', i18n: 'duplicate' },
      ],
      locales: ['en', 'fr'],
      defaultLocale: 'en',
    });

    expect(result.contentMap).toEqual({
      en: { title: 'New', date: '2025' },
      fr: { title: 'Vieux', date: '2025' },
    });
  });

  test('drops the properties of an object or list item no subfield describes', () => {
    /** @type {any[]} */
    const fields = [
      { name: 'authors', widget: 'list', fields: [{ name: 'name', widget: 'string' }] },
      { name: 'meta', widget: 'object', fields: [{ name: 'a', widget: 'string' }] },
      { name: 'loose', widget: 'object' },
      { name: 'tags', widget: 'list' },
      { name: 'pairs', widget: 'keyvalue' },
      {
        name: 'photos',
        widget: 'list',
        field: { name: 'photo', widget: 'object', fields: [{ name: 'src', widget: 'string' }] },
      },
      {
        name: 'blocks',
        widget: 'list',
        types: [
          { name: 'text', widget: 'object', fields: [{ name: 'body', widget: 'string' }] },
          { name: 'line', widget: 'object' },
        ],
      },
      {
        name: 'hero',
        widget: 'object',
        typeKey: 'kind',
        types: [{ name: 'big', fields: [{ name: 'text', widget: 'string' }] }],
      },
    ];

    const described = {
      'authors.0.name': 'Alice',
      'meta.a': 'A',
      'loose.any': 'x',
      'tags.0': 'a',
      'pairs.foo': 'bar',
      'photos.0.src': 'a.png',
      'blocks.0.type': 'text',
      'blocks.0.body': 'Hi',
      'blocks.1.type': 'line',
      // A type that’s gone
      'blocks.2.type': 'gone',
      'blocks.2.whatever': 'x',
      'hero.kind': 'big',
      'hero.text': 'Hello',
      // Not in the configuration, but still in use in the file
      'meta.custom': 'old',
    };

    const { contentMap, dropped } = adaptRevision({
      revisionContent: {
        _default: {
          ...described,
          'authors.0.twitter': '@alice',
          'authors.1.twitter': '@bob',
          'meta.b': 'B',
          'meta.blank': '',
          'photos.0.alt': 'A',
          'blocks.0.size': 1,
          'blocks.1.size': 2,
          'hero.color': 'red',
        },
      },
      currentContent: { _default: { 'meta.custom': 'new' } },
      fields,
      locales: ['_default'],
      defaultLocale: '_default',
    });

    expect(contentMap._default).toMatchObject(described);
    expect(Object.keys(contentMap._default).sort()).toEqual(
      // The item that held nothing else is filled in
      [...Object.keys(described), 'authors.1.name'].sort(),
    );
    expect(dropped).toEqual({
      _default: ['authors.twitter', 'meta.b', 'photos.alt', 'blocks.size', 'hero.color'],
    });
  });

  test('handles a value normalization removes altogether', () => {
    // An Object field holding a string in a locale other than the default is taken out entirely
    const result = adaptRevision({
      revisionContent: { en: { title: 'Old' }, fr: { title: 'Vieux', meta: 'scalar' } },
      currentContent: { en: { title: 'New' }, fr: { title: 'Nouveau', 'meta.a': 'x' } },
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'meta', widget: 'object', fields: [{ name: 'a', widget: 'string' }] },
      ],
      locales: ['en', 'fr'],
      defaultLocale: 'en',
    });

    expect(result.contentMap.fr).toEqual({ title: 'Vieux', 'meta.a': 'x' });
    expect(result.unconverted.fr).toEqual(['meta']);
  });

  test('handles each locale the revision has, skipping the others', () => {
    const result = adaptRevision({
      revisionContent: {
        en: { title: 'Old', count: 1 },
        fr: { title: 'Vieux', count: 1 },
        // Not configured any more
        es: { title: 'Viejo' },
      },
      currentContent: { en: { title: 'New', count: 2 }, de: { title: 'Neu', count: 2 } },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'count', widget: 'number' },
      ],
      locales: ['en', 'fr', 'de'],
      defaultLocale: 'en',
    });

    expect(Object.keys(result.contentMap)).toEqual(['en', 'fr']);
    expect(result.contentMap.en).toEqual({ title: 'Old', count: 1 });
    expect(result.contentMap.fr).toEqual({ title: 'Vieux', count: 1 });
    expect(Object.keys(result.kept)).toEqual(['en', 'fr']);
    expect(Object.keys(result.dropped)).toEqual(['en', 'fr']);
    expect(Object.keys(result.unconverted)).toEqual(['en', 'fr']);
  });
});

describe('getEntryContentMap()', () => {
  test('returns the content of each locale the entry has', () => {
    expect(
      getEntryContentMap(
        /** @type {any} */ ({
          locales: {
            en: { slug: 'a', path: 'a.en.md', content: { title: 'A' } },
            fr: { slug: 'a', path: 'a.fr.md', content: undefined },
            ja: { slug: 'a', path: 'a.ja.md', content: { title: 'エー' } },
          },
        }),
      ),
    ).toEqual({ en: { title: 'A' }, ja: { title: 'エー' } });
  });
});
