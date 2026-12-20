import { afterEach, describe, expect, test } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import {
  getDefaultEditorComponentNames,
  getToolbarMenuItemKey,
} from '$lib/services/contents/fields/rich-text/component-names';

afterEach(() => {
  customComponentRegistry.clear();
});

describe('getDefaultEditorComponentNames()', () => {
  test('includes the built-in and custom components', () => {
    customComponentRegistry.set('note', /** @type {any} */ ({}));

    expect(getDefaultEditorComponentNames(undefined)).toEqual(['code-block', 'image', 'note']);
  });

  test('uses the field defaults', () => {
    expect(getDefaultEditorComponentNames({ editor_components: ['table'] })).toEqual(['table']);
  });
});

describe('getToolbarMenuItemKey()', () => {
  test('gives a custom component one key, apart from a button of the same name', () => {
    customComponentRegistry.set('link', /** @type {any} */ ({}));

    expect(getToolbarMenuItemKey('link')).toBe('link');
    expect(getToolbarMenuItemKey('x-link')).toBe('x-link');
  });

  test('accepts the More Tag, unless a custom component has its name', () => {
    expect(getToolbarMenuItemKey('more')).toBe('more');
    customComponentRegistry.set('more', /** @type {any} */ ({}));
    expect(getToolbarMenuItemKey('more')).toBe('x-more');
  });

  test('accepts a custom component with or without its prefix', () => {
    customComponentRegistry.set('note', /** @type {any} */ ({}));

    expect(getToolbarMenuItemKey('note')).toBe('x-note');
    expect(getToolbarMenuItemKey('x-note')).toBe('x-note');
  });

  test('gives a custom component precedence over the Insert Equation button', () => {
    expect(getToolbarMenuItemKey('math')).toBe('math');

    customComponentRegistry.set('math', /** @type {any} */ ({}));

    expect(getToolbarMenuItemKey('math')).toBe('x-math');
  });

  test('rejects an item that can’t be placed in a menu', () => {
    expect(getToolbarMenuItemKey('code-block')).toBeUndefined();
    expect(getToolbarMenuItemKey('horizontal-rule')).toBeUndefined();
    expect(getToolbarMenuItemKey(/** @type {any} */ (1))).toBeUndefined();
  });
});
