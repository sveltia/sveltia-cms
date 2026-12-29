// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { addMultiValueItems } from '$lib/services/contents/draft/update/list';
import { unflattenKeys } from '$lib/services/utils/object';

import { normalizeContent, normalizeContentMap } from './normalize';

/**
 * Call {@link normalizeContent} with the default locale as the current locale.
 * @param {any[]} fields Field list.
 * @param {any} content Flattened entry content.
 * @returns {any} Normalized content.
 */
const normalize = (fields, content) =>
  normalizeContent({ fields, content, locale: '_default', defaultLocale: '_default' });

describe('contents/draft/create/normalize', () => {
  describe('normalizeContent', () => {
    it('should leave existing values alone', () => {
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'draft', widget: 'boolean', default: true },
      ];

      expect(normalize(fields, { title: 'Hello', draft: false })).toEqual({
        title: 'Hello',
        draft: false,
      });
    });

    it('should fill in a missing field named after an `Object.prototype` member', () => {
      const fields = [
        { name: 'constructor', widget: 'string', default: 'Ada' },
        { name: 'toString', widget: 'string' },
        { name: 'valueOf', widget: 'object', fields: [{ name: 'a', widget: 'string' }] },
      ];

      // The inherited members were taken as the field values and stringified
      expect(normalize(fields, {})).toEqual({ constructor: 'Ada', toString: '', 'valueOf.a': '' });
    });

    it('should not overwrite an empty string with a default value', () => {
      const fields = [{ name: 'title', widget: 'string', default: 'Untitled' }];

      expect(normalize(fields, { title: '' })).toEqual({ title: '' });
    });

    it('should fill in a missing Boolean field with its default value', () => {
      // https://github.com/sveltia/sveltia-cms/issues/650
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'aBoolean', widget: 'boolean', required: false, default: true },
      ];

      expect(normalize(fields, { title: 'Hello' })).toEqual({
        title: 'Hello',
        aBoolean: true,
      });
    });

    it('should fill in a missing required field so the validator can catch it', () => {
      // https://github.com/sveltia/sveltia-cms/issues/395
      const fields = [
        { name: 'name', widget: 'string' },
        { name: 'chargeSpeed', widget: 'select', options: ['slow', 'fast'] },
      ];

      expect(normalize(fields, { name: 'EV Ultra 240S' })).toEqual({
        name: 'EV Ultra 240S',
        chargeSpeed: '',
      });
    });

    it('should fill in a missing List field with an empty array', () => {
      const fields = [{ name: 'tags', widget: 'list' }];

      expect(normalize(fields, {})).toEqual({ tags: [] });
    });

    it('should fill in a missing multi-value Select field with an empty array', () => {
      const fields = [{ name: 'features', widget: 'select', multiple: true, options: ['a', 'b'] }];

      expect(normalize(fields, {})).toEqual({ features: [] });
    });

    it('should turn an empty string into an empty list for a `multiple` field', () => {
      const fields = [
        { name: 'videos', widget: 'video', multiple: true },
        { name: 'images', widget: 'image', multiple: true },
        { name: 'features', widget: 'select', multiple: true, options: ['a', 'b'] },
      ];

      const onRepair = vi.fn();

      expect(
        normalizeContent({
          fields,
          content: { videos: '', images: '', features: '' },
          locale: '_default',
          defaultLocale: '_default',
          onRepair,
        }),
      ).toEqual({ videos: [], images: [], features: [] });
      expect(onRepair).not.toHaveBeenCalled();
    });

    it('should wrap a non-empty string as the sole item of a `multiple` field', () => {
      const fields = [{ name: 'videos', widget: 'video', multiple: true }];

      expect(normalize(fields, { videos: '/a.mp4' })).toEqual({ 'videos.0': '/a.mp4' });
    });

    it('should keep an empty string as a blank item of a simple List field', () => {
      const fields = [{ name: 'tags', widget: 'list' }];

      expect(normalize(fields, { tags: '' })).toEqual({ 'tags.0': '' });
    });

    it.each([{}, { videos: '' }])(
      'should save only the added items of a `multiple` field loaded from %j',
      (stored) => {
        const fields = [{ name: 'videos', widget: 'video', multiple: true }];
        const content = normalize(fields, { ...stored });
        const draft = /** @type {any} */ ({ currentValues: { _default: content } });

        addMultiValueItems({
          draft,
          locale: '_default',
          keyPath: 'videos',
          newValues: ['/a.mp4', '/b.mp4'],
        });

        expect(unflattenKeys(content)).toEqual({ videos: ['/a.mp4', '/b.mp4'] });
      },
    );

    it('should not touch a simple List field that has items', () => {
      const fields = [{ name: 'tags', widget: 'list' }];
      const content = { 'tags.0': 'foo', 'tags.1': 'bar' };

      expect(normalize(fields, content)).toEqual({ 'tags.0': 'foo', 'tags.1': 'bar' });
    });

    it('should fill in a missing sub-field of an existing Object field', () => {
      const fields = [
        {
          name: 'author',
          widget: 'object',
          fields: [
            { name: 'name', widget: 'string' },
            { name: 'email', widget: 'string' },
          ],
        },
      ];

      expect(normalize(fields, { 'author.name': 'Me' })).toEqual({
        'author.name': 'Me',
        'author.email': '',
      });
    });

    it('should fill in a missing required Object field from its sub-fields', () => {
      const fields = [
        {
          name: 'author',
          widget: 'object',
          fields: [
            { name: 'name', widget: 'string' },
            { name: 'featured', widget: 'boolean', default: true },
          ],
        },
      ];

      expect(normalize(fields, {})).toEqual({
        'author.name': '',
        'author.featured': true,
      });
    });

    it('should fill in a missing optional Object field with null', () => {
      const fields = [
        {
          name: 'author',
          widget: 'object',
          required: false,
          fields: [{ name: 'name', widget: 'string' }],
        },
      ];

      expect(normalize(fields, {})).toEqual({ author: null });
    });

    it('should not fill in sub-fields of a collapsed optional Object field', () => {
      const fields = [
        {
          name: 'author',
          widget: 'object',
          required: false,
          fields: [{ name: 'name', widget: 'string' }],
        },
      ];

      expect(normalize(fields, { author: null })).toEqual({ author: null });
    });

    it('should fill in sub-fields of an Object field with variable types', () => {
      const fields = [
        {
          name: 'block',
          widget: 'object',
          types: [
            {
              name: 'text',
              fields: [
                { name: 'body', widget: 'string' },
                { name: 'align', widget: 'string' },
              ],
            },
            { name: 'image', fields: [{ name: 'src', widget: 'image' }] },
          ],
        },
      ];

      expect(normalize(fields, { 'block.type': 'text', 'block.body': 'Hi' })).toEqual({
        'block.type': 'text',
        'block.body': 'Hi',
        'block.align': '',
      });
    });

    it('should ignore an Object field with an unknown variable type', () => {
      const fields = [
        {
          name: 'block',
          widget: 'object',
          types: [{ name: 'text', fields: [{ name: 'body', widget: 'string' }] }],
        },
      ];

      expect(normalize(fields, { 'block.type': 'video' })).toEqual({ 'block.type': 'video' });
    });

    it('should fill in a missing sub-field in every existing List item', () => {
      const fields = [
        {
          name: 'colors',
          widget: 'list',
          fields: [
            { name: 'colorName', widget: 'string', required: false },
            { name: 'colorCode', widget: 'color' },
          ],
        },
      ];

      const content = {
        'colors.0.colorName': 'Black',
        'colors.1.colorName': 'White',
      };

      expect(normalize(fields, content)).toEqual({
        'colors.0.colorName': 'Black',
        'colors.1.colorName': 'White',
        'colors.0.colorCode': '',
        'colors.1.colorCode': '',
      });
    });

    it('should not touch an empty List field with sub-fields', () => {
      const fields = [
        {
          name: 'colors',
          widget: 'list',
          fields: [{ name: 'colorName', widget: 'string' }],
        },
      ];

      expect(normalize(fields, { colors: [] })).toEqual({ colors: [] });
    });

    it('should fill in a missing sub-field in a nested List item', () => {
      const fields = [
        {
          name: 'colors',
          widget: 'list',
          fields: [
            { name: 'colorName', widget: 'string' },
            {
              name: 'images',
              widget: 'list',
              fields: [
                { name: 'image', widget: 'image' },
                { name: 'alt', widget: 'string' },
              ],
            },
          ],
        },
      ];

      const content = {
        'colors.0.colorName': 'Black',
        'colors.0.images.0.image': '/black.jpg',
      };

      expect(normalize(fields, content)).toEqual({
        'colors.0.colorName': 'Black',
        'colors.0.images.0.image': '/black.jpg',
        'colors.0.images.0.alt': '',
      });
    });

    it('should fill in a missing sub-field of a single-subfield List item', () => {
      const fields = [
        {
          name: 'authors',
          widget: 'list',
          field: {
            name: 'author',
            widget: 'object',
            fields: [
              { name: 'name', widget: 'string' },
              { name: 'email', widget: 'string' },
            ],
          },
        },
      ];

      expect(normalize(fields, { 'authors.0.name': 'Me' })).toEqual({
        'authors.0.name': 'Me',
        'authors.0.email': '',
      });
    });

    it('should not touch a single-subfield List of scalars', () => {
      const fields = [
        { name: 'authors', widget: 'list', field: { name: 'author', widget: 'string' } },
      ];

      expect(normalize(fields, { 'authors.0': 'Me' })).toEqual({ 'authors.0': 'Me' });
    });

    it('should fill in sub-fields of List items with variable types', () => {
      const fields = [
        {
          name: 'blocks',
          widget: 'list',
          typeKey: 'kind',
          types: [
            {
              name: 'text',
              fields: [
                { name: 'body', widget: 'string' },
                { name: 'align', widget: 'string' },
              ],
            },
            { name: 'image', fields: [{ name: 'src', widget: 'image' }] },
          ],
        },
      ];

      const content = {
        'blocks.0.kind': 'text',
        'blocks.0.body': 'Hi',
        'blocks.1.kind': 'image',
        'blocks.1.src': '/a.jpg',
      };

      expect(normalize(fields, content)).toEqual({
        'blocks.0.kind': 'text',
        'blocks.0.body': 'Hi',
        'blocks.0.align': '',
        'blocks.1.kind': 'image',
        'blocks.1.src': '/a.jpg',
      });
    });

    it('should not touch an existing KeyValue field', () => {
      const fields = [{ name: 'meta', widget: 'keyvalue' }];

      expect(normalize(fields, { 'meta.foo': 'bar' })).toEqual({ 'meta.foo': 'bar' });
    });

    describe('type checks', () => {
      it('should stringify a non-string value stored in a string-like field', () => {
        const fields = [
          { name: 'title', widget: 'string' },
          { name: 'body', widget: 'text' },
          { name: 'intro', widget: 'markdown' },
          { name: 'outro', widget: 'richtext' },
          { name: 'date', widget: 'datetime' },
        ];

        const content = {
          title: 42,
          body: true,
          intro: 3.14,
          outro: null,
          date: 2024,
        };

        expect(normalize(fields, content)).toEqual({
          title: '42',
          body: 'true',
          intro: '3.14',
          outro: '',
          date: '2024',
        });
      });

      it('should stringify the scalar items of a simple List field', () => {
        const fields = [{ name: 'years', widget: 'list' }];
        const content = { 'years.0': 2023, 'years.1': true, 'years.2': null, 'years.3': 'x' };

        expect(normalize(fields, content)).toEqual({
          'years.0': '2023',
          'years.1': 'true',
          'years.2': '',
          'years.3': 'x',
        });
        // A single value turned into the sole item
        expect(normalize(fields, { years: 2024 })).toEqual({ 'years.0': '2024' });
      });

      it('should stringify the scalar items of a multiple File or Image field', () => {
        const fields = [
          { name: 'images', widget: 'image', multiple: true },
          { name: 'files', widget: 'file', multiple: true },
          { name: 'tags', widget: 'select', multiple: true, options: [1, 2] },
        ];

        const content = { 'images.0': null, 'images.1': 'a.jpg', 'files.0': 123, 'tags.0': 1 };

        // A Select field accepts numeric values, so its items are kept as they are
        expect(normalize(fields, content)).toEqual({
          'images.0': '',
          'images.1': 'a.jpg',
          'files.0': '123',
          'tags.0': 1,
        });
      });

      it('should discard an object stored in a string field', () => {
        const fields = [{ name: 'title', widget: 'string' }];

        // `flatten()` turns `{ title: { a: 1 } }` into this
        expect(normalize(fields, { 'title.a': 1 })).toEqual({ title: '' });
      });

      it('should discard an empty object or array stored in a string field', () => {
        const fields = [
          { name: 'title', widget: 'string' },
          { name: 'body', widget: 'text' },
        ];

        expect(normalize(fields, { title: {}, body: [] })).toEqual({ title: '', body: '' });
      });

      it('should keep the first item when a list is stored in a single-value field', () => {
        const fields = [
          { name: 'title', widget: 'string' },
          { name: 'category', widget: 'select', options: ['a', 'b'] },
        ];

        const content = {
          'title.0': 'First',
          'title.1': 'Second',
          'category.0': 'a',
        };

        expect(normalize(fields, content)).toEqual({ title: 'First', category: 'a' });
      });

      it('should keep a numeric value in a Select field', () => {
        const fields = [{ name: 'rating', widget: 'select', options: [1, 2, 3] }];

        expect(normalize(fields, { rating: 2 })).toEqual({ rating: 2 });
      });

      it('should coerce a boolean-like string in a Boolean field', () => {
        const fields = [
          { name: 'a', widget: 'boolean' },
          { name: 'b', widget: 'boolean' },
        ];

        expect(normalize(fields, { a: 'true', b: 'False' })).toEqual({ a: true, b: false });
      });

      it('should coerce a YAML 1.1 boolean or a number in a Boolean field', () => {
        const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
        const fields = names.map((name) => ({ name, widget: 'boolean', default: true }));

        // A Jekyll site may have `featured: yes`, which the YAML 1.2 parser reads as a string. The
        // value is kept rather than replaced with the default, so it doesn’t flip on save
        expect(
          normalize(fields, {
            a: 'yes',
            b: 'On',
            c: 'Y',
            d: 1,
            e: '1',
            f: 'no',
            g: 'OFF',
            h: 'n',
            i: 0,
            j: ' 0 ',
            k: 'False',
          }),
        ).toEqual({
          a: true,
          b: true,
          c: true,
          d: true,
          e: true,
          f: false,
          g: false,
          h: false,
          i: false,
          j: false,
          k: false,
        });
      });

      it('should fall back to the default value for an unusable Boolean value', () => {
        const fields = [
          { name: 'draft', widget: 'boolean', default: true },
          { name: 'featured', widget: 'boolean' },
          { name: 'pinned', widget: 'boolean', default: true },
        ];

        expect(normalize(fields, { draft: 'maybe', featured: 2, pinned: null })).toEqual({
          draft: true,
          featured: false,
          pinned: true,
        });
      });

      it('should coerce a numeric string in a Number field', () => {
        const fields = [
          { name: 'count', widget: 'number' },
          { name: 'ratio', widget: 'number', value_type: 'float' },
        ];

        expect(normalize(fields, { count: ' 42 ', ratio: '3.14' })).toEqual({
          count: 42,
          ratio: 3.14,
        });
      });

      it('should keep a null value in a Number field', () => {
        const fields = [{ name: 'count', widget: 'number' }];

        expect(normalize(fields, { count: null })).toEqual({ count: null });
      });

      it('should fall back to the default value for an unusable Number value', () => {
        const fields = [
          { name: 'count', widget: 'number' },
          { name: 'total', widget: 'number' },
          { name: 'ratio', widget: 'number' },
        ];

        expect(normalize(fields, { count: 'many', total: '', ratio: true })).toEqual({
          count: null,
          total: null,
          ratio: null,
        });
      });

      it('should keep any primitive in a string-typed Number field', () => {
        const fields = [{ name: 'count', widget: 'number', value_type: 'int/string' }];

        expect(normalize(fields, { count: 'many' })).toEqual({ count: 'many' });
      });

      it('should turn a single value stored in a List field into the sole item', () => {
        // https://github.com/decaporg/decap-cms/issues/3524
        const fields = [
          { name: 'tags', widget: 'list' },
          { name: 'authors', widget: 'select', multiple: true, options: ['a', 'b'] },
        ];

        expect(normalize(fields, { tags: 'news', authors: 'a' })).toEqual({
          'tags.0': 'news',
          'authors.0': 'a',
        });
      });

      it('should discard a single value stored in a List field with sub-fields', () => {
        const fields = [
          { name: 'tags', widget: 'list', fields: [{ name: 'name', widget: 'string' }] },
        ];

        expect(normalize(fields, { tags: 'news' })).toEqual({ tags: [] });
      });

      it('should discard an object stored in a List field', () => {
        const fields = [{ name: 'tags', widget: 'list' }];

        expect(normalize(fields, { 'tags.name': 'news' })).toEqual({ tags: [] });
      });

      it('should discard a scalar list item where an object is expected', () => {
        // https://github.com/decaporg/decap-cms/issues/836
        const fields = [
          {
            name: 'tags',
            widget: 'list',
            fields: [
              { name: 'name', widget: 'string' },
              { name: 'slug', widget: 'string' },
            ],
          },
        ];

        const content = { 'tags.0': 'news', 'tags.1.name': 'sports' };

        expect(normalize(fields, content)).toEqual({
          'tags.0.name': '',
          'tags.0.slug': '',
          'tags.1.name': 'sports',
          'tags.1.slug': '',
        });
      });

      it('should drop a scalar stored alongside List items', () => {
        const fields = [{ name: 'tags', widget: 'list' }];

        expect(normalize(fields, { tags: 'news', 'tags.0': 'sports' })).toEqual({
          'tags.0': 'sports',
        });
      });

      it('should discard a scalar stored in an Object field', () => {
        const fields = [
          {
            name: 'author',
            widget: 'object',
            fields: [{ name: 'name', widget: 'string' }],
          },
        ];

        expect(normalize(fields, { author: 'Me' })).toEqual({ 'author.name': '' });
      });

      it('should drop a scalar stored alongside Object sub-values', () => {
        // `unflatten()` would otherwise let `author` win and throw `author.name` away
        const fields = [
          {
            name: 'author',
            widget: 'object',
            fields: [
              { name: 'name', widget: 'string' },
              { name: 'email', widget: 'string' },
            ],
          },
        ];

        const content = { author: 'Me', 'author.name': 'Me' };

        expect(normalize(fields, content)).toEqual({
          'author.name': 'Me',
          'author.email': '',
        });
      });

      it('should keep an empty array placeholder stored alongside List items', () => {
        // Unlike a scalar, `unflatten()` fills an empty array in from the child key paths
        const fields = [{ name: 'tags', widget: 'list' }];
        const content = { tags: [], 'tags.0': 'news' };

        expect(normalize(fields, content)).toEqual(content);
      });

      it('should keep the Code field’s empty object placeholder', () => {
        const fields = [{ name: 'snippet', widget: 'code' }];
        const content = { snippet: {}, 'snippet.code': 'a', 'snippet.lang': 'js' };

        expect(normalize(fields, content)).toEqual(content);
      });

      it('should not touch a Hidden field holding an arbitrary value', () => {
        const fields = [{ name: 'meta', widget: 'hidden' }];

        expect(normalize(fields, { 'meta.0.a': 1 })).toEqual({ 'meta.0.a': 1 });
      });

      it('should not touch a custom field type', () => {
        const fields = [{ name: 'chart', widget: 'my-custom-widget' }];

        expect(normalize(fields, { chart: 42 })).toEqual({ chart: 42 });
      });
    });

    describe('with `onUnconvertible`', () => {
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'draft', widget: 'boolean' },
        { name: 'count', widget: 'number' },
        { name: 'note', widget: 'number', value_type: 'string' },
        {
          name: 'author',
          widget: 'object',
          fields: [{ name: 'age', widget: 'number' }],
        },
        { name: 'missing', widget: 'boolean' },
      ];

      const content = { title: 42, draft: 'maybe', count: 'many', note: 'a', 'author.age': 'old' };

      it.each([true, false])(
        'should report the values that can’t be converted with `fillDefaults: %s`',
        (fillDefaults) => {
          const onUnconvertible = vi.fn();

          normalizeContent({
            fields,
            content: { ...content },
            locale: '_default',
            defaultLocale: '_default',
            fillDefaults,
            onUnconvertible,
          });

          // Neither a value that has been converted nor a missing one is reported
          expect(onUnconvertible.mock.calls).toEqual([['draft'], ['count'], ['author.age']]);
        },
      );
    });

    describe('with `fillDefaults: false`', () => {
      /**
       * Call {@link normalizeContent} in shape-only mode, as rich text editor components do.
       * @param {any[]} fields Field list.
       * @param {any} content Flattened content.
       * @returns {any} Normalized content.
       */
      const reconcileOnly = (fields, content) =>
        normalizeContent({
          fields,
          content,
          locale: '_default',
          defaultLocale: '_default',
          fillDefaults: false,
        });

      it('should leave a missing field missing', () => {
        const fields = [
          { name: 'title', widget: 'string' },
          { name: 'draft', widget: 'boolean', default: true },
        ];

        expect(reconcileOnly(fields, { title: 'Hello' })).toEqual({ title: 'Hello' });
      });

      it('should not fill in missing sub-fields of an existing Object field', () => {
        const fields = [
          {
            name: 'author',
            widget: 'object',
            fields: [
              { name: 'name', widget: 'string' },
              { name: 'email', widget: 'string' },
            ],
          },
        ];

        expect(reconcileOnly(fields, { 'author.name': 'Me' })).toEqual({ 'author.name': 'Me' });
      });

      it('should still reconcile a value of the wrong shape', () => {
        const fields = [
          { name: 'tags', widget: 'list' },
          { name: 'title', widget: 'string' },
        ];

        expect(reconcileOnly(fields, { tags: 'news', title: 42 })).toEqual({
          'tags.0': 'news',
          title: '42',
        });
      });

      it('should discard an unusable value without replacing it', () => {
        const fields = [{ name: 'title', widget: 'string' }];

        expect(reconcileOnly(fields, { 'title.a': 1 })).toEqual({});
      });
    });

    it('should skip non-i18n fields in a non-default locale', () => {
      const fields = [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'slug', widget: 'string' },
        { name: 'hidden', widget: 'string', i18n: 'none' },
      ];

      const content = normalizeContent({
        fields,
        content: {},
        locale: 'ja',
        defaultLocale: 'en',
      });

      expect(content).toEqual({ title: '' });
    });

    it('should copy a duplicate-i18n field from the default locale', () => {
      const fields = [
        {
          name: 'author',
          widget: 'object',
          i18n: 'duplicate',
          fields: [{ name: 'name', widget: 'string' }],
        },
      ];

      const content = normalizeContent({
        fields,
        content: {},
        locale: 'ja',
        defaultLocale: 'en',
        defaultLocaleContent: { 'author.name': 'Me' },
      });

      expect(content).toEqual({ 'author.name': 'Me' });
    });

    it('should respect the i18n option of the subfields of a copied field', () => {
      // https://github.com/sveltia/sveltia-cms/issues/1230
      const subFields = [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'order', widget: 'number', i18n: false },
        { name: 'icon', widget: 'string' },
        { name: 'color', widget: 'string', i18n: 'sync' },
        { name: 'alt', widget: 'string', i18n: 'duplicate_if_empty' },
        { name: 'attrs', widget: 'keyvalue', i18n: 'duplicate_keys' },
        {
          name: 'link',
          widget: 'object',
          i18n: true,
          fields: [
            { name: 'url', widget: 'string', i18n: true },
            { name: 'rel', widget: 'string', i18n: 'duplicate' },
            { name: 'note', widget: 'string' },
          ],
        },
        // The items of this list are paired with those of the default locale
        {
          name: 'pairs',
          widget: 'list',
          i18n: true,
          fields: [
            { name: 'label', widget: 'string', i18n: true },
            { name: 'icon', widget: 'string', i18n: 'duplicate' },
          ],
        },
        { name: 'own', widget: 'list', i18n: true, fields: [{ name: 'label', i18n: true }] },
        { name: 'private', widget: 'object', i18n: false, fields: [{ name: 'a', i18n: true }] },
      ];

      const fields = [
        {
          name: 'nav',
          widget: 'object',
          required: false,
          i18n: 'duplicate',
          fields: [
            ...subFields,
            // Not an option of its own, so it’s copied along with the parent
            { name: 'meta', widget: 'object', fields: subFields.slice(0, 3) },
          ],
        },
        { name: 'items', widget: 'list', i18n: 'duplicate', fields: subFields.slice(0, 3) },
        {
          name: 'blocks',
          widget: 'list',
          i18n: 'sync',
          types: [{ name: 'text', fields: subFields.slice(0, 3) }],
        },
        { name: 'names', widget: 'list', i18n: 'duplicate', field: { name: 'n', i18n: true } },
        { name: 'tags', widget: 'list', i18n: 'duplicate' },
      ];

      const content = normalizeContent({
        fields,
        content: {},
        locale: 'de',
        defaultLocale: 'en',
        defaultLocaleContent: {
          'nav.title': 'Nav',
          'nav.order': 1,
          'nav.icon': 'star',
          'nav.color': 'red',
          'nav.alt': 'Alt',
          'nav.attrs.a': 'A',
          'nav.link.url': '/nav',
          'nav.link.rel': 'me',
          'nav.link.note': 'Note',
          'nav.pairs.0.label': 'One',
          'nav.pairs.0.icon': 'a',
          'nav.pairs.1.label': 'Two',
          'nav.pairs.1.icon': 'b',
          'nav.own.0.label': 'Own',
          'nav.private.a': 'A',
          'nav.meta.title': 'Meta',
          'nav.meta.order': 2,
          'nav.meta.icon': 'moon',
          'items.0.title': 'One',
          'items.0.order': 3,
          'items.0.icon': 'sun',
          'items.1.title': 'Two',
          'items.1.order': 4,
          'items.1.icon': 'sky',
          'blocks.0.type': 'text',
          'blocks.0.title': 'Block',
          'blocks.0.order': 5,
          'blocks.0.icon': 'box',
          'names.0': 'Name',
          'tags.0': 'Tag',
        },
      });

      expect(content).toEqual({
        'nav.title': '',
        'nav.icon': 'star',
        'nav.color': 'red',
        'nav.alt': 'Alt',
        'nav.attrs.a': '',
        'nav.link.url': '',
        'nav.link.rel': 'me',
        'nav.pairs.0.label': '',
        'nav.pairs.0.icon': 'a',
        'nav.pairs.1.label': '',
        'nav.pairs.1.icon': 'b',
        'nav.own': [],
        'nav.meta.title': '',
        'nav.meta.icon': 'moon',
        'items.0.title': '',
        'items.0.icon': 'sun',
        'items.1.title': '',
        'items.1.icon': 'sky',
        'blocks.0.type': 'text',
        'blocks.0.title': '',
        'blocks.0.icon': 'box',
        'names.0': '',
        'tags.0': 'Tag',
      });
    });

    it('should copy a `sync` field missing in another locale from the default locale', () => {
      // https://github.com/sveltia/sveltia-cms/issues/1128
      const fields = [
        { name: 'title', widget: 'string', i18n: 'sync', default: 'Untitled' },
        { name: 'rank', widget: 'number', i18n: 'sync' },
        { name: 'meta', widget: 'keyvalue', i18n: 'sync' },
      ];

      const content = normalizeContent({
        fields,
        // A value the locale already has is left alone, even if it differs
        content: { rank: 2, 'meta.b': '2', 'meta.a': '1' },
        locale: 'ja',
        defaultLocale: 'en',
        defaultLocaleContent: { title: 'Hello', rank: 1, 'meta.a': '1', 'meta.b': '2' },
      });

      expect(content).toEqual({ title: 'Hello', rank: 2, 'meta.a': '1', 'meta.b': '2' });
      // The pairs are put in the default locale’s order
      expect(Object.keys(content).filter((key) => key.startsWith('meta.'))).toEqual([
        'meta.a',
        'meta.b',
      ]);
    });

    it('should copy a subfield missing in another locale along with a mirrored ancestor', () => {
      // e.g. a subfield added to the configuration after the other locales were saved
      const fields = ['duplicate', 'sync'].map((i18n) => ({
        name: i18n,
        widget: 'object',
        i18n,
        fields: [
          { name: 'name', widget: 'string' },
          { name: 'url', widget: 'string', default: 'https://example.com' },
        ],
      }));

      const content = normalizeContent({
        fields,
        content: { 'duplicate.name': 'Me', 'sync.name': 'Me' },
        locale: 'ja',
        defaultLocale: 'en',
        defaultLocaleContent: {
          'duplicate.name': 'Me',
          'duplicate.url': 'https://a',
          'sync.name': 'Me',
          'sync.url': 'https://b',
        },
      });

      expect(content).toEqual({
        'duplicate.name': 'Me',
        'duplicate.url': 'https://a',
        'sync.name': 'Me',
        'sync.url': 'https://b',
      });
    });

    it('should fill in a `duplicate_if_empty` field missing or empty in another locale', () => {
      // https://github.com/sveltia/sveltia-cms/issues/120
      const fields = [
        { name: 'title', widget: 'string', i18n: 'duplicate_if_empty', default: 'Untitled' },
        { name: 'summary', widget: 'text', i18n: 'duplicate_if_empty' },
        { name: 'body', widget: 'markdown', i18n: 'duplicate_if_empty' },
        { name: 'image', widget: 'image', i18n: 'duplicate_if_empty' },
        { name: 'code', widget: 'code', i18n: 'duplicate_if_empty' },
        { name: 'note', widget: 'string', i18n: 'duplicate_if_empty', default: 'n/a' },
        { name: 'caption', widget: 'string', i18n: true },
      ];

      const content = normalizeContent({
        fields,
        content: { title: '', summary: 'Résumé', image: null, 'code.code': '', caption: '' },
        locale: 'fr',
        defaultLocale: 'en',
        defaultLocaleContent: {
          title: 'Hello',
          summary: 'Summary',
          body: 'Body',
          image: '/a.png',
          code: {},
          'code.code': 'x = 1',
          'code.lang': 'python',
          note: '',
          caption: 'Caption',
        },
      });

      expect(content).toEqual({
        title: 'Hello',
        // A value of its own is kept
        summary: 'Résumé',
        body: 'Body',
        image: '/a.png',
        code: {},
        'code.code': 'x = 1',
        'code.lang': 'python',
        // The default locale value is empty too, so the configured default is filled in
        note: 'n/a',
        caption: '',
      });
    });

    it('should localize a copied Relation value with a {{locale}} prefix', () => {
      // https://github.com/sveltia/sveltia-cms/issues/900
      const fields = [
        {
          name: 'category',
          widget: 'relation',
          i18n: 'duplicate',
          collection: 'categories',
          value_field: '{{locale}}/{{slug}}',
        },
        {
          name: 'categories',
          widget: 'relation',
          i18n: 'duplicate',
          collection: 'categories',
          multiple: true,
          value_field: '{{locale}}/{{slug}}',
        },
        {
          name: 'author',
          widget: 'relation',
          i18n: 'duplicate',
          collection: 'authors',
          value_field: '{{slug}}',
        },
      ];

      const content = normalizeContent({
        fields,
        content: {},
        locale: 'pl',
        defaultLocale: 'fr',
        defaultLocaleContent: {
          category: 'fr/category-a',
          'categories.0': 'fr/category-a',
          'categories.1': 'fr/category-b',
          author: 'me',
        },
      });

      expect(content).toEqual({
        category: 'pl/category-a',
        'categories.0': 'pl/category-a',
        'categories.1': 'pl/category-b',
        // A `value_field` without the `{{locale}}` tag is copied as is
        author: 'me',
      });
    });

    it('should copy a duplicate-i18n subfield only from a list item of the same type', () => {
      // https://github.com/sveltia/sveltia-cms/issues/1075
      const fields = [
        {
          name: 'blocks',
          widget: 'list',
          i18n: true,
          types: [
            {
              name: 'latest',
              fields: [{ name: 'limit', widget: 'number', i18n: 'duplicate', default: 3 }],
            },
            {
              name: 'featured',
              fields: [{ name: 'limit', widget: 'number', i18n: 'duplicate', default: 1 }],
            },
          ],
        },
      ];

      const content = normalizeContent({
        fields,
        content: {
          'blocks.0.type': 'latest',
          'blocks.1.type': 'latest',
          'blocks.2.type': 'latest',
        },
        locale: 'en',
        defaultLocale: 'fr',
        defaultLocaleContent: {
          'blocks.0.type': 'latest',
          'blocks.0.limit': 5,
          'blocks.1.type': 'featured',
          'blocks.1.limit': 10,
        },
      });

      // The item of the same type mirrors the default locale’s value, while the item of another
      // type there, and the item missing there, get the configured default
      expect(content).toEqual({
        'blocks.0.type': 'latest',
        'blocks.0.limit': 5,
        'blocks.1.type': 'latest',
        'blocks.1.limit': 3,
        'blocks.2.type': 'latest',
        'blocks.2.limit': 3,
      });
    });

    it('should copy a duplicate-i18n subfield only from an object of the same type', () => {
      const fields = [
        {
          name: 'hero',
          widget: 'object',
          i18n: true,
          typeKey: 'kind',
          types: [
            { name: 'image', fields: [{ name: 'src', i18n: 'duplicate', default: 'a.png' }] },
            { name: 'video', fields: [{ name: 'src', i18n: 'duplicate', default: 'a.mp4' }] },
          ],
        },
      ];

      expect(
        normalizeContent({
          fields,
          content: { 'hero.kind': 'image' },
          locale: 'en',
          defaultLocale: 'fr',
          defaultLocaleContent: { 'hero.kind': 'video', 'hero.src': 'b.mp4' },
        }),
      ).toEqual({ 'hero.kind': 'image', 'hero.src': 'a.png' });
    });

    it('should leave a duplicated KeyValue field alone in a list item of another type', () => {
      const keyValueFields = [
        { name: 'attrs', widget: 'keyvalue', i18n: 'duplicate_keys' },
        { name: 'meta', widget: 'keyvalue', i18n: 'duplicate' },
      ];

      const fields = [
        {
          name: 'blocks',
          widget: 'list',
          i18n: true,
          types: [
            { name: 'a', fields: keyValueFields },
            { name: 'b', fields: keyValueFields },
          ],
        },
      ];

      const content = normalizeContent({
        fields,
        content: {
          'blocks.0.type': 'a',
          'blocks.0.attrs.y': 'Y',
          'blocks.0.meta.e': 'E',
          'blocks.0.meta.c': 'C',
        },
        locale: 'en',
        defaultLocale: 'fr',
        defaultLocaleContent: {
          'blocks.0.type': 'b',
          'blocks.0.attrs.x': 'X',
          'blocks.0.meta.c': 'C',
          'blocks.0.meta.e': 'E',
        },
      });

      // Neither the keys nor the order of the other type’s pairs are taken over
      expect(Object.entries(content)).toEqual([
        ['blocks.0.type', 'a'],
        ['blocks.0.attrs.y', 'Y'],
        ['blocks.0.meta.e', 'E'],
        ['blocks.0.meta.c', 'C'],
      ]);
    });

    it('should fall back to the default value when the default locale has nothing to copy', () => {
      const fields = [{ name: 'draft', widget: 'boolean', i18n: 'duplicate', default: true }];

      const content = normalizeContent({
        fields,
        content: {},
        locale: 'ja',
        defaultLocale: 'en',
        defaultLocaleContent: {},
      });

      expect(content).toEqual({ draft: true });
    });

    it('should line up a `duplicate_keys` KeyValue field with the default locale', () => {
      const fields = [{ name: 'metadata', widget: 'keyvalue', i18n: 'duplicate_keys' }];
      const defaultLocaleContent = { 'metadata.a': '1', 'metadata.b': '2' };

      // A missing key is added, a stale key is dropped, an existing key keeps its value
      expect(
        normalizeContent({
          fields,
          content: { 'metadata.b': 'ni', 'metadata.c': 'san' },
          locale: 'ja',
          defaultLocale: 'en',
          defaultLocaleContent,
        }),
      ).toEqual({ 'metadata.a': '', 'metadata.b': 'ni' });

      // A field absent from the locale gets the keys with empty values rather than the default
      expect(
        normalizeContent({
          fields: [{ ...fields[0], default: { x: 'y' } }],
          content: {},
          locale: 'ja',
          defaultLocale: 'en',
          defaultLocaleContent,
        }),
      ).toEqual({ 'metadata.a': '', 'metadata.b': '' });
    });

    it('should leave a `duplicate_keys` KeyValue field alone in the default locale', () => {
      const fields = [{ name: 'metadata', widget: 'keyvalue', i18n: 'duplicate_keys' }];

      expect(normalize(fields, { 'metadata.c': '3' })).toEqual({ 'metadata.c': '3' });
    });

    it('should reach a `duplicate_keys` KeyValue field nested in a list item', () => {
      const fields = [
        {
          name: 'sections',
          widget: 'list',
          i18n: true,
          fields: [{ name: 'attrs', widget: 'keyvalue', i18n: 'duplicate_keys' }],
        },
      ];

      expect(
        normalizeContent({
          fields,
          content: { 'sections.0.attrs.old': 'x' },
          locale: 'ja',
          defaultLocale: 'en',
          defaultLocaleContent: { 'sections.0.attrs.new': 'y' },
        }),
      ).toEqual({ 'sections.0.attrs.new': 'x' });
    });
  });

  describe('with `onRepair`', () => {
    /**
     * Normalize the content and collect the reported repairs.
     * @param {any[]} fields Field list.
     * @param {any} content Flattened entry content.
     * @param {object} [options] Other arguments of {@link normalizeContent}.
     * @returns {string[]} Repairs, each as `keyPath repair`.
     */
    const getRepairs = (fields, content, options = {}) => {
      /** @type {string[]} */
      const repairs = [];

      normalizeContent({
        fields,
        content,
        locale: '_default',
        defaultLocale: '_default',
        ...options,
        /**
         * Collect a repair.
         * @param {any} args Repair.
         * @returns {number} Number of repairs so far.
         */
        onRepair: ({ keyPath, repair }) => repairs.push(`${keyPath} ${repair}`),
      });

      return repairs;
    };

    afterEach(() => {
      cmsConfig.current = undefined;
    });

    it('should pass the key path, field configuration and locale', () => {
      const field = { name: 'title', widget: 'string' };
      const onRepair = vi.fn();

      normalizeContent({
        fields: [field],
        content: {},
        locale: 'ja',
        defaultLocale: 'ja',
        onRepair,
      });

      expect(onRepair.mock.calls).toEqual([
        [{ keyPath: 'title', field, locale: 'ja', repair: 'missing' }],
      ]);
    });

    it('should report a missing field once, without its sub-fields', () => {
      const fields = [
        { name: 'title', widget: 'string', required: false },
        {
          name: 'author',
          widget: 'object',
          fields: [{ name: 'name' }, { name: 'age', widget: 'number' }],
        },
        { name: 'seo', widget: 'object', required: false, fields: [{ name: 'title' }] },
        { name: 'tags', widget: 'list' },
        { name: 'items', widget: 'list', max: 1, fields: [{ name: 'name' }] },
        { name: 'total', widget: 'compute', value: '1' },
      ];

      expect(getRepairs(fields, {})).toEqual([
        'title missing',
        'author missing',
        'seo missing',
        'tags missing',
        'items missing',
        'total missing',
      ]);
    });

    it('should report missing sub-fields of objects and list items that are there', () => {
      const fields = [
        { name: 'author', widget: 'object', fields: [{ name: 'name' }, { name: 'email' }] },
        { name: 'speakers', widget: 'list', fields: [{ name: 'name' }, { name: 'bio' }] },
      ];

      expect(
        getRepairs(fields, {
          'author.name': 'A',
          'speakers.0.bio': 'B',
          'speakers.1': null,
        }),
      ).toEqual([
        'author.email missing',
        'speakers.0.name missing',
        'speakers.1.name missing',
        'speakers.1.bio missing',
      ]);
    });

    it('should not report a missing field that is left out', () => {
      const fields = [{ name: 'title', widget: 'string', required: false }];

      cmsConfig.current = { output: { unset_optional_fields: true } };

      expect(getRepairs(fields, {})).toEqual([]);
      expect(getRepairs(fields, {}, { fillDefaults: false })).toEqual([]);
      // A field that isn’t localized holds nothing in a non-default locale
      expect(getRepairs([{ name: 'title' }], {}, { locale: 'ja', defaultLocale: 'en' })).toEqual(
        [],
      );
    });

    it('should report missing sub-fields of an empty object saved with unset fields', () => {
      const fields = [{ name: 'author', widget: 'object', fields: [{ name: 'name' }] }];

      cmsConfig.current = { output: { unset_optional_fields: true } };

      expect(getRepairs(fields, { author: {} })).toEqual(['author.name missing']);
    });

    it('should report converted values', () => {
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'flag', widget: 'string' },
        { name: 'draft', widget: 'boolean' },
        { name: 'featured', widget: 'boolean' },
        { name: 'count', widget: 'number' },
        { name: 'price', widget: 'number', value_type: 'float' },
        { name: 'single', widget: 'string' },
        { name: 'many', widget: 'select', multiple: true, options: ['a'] },
        { name: 'tags', widget: 'list' },
        { name: 'images', widget: 'image', multiple: true },
        { name: 'keywords', widget: 'list' },
      ];

      const content = {
        title: 1,
        flag: false,
        draft: 'yes',
        featured: 0,
        count: '2',
        price: '2.5',
        'single.0': 'a',
        'single.1': 'b',
        many: 'a',
        'tags.0': 'x',
        'tags.1': 2,
        'images.0': true,
        keywords: 3,
      };

      expect(getRepairs(fields, content)).toEqual([
        'title converted',
        'flag converted',
        'draft converted',
        'featured converted',
        'count converted',
        'price converted',
        'single converted',
        'many converted',
        'tags.1 converted',
        'images.0 converted',
        // Wrapped into a list and stringified, but reported once
        'keywords converted',
      ]);
      expect(content.keywords).toBeUndefined();
      expect(content['keywords.0']).toBe('3');
    });

    it('should report discarded values', () => {
      const fields = [
        { name: 'draft', widget: 'boolean' },
        { name: 'count', widget: 'number' },
        { name: 'title', widget: 'string' },
        { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
        { name: 'tags', widget: 'list' },
        // The items of an object list can’t be kept in a single-value field
        { name: 'single', widget: 'string' },
        { name: 'multi', widget: 'boolean' },
        { name: 'speakers', widget: 'list', fields: [{ name: 'name' }] },
      ];

      const content = {
        draft: 'maybe',
        count: 'many',
        'title.a': 'x',
        author: 'Me',
        'tags.a': 'x',
        'single.0.a': 'x',
        'multi.0': 'maybe',
        'speakers.0': 'Me',
      };

      expect(getRepairs(fields, content)).toEqual([
        'draft discarded',
        'count discarded',
        'title discarded',
        'author discarded',
        'tags discarded',
        'single discarded',
        'multi discarded',
        'speakers.0 discarded',
      ]);
    });

    it('should report a scalar dropped from a key path that has children', () => {
      const fields = [
        { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
        { name: 'tags', widget: 'list' },
        { name: 'meta', widget: 'keyvalue' },
        { name: 'speakers', widget: 'list', fields: [{ name: 'name' }, { name: 'bio' }] },
      ];

      const content = {
        author: 'x',
        'author.name': 'A',
        tags: 'x',
        'tags.0': 'a',
        meta: 'x',
        'meta.a': '1',
        'speakers.0': 'x',
        'speakers.0.name': 'A',
      };

      expect(getRepairs(fields, content)).toEqual([
        'author discarded',
        'tags discarded',
        'meta discarded',
        'speakers.0 discarded',
        'speakers.0.bio missing',
      ]);
    });

    it('should not report blank values', () => {
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'body', widget: 'string' },
        { name: 'other', widget: 'string' },
        { name: 'draft', widget: 'boolean' },
        { name: 'count', widget: 'number' },
        { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
        { name: 'seo', widget: 'object', fields: [{ name: 'name' }] },
        { name: 'tags', widget: 'list' },
        { name: 'links', widget: 'list' },
        { name: 'many', widget: 'list', max: 1, fields: [{ name: 'name' }] },
        { name: 'speakers', widget: 'list', fields: [{ name: 'name' }] },
      ];

      const content = {
        title: null,
        body: '',
        other: {},
        draft: '',
        count: null,
        author: '',
        seo: {},
        tags: null,
        links: '',
        many: [],
        'speakers.0': '',
        'speakers.1': {},
        'speakers.1.name': 'A',
      };

      // The sub-field of the blank list item is missing all the same
      expect(getRepairs(fields, content)).toEqual(['speakers.0.name missing']);
    });

    it('should not report values copied from the default locale', () => {
      const fields = [
        { name: 'date', widget: 'string', i18n: 'duplicate' },
        { name: 'slug', widget: 'string', i18n: 'duplicate_if_empty' },
        {
          name: 'author',
          widget: 'object',
          i18n: 'duplicate',
          fields: [{ name: 'name' }, { name: 'bio', i18n: true }],
        },
        {
          name: 'hero',
          widget: 'object',
          i18n: true,
          fields: [{ name: 'alt', i18n: 'duplicate_if_empty' }],
        },
      ];

      const options = {
        locale: 'ja',
        defaultLocale: 'en',
        defaultLocaleContent: {
          date: '2026',
          slug: 'a',
          'author.name': 'A',
          'author.bio': 'B',
          'hero.alt': 'C',
        },
      };

      // Only the translatable object is reported, not the sub-field filled along with it
      expect(getRepairs(fields, {}, options)).toEqual(['hero missing']);
    });

    it('should report the repairs of every locale in `normalizeContentMap`', () => {
      const onRepair = vi.fn();
      const fields = [{ name: 'title', widget: 'string', i18n: true }];

      normalizeContentMap({
        fields,
        contentMap: { en: {}, ja: { title: 1 } },
        defaultLocale: 'en',
        onRepair,
      });

      expect(onRepair.mock.calls.map(([{ locale, repair }]) => `${locale} ${repair}`)).toEqual([
        'en missing',
        'ja converted',
      ]);
    });

    it('should normalize the content the same way without the callback', () => {
      const fields = [
        { name: 'title', widget: 'string' },
        { name: 'count', widget: 'number' },
        { name: 'speakers', widget: 'list', fields: [{ name: 'name' }] },
      ];

      const source = { title: 1, count: 'x', 'speakers.0': 'Me' };
      const content = normalize(fields, { ...source });
      const reported = { ...source };

      getRepairs(fields, reported);

      expect(content).toEqual({ title: '1', count: null, 'speakers.0.name': '' });
      expect(reported).toEqual(content);
    });
  });

  describe('normalizeContentMap', () => {
    it('should normalize the default locale first so duplicate fields can mirror it', () => {
      const fields = [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'category', widget: 'string', i18n: 'duplicate', default: 'news' },
      ];

      const contentMap = {
        ja: { title: 'こんにちは' },
        en: { title: 'Hello', category: 'blog' },
      };

      expect(normalizeContentMap({ fields, contentMap, defaultLocale: 'en' })).toEqual({
        en: { title: 'Hello', category: 'blog' },
        ja: { title: 'こんにちは', category: 'blog' },
      });
    });

    it('should put the pairs of a duplicated KeyValue field in the default locale’s order', () => {
      const fields = [
        { name: 'metadata', widget: 'keyvalue', i18n: 'duplicate' },
        { name: 'labels', widget: 'keyvalue', i18n: true },
        {
          name: 'sections',
          widget: 'list',
          i18n: 'duplicate',
          fields: [
            { name: 'attrs', widget: 'keyvalue' },
            { name: 'notes', widget: 'keyvalue', i18n: true },
          ],
        },
      ];

      const en = {
        'metadata.a': '1',
        'metadata.b': '2',
        'labels.a': 'A',
        'labels.b': 'B',
        'sections.0.attrs.a': '1',
        'sections.0.attrs.b': '2',
        'sections.0.notes.a': 'A',
        'sections.0.notes.b': 'B',
      };

      const ja = {
        'metadata.b': '2',
        'metadata.a': '1',
        'labels.b': 'ビー',
        'labels.a': 'エー',
        'sections.0.attrs.b': '2',
        'sections.0.attrs.a': '1',
        'sections.0.notes.b': 'ビー',
        'sections.0.notes.a': 'エー',
      };

      const contentMap = normalizeContentMap({
        fields,
        contentMap: { en, ja },
        defaultLocale: 'en',
      });

      // A field duplicated on its own or along with its List field follows the default locale; a
      // translatable one keeps its own order, which its editor leaves alone
      expect(Object.keys(contentMap.ja)).toEqual([
        'labels.b',
        'labels.a',
        'sections.0.notes.b',
        'sections.0.notes.a',
        'metadata.a',
        'metadata.b',
        'sections.0.attrs.a',
        'sections.0.attrs.b',
      ]);
      expect(Object.keys(contentMap.en)).toEqual(Object.keys(en));
    });

    it('should give a required single-item list saved without its item one', () => {
      const fields = [
        {
          name: 'author',
          widget: 'list',
          max: 1,
          fields: [{ name: 'name', default: 'Anonymous' }],
        },
        {
          name: 'sponsor',
          widget: 'list',
          max: 1,
          required: false,
          fields: [{ name: 'name', default: 'Acme' }],
        },
      ];

      expect(
        normalizeContentMap({
          fields,
          contentMap: { en: { author: [], sponsor: [] } },
          defaultLocale: 'en',
        }),
      ).toEqual({ en: { author: [], 'author.0.name': 'Anonymous', sponsor: [] } });

      // An item that’s there is left alone
      expect(
        normalizeContentMap({
          fields,
          contentMap: { en: { 'author.0.name': 'Melvin' } },
          defaultLocale: 'en',
        }),
      ).toEqual({ en: { 'author.0.name': 'Melvin', sponsor: [] } });
    });

    it('should give a required single-item list its item in another locale', () => {
      const fields = [
        {
          name: 'author',
          widget: 'list',
          i18n: true,
          max: 1,
          fields: [{ name: 'name', i18n: true, default: 'Anonymous' }],
        },
        {
          name: 'venue',
          widget: 'list',
          i18n: 'duplicate',
          max: 1,
          fields: [{ name: 'name', default: 'Hall' }],
        },
      ];

      // A translated list gets its own item, while a duplicated one takes the default locale’s
      expect(
        normalizeContentMap({
          fields,
          contentMap: { en: { 'venue.0.name': 'Arena' }, fr: {} },
          defaultLocale: 'en',
        }),
      ).toEqual({
        en: { author: [], 'author.0.name': 'Anonymous', 'venue.0.name': 'Arena' },
        fr: { author: [], 'author.0.name': 'Anonymous', 'venue.0.name': 'Arena' },
      });
    });

    it('should handle a missing default locale', () => {
      const fields = [{ name: 'title', widget: 'string', i18n: true }];
      const contentMap = { ja: {} };

      expect(normalizeContentMap({ fields, contentMap, defaultLocale: 'en' })).toEqual({
        ja: { title: '' },
      });
    });
  });
});
