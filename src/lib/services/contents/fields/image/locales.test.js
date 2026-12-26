// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getField } from '$lib/services/contents/entry/fields';
import { createImageTarget } from '$lib/test/image';

import { getAffectedLocales } from './locales';

vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  ...(await importOriginal()),
  getField: vi.fn(),
}));

const image = { 'cover.src': '/a.jpg', 'cover.alt': 'A' };

/**
 * Get the locales affected by each operation.
 * @param {object} args Arguments. See {@link createImageTarget}.
 * @returns {Record<string, string[]>} Locales.
 */
const getLocales = (args) => {
  const target = createImageTarget(args);

  return {
    add: getAffectedLocales(target, 'add'),
    fill: getAffectedLocales(target, 'fill'),
    remove: getAffectedLocales(target, 'remove'),
  };
};

describe('getAffectedLocales()', () => {
  const values = {
    en: image,
    same: image,
    own: { 'cover.src': '/b.jpg', 'cover.alt': 'B' },
    text: { 'cover.alt': 'C' },
    none: { cover: null },
  };

  const nothing = { add: [], fill: [], remove: [] };

  test('affects no other locale if each has an image of its own', () => {
    expect(getLocales({ i18n: true, values })).toEqual(nothing);
    expect(getLocales({ values })).toEqual(nothing);
  });

  test.each(['duplicate', 'sync'])('only fills in the text with `i18n: %s`', (i18n) => {
    expect(getLocales({ i18n, values })).toEqual({ add: [], fill: ['same'], remove: [] });
  });

  test('affects the locales without an image of their own with `duplicate_if_empty`', () => {
    const i18n = 'duplicate_if_empty';

    expect(getLocales({ i18n, values })).toEqual({
      add: ['none'],
      fill: ['same'],
      remove: ['same', 'text'],
    });
    // Nothing follows a locale that isn’t the default
    expect(getLocales({ i18n, values, props: { locale: 'same' } })).toEqual(nothing);
  });

  test('only fills in the text if the source alone uses `duplicate_if_empty`', () => {
    expect(
      getLocales({
        i18n: 'duplicate',
        fields: [{ name: 'src', i18n: 'duplicate_if_empty' }, 'alt'],
        values,
      }),
    ).toEqual({ add: [], fill: ['same'], remove: [] });
  });

  test('affects the locales with the text alone if the source isn’t localized', () => {
    expect(
      getLocales({
        i18n: true,
        fields: [{ name: 'src', i18n: false }, 'alt'],
        values: { en: image, text: values.text, none: values.none },
      }),
    ).toEqual({ add: ['none'], fill: [], remove: ['text'] });
  });

  test('affects no other locale in a rich text editor component', () => {
    expect(
      getLocales({ i18n: 'duplicate', values, props: { valueStoreKey: 'extraValues' } }),
    ).toEqual(nothing);
  });
});

describe('getAffectedLocales() with the `unset_optional_fields` option', () => {
  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('adds the properties to a locale where the image is unset', () => {
    const args = /** @type {any} */ ({ i18n: 'duplicate_if_empty', values: { en: {}, fr: {} } });

    expect(getLocales(args).add).toEqual([]);
    cmsConfig.current = /** @type {any} */ ({ output: { unset_optional_fields: true } });
    expect(getLocales(args).add).toEqual(['fr']);
  });

  test('adds nothing to a locale without the object the image is in', () => {
    const args = /** @type {any} */ ({
      i18n: 'duplicate_if_empty',
      props: { keyPath: 'seo.cover.src' },
      values: { en: {}, unset: {}, removed: { seo: null }, there: { 'seo.title': 'A' } },
    });

    const target = createImageTarget(args);

    vi.mocked(getField).mockReturnValue(/** @type {any} */ ({ widget: 'object', i18n: true }));
    cmsConfig.current = /** @type {any} */ ({ output: { unset_optional_fields: true } });

    expect(getAffectedLocales(target, 'add')).toEqual(['there']);
  });
});
