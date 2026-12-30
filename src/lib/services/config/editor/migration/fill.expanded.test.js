import { beforeAll, describe, expect, test, vi } from 'vitest';

import { expandConfigDateTimeFields } from '$lib/services/config/date-time-fields';
import { flattenConfigFieldGroups } from '$lib/services/config/field-groups';
import { expandConfigFieldsets } from '$lib/services/config/fieldsets';
import { expandConfigImageFields } from '$lib/services/config/image-fields';
import { expandConfigSeoFields } from '$lib/services/config/seo-fields';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { loadTomlLibraryFor } from '$lib/services/contents/file/toml';
import { unflattenKeys } from '$lib/services/utils/object';

import { resolveField } from './defaults';
import { getFillValue } from './fill';
import { getFieldNodes } from './tree';

vi.mock('$lib/services/config', async (importOriginal) => ({
  ...(await importOriginal()),
  cmsConfig: { current: undefined },
}));

beforeAll(async () => {
  await loadTomlLibraryFor('toml');
});

const fieldsets = { meta: [{ name: 'seo', widget: 'seo' }] };

/**
 * Get the value a new field is filled with, from the configuration being edited.
 * @param {any} field Field.
 * @param {object} [options] Options of {@link getFillValue}.
 * @param {Record<string, any>} [config] Configuration.
 * @returns {any} Result.
 */
const fill = (field, options = {}, config = { fieldsets }) =>
  getFillValue({
    field: resolveField(config, getFieldNodes(config, { fields: [field] })[0]),
    locale: '_default',
    defaultLocale: '_default',
    isToml: false,
    ...options,
  });

/**
 * Get the default value the CMS gives a new entry once it has checked the configuration.
 * @param {any} field Field.
 * @param {Record<string, any>} [config] Configuration.
 * @param {string} [locale] Locale.
 * @returns {any} Value.
 */
const getCmsValue = (field, config = {}, locale = '_default') => {
  /** @type {any} */
  const checked = structuredClone({
    fieldsets,
    ...config,
    collections: [{ name: 'posts', folder: 'posts', fields: [field] }],
  });

  expandConfigFieldsets(checked);
  expandConfigSeoFields(checked);
  expandConfigImageFields(checked);
  expandConfigDateTimeFields(checked);
  flattenConfigFieldGroups(
    checked,
    /** @type {any} */ ({ errors: new Set(), warnings: new Set() }),
  );

  const content = getDefaultValues({
    fields: checked.collections[0].fields,
    locale,
    defaultLocale: '_default',
  });

  return unflattenKeys(content)[field.name];
};

const image = { name: 'h', widget: 'image', fields: ['src', 'alt'], default: '/a.jpg' };

describe('getFillValue() with expanded fields', () => {
  test.each([
    ['image', image],
    ['image with objects', { ...image, fields: [{ name: 'src' }, { name: 'alt' }] }],
    ['video', { ...image, widget: 'video' }],
    ['multiple image', { ...image, multiple: true, default: ['/a.jpg', '/b.jpg'] }],
    [
      'datetime',
      {
        name: 'd',
        widget: 'datetime',
        fields: ['datetime', 'timezone'],
        default: '2026-01-02T03:04:00Z',
      },
    ],
    [
      'optional image in object',
      {
        name: 'o',
        widget: 'object',
        fields: [
          { ...image, name: 'i', required: false, default: undefined },
          { name: 'a', default: 'x' },
        ],
      },
    ],
    ['image in object', { name: 'o', widget: 'object', fields: [image] }],
    [
      'list of images',
      { name: 'l', widget: 'list', fields: [image], default: [{ h: { src: '/c.jpg' } }] },
    ],
    [
      'list with single image',
      { name: 'l', widget: 'list', field: image, default: [{ src: '/c.jpg' }] },
    ],
    [
      'types',
      {
        name: 'l',
        widget: 'list',
        types: [{ name: 't', fields: [image] }],
        default: [{ type: 't' }],
      },
    ],
    [
      'field groups',
      { name: 'o', widget: 'object', field_groups: [{ name: 'g', fields: [image] }] },
    ],
  ])('gives the value the CMS does: %s', (_name, field) => {
    expect(fill(field)?.value).toEqual(getCmsValue(field));
  });

  test('takes the image as the source', () => {
    expect(fill(image)?.value).toEqual({ src: '/a.jpg', alt: '' });
    expect(fill({ ...image, fields: [{ name: 'src' }, { name: 'alt' }] })?.value).toEqual({
      src: '/a.jpg',
      alt: '',
    });
  });

  test('follows the media library options allowing multiple images', () => {
    const config = { media_libraries: { default: { config: { multiple: true } } } };
    const field = { ...image, default: ['/a.jpg'] };

    expect(fill(field, {}, config)?.value).toEqual(getCmsValue(field, config));
  });

  test('gives the SEO properties as they are saved', () => {
    // An empty SEO property is never saved
    const object = { name: 'o', widget: 'object', fields: [{ name: 'a', default: 'x' }] };
    const seo = { name: 'seo', widget: 'seo' };

    expect(fill({ ...object, fields: [...object.fields, seo] })?.value).toEqual({
      a: 'x',
      seo: {},
    });
    expect(fill({ ...object, fields: [...object.fields, { include: 'meta' }] })?.value).toEqual({
      a: 'x',
      seo: {},
    });
    expect(
      fill(
        { ...seo, fields: ['title', { include: 'f' }, { ...image, name: 'x' }] },
        {},
        {
          fieldsets: { f: [{ name: 'y', widget: 'string', default: 'z' }] },
        },
      )?.value,
    ).toEqual({ y: 'z', x: { src: '/a.jpg' } });
    expect(
      fill({ ...seo, fields: [{ name: 'title', default: 'T' }, 'description'] })?.value,
    ).toEqual({ title: 'T' });
  });

  test('gives a TOML date to the expanded DateTime field', () => {
    const value = fill(
      {
        name: 'd',
        widget: 'datetime',
        fields: ['datetime', 'timezone'],
        default: '2026-01-02T03:04:00Z',
      },
      { isToml: true },
    )?.value;

    expect(value.datetime).toBeInstanceOf(Date);
  });

  test('translates the expanded fields in the other locales', () => {
    const field = { ...image, i18n: true };
    const options = { locale: 'fr', defaultLocale: '_default' };

    expect(fill(field, options)?.value).toEqual(getCmsValue(field, {}, 'fr'));
    expect(fill(image, options)?.value).toEqual(getCmsValue(image, {}, 'fr'));
  });
});
