import { describe, expect, test } from 'vitest';

import {
  expandConfigImageFields,
  expandEditorComponentImageFields,
  expandImageField,
  expandImageFieldList,
  getItemProperty,
  resolveImageKeyPath,
} from './image-fields';

/**
 * Expand a field and get its subfields keyed by property.
 * @param {Record<string, any>} field Image field.
 * @param {object} [options] Options.
 * @returns {{ field: any, subfields: Record<string, any> }} Result.
 */
const expand = (field, options) => {
  const result = /** @type {any} */ (
    expandImageField({ name: 'cover', widget: 'image', ...field }, options)
  );

  return {
    field: result,
    subfields: Object.fromEntries(
      result.fields.map((/** @type {any} */ f) => [f._imageProperty, f]),
    ),
  };
};

describe('getItemProperty()', () => {
  test('resolves a name, a `property` or a `name` option', () => {
    expect(getItemProperty('alt')).toBe('alt');
    expect(getItemProperty({ name: 'alt' })).toBe('alt');
    expect(getItemProperty({ name: 'url', property: 'src' })).toBe('src');
    expect(getItemProperty({ name: 'alt', property: 'foo' })).toBeUndefined();
    expect(getItemProperty('url')).toBeUndefined();
    expect(getItemProperty(1)).toBeUndefined();
  });
});

describe('expandImageField()', () => {
  test('makes an Object field, moving the file options to the source', () => {
    const { field, subfields } = expand({
      label: 'Cover',
      hint: 'Pick one',
      media_folder: '/static/covers',
      accept: 'image/webp',
      fields: ['src', 'alt', 'width'],
    });

    expect(field).toMatchObject({
      name: 'cover',
      widget: 'object',
      label: 'Cover',
      hint: 'Pick one',
      _imageFields: ['src', 'alt', 'width'],
    });
    expect(field).not.toHaveProperty('media_folder');
    expect(field).not.toHaveProperty('i18n');
    expect(subfields.src).toEqual({
      name: 'src',
      widget: 'image',
      media_folder: '/static/covers',
      accept: 'image/webp',
      multiple: false,
      required: true,
      _imageProperty: 'src',
      _imageSrcName: 'src',
    });
    expect(subfields.alt).toEqual({
      name: 'alt',
      widget: 'string',
      required: false,
      _imageProperty: 'alt',
      _imageSrcName: 'src',
    });
    expect(subfields.width).toMatchObject({ widget: 'number', value_type: 'int' });
  });

  test('applies the options of each property', () => {
    const { field, subfields } = expand({
      required: false,
      fields: [
        { name: 'url', property: 'src', label: 'File' },
        { name: 'alt', required: true },
        { name: 'width', readonly: true, required: true },
        { name: 'focus', required: true },
        { name: 'taken', property: 'created_date', format: 'YYYY-MM-DD' },
      ],
    });

    expect(field.required).toBe(false);
    expect(subfields.src).toMatchObject({ name: 'url', label: 'File', required: false });
    expect(subfields.src).not.toHaveProperty('property');
    expect(subfields.alt).toMatchObject({ required: true, _imageSrcName: 'url' });
    // Never required, as the user couldn’t fill it in
    expect(subfields.width.required).toBe(false);
    expect(subfields.focus.required).toBe(false);
    expect(subfields.created_date).toMatchObject({
      name: 'taken',
      widget: 'datetime',
      format: 'YYYY-MM-DD',
    });
  });

  test('limits the coordinates to the valid range', () => {
    const { subfields } = expand({ fields: ['src', 'latitude', 'longitude'] });
    const options = { widget: 'number', value_type: 'float', required: false, preview: false };

    expect(subfields.latitude).toMatchObject({ ...options, min: -90, max: 90 });
    expect(subfields.longitude).toMatchObject({ ...options, min: -180, max: 180 });
  });

  test('makes a List field for multiple images', () => {
    const { field, subfields } = expand({
      multiple: true,
      required: false,
      min: 1,
      max: 3,
      fields: ['src', 'alt'],
    });

    expect(field).toMatchObject({ widget: 'list', min: 1, max: 3, thumbnail: 'src' });
    expect(field).not.toHaveProperty('multiple');
    // An item can’t go without an image
    expect(subfields.src.required).toBe(true);

    const { field: unlimited } = expand({ multiple: true, fields: ['src'] });

    expect(unlimited).not.toHaveProperty('min');
    expect(unlimited).not.toHaveProperty('max');
    // Ignored for a single image
    expect(expand({ min: 1, max: 3, fields: ['src'] }).field).not.toHaveProperty('min');
  });

  test('follows the media library options of the given configuration', () => {
    const cmsConfig = /** @type {any} */ ({
      media_libraries: { default: { config: { multiple: true } } },
    });

    expect(expand({ fields: ['src'] }, { cmsConfig }).field.widget).toBe('list');
    expect(expand({ fields: ['src'], multiple: false }, { cmsConfig }).field.widget).toBe('object');
  });

  test('makes the text translatable whenever i18n is enabled', () => {
    const fields = ['src', 'alt', 'width', 'focus', { name: 'title', i18n: false }];

    /**
     * Get the `i18n` options.
     * @param {any} i18n Option of the field.
     * @returns {any} Options.
     */
    const getOptions = (i18n) => {
      const { field, subfields } = expand({ i18n, fields });

      return [field, subfields.src, subfields.alt, subfields.width, subfields.focus].map(
        (f) => f.i18n,
      );
    };

    expect(getOptions(undefined)).toEqual(Array(5).fill(undefined));
    expect(getOptions(true)).toEqual([true, true, true, true, true]);
    expect(getOptions('duplicate')).toEqual([
      'duplicate',
      'duplicate',
      true,
      'duplicate',
      'duplicate',
    ]);
    expect(getOptions('duplicate_if_empty')).toEqual([
      true,
      'duplicate_if_empty',
      true,
      'duplicate_if_empty',
      true,
    ]);
    expect(expand({ i18n: true, fields }).subfields.title.i18n).toBe(false);
    expect(
      expand({ i18n: 'duplicate', fields }).subfields.focus.fields.map(
        (/** @type {any} */ f) => f.i18n,
      ),
    ).toEqual(['duplicate', 'duplicate']);
  });

  test('expands a Video field, with properties of its own', () => {
    const { field, subfields } = expand({
      widget: 'video',
      accept: 'video/mp4',
      media_libraries: { youtube: { format: 'id' } },
      fields: ['src', 'title', { name: 'description', use_ai: true }, 'duration', 'alt', 'focus'],
    });

    expect(field.widget).toBe('object');
    // The properties of an image are skipped, like any unknown one
    expect(Object.keys(subfields)).toEqual(['src', 'title', 'description', 'duration']);
    expect(subfields.src).toMatchObject({
      widget: 'video',
      accept: 'video/mp4',
      media_libraries: { youtube: { format: 'id' } },
      required: true,
    });
    expect(subfields.duration).toMatchObject({ widget: 'number', value_type: 'int', min: 0 });
    expect(subfields.description).not.toHaveProperty('use_ai');

    expect(expand({ widget: 'video', multiple: true, fields: ['src'] }).field).toMatchObject({
      widget: 'list',
      thumbnail: 'src',
    });
    expect(getItemProperty('duration')).toBeUndefined();
    expect(getItemProperty('duration', 'video')).toBe('duration');
  });

  test('converts the default values', () => {
    const { field } = expand({
      default: '/a.jpg',
      default_localized: { fr: '/b.jpg', de: '' },
      fields: [{ name: 'url', property: 'src' }],
    });

    expect(field.default).toEqual({ url: '/a.jpg' });
    expect(field.default_localized).toEqual({ fr: { url: '/b.jpg' }, de: '' });
    expect(
      expand({ multiple: true, default: ['/a.jpg', '/b.jpg'], fields: ['src'] }).field.default,
    ).toEqual([{ src: '/a.jpg' }, { src: '/b.jpg' }]);
  });

  test('skips an invalid or repeated property, and adds a missing source', () => {
    const { field } = expand({ fields: ['alt', 'foo', 'alt', { name: 'url' }] });

    expect(field.fields.map((/** @type {any} */ { name }) => name)).toEqual(['src', 'alt']);
  });
});

describe('expandImageFieldList()', () => {
  test('expands the fields at any depth', () => {
    const image = { name: 'photo', widget: 'image', fields: ['src'] };

    const fields = /** @type {any[]} */ ([
      { name: 'title' },
      { name: 'plain', widget: 'image' },
      { name: 'invalid', widget: 'image', fields: 'src' },
      { name: 'hero', widget: 'object', thumbnail: 'photo', fields: [{ ...image }] },
      { name: 'photos', widget: 'list', thumbnail: 'photo', field: { ...image } },
      { name: 'blocks', widget: 'list', types: [{ name: 'a', fields: [{ ...image }] }, null] },
      'invalid',
    ]);

    expandImageFieldList(fields);

    const [title, plain, invalid, hero, photos, blocks] = fields;

    expect(title).toEqual({ name: 'title' });
    expect(plain).toEqual({ name: 'plain', widget: 'image' });
    expect(invalid).toEqual({ name: 'invalid', widget: 'image', fields: 'src' });
    expect(hero.fields[0].widget).toBe('object');
    expect(hero.thumbnail).toBe('photo.src');
    expect(photos.field.widget).toBe('object');
    expect(photos.thumbnail).toBe('photo.src');
    expect(blocks.types[0].fields[0].widget).toBe('object');
  });

  test('ignores anything but a list', () => {
    expect(() => expandImageFieldList(undefined)).not.toThrow();
  });
});

describe('resolveImageKeyPath()', () => {
  const fields = /** @type {any[]} */ ([
    { name: 'title' },
    { name: 'cover', widget: 'image', fields: ['src'] },
    { name: 'gallery', widget: 'image', multiple: true, fields: ['src'] },
    {
      name: 'sections',
      widget: 'list',
      fields: [{ name: 'photo', widget: 'image', fields: ['src'] }],
    },
  ]);

  expandImageFieldList(fields);

  test('points to the source', () => {
    expect(resolveImageKeyPath(fields, 'cover', '*')).toBe('cover.src');
    expect(resolveImageKeyPath(fields, 'fields.cover', '*')).toBe('fields.cover.src');
    expect(resolveImageKeyPath(fields, 'gallery', '*')).toBe('gallery.*.src');
    expect(resolveImageKeyPath(fields, 'gallery', '0')).toBe('gallery.0.src');
    expect(resolveImageKeyPath(fields, 'gallery.*', '*')).toBe('gallery.*.src');
    expect(resolveImageKeyPath(fields, 'sections.*.photo', '*')).toBe('sections.*.photo.src');
  });

  test('leaves anything else as it is', () => {
    expect(resolveImageKeyPath(fields, 'cover.src', '*')).toBe('cover.src');
    expect(resolveImageKeyPath(fields, 'title', '*')).toBe('title');
    expect(resolveImageKeyPath(fields, '/images/{{slug}}.webp', '*')).toBe('/images/{{slug}}.webp');
    expect(resolveImageKeyPath(fields, true, '*')).toBe(true);
  });
});

describe('expandConfigImageFields()', () => {
  test('covers every list of fields', () => {
    const image = { name: 'cover', widget: 'image', fields: ['src'] };

    const config = /** @type {any} */ ({
      collections: [
        {
          name: 'a',
          fields: [{ ...image }],
          thumbnail: 'cover',
          index_file: { fields: [{ ...image }] },
        },
        { name: 'b', fields: [{ ...image }], thumbnail: ['cover', 'other'] },
        { name: 'c', files: [{ name: 'd', fields: [{ ...image }] }] },
        {
          name: 'f',
          field_groups: [null, { name: 'g', fields: [{ ...image }] }],
          thumbnail: 'cover',
        },
        { divider: true },
      ],
      singletons: [{ name: 'e', fields: [{ ...image }] }],
    });

    expandConfigImageFields(config);

    const [a, b, c, grouped] = config.collections;

    expect(a.fields[0].widget).toBe('object');
    expect(a.index_file.fields[0].widget).toBe('object');
    expect(a.thumbnail).toBe('cover.src');
    expect(b.thumbnail).toEqual(['cover.src', 'other']);
    expect(c.files[0].fields[0].widget).toBe('object');
    expect(grouped.thumbnail).toBe('cover.src');
    expect(config.singletons[0].fields[0].widget).toBe('object');
  });

  test('takes a configuration without collections', () => {
    expect(() => expandConfigImageFields(/** @type {any} */ ({}))).not.toThrow();
  });
});

describe('expandEditorComponentImageFields()', () => {
  test('expands the fields and the thumbnail', () => {
    const definition = /** @type {any} */ ({
      id: 'figure',
      thumbnail: 'photo',
      fields: [{ name: 'photo', widget: 'image', fields: ['src'] }],
    });

    expandEditorComponentImageFields(definition);

    expect(definition.fields[0].widget).toBe('object');
    expect(definition.thumbnail).toBe('photo.src');
  });

  test('leaves a definition without a thumbnail as it is', () => {
    const definition = /** @type {any} */ ({ id: 'youtube', fields: [{ name: 'id' }] });

    expandEditorComponentImageFields(definition);
    expect(definition).toEqual({ id: 'youtube', fields: [{ name: 'id' }] });
  });
});
