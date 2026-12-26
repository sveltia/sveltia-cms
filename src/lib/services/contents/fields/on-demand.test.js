// @ts-nocheck
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { cmsConfig } from '$lib/services/config';

import { isFieldCollapsed, isOnDemandField } from './on-demand';

const field = { name: 'alt', widget: 'string', required: false, on_demand: true };

/**
 * Check whether a field is collapsed.
 * @param {object} [overrides] Arguments to override.
 * @returns {boolean} Result.
 */
const collapsed = (overrides = {}) =>
  isFieldCollapsed({
    draft: { validities: { en: {} } },
    fieldConfig: field,
    keyPath: 'alt',
    locale: 'en',
    valueMap: {},
    ...overrides,
  });

describe('on-demand fields', () => {
  beforeEach(() => {
    cmsConfig.current = { output: { unset_optional_fields: true } };
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('tells whether a field has the option', () => {
    expect(isOnDemandField(field)).toBe(true);
    expect(isOnDemandField({ name: 'alt' })).toBe(false);
    expect(isOnDemandField({ name: 'alt', on_demand: false })).toBe(false);
  });

  test('collapses an unset field with the option', () => {
    expect(collapsed()).toBe(true);
    // Without a draft, or a validity state for the locale
    expect(collapsed({ draft: undefined })).toBe(true);
    expect(collapsed({ draft: {} })).toBe(true);
    expect(collapsed({ draft: { validities: {} } })).toBe(true);
    expect(collapsed({ draft: { validities: { en: { alt: { valid: true } } } } })).toBe(true);
  });

  test('shows a field with a value', () => {
    expect(collapsed({ valueMap: { alt: '' } })).toBe(false);
  });

  test('shows a field with a validation error', () => {
    expect(collapsed({ draft: { validities: { en: { alt: { valid: false } } } } })).toBe(false);
  });

  test('shows a field without the option, or one that can’t be left unset', () => {
    expect(collapsed({ fieldConfig: { ...field, on_demand: false } })).toBe(false);
    expect(collapsed({ fieldConfig: { ...field, required: true } })).toBe(false);
    cmsConfig.current = {};
    expect(collapsed()).toBe(false);
  });
});
