/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, test, vi } from 'vitest';

import { preloadImmutable } from '$lib/services/api/immutable';

vi.mock('$lib/services/api/immutable', () => ({
  preloadImmutable: vi.fn(),
}));
// There is no document here, so check the selector syntax roughly; the function itself is tested
// along with the rich text component utilities
vi.mock('$lib/services/contents/fields/rich-text/components/utils', async (importOriginal) => ({
  ...(await importOriginal()),
  // @ts-ignore
  isValidSelector: (selector) => !!selector && !selector.endsWith('('),
}));

const { registerEditorComponent } =
  await import('$lib/services/api/methods/register-editor-component');

describe('CMS.registerEditorComponent()', () => {
  const validDefinition = {
    id: 'test-component',
    label: 'Test Component',
    pattern: /test/,
    toBlock: () => 'block',
    toPreview: () => 'preview',
    fields: [],
  };

  test('registers valid component definition', () => {
    expect(() => registerEditorComponent(validDefinition)).not.toThrow();
  });

  test('rejects a function given as a default value of a field, however nested', () => {
    const bad = { name: 'a', default: () => '' };

    [
      [[bad], 'definition.fields.a.default'],
      [[{ name: 'o', fields: [bad] }], 'definition.fields.o.fields.a.default'],
      [[{ name: 'l', field: bad }], 'definition.fields.l.field.a.default'],
      [[{ name: 't', types: [{ name: 'x', fields: [bad] }] }], 'fields.t.types.x.fields.a.default'],
    ].forEach(([fields, path]) => {
      expect(() =>
        registerEditorComponent(/** @type {any} */ ({ ...validDefinition, fields })),
      ).toThrow(/** @type {string} */ (path));
    });

    expect(() =>
      registerEditorComponent(
        /** @type {any} */ ({
          ...validDefinition,
          fields: [null, { name: 't', types: [{ name: 'x' }], default: 'ok' }],
        }),
      ),
    ).not.toThrow();
  });

  test('normalizes the template tags of a field-based component', () => {
    const definition = {
      ...validDefinition,
      id: 'normalized-component',
      summary: '{{ fields.id }}',
      fields: [{ name: 'id', widget: 'compute', value: '{{ fields.key|upper }}' }],
    };

    registerEditorComponent(definition);

    expect(definition.summary).toBe('{{fields.id}}');
    expect(definition.fields[0].value).toBe('{{fields.key | upper}}');
  });

  test('expands an SEO field before normalizing the template tags', () => {
    const definition = {
      ...validDefinition,
      id: 'seo-component',
      fields: [
        {
          name: 'seo',
          widget: 'seo',
          fields: ['title', { name: 'id', widget: 'compute', value: '{{ fields.key }}' }],
        },
      ],
    };

    registerEditorComponent(/** @type {any} */ (definition));
    expect(definition.fields[0]).toMatchObject({
      widget: 'object',
      fields: [{ name: 'title', widget: 'string' }, { value: '{{fields.key}}' }],
    });
  });

  test('expands a DateTime field with the `fields` option', () => {
    const definition = {
      ...validDefinition,
      id: 'date-time-component',
      fields: [{ name: 'start', widget: 'datetime', fields: ['timezone'] }],
    };

    registerEditorComponent(/** @type {any} */ (definition));
    expect(definition.fields[0]).toMatchObject({
      widget: 'object',
      fields: [{ name: 'datetime' }, { name: 'timezone', widget: 'string' }],
    });
  });

  test('throws TypeError if definition is not an object', () => {
    // @ts-ignore
    expect(() => registerEditorComponent(null)).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorComponent(undefined)).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorComponent('invalid')).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorComponent(123)).toThrow(TypeError);
    // @ts-ignore
    expect(() => registerEditorComponent([])).toThrow(
      'The `definition` option for `CMS.registerEditorComponent()` must be an object',
    );
  });

  test('throws with proper error message for non-object definition', () => {
    // @ts-ignore
    expect(() => registerEditorComponent(null)).toThrow(
      'The `definition` option for `CMS.registerEditorComponent()` must be an object',
    );
  });

  test('throws TypeError if id is not a non-empty string', () => {
    const definition = { ...validDefinition, id: 123 };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);

    const whitespaceDefinition = { ...validDefinition, id: '   ' };

    // @ts-ignore
    expect(() => registerEditorComponent(whitespaceDefinition)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid id', () => {
    const definition = { ...validDefinition, id: 123 };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.id` must be a non-empty string',
    );
  });

  test('accepts a definition without the optional label and toPreview', () => {
    const { label: _label, toPreview: _toPreview, ...definition } = validDefinition;

    expect(() => registerEditorComponent(definition)).not.toThrow();
  });

  test('throws TypeError if label is not a non-empty string', () => {
    const definition = { ...validDefinition, label: 123 };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);

    const whitespaceDefinition = { ...validDefinition, label: '   ' };

    // @ts-ignore
    expect(() => registerEditorComponent(whitespaceDefinition)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid label', () => {
    const definition = { ...validDefinition, label: 123 };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.label` must be a non-empty string',
    );
  });

  test('throws TypeError if pattern is not a RegExp', () => {
    const definition = { ...validDefinition, pattern: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);

    const definition2 = { ...validDefinition, pattern: {} };

    // @ts-ignore
    expect(() => registerEditorComponent(definition2)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid pattern', () => {
    const definition = { ...validDefinition, pattern: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.pattern` must be a RegExp',
    );
  });

  test('throws TypeError if toBlock is not a function', () => {
    const definition = { ...validDefinition, toBlock: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid toBlock', () => {
    const definition = { ...validDefinition, toBlock: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.toBlock` must be a function',
    );
  });

  test('throws TypeError if toPreview is not a function', () => {
    const definition = { ...validDefinition, toPreview: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid toPreview', () => {
    const definition = { ...validDefinition, toPreview: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.toPreview` must be a function',
    );
  });

  test('registers a component with the HTML syntax', () => {
    expect(() =>
      registerEditorComponent({
        ...validDefinition,
        htmlSelector: 'aside.note, figure > img',
        fromBlockHTML: () => ({}),
        toBlockHTML: () => '<aside class="note"></aside>',
      }),
    ).not.toThrow();
  });

  test('throws with proper error messages for the invalid HTML syntax', () => {
    const htmlOptions = {
      htmlSelector: 'aside.note',
      fromBlockHTML: () => ({}),
      toBlockHTML: () => '<aside class="note"></aside>',
    };

    /**
     * Get a function registering a component with the given HTML options.
     * @param {Record<string, any>} options Options to override.
     * @returns {() => void} Function.
     */
    const register = (options) => () =>
      // @ts-ignore
      registerEditorComponent({ ...validDefinition, ...htmlOptions, ...options });

    const togetherMessage =
      'The `definition.htmlSelector`, `definition.fromBlockHTML` and `definition.toBlockHTML` ' +
      'must be given together';

    expect(register({ htmlSelector: undefined })).toThrow(togetherMessage);
    expect(register({ fromBlockHTML: undefined })).toThrow(togetherMessage);
    expect(register({ toBlockHTML: undefined })).toThrow(togetherMessage);
    expect(register({ htmlSelector: '' })).toThrow(
      'The `definition.htmlSelector` must be a valid CSS selector',
    );
    expect(register({ htmlSelector: 42 })).toThrow(
      'The `definition.htmlSelector` must be a valid CSS selector',
    );
    expect(register({ htmlSelector: 'aside:has(' })).toThrow(
      'The `definition.htmlSelector` must be a valid CSS selector',
    );
    expect(register({ htmlSelector: 'aside, .note' })).toThrow(
      'Each selector in the `definition.htmlSelector` must name the element type it matches',
    );
    expect(register({ fromBlockHTML: 'invalid' })).toThrow(
      'The `definition.fromBlockHTML` must be a function',
    );
    expect(register({ toBlockHTML: 'invalid' })).toThrow(
      'The `definition.toBlockHTML` must be a function',
    );
  });

  test('throws TypeError if fields is not an array', () => {
    const definition = { ...validDefinition, fields: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(TypeError);

    const definition2 = { ...validDefinition, fields: {} };

    // @ts-ignore
    expect(() => registerEditorComponent(definition2)).toThrow(TypeError);
  });

  test('throws with proper error message for invalid fields', () => {
    const definition = { ...validDefinition, fields: 'invalid' };

    // @ts-ignore
    expect(() => registerEditorComponent(definition)).toThrow(
      'The `definition.fields` must be an array',
    );
  });

  test('accepts optional icon and collapsed properties', () => {
    const definition = {
      ...validDefinition,
      icon: 'star',
      collapsed: true,
    };

    expect(() => registerEditorComponent(definition)).not.toThrow();
  });

  test('accepts empty fields array', () => {
    const definition = { ...validDefinition, fields: [] };

    expect(() => registerEditorComponent(definition)).not.toThrow();
  });

  test('accepts fields array with items', () => {
    const definition = {
      ...validDefinition,
      fields: [{ name: 'field1', widget: 'string' }],
    };

    expect(() => registerEditorComponent(definition)).not.toThrow();
  });

  test('accepts an `onInsert` function, and throws if it’s not a function', () => {
    expect(() =>
      registerEditorComponent({ ...validDefinition, onInsert: () => ({ title: 'A' }) }),
    ).not.toThrow();
    expect(() =>
      registerEditorComponent({ ...validDefinition, onInsert: /** @type {any} */ ('x') }),
    ).toThrow('The `definition.onInsert` must be a function');
  });

  test('accepts fromBlock method when present', () => {
    const definition = {
      ...validDefinition,
      fromBlock: () => ({}),
    };

    expect(() => registerEditorComponent(definition)).not.toThrow();
  });

  test('preloads Immutable.js only if `toPreview` takes the field list', () => {
    registerEditorComponent(validDefinition);
    registerEditorComponent({ ...validDefinition, toPreview: undefined });
    expect(preloadImmutable).not.toHaveBeenCalled();

    registerEditorComponent({
      ...validDefinition,
      toPreview: (
        /** @type {any} */ _props,
        /** @type {any} */ _getAsset,
        /** @type {any} */ _fields,
      ) => 'preview',
    });
    expect(preloadImmutable).toHaveBeenCalledOnce();
  });

  describe('components written as tags of a syntax', () => {
    const definition = {
      id: 'tag-component',
      fields: [{ name: 'title' }],
      tag: { syntax: 'hugo', name: 'note', variant: '%', positional: ['title'] },
    };

    test('takes the `tag` option in place of the pattern, for a syntax not registered yet', async () => {
      expect(() => registerEditorComponent(/** @type {any} */ (definition))).not.toThrow();
      expect(
        (await import('$lib/services/api/registries')).customComponentRegistry.get('tag-component'),
      ).toBe(definition);
    });

    test('rejects `tag` along with `jsx`, and an invalid positional field', () => {
      expect(() =>
        registerEditorComponent(/** @type {any} */ ({ ...definition, jsx: { name: 'Note' } })),
      ).toThrow('definition.jsx');
      expect(() =>
        registerEditorComponent(/** @type {any} */ ({ ...definition, fields: [{ name: 'a' }] })),
      ).toThrow('positional');
    });
  });

  describe('components written as JSX elements', () => {
    const definition = { id: 'jsx-component', fields: [], jsx: { name: 'Tabs.Item' } };

    /**
     * Register a component with the given options.
     * @param {any} jsx `jsx` option.
     * @param {any} [options] Other options.
     * @returns {() => void} Function.
     */
    const register = (jsx, options) => () => {
      registerEditorComponent({ ...definition, jsx, ...options });
    };

    test('takes the `jsx` option in place of the pattern', () => {
      expect(register({ name: 'Tabs.Item' })).not.toThrow();
      expect(register({ name: 'a-b', import: "import a from 'b';\n", inline: true })).not.toThrow();
    });

    test('limits the content of an inline component to a single line', () => {
      /**
       * Register a component, and get its content field.
       * @param {boolean} inline Whether the component is inline.
       * @param {string} widget Field type.
       * @returns {any} Field.
       */
      const getField = (inline, widget) => {
        const field = { name: 'children', widget };

        register({ name: 'Tabs', inline }, { fields: [field] })();

        return field;
      };

      expect(getField(true, 'richtext').multiline).toBe(false);
      expect(getField(true, 'markdown').multiline).toBe(false);
      expect(getField(true, 'text').multiline).toBeUndefined();
      expect(getField(false, 'richtext').multiline).toBeUndefined();
    });

    test('rejects invalid options', () => {
      expect(register('Tabs')).toThrow('jsx');
      expect(register({})).toThrow('jsx.name');
      expect(register({ name: '<Tabs>' })).toThrow('jsx.name');
      expect(register({ name: 'Tabs', import: 'Tabs' })).toThrow('jsx.import');
      expect(register({ name: 'Tabs', import: "import a from 'b'\na()" })).toThrow('jsx.import');
      expect(register({ name: 'Tabs', import: '' })).toThrow('jsx.import');
      expect(register({ name: 'Tabs', inline: 1 })).toThrow('jsx.inline');
      expect(register({ name: 'Tabs' }, { fields: undefined })).toThrow('fields');
      expect(
        register({ name: 'Tabs' }, { fields: [{ name: 'children', widget: 'list' }] }),
      ).toThrow('children');
      expect(
        register({ name: 'Tabs' }, { fields: [{ name: 'children', widget: 'text' }] }),
      ).not.toThrow();
      expect(register({ name: 'Tabs' }, { fields: [{ name: 'children' }] })).not.toThrow();
      expect(register({ name: 'Tabs' }, { fields: [{ name: 'alt text' }] })).toThrow('attribute');
      expect(register({ name: 'Tabs' }, { fields: [{ name: '1x' }] })).toThrow('attribute');
      expect(register({ name: 'Tabs' }, { fields: [{ name: 'a.b' }] })).toThrow('attribute');
      expect(
        register({ name: 'Tabs' }, { fields: [{ name: 'data-x' }, { name: 'xlink:href' }] }),
      ).not.toThrow();
      expect(register({ name: 'Tabs' }, { pattern: /a/ })).toThrow('can’t be used with');
      expect(register({ name: 'Tabs' }, { toBlock: () => '' })).toThrow('can’t be used with');
    });
  });

  describe('pattern-based inline components', () => {
    const inlineDefinition = {
      id: 'wikilink',
      label: 'Wikilink',
      type: /** @type {const} */ ('inline'),
      pattern: /\[\[(.+?)\]\]/,
      trigger: '[[',
      fromInline: (/** @type {RegExpMatchArray} */ match) => ({ page: match[1] }),
      toInline: ({ page = '' }) => `[[${page}]]`,
      toPreview: ({ page = '' }) => `<a>${page}</a>`,
      onInsert: async () => ({ page: 'A' }),
      onEdit: async () => null,
    };

    test('registers a valid definition without fields', async () => {
      const { customComponentRegistry } = await import('$lib/services/api/registries');

      expect(() => registerEditorComponent(inlineDefinition)).not.toThrow();
      expect(customComponentRegistry.get('wikilink')).toBe(inlineDefinition);
    });

    test('accepts `fromBlock` and `toBlock` in place of the inline functions', () => {
      expect(() =>
        registerEditorComponent(
          /** @type {any} */ ({
            id: 'legacy',
            type: 'inline',
            pattern: /@\w+/,
            fromBlock: () => ({}),
            toBlock: () => '',
          }),
        ),
      ).not.toThrow();
    });

    test('throws if `toInline` is missing', () => {
      expect(() =>
        registerEditorComponent({ ...inlineDefinition, toInline: /** @type {any} */ (undefined) }),
      ).toThrow('The `definition.toInline` must be a function');
    });

    test.each(['fromInline', 'toPreview', 'onInsert', 'onEdit'])(
      'throws if `%s` is not a function',
      (name) => {
        expect(() => registerEditorComponent({ ...inlineDefinition, [name]: 'x' })).toThrow(
          `The \`definition.${name}\` must be a function`,
        );
      },
    );

    test('throws if `trigger` is not a non-empty string', () => {
      expect(() =>
        registerEditorComponent({ ...inlineDefinition, trigger: /** @type {any} */ (1) }),
      ).toThrow('The `definition.trigger` must be a non-empty string');
      expect(() => registerEditorComponent({ ...inlineDefinition, trigger: '' })).toThrow(
        TypeError,
      );
    });

    test('throws if `pattern` is not a RegExp', () => {
      expect(() =>
        registerEditorComponent({ ...inlineDefinition, pattern: /** @type {any} */ ('x') }),
      ).toThrow('The `definition.pattern` must be a RegExp');
    });
  });

  describe('with `delimiters`', () => {
    const definition = {
      id: 'details',
      fields: [],
      pattern: /^<details>(.*?)<\/details>$/ms,
      delimiters: { open: '<details>', close: '</details>' },
      toBlock: () => '',
    };

    /**
     * Register the definition with the given properties.
     * @param {Record<string, any>} props Properties.
     * @returns {() => void} Function to register it.
     */
    const register = (props) => () =>
      registerEditorComponent(/** @type {any} */ ({ ...definition, ...props }));

    test('accepts strings and regular expressions', () => {
      expect(register({})).not.toThrow();
      expect(register({ delimiters: { open: /<a>/, close: /<\/a>/ } })).not.toThrow();
    });

    test('throws if it’s not an object', () => {
      expect(register({ delimiters: '<a>' })).toThrow(
        'The `definition.delimiters` must be an object',
      );
    });

    test.each(['open', 'close'])('throws if `%s` is invalid', (key) => {
      [undefined, '', 1].forEach((value) => {
        expect(register({ delimiters: { ...definition.delimiters, [key]: value } })).toThrow(
          `The \`definition.delimiters.${key}\` must be a non-empty string or a RegExp`,
        );
      });
    });

    test('throws if the two strings are the same', () => {
      expect(register({ delimiters: { open: '---', close: '---' } })).toThrow('must be different');
    });

    test.each([
      { type: 'inline', toInline: () => '' },
      { jsx: { name: 'A' } },
      { tag: { syntax: 'mdx', name: 'A' } },
    ])('throws if used with %o', (props) => {
      expect(register(props)).toThrow('The `definition.delimiters` can’t be used with');
    });
  });
});

describe('CMS.registerEditorComponent() with field groups', () => {
  const definition = { id: 'grouped', pattern: /x/, toBlock: () => '' };
  /**
   * Make a field group.
   * @param {string} name Name.
   * @param {any[]} fields Fields.
   * @param {Record<string, any>} [options] Other options.
   * @returns {any} Group.
   */
  const group = (name, fields, options = {}) => ({ name, fields, ...options });

  test('turns the groups into `fields`, at any depth, and can be registered again', () => {
    const def = /** @type {any} */ ({
      ...definition,
      field_groups: [
        group('main', [
          { name: 'o', widget: 'object', field_groups: [group('a', [{ name: 'x' }])] },
          {
            name: 'l',
            widget: 'list',
            field: { name: 'o', widget: 'object', field_groups: [group('b', [])] },
          },
          {
            name: 't',
            widget: 'list',
            types: [{ name: 'hero', field_groups: [group('c', [{ name: 'y' }])] }],
          },
          { name: 'seo', widget: 'seo' },
        ]),
        group('hidden', [{ name: 'z' }], { hidden: true, readonly: true }),
      ],
    });

    registerEditorComponent(def);
    registerEditorComponent(def);

    expect(def).not.toHaveProperty('field_groups');
    expect(def._fieldGroups.map((/** @type {any} */ { name }) => name)).toEqual(['main', 'hidden']);
    expect(def.fields.at(-1)).toEqual({
      name: 'z',
      readonly: true,
      _fieldGroup: 'hidden',
      _fieldGroupHidden: true,
    });
    expect(def.fields[0].fields).toEqual([{ name: 'x', _fieldGroup: 'a' }]);
    expect(def.fields[0]._fieldGroups).toHaveLength(1);
    expect(def.fields[1].field.fields).toEqual([]);
    expect(def.fields[2].types[0].fields).toEqual([{ name: 'y', _fieldGroup: 'c' }]);
    expect(def.fields[3]).toMatchObject({ widget: 'object', _fieldGroup: 'main' });
  });

  test('checks the default values of the fields in groups', () => {
    expect(() =>
      registerEditorComponent(
        /** @type {any} */ ({
          ...definition,
          field_groups: [group('a', [{ name: 'x', default: () => '' }])],
        }),
      ),
    ).toThrow('definition.fields.x.default');
  });

  test.each([
    ['not a list', { field_groups: {} }, 'definition.field_groups` must be an array'],
    ['not an object', { field_groups: [null] }, 'definition.field_groups.0` must be an object'],
    ['without a name', { field_groups: [{ fields: [] }] }, 'field_groups.0.name`'],
    ['with an invalid name', { field_groups: [group('a.b', [])] }, 'field_groups.0.name`'],
    ['with a duplicate name', { field_groups: [group('a', []), group('a', [])] }, 'unique'],
    ['without fields', { field_groups: [{ name: 'a' }] }, 'field_groups.0.fields` must be'],
    ['along with `fields`', { fields: [], field_groups: [] }, 'can’t be used together'],
    [
      'in a nested field',
      { fields: [{ name: 'o', widget: 'object', field_groups: 1 }] },
      'definition.fields.o.field_groups` must be an array',
    ],
  ])('rejects groups %s', (_label, options, message) => {
    expect(() =>
      registerEditorComponent(/** @type {any} */ ({ ...definition, ...options })),
    ).toThrow(message);
  });
});
