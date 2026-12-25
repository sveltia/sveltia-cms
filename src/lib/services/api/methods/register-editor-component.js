import { isObject } from '@sveltia/utils/object';

import { preloadImmutable } from '$lib/services/api/immutable';
import { customComponentRegistry } from '$lib/services/api/registries';
import { assertDefinition, assertOption, assertValid } from '$lib/services/api/validate';
import { expandEditorComponentDateTimeFields } from '$lib/services/config/date-time-fields';
import { mergeFieldGroup } from '$lib/services/config/field-groups';
import { expandEditorComponentImageFields } from '$lib/services/config/image-fields';
import { isValidName } from '$lib/services/config/parser/utils/validator';
import { expandSeoFieldList } from '$lib/services/config/seo-fields';
import { normalizeEditorComponentTemplates } from '$lib/services/config/templates';
import { PARENT_FIELD_TYPES } from '$lib/services/contents/fields';
import { isInlinePatternComponent } from '$lib/services/contents/fields/rich-text/components/inline-pattern';
import { isTagComponent } from '$lib/services/contents/fields/rich-text/components/tag-components';
import {
  limitInlineContent,
  validateTagDefinition,
} from '$lib/services/contents/fields/rich-text/components/tag-definition';
import {
  getSelectorTagNames,
  isValidSelector,
} from '$lib/services/contents/fields/rich-text/components/utils';
import { isNonEmptyString } from '$lib/services/utils/string';

/**
 * @import {
 * CustomEditorComponentDefinition,
 * EditorComponentDefinition,
 * InlineEditorComponentDefinition,
 * JsxEditorComponentDefinition,
 * TagEditorComponentDefinition,
 * } from '../../../types/public';
 */
// Don’t use `$lib` in `from` above, or type declarations will not be exported

/**
 * Assert that the given option of a definition is a function, if given.
 * @param {any} value Option value.
 * @param {string} name Option name.
 */
const assertOptionalFunction = (value, name) => {
  assertDefinition(value === undefined || typeof value === 'function', name, 'a function');
};

/**
 * Validate the options of a pattern-based inline component, which has the `type` option set to
 * `inline`. Like Decap CMS, `fromBlock` and `toBlock` are accepted in place of `fromInline` and
 * `toInline`.
 * @param {InlineEditorComponentDefinition} definition Component definition.
 */
const validateInlineDefinition = (definition) => {
  const { fromInline, toInline, trigger, toPreview, onInsert, onEdit } = definition;
  const { fromBlock, toBlock } = /** @type {Record<string, any>} */ (definition);

  assertDefinition(typeof (toInline ?? toBlock) === 'function', 'toInline', 'a function');
  assertOptionalFunction(fromInline ?? fromBlock, 'fromInline');
  assertOptionalFunction(toPreview, 'toPreview');
  assertOptionalFunction(onInsert, 'onInsert');
  assertOptionalFunction(onEdit, 'onEdit');

  assertDefinition(
    trigger === undefined || isNonEmptyString(trigger),
    'trigger',
    'a non-empty string',
  );
};

/**
 * Validate the `delimiters` option of a pattern-based component.
 * @param {CustomEditorComponentDefinition} definition Component definition.
 */
const validateDelimiters = (definition) => {
  const { delimiters } = /** @type {Record<string, any>} */ (definition);

  if (delimiters === undefined) {
    return;
  }

  assertValid(
    !isTagComponent(definition) && !isInlinePatternComponent(definition),
    'The `definition.delimiters` can’t be used with `definition.jsx`, `definition.tag` or an ' +
      'inline `definition.type`',
  );

  assertDefinition(isObject(delimiters), 'delimiters', 'an object');

  ['open', 'close'].forEach((key) => {
    const delimiter = delimiters[key];

    assertDefinition(
      delimiter instanceof RegExp || (typeof delimiter === 'string' && !!delimiter),
      `delimiters.${key}`,
      'a non-empty string or a RegExp',
    );
  });

  assertValid(
    delimiters.open !== delimiters.close,
    'The `definition.delimiters.open` and `definition.delimiters.close` must be different',
  );
};

/**
 * Call a function for each field and variable type in a list of fields, at any depth. The function
 * is called before the lists of the item are looked into, so it can change them.
 * @param {any[]} fields Fields. Anything that isn’t an object is skipped.
 * @param {string} path Path of the fields in the definition.
 * @param {(item: any, path: string, isType: boolean) => void} callback Function called with each
 * field or variable type, its path, and whether it’s a variable type.
 */
const forEachNestedField = (fields, path, callback) => {
  /**
   * Call the function for an item, then go through its lists.
   * @param {any} item Field or variable type.
   * @param {string} itemPath Path of the item.
   * @param {boolean} isType Whether it’s a variable type.
   */
  const visit = (item, itemPath, isType) => {
    callback(item, itemPath, isType);

    if (Array.isArray(item.fields)) {
      forEachNestedField(item.fields, `${itemPath}.fields`, callback);
    }

    if (item.field) {
      forEachNestedField([item.field], `${itemPath}.field`, callback);
    }

    if (Array.isArray(item.types)) {
      item.types.filter(isObject).forEach((/** @type {any} */ type) => {
        visit(type, `${itemPath}.types.${type.name}`, true);
      });
    }
  };

  fields.filter(isObject).forEach((/** @type {any} */ field) => {
    visit(field, `${path}.${field.name}`, false);
  });
};

/**
 * Move the fields of the field groups of a definition, or of one of its fields or variable types,
 * to the `fields` option, in place. The configuration has `flattenFieldGroups()` for the same.
 * @param {any} holder Definition, field or variable type.
 * @param {string} path Path of the holder in the definition, or an empty string for the definition
 * itself.
 * @throws {TypeError} If the groups are invalid, or the holder has both options.
 */
const flattenDefinitionFieldGroups = (holder, path) => {
  if (!('field_groups' in holder)) {
    return;
  }

  const { field_groups: groups } = holder;
  const prefix = path ? `${path}.` : '';

  assertDefinition(Array.isArray(groups), `${prefix}field_groups`, 'an array');

  assertValid(
    !('fields' in holder),
    `The \`definition.${prefix}fields\` and \`definition.${prefix}field_groups\` options ` +
      'can’t be used together',
  );

  /** @type {Set<string>} */
  const names = new Set();
  /** @type {any[]} */
  const fields = [];
  /** @type {any[]} */
  const fieldGroups = [];

  groups.forEach((/** @type {any} */ group, /** @type {number} */ index) => {
    const groupPath = `${prefix}field_groups.${index}`;

    assertDefinition(isObject(group), groupPath, 'an object');

    const { name } = group;

    assertDefinition(
      typeof name === 'string' && !!name && isValidName(name),
      `${groupPath}.name`,
      'a non-empty string without special characters',
    );
    assertDefinition(!names.has(name), `${groupPath}.name`, 'unique among the groups');
    assertDefinition(Array.isArray(group.fields), `${groupPath}.fields`, 'an array');

    names.add(name);
    mergeFieldGroup(group, { fields, fieldGroups });
  });

  delete holder.field_groups;
  holder.fields = fields;
  holder._fieldGroups = fieldGroups;
};

/**
 * Move the fields of the field groups of a definition and its fields, at any depth, to the
 * `fields` options. Registering the same definition again changes nothing.
 * @param {any} definition Component definition.
 * @throws {TypeError} If the groups are invalid.
 */
const flattenAllFieldGroups = (definition) => {
  flattenDefinitionFieldGroups(definition, '');

  if (Array.isArray(definition.fields)) {
    forEachNestedField(definition.fields, 'fields', (item, path, isType) => {
      // Not an SEO or Image field, whose `fields` option is a list of properties
      if (isType || PARENT_FIELD_TYPES.includes(item.widget)) {
        flattenDefinitionFieldGroups(item, path);
      }
    });
  }
};

/**
 * Assert that no field of a component has a function as its `default`, which would be stored as the
 * value of the field. Nested fields are checked as well.
 * @param {any[]} fields Fields.
 */
const assertNoFunctionDefaults = (fields) => {
  forEachNestedField(fields, 'fields', (item, path, isType) => {
    if (!isType) {
      assertDefinition(
        typeof item.default !== 'function',
        `${path}.default`,
        'a value, not a function',
      );
    }
  });
};

/**
 * Validate the options of a field-based component.
 * @param {EditorComponentDefinition | JsxEditorComponentDefinition |
 * TagEditorComponentDefinition} definition Component definition.
 */
const validateBlockDefinition = (definition) => {
  assertOptionalFunction(definition.toPreview, 'toPreview');
  assertOptionalFunction(definition.onInsert, 'onInsert');
  // The groups are turned into fields first, so their fields are checked below like any others
  flattenAllFieldGroups(definition);
  assertDefinition(Array.isArray(definition.fields), 'fields', 'an array');
  assertNoFunctionDefaults(definition.fields);

  if (isTagComponent(definition)) {
    validateTagDefinition(definition);
  } else {
    assertDefinition(typeof definition.toBlock === 'function', 'toBlock', 'a function');
  }

  const { htmlSelector, fromBlockHTML, toBlockHTML } = definition;
  const htmlOptions = [htmlSelector, fromBlockHTML, toBlockHTML];

  if (htmlOptions.some((option) => option !== undefined)) {
    assertValid(
      !htmlOptions.includes(undefined),
      'The `definition.htmlSelector`, `definition.fromBlockHTML` and `definition.toBlockHTML` ' +
        'must be given together',
    );

    assertDefinition(
      isNonEmptyString(htmlSelector) && isValidSelector(htmlSelector),
      'htmlSelector',
      'a valid CSS selector',
    );

    assertValid(
      !!getSelectorTagNames(/** @type {string} */ (htmlSelector)),
      'Each selector in the `definition.htmlSelector` must name the element type it matches',
    );

    assertDefinition(typeof fromBlockHTML === 'function', 'fromBlockHTML', 'a function');
    assertDefinition(typeof toBlockHTML === 'function', 'toBlockHTML', 'a function');
  }
};

/**
 * Register a custom rich text editor component, which can be used in RichText and Markdown fields.
 * Registering a component with the same `id` again replaces the previous one. A component with the
 * `type` option set to `inline` is a pattern-based inline component, compatible with Decap CMS,
 * which has no fields.
 * @param {CustomEditorComponentDefinition} definition Component definition.
 * @throws {TypeError} If `definition` is not an object, `id` is not a non-empty string, `label` is
 * given but not a non-empty string, `pattern` is not a regular expression without the `jsx` or
 * `tag` option, `toPreview` is given but not a function, or the other options are invalid. A
 * field-based component must have `toBlock` as a function or a valid `jsx` or `tag` option,
 * `fields` as an array and `onInsert` as a function if given, and the HTML options must be valid:
 * `htmlSelector`, `fromBlockHTML` and `toBlockHTML` must be given together, and `htmlSelector` must
 * be a valid CSS selector naming the element types it matches. An inline component must have
 * `toInline` as a function, `fromInline`, `onInsert` and `onEdit` must be functions if given, and
 * `trigger` must be a non-empty string if given. `field_groups`, on the definition or a List or
 * Object field or variable type in it, can be given in place of `fields` with a list of groups,
 * each with a unique `name` and a list of `fields`. `delimiters`, if given, must be an object whose
 * `open` and `close` are each a non-empty string or a RegExp, not the same string, and can’t be
 * used with `jsx`, `tag` or an inline `type`.
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 */
const registerEditorComponent = (definition) => {
  assertOption(isObject(definition), 'registerEditorComponent', 'definition', 'an object');
  assertDefinition(isNonEmptyString(definition.id), 'id', 'a non-empty string');

  assertDefinition(
    definition.label === undefined || isNonEmptyString(definition.label),
    'label',
    'a non-empty string',
  );

  if (!isTagComponent(definition)) {
    assertDefinition(definition.pattern instanceof RegExp, 'pattern', 'a RegExp');
  }

  validateDelimiters(definition);

  if (isInlinePatternComponent(definition)) {
    validateInlineDefinition(definition);
  } else {
    validateBlockDefinition(definition);
    limitInlineContent(definition);
    // Expanded first, as an ordinary field along with the properties can have a template
    expandSeoFieldList(definition.fields);
    // Like the configuration, the templates are written in their canonical form, e.g. `{{ slug }}`
    // as `{{slug}}`
    normalizeEditorComponentTemplates(/** @type {EditorComponentDefinition} */ (definition));
    expandEditorComponentImageFields(/** @type {EditorComponentDefinition} */ (definition));
    expandEditorComponentDateTimeFields(/** @type {EditorComponentDefinition} */ (definition));
  }

  customComponentRegistry.set(definition.id, definition);

  // `toPreview()` receives the component’s fields as an Immutable List, like Netlify/Decap CMS, so
  // start loading the library now if the function takes them, rather than for every component
  if ((definition.toPreview?.length ?? 0) >= 3) {
    preloadImmutable();
  }
};

// Export the function this way instead of `export const` to prevent the annotations from being
// stripped in the generated `register-editor-component.d.ts` file
export { registerEditorComponent };
