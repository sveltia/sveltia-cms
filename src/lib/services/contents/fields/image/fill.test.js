// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getField } from '$lib/services/contents/entry/fields';
import { getCustomImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
import { createImageTarget } from '$lib/test/image';

import { addImageProperties, fillImageProperties, removeImageProperties } from './fill';

vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  ...(await importOriginal()),
  getField: vi.fn(),
}));

describe('addImageProperties()', () => {
  test('adds the properties in place of `null`', () => {
    const target = createImageTarget({ values: { en: { cover: null } } });

    addImageProperties(target);
    expect(target.draft.currentValues.en).toEqual({ 'cover.src': '', 'cover.alt': '' });
  });

  test('leaves the existing properties', () => {
    const target = createImageTarget({ values: { en: { 'cover.alt': 'Barn' } } });

    addImageProperties(target);
    expect(target.draft.currentValues.en).toEqual({ 'cover.alt': 'Barn' });
  });
});

describe('addImageProperties() with the source in the default locale alone', () => {
  const fields = [{ name: 'src', i18n: false }, 'alt'];

  test('adds the text to the other locales', () => {
    const target = createImageTarget({
      i18n: true,
      fields,
      values: { en: { cover: null }, fr: { cover: null }, de: { 'cover.alt': 'A' }, ja: {} },
    });

    // The French values are populated from the configuration of the draft
    target.draft.fields = [];
    target.draft.collection = { _i18n: { i18nEnabled: true, defaultLocale: 'en' } };
    addImageProperties(target);

    const { en, fr, de, ja } = target.draft.currentValues;

    expect(en).toEqual({ 'cover.src': '', 'cover.alt': '' });
    expect(fr).toEqual({ 'cover.alt': '' });
    expect(de).toEqual({ 'cover.alt': 'A' });
    expect(ja).toEqual({});
  });

  test('leaves the other locales with an image of their own', () => {
    const target = createImageTarget({
      i18n: true,
      values: { en: { cover: null }, fr: { cover: null } },
    });

    addImageProperties(target);
    expect(target.draft.currentValues.fr).toEqual({ cover: null });
  });
});

describe('addImageProperties() and removeImageProperties() with `duplicate_if_empty`', () => {
  /**
   * Create a target.
   * @param {Record<string, any>} values Values.
   * @param {string} [locale] Locale.
   * @returns {any} Target.
   */
  const create = (values, locale = 'en') => {
    const target = createImageTarget({ i18n: 'duplicate_if_empty', values, props: { locale } });

    target.draft.fields = [];
    target.draft.collection = { _i18n: { i18nEnabled: true, defaultLocale: 'en' } };

    return target;
  };

  test('adds the properties to the locales without an image', () => {
    const values = { en: { cover: null }, fr: { cover: null }, de: { 'cover.src': '/de.jpg' } };

    addImageProperties(create(values));
    expect(values.fr).toHaveProperty(['cover.alt'], '');
    expect(values.fr).not.toHaveProperty('cover');
    expect(values.de).toEqual({ 'cover.src': '/de.jpg' });
  });

  test('only adds them to another locale when edited there', () => {
    const values = { en: { cover: null }, fr: { cover: null } };
    const target = create(values, 'fr');

    addImageProperties(target);
    expect(values.en).toEqual({ cover: null });
    expect(values.fr).not.toHaveProperty('cover');
  });

  test('removes the image from the locales following it', () => {
    const values = {
      en: { 'cover.src': '/a.jpg', 'cover.alt': 'A' },
      fr: { 'cover.src': '/a.jpg', 'cover.alt': 'B' },
      de: { 'cover.src': '/de.jpg', 'cover.alt': 'C' },
      ja: { cover: null },
    };

    removeImageProperties(create(values));
    expect(values).toEqual({
      en: { cover: null },
      fr: { cover: null },
      de: { 'cover.src': '/de.jpg', 'cover.alt': 'C' },
      ja: { cover: null },
    });
  });
});

describe('removeImageProperties()', () => {
  test('removes the text with the image only the default locale has', () => {
    const target = createImageTarget({
      i18n: true,
      fields: [{ name: 'src', i18n: false }, 'alt'],
      values: { en: { 'cover.src': '/a.jpg', 'cover.alt': 'A' }, fr: { 'cover.alt': 'B' } },
    });

    removeImageProperties(target);
    expect(target.draft.currentValues).toEqual({ en: { cover: null }, fr: { cover: null } });
  });

  test('leaves a locale with an image of its own', () => {
    const fr = { 'cover.src': '/a.jpg', 'cover.alt': 'B' };
    const target = createImageTarget({ i18n: true, values: { en: { ...fr }, fr: { ...fr } } });

    removeImageProperties(target);
    expect(target.draft.currentValues).toEqual({ en: { cover: null }, fr });
  });
});

describe('fillImageProperties()', () => {
  test('replaces what depends on the file', () => {
    const target = createImageTarget({
      fields: ['src', 'width', 'height', 'focus', 'created_date', 'title'],
      values: {
        en: { 'cover.src': '/b.jpg', 'cover.width': 1, 'cover.focus': null, 'cover.title': 'A' },
      },
    });

    const { en } = target.draft.currentValues;

    fillImageProperties(target, {
      metadata: { focus: { x: 30, y: 70 } },
      dimensions: { width: 40, height: 30 },
      createdDate: new Date(2026, 3, 5, 14, 30, 15),
    });

    expect(en).toMatchObject({
      'cover.width': 40,
      'cover.height': 30,
      'cover.focus.x': 30,
      'cover.focus.y': 70,
      'cover.title': 'A',
    });
    expect(en['cover.created_date']).toMatch(/^2026-04-05T14:30:15/);

    fillImageProperties(target, {});

    expect(en).toEqual({
      'cover.src': '/b.jpg',
      'cover.width': null,
      'cover.height': null,
      'cover.focus': null,
      'cover.created_date': '',
      'cover.title': 'A',
    });
  });

  test('replaces the coordinates, which can be zero', () => {
    const target = createImageTarget({
      fields: ['src', 'latitude', 'longitude'],
      values: { en: { 'cover.src': '/b.jpg', 'cover.latitude': 1, 'cover.longitude': 2 } },
    });

    const { en } = target.draft.currentValues;

    fillImageProperties(target, { coordinates: { latitude: 0, longitude: -73.6 } });
    expect(en).toEqual({
      'cover.src': '/b.jpg',
      'cover.latitude': 0,
      'cover.longitude': -73.6,
    });

    // A location that’s no longer right is worse than none
    fillImageProperties(target, {});
    expect(en).toEqual({
      'cover.src': '/b.jpg',
      'cover.latitude': null,
      'cover.longitude': null,
    });
  });

  test('fills in the text unless the user has written it', () => {
    const target = createImageTarget({
      fields: ['src', 'alt', 'description', 'credit'],
      values: { en: { 'cover.src': '/b.jpg', 'cover.alt': 'Barn', 'cover.description': 'Mine' } },
    });

    const { en } = target.draft.currentValues;
    const metadata = { alt: { en: 'Dome' }, description: { en: 'A dome' }, credit: 'Jane' };

    expect(
      fillImageProperties(target, {
        metadata,
        previousMetadata: { alt: { en: 'Barn' }, description: { en: 'A barn' } },
      }),
    ).toBe(true);

    expect(en).toMatchObject({
      'cover.alt': 'Dome',
      'cover.description': 'Mine',
      'cover.credit': 'Jane',
    });

    // Nothing is known about the next image but the credit of the stock photo
    fillImageProperties(target, { previousMetadata: metadata, credit: 'John' });

    expect(en).toMatchObject({
      'cover.alt': '',
      'cover.description': 'Mine',
      'cover.credit': 'John',
    });
  });

  test('tells that the credit the user has written is kept', () => {
    const target = createImageTarget({
      fields: ['src', 'credit'],
      values: { en: { 'cover.src': '/b.jpg', 'cover.credit': 'Mine' } },
    });

    expect(fillImageProperties(target, { credit: 'Jane' })).toBe(false);
    expect(target.draft.currentValues.en['cover.credit']).toBe('Mine');
    // No property to fill in
    expect(fillImageProperties(createImageTarget(), { credit: 'Jane' })).toBe(false);
  });

  test('looks up a variable type within a rich text editor component', () => {
    const target = createImageTarget({
      props: {
        valueStoreKey: 'extraValues',
        keyPath: 'body:c12:cover.src',
        componentName: 'x-figure',
      },
    });

    target.draft.extraValues.en = { 'body:c12:blocks.0.type': 'photo', 'body:c34:title': 'A' };
    fillImageProperties(target, {});

    expect(getField).toHaveBeenCalledWith(
      expect.objectContaining({ keyPath: 'cover', valueMap: { 'blocks.0.type': 'photo' } }),
    );
  });

  test('fills in the text of each locale sharing the image', () => {
    const target = createImageTarget({
      i18n: 'duplicate',
      fields: ['src', 'alt', { name: 'credit', i18n: 'duplicate' }],
      values: {
        en: { 'cover.src': '/a.jpg', 'cover.alt': '', 'cover.credit': '' },
        fr: { 'cover.src': '/a.jpg', 'cover.alt': '', 'cover.credit': '' },
        de: {},
      },
    });

    fillImageProperties(target, {
      metadata: { alt: { en: 'Dome', fr: 'Dôme', de: 'Kuppel' }, credit: 'Jane' },
    });

    const { en, fr, de } = target.draft.currentValues;

    expect(en).toMatchObject({ 'cover.alt': 'Dome', 'cover.credit': 'Jane' });
    expect(fr).toMatchObject({ 'cover.alt': 'Dôme', 'cover.credit': 'Jane' });
    expect(de).not.toHaveProperty('cover.alt');
  });

  test('fills in every property of the locales following the image with `duplicate_if_empty`', () => {
    const empty = { 'cover.alt': '', 'cover.width': null, 'cover.focus.x': 1, 'cover.focus.y': 2 };

    const target = createImageTarget({
      i18n: 'duplicate_if_empty',
      fields: ['src', 'alt', 'width', 'focus'],
      values: {
        en: { 'cover.src': '/a.jpg', ...empty },
        fr: { 'cover.src': '/a.jpg', ...empty },
        de: { 'cover.src': '/de.jpg', ...empty },
      },
    });

    const metadata = { alt: { en: 'Dome', fr: 'Dôme' } };

    fillImageProperties(target, { metadata, dimensions: { width: 40, height: 30 } });

    const { en, fr, de } = target.draft.currentValues;

    expect(en).toMatchObject({ 'cover.alt': 'Dome', 'cover.width': 40, 'cover.focus': null });
    expect(fr).toMatchObject({ 'cover.alt': 'Dôme', 'cover.width': 40, 'cover.focus': null });
    expect(de).toEqual({ 'cover.src': '/de.jpg', ...empty });

    // No other locale follows one that isn’t the default
    fillImageProperties({ ...target, locale: 'fr' }, { dimensions: { width: 50, height: 30 } });
    expect(fr['cover.width']).toBe(50);
    expect(en['cover.width']).toBe(40);
  });

  test('only writes to the locale being edited otherwise', () => {
    const target = createImageTarget({
      i18n: true,
      values: { en: { 'cover.src': '/a.jpg' }, fr: { 'cover.src': '/a.jpg', 'cover.alt': '' } },
    });

    fillImageProperties(target, { metadata: { alt: { en: 'Dome', fr: 'Dôme' } } });

    expect(target.draft.currentValues.en['cover.alt']).toBe('Dome');
    expect(target.draft.currentValues.fr['cover.alt']).toBe('');
  });

  test('leaves a property that can’t be edited in the locale', () => {
    const target = createImageTarget({
      i18n: true,
      fields: [
        'src',
        'alt',
        { name: 'width', i18n: false },
        { name: 'height', i18n: 'duplicate' },
        { name: 'credit', i18n: 'sync' },
      ],
      values: {
        en: { 'cover.src': '/a.jpg', 'cover.height': 1, 'cover.credit': '' },
        fr: { 'cover.src': '/b.jpg', 'cover.height': 1, 'cover.credit': '' },
      },
      props: { locale: 'fr' },
    });

    fillImageProperties(target, {
      metadata: { alt: { fr: 'Dôme' }, credit: 'Jane' },
      dimensions: { width: 40, height: 30 },
    });

    expect(target.draft.currentValues).toEqual({
      en: { 'cover.src': '/a.jpg', 'cover.height': 1, 'cover.credit': 'Jane' },
      fr: {
        'cover.src': '/b.jpg',
        'cover.alt': 'Dôme',
        'cover.height': 1,
        'cover.credit': 'Jane',
      },
    });
  });

  test('fills in the properties within a rich text editor component', () => {
    const target = createImageTarget({
      i18n: 'duplicate',
      fields: ['src', 'alt', 'width'],
      props: {
        valueStoreKey: 'extraValues',
        keyPath: 'body:c12:cover.src',
        componentName: 'x-figure',
      },
    });

    fillImageProperties(target, {
      metadata: { alt: { en: 'Dome', fr: 'Dôme' } },
      dimensions: { width: 40, height: 30 },
    });

    expect(target.draft.extraValues).toEqual({
      en: { 'body:c12:cover.alt': 'Dome', 'body:c12:cover.width': 40 },
      fr: {},
    });
  });
});

describe('fillImageProperties() with the `unset_optional_fields` option', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ output: { unset_optional_fields: true } });
  });

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('fills the text of a sharing locale, and adds no empty property', () => {
    const target = createImageTarget({
      i18n: 'duplicate',
      fields: [
        'src',
        { name: 'alt', required: false },
        { name: 'width', required: false },
        { name: 'focus', required: false },
      ],
      values: { en: { 'cover.src': '/a.jpg' }, fr: { 'cover.src': '/a.jpg' }, de: {} },
    });

    fillImageProperties(target, { metadata: { alt: { en: 'Dome', fr: 'Dôme' } } });

    const { en, fr, de } = target.draft.currentValues;

    expect(en).toEqual({ 'cover.src': '/a.jpg', 'cover.alt': 'Dome' });
    expect(fr).toEqual({ 'cover.src': '/a.jpg', 'cover.alt': 'Dôme' });
    expect(de).toEqual({});
  });
});

describe('the built-in image component with the `image_fields` option', () => {
  test('fills in its own fields', () => {
    const extraValues = /** @type {any} */ ({
      en: { 'body:c1:src': '/a.png', 'body:c1:alt': '', 'body:c1:width': null },
    });

    const target = /** @type {any} */ ({
      draft: { defaultLocale: 'en', currentValues: { en: {} }, extraValues, files: {} },
      locale: 'en',
      valueStoreKey: 'extraValues',
      keyPath: 'body:c1:src',
      componentName: getCustomImageComponentId(['src', 'alt', 'width']),
    });

    addImageProperties(target);
    fillImageProperties(target, {
      metadata: { alt: { en: 'Barn' } },
      dimensions: { width: 40, height: 20 },
    });
    expect(extraValues.en).toEqual({
      'body:c1:src': '/a.png',
      'body:c1:alt': 'Barn',
      'body:c1:width': 40,
    });
  });
});
