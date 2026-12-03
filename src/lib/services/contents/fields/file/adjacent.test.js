import { describe, expect, test, vi } from 'vitest';

import { updateFieldValue } from '$lib/services/contents/draft/update';
import { isPlainTextField, setTextFieldValue } from '$lib/services/contents/fields/file/adjacent';

vi.mock('$lib/services/contents/draft/update', () => ({ updateFieldValue: vi.fn() }));

describe('isPlainTextField()', () => {
  test('accepts an editable String or Text field taking plain text', () => {
    expect(isPlainTextField({ name: 'alt' })).toBe(true);
    expect(isPlainTextField({ name: 'alt', widget: 'string', type: 'text' })).toBe(true);
    expect(isPlainTextField({ name: 'alt', widget: 'text' })).toBe(true);
    expect(
      isPlainTextField(/** @type {any} */ ({ name: 'alt', widget: 'string', type: 'url' })),
    ).toBe(false);
    expect(isPlainTextField({ name: 'alt', widget: 'text', readonly: true })).toBe(false);
    expect(isPlainTextField({ name: 'alt', widget: 'markdown' })).toBe(false);
  });
});

describe('setTextFieldValue()', () => {
  test('updates a field with a configuration, or stores the value of a component field', () => {
    const draft = /** @type {any} */ ({ currentValues: {}, extraValues: {} });
    const fieldConfig = /** @type {any} */ ({ name: 'alt', i18n: true });

    setTextFieldValue({
      draft,
      locale: 'en',
      valueStoreKey: 'currentValues',
      keyPath: 'images.0.alt',
      fieldConfig,
      value: 'A cow',
    });

    expect(updateFieldValue).toHaveBeenCalledExactlyOnceWith({
      draft,
      valueStoreKey: 'currentValues',
      locale: 'en',
      keyPath: 'images.0.alt',
      i18n: true,
      value: 'A cow',
    });

    setTextFieldValue({
      draft,
      locale: 'en',
      valueStoreKey: 'extraValues',
      keyPath: 'body:c1:alt',
      value: 'A barn',
    });

    expect(draft.extraValues).toEqual({ en: { 'body:c1:alt': 'A barn' } });
  });
});
