import { describe, expect, test } from 'vitest';

import {
  canShowFallbackPlaceholder,
  FALLBACK_PLACEHOLDER_FIELD_TYPES,
  getFallbackPlaceholder,
} from './fallback-placeholder';

/**
 * @import { Field } from '$lib/types/public';
 */

describe('Test canShowFallbackPlaceholder()', () => {
  /** @type {Field} */
  const fieldConfig = { name: 'title', widget: 'string', i18n: true, required: false };

  const args = {
    fieldConfig,
    keyPath: 'title',
    typedKeyPath: 'title',
    locale: 'de',
    defaultLocale: 'en',
    fallbackPlaceholders: true,
    valueMap: { title: '' },
  };

  test('lists the field types with a text input', () => {
    expect(FALLBACK_PLACEHOLDER_FIELD_TYPES).toEqual(['number', 'string', 'text']);
  });

  test('accepts an empty optional field in another locale', () => {
    expect(canShowFallbackPlaceholder(args)).toBe(true);
    expect(canShowFallbackPlaceholder({ ...args, valueMap: {} })).toBe(true);
    expect(canShowFallbackPlaceholder({ ...args, valueMap: { title: null } })).toBe(true);
  });

  test('accepts the `translate` alias, a field without a type and an Object subfield', () => {
    expect(
      canShowFallbackPlaceholder({
        ...args,
        fieldConfig: /** @type {Field} */ ({ name: 'title', i18n: 'translate', required: false }),
      }),
    ).toBe(true);
    expect(
      canShowFallbackPlaceholder({ ...args, keyPath: 'meta.title', typedKeyPath: 'meta.title' }),
    ).toBe(true);
  });

  test.each(['text', 'number'])('accepts a %s field', (widget) => {
    expect(
      canShowFallbackPlaceholder({
        ...args,
        fieldConfig: /** @type {Field} */ ({ name: 'title', widget, i18n: true, required: false }),
      }),
    ).toBe(true);
  });

  test('accepts a field required only in other locales', () => {
    expect(
      canShowFallbackPlaceholder({ ...args, fieldConfig: { ...fieldConfig, required: ['en'] } }),
    ).toBe(true);
  });

  test('rejects a field without the option, in the default locale or in an editor component', () => {
    expect(canShowFallbackPlaceholder({ ...args, fallbackPlaceholders: false })).toBe(false);
    expect(canShowFallbackPlaceholder({ ...args, locale: 'en' })).toBe(false);
    expect(canShowFallbackPlaceholder({ ...args, inEditorComponent: true })).toBe(false);
  });

  test('rejects a read-only field, where a placeholder would read like a saved value', () => {
    expect(canShowFallbackPlaceholder({ ...args, readonly: true })).toBe(false);
  });

  test.each([undefined, false, 'none', 'duplicate', 'sync', 'duplicate_if_empty'])(
    'rejects a field with the `%s` i18n option',
    (i18n) => {
      expect(
        canShowFallbackPlaceholder({
          ...args,
          fieldConfig: /** @type {Field} */ ({ ...fieldConfig, i18n }),
        }),
      ).toBe(false);
    },
  );

  test('rejects a field type without a text input', () => {
    expect(
      canShowFallbackPlaceholder({
        ...args,
        fieldConfig: { name: 'title', widget: 'markdown', i18n: true, required: false },
      }),
    ).toBe(false);
  });

  test('rejects a field required in the locale, which can’t be saved empty', () => {
    expect(
      canShowFallbackPlaceholder({ ...args, fieldConfig: { ...fieldConfig, required: true } }),
    ).toBe(false);
    expect(
      canShowFallbackPlaceholder({
        ...args,
        fieldConfig: { ...fieldConfig, required: ['en', 'de'] },
      }),
    ).toBe(false);
    // `required` defaults to `true`
    expect(
      canShowFallbackPlaceholder({
        ...args,
        fieldConfig: { name: 'title', widget: 'string', i18n: true },
      }),
    ).toBe(false);
  });

  test('accepts an Object subfield with a numeric name, which isn’t a List item', () => {
    expect(canShowFallbackPlaceholder({ ...args, keyPath: 'meta.0', typedKeyPath: 'meta.0' })).toBe(
      true,
    );
  });

  test('rejects a List item, whose position may differ between locales', () => {
    // A List field with a single subfield stores the value right at the item’s key path
    expect(
      canShowFallbackPlaceholder({ ...args, keyPath: 'tags.0', typedKeyPath: 'tags.*.tag' }),
    ).toBe(false);
    expect(
      canShowFallbackPlaceholder({
        ...args,
        keyPath: 'items.0.title',
        typedKeyPath: 'items.*.title',
      }),
    ).toBe(false);
  });

  test('rejects a variable-type Object subfield, whose type may differ between locales', () => {
    expect(
      canShowFallbackPlaceholder({
        ...args,
        keyPath: 'block.text',
        typedKeyPath: 'block<quote>.text',
      }),
    ).toBe(false);
  });

  test('rejects a field with a value of its own', () => {
    expect(canShowFallbackPlaceholder({ ...args, valueMap: { title: 'Hallo' } })).toBe(false);
  });
});

describe('Test getFallbackPlaceholder()', () => {
  /** @type {Field} */
  const fieldConfig = { name: 'title', widget: 'string', i18n: true, required: false };

  test('returns a String or Text field’s value as is', () => {
    expect(getFallbackPlaceholder({ fieldConfig, value: 'Hello' })).toBe('Hello');
    expect(
      getFallbackPlaceholder({
        fieldConfig: /** @type {Field} */ ({ name: 'title' }),
        value: 'Hello',
      }),
    ).toBe('Hello');
    expect(
      getFallbackPlaceholder({
        fieldConfig: { name: 'body', widget: 'text' },
        value: 'Line 1\nLine 2',
      }),
    ).toBe('Line 1\nLine 2');
  });

  test('returns a Number field’s value as a string', () => {
    expect(getFallbackPlaceholder({ fieldConfig: { name: 'n', widget: 'number' }, value: 0 })).toBe(
      '0',
    );
  });

  test('removes a String field’s prefix and suffix, which are shown around the input', () => {
    expect(
      getFallbackPlaceholder({
        fieldConfig: { ...fieldConfig, prefix: '$', suffix: ' USD' },
        value: '$10 USD',
      }),
    ).toBe('10');
    // Nothing is left to show
    expect(
      getFallbackPlaceholder({ fieldConfig: { ...fieldConfig, prefix: '$' }, value: '$' }),
    ).toBeUndefined();
  });

  test('returns nothing when the default locale has no value', () => {
    expect(getFallbackPlaceholder({ fieldConfig, value: '' })).toBeUndefined();
    expect(getFallbackPlaceholder({ fieldConfig, value: undefined })).toBeUndefined();
  });
});
