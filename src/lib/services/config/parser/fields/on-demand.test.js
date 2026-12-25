import { beforeEach, describe, expect, test, vi } from 'vitest';

import { checkOnDemandOption } from '$lib/services/config/parser/fields/on-demand';
import { addMessage } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };
/** @type {any} */
const context = { cmsConfig: { output: { unset_optional_fields: true } } };

/**
 * Check a field configuration and get the keys of the messages reported.
 * @param {Record<string, any>} config Field configuration.
 * @param {Record<string, any>} [args] Other arguments.
 * @returns {string[]} Message keys.
 */
const check = (config, args = {}) => {
  vi.mocked(addMessage).mockClear();
  checkOnDemandOption(/** @type {any} */ ({ config, context, collectors, ...args }));

  return vi.mocked(addMessage).mock.calls.map(([{ strKey }]) => strKey);
};

const field = { name: 'a', required: false, on_demand: true };

describe('checkOnDemandOption', () => {
  beforeEach(() => {
    vi.mocked(addMessage).mockClear();
  });

  test('skips a field without the option', () => {
    expect(check({ name: 'a' })).toEqual([]);
    expect(check({ name: 'a', on_demand: false })).toEqual([]);
    expect(check({ name: 'a', on_demand: 'yes' })).toEqual([]);
  });

  test('accepts an optional field', () => {
    expect(check(field)).toEqual([]);
    expect(check({ ...field, required: ['fr'] })).toEqual([]);
    expect(check({ ...field, widget: 'datetime' })).toEqual([]);
    expect(check({ ...field, widget: 'datetime', auto_now: false })).toEqual([]);
    expect(check({ ...field, widget: 'number', auto_increment: false })).toEqual([]);
  });

  test('accepts an Image field or SEO field as a whole', () => {
    expect(check({ ...field, widget: 'object', _imageFields: ['alt'] })).toEqual([]);
    expect(check({ ...field, widget: 'object', _seoFields: ['title'], _omitEmpty: true })).toEqual(
      [],
    );
    expect(check({ ...field, widget: 'boolean', _omitEmpty: true })).toEqual([]);
  });

  test.each([
    ['Compute field', { widget: 'compute' }],
    ['Hidden field', { widget: 'hidden' }],
    ['UUID field', { widget: 'uuid' }],
    ['DateTime field with auto_now', { widget: 'datetime', auto_now: true }],
    ['Number field with auto_increment', { widget: 'number', auto_increment: true }],
    ['image property', { widget: 'string', _imageProperty: 'alt' }],
    ['DateTime property', { widget: 'string', _dateTimeProperty: 'timezone' }],
    ['SEO property', { widget: 'boolean', _seoProperty: 'noindex', _omitEmpty: true }],
    ['ordinary field in an SEO field', { widget: 'string', _omitEmpty: true }],
  ])('reports an unsupported %s', (_name, options) => {
    expect(check({ ...field, ...options })).toEqual(['on_demand_unsupported']);
  });

  test('reports the single subfield of a List field', () => {
    expect(check(field, { isSingleSubField: true })).toEqual(['on_demand_unsupported']);
  });

  test('reports a field of an editor component', () => {
    expect(check(field, { context: { ...context, componentName: 'youtube' } })).toEqual([
      'on_demand_unsupported',
    ]);
  });

  test('reports a required field', () => {
    expect(check({ name: 'a', on_demand: true })).toEqual(['on_demand_required']);
    expect(check({ ...field, required: true })).toEqual(['on_demand_required']);
  });

  test('reports a missing output option', () => {
    expect(check(field, { context: {} })).toEqual(['on_demand_without_unset']);
    expect(check(field, { context: { cmsConfig: { output: {} } } })).toEqual([
      'on_demand_without_unset',
    ]);
  });

  test('reports only the first applicable error', () => {
    const args = { context: {} };

    expect(check({ ...field, widget: 'uuid', required: true }, args)).toEqual([
      'on_demand_unsupported',
    ]);
    expect(check({ ...field, required: true }, args)).toEqual(['on_demand_required']);
  });

  test('passes the context and collectors', () => {
    check(field, { context: {} });

    expect(addMessage).toHaveBeenCalledWith({
      strKey: 'on_demand_without_unset',
      context: {},
      collectors,
    });
  });

  test.each(['richtext', 'markdown'])('reports an image property of a %s field', (widget) => {
    expect(
      check({ name: 'a', widget, image_fields: ['src', { name: 'alt', on_demand: true }] }),
    ).toEqual(['on_demand_unsupported']);
    expect(check({ name: 'a', widget, image_fields: ['src', { name: 'alt' }] })).toEqual([]);
    expect(check({ name: 'a', widget })).toEqual([]);
  });

  test('reports an image property given in the field defaults', () => {
    const defaults = { richtext: { image_fields: [{ name: 'alt', on_demand: true }] } };

    expect(
      check(
        { name: 'a', widget: 'richtext' },
        { context: { cmsConfig: { field_defaults: defaults } } },
      ),
    ).toEqual(['on_demand_unsupported']);
  });
});
