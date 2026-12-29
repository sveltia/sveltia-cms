import { afterEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { parseRichTextFieldConfig } from '$lib/services/config/parser/fields/rich-text';
import { addMessage, checkUnsupportedOptions } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');

/** @type {any} */
const context = { collection: { name: 'posts' }, typedKeyPath: 'body' };
/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set(), richTextFields: new Set() };

describe('parseRichTextFieldConfig', () => {
  test('checks for the deprecated camelCase `editorComponents` option', () => {
    /** @type {any} */
    const config = { name: 'body', widget: 'richtext', editorComponents: [] };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(checkUnsupportedOptions).toHaveBeenCalledExactlyOnceWith({
      config,
      context,
      collectors,
      UNSUPPORTED_OPTIONS: [{ prop: 'editorComponents', newProp: 'editor_components' }],
    });
  });

  test('collects the field, to look up the references its editor components make', () => {
    /** @type {any} */
    const config = { name: 'body', widget: 'richtext' };

    collectors.richTextFields.clear();
    parseRichTextFieldConfig({ config, context, collectors });

    expect([...collectors.richTextFields]).toEqual([{ fieldConfig: config, context }]);
  });
});

describe('parseRichTextFieldConfig with `multiline: false`', () => {
  /**
   * Get the items reported as ignored, as `option:name`.
   * @returns {string[]} Items.
   */
  const getReported = () =>
    vi.mocked(addMessage).mock.calls.map(([{ values }]) => `${values?.option}:${values?.name}`);

  test('warns about the block-level buttons and built-in components', () => {
    /** @type {any} */
    const config = {
      name: 'title',
      widget: 'markdown',
      multiline: false,
      buttons: [
        'bold',
        'underline',
        'heading-one',
        'quote',
        'task-list',
        'link',
        'align',
        'unknown',
      ],
      editor_components: ['image', 'code-block', 'table', 'hr', 'unknown'],
    };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(getReported()).toEqual([
      'buttons:heading-one',
      'buttons:quote',
      'buttons:task-list',
      'buttons:align',
      'editor_components:code-block',
      'editor_components:table',
      'editor_components:hr',
    ]);
    expect(addMessage).toHaveBeenCalledWith({
      type: 'warning',
      strKey: 'single_line_block_item',
      values: { option: 'buttons', name: 'heading-one' },
      context,
      collectors,
    });
  });

  test('warns about a custom block component, not an inline one', () => {
    customComponentRegistry.set('aside', /** @type {any} */ ({ pattern: /^<aside>.*<\/aside>$/s }));
    customComponentRegistry.set('badge', /** @type {any} */ ({ pattern: /\[badge\]/ }));
    customComponentRegistry.set(
      'mention',
      /** @type {any} */ ({ type: 'inline', pattern: /@\w+/ }),
    );

    try {
      /** @type {any} */
      const config = {
        name: 'title',
        widget: 'richtext',
        multiline: false,
        editor_components: ['aside', 'badge', 'mention'],
      };

      parseRichTextFieldConfig({ config, context, collectors });
      expect(getReported()).toEqual(['editor_components:aside']);
    } finally {
      ['aside', 'badge', 'mention'].forEach((name) => customComponentRegistry.delete(name));
    }
  });

  test('takes the option from the field defaults', () => {
    /** @type {any} */
    const config = { name: 'title', widget: 'richtext', buttons: ['heading-two'] };
    /** @type {any} */
    const cmsConfig = { field_defaults: { richtext: { multiline: false } } };

    parseRichTextFieldConfig({ config, context: { ...context, cmsConfig }, collectors });
    expect(getReported()).toEqual(['buttons:heading-two']);
  });

  test('doesn’t warn about a multiline field or the default buttons', () => {
    /** @type {any} */
    const multiline = { name: 'body', widget: 'richtext', buttons: ['heading-one'] };
    /** @type {any} */
    const defaults = { name: 'title', widget: 'richtext', multiline: false, buttons: 'bold' };
    /** @type {any} */
    const fieldOverride = { name: 'body', widget: 'richtext', multiline: true, buttons: ['quote'] };
    /** @type {any} */
    const cmsConfig = { field_defaults: { richtext: { multiline: false } } };

    parseRichTextFieldConfig({ config: multiline, context, collectors });
    parseRichTextFieldConfig({ config: defaults, context, collectors });
    parseRichTextFieldConfig({
      config: fieldOverride,
      context: { ...context, cmsConfig },
      collectors,
    });
    expect(addMessage).not.toHaveBeenCalled();
  });
});

describe('parseRichTextFieldConfig with `image_fields`', () => {
  /**
   * Get the messages reported for the given options.
   * @param {Record<string, any>} options Field options.
   * @returns {any[]} Message keys and values.
   */
  const getMessages = (options) => {
    parseRichTextFieldConfig({
      config: /** @type {any} */ ({ name: 'body', widget: 'richtext', ...options }),
      context,
      collectors,
    });

    return vi
      .mocked(addMessage)
      .mock.calls.map(([{ type = 'error', strKey, values }]) =>
        [type, strKey, values?.name].filter(Boolean).join(':'),
      );
  };

  test('accepts the properties of an image', () => {
    expect(
      getMessages({ image_fields: ['src', 'link', { name: 'align', property: 'class' }] }),
    ).toEqual([]);
  });

  test('reports an unknown, repeated or missing property', () => {
    // The others are reported against the JSON schema
    expect(
      getMessages({
        image_fields: ['alt', 'alt', 'nope', 1, { name: 'size' }, { name: 'a', property: 'b' }],
      }),
    ).toEqual([
      'error:image_duplicate_property:alt',
      'error:image_unknown_property:size',
      'error:image_missing_src',
    ]);
  });

  test('checks the option given for all the fields', () => {
    /** @type {any} */
    const cmsConfig = { field_defaults: { richtext: { image_fields: ['alt'] } } };

    parseRichTextFieldConfig({
      config: /** @type {any} */ ({ name: 'body', widget: 'richtext', captioned_images: false }),
      context: { ...context, cmsConfig },
      collectors,
    });
    expect(vi.mocked(addMessage).mock.calls.map(([{ strKey }]) => strKey)).toEqual([
      'image_missing_src',
      'image_fields_precedence',
    ]);
  });

  test('warns about the options it replaces', () => {
    expect(getMessages({ image_fields: ['src'], linked_images: false })).toEqual([
      'warning:image_fields_precedence',
    ]);
    expect(getMessages({ image_fields: 'src' })).toHaveLength(1);
  });
});

describe('parseRichTextFieldConfig with `toolbar_menus`', () => {
  /**
   * Get the reported items, as `key:name`.
   * @returns {string[]} Items.
   */
  const getReported = () =>
    vi.mocked(addMessage).mock.calls.map(([{ strKey, values }]) => `${strKey}:${values?.name}`);

  afterEach(() => {
    customComponentRegistry.clear();
  });

  test('warns about unsupported, duplicate and disabled items', () => {
    customComponentRegistry.set('note', /** @type {any} */ ({}));

    /** @type {any} */
    const config = {
      name: 'body',
      widget: 'richtext',
      buttons: ['bold'],
      editor_components: ['note'],
      toolbar_menus: [
        { label: 'A', items: ['bold', 'italic', 'table', 'note'] },
        { label: 'B', items: ['bold', 'x-note', 'heading-one', 'code-block', 'unknown'] },
      ],
    };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(getReported()).toEqual([
      'toolbar_menu_item_disabled:italic',
      'toolbar_menu_item_disabled:table',
      'toolbar_menu_item_duplicate:bold',
      'toolbar_menu_item_duplicate:x-note',
      'toolbar_menu_item_unsupported:heading-one',
      'toolbar_menu_item_unsupported:code-block',
      'toolbar_menu_item_unsupported:unknown',
    ]);
  });

  test('accepts the items enabled by default', () => {
    customComponentRegistry.set('note', /** @type {any} */ ({}));

    /** @type {any} */
    const config = {
      name: 'body',
      widget: 'richtext',
      toolbar_menus: [{ label: 'A', items: ['link', 'image', 'note'] }, { label: 'B' }],
    };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(addMessage).not.toHaveBeenCalled();
  });

  test('warns about the `math` item of a field without the `math` option', () => {
    const toolbarMenus = [{ label: 'A', items: ['math'] }];

    parseRichTextFieldConfig({
      config: /** @type {any} */ ({
        name: 'body',
        widget: 'richtext',
        toolbar_menus: toolbarMenus,
      }),
      context,
      collectors,
    });

    expect(getReported()).toEqual(['toolbar_menu_math_disabled:math']);
  });

  test('accepts the `math` item with the `math` option', () => {
    parseRichTextFieldConfig({
      config: /** @type {any} */ ({
        name: 'body',
        widget: 'richtext',
        math: true,
        toolbar_menus: [{ label: 'A', items: ['math'] }],
      }),
      context,
      collectors,
    });

    expect(addMessage).not.toHaveBeenCalled();
  });

  test('reports the items as disabled when their option is left empty', () => {
    /** @type {any} */
    const config = {
      name: 'body',
      widget: 'richtext',
      buttons: null,
      editor_components: null,
      toolbar_menus: [null, { label: 'A', items: ['bold', 'table', 1] }],
    };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(getReported()).toEqual([
      'toolbar_menu_item_disabled:bold',
      'toolbar_menu_item_disabled:table',
      'toolbar_menu_item_unsupported:1',
    ]);
  });

  test('tells a custom component apart from a button of the same name', () => {
    customComponentRegistry.set('link', /** @type {any} */ ({}));

    /** @type {any} */
    const config = {
      name: 'body',
      widget: 'richtext',
      toolbar_menus: [{ label: 'A', items: ['link', 'x-link'] }],
    };

    parseRichTextFieldConfig({ config, context, collectors });

    expect(addMessage).not.toHaveBeenCalled();
  });

  test('takes the enabled items from the field defaults', () => {
    parseRichTextFieldConfig({
      config: /** @type {any} */ ({
        name: 'body',
        widget: 'richtext',
        toolbar_menus: [{ label: 'A', items: ['bold', 'italic', 'table', 'image'] }],
      }),
      context: {
        ...context,
        cmsConfig: {
          field_defaults: { richtext: { buttons: ['bold'], editor_components: ['table'] } },
        },
      },
      collectors,
    });

    expect(getReported()).toEqual([
      'toolbar_menu_item_disabled:italic',
      'toolbar_menu_item_disabled:image',
    ]);
  });

  test('doesn’t report disabled items for menus from the field defaults', () => {
    parseRichTextFieldConfig({
      config: /** @type {any} */ ({ name: 'body', widget: 'richtext', buttons: ['bold'] }),
      context: {
        ...context,
        cmsConfig: {
          field_defaults: {
            richtext: { toolbar_menus: [{ label: 'A', items: ['italic', 'quote'] }] },
          },
        },
      },
      collectors,
    });

    expect(getReported()).toEqual(['toolbar_menu_item_unsupported:quote']);
  });
});
