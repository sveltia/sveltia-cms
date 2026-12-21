import { describe, expect, test } from 'vitest';

import { expandImageFieldList } from '$lib/services/config/image-fields';

import { convertImageValues } from './convert';

const image = { widget: 'image', fields: [{ name: 'url', property: 'src' }, 'alt'] };

const fields = /** @type {any[]} */ ([
  { name: 'title' },
  { name: 'cover', ...image },
  { name: 'gallery', multiple: true, ...image },
  { name: 'hero', widget: 'object', fields: [{ name: 'photo', ...image }] },
  { name: 'photos', widget: 'list', field: { name: 'photo', ...image } },
]);

expandImageFieldList(fields);

describe('convertImageValues()', () => {
  test('converts the strings at any depth', () => {
    const content = {
      title: 'Hello',
      cover: '/a.jpg',
      gallery: ['/b.jpg', '', { url: '/c.jpg', alt: 'C' }],
      hero: { photo: '/d.jpg' },
      photos: ['/e.jpg'],
    };

    expect(convertImageValues(content, fields)).toEqual({
      title: 'Hello',
      cover: { url: '/a.jpg' },
      gallery: [{ url: '/b.jpg' }, { url: '/c.jpg', alt: 'C' }],
      hero: { photo: { url: '/d.jpg' } },
      photos: [{ url: '/e.jpg' }],
    });
    // The given content is left alone
    expect(content.cover).toBe('/a.jpg');
  });

  test('takes a change between a single and multiple images', () => {
    expect(convertImageValues({ cover: ['/a.jpg', '/b.jpg'], gallery: '/c.jpg' }, fields)).toEqual({
      cover: { url: '/a.jpg' },
      gallery: [{ url: '/c.jpg' }],
    });
    expect(
      convertImageValues(
        { cover: [{ url: '/a.jpg' }, { url: '/b.jpg' }], gallery: { url: '/c.jpg', alt: 'C' } },
        fields,
      ),
    ).toEqual({ cover: { url: '/a.jpg' }, gallery: [{ url: '/c.jpg', alt: 'C' }] });
    // No image at all
    expect(convertImageValues({ cover: [], gallery: {} }, fields)).toEqual({ gallery: {} });
  });

  test('drops an empty string', () => {
    expect(convertImageValues({ cover: '', gallery: '' }, fields)).toEqual({ gallery: [] });
  });

  test('returns the same content if there’s nothing to convert', () => {
    [
      { title: 'Hello', cover: { url: '/a.jpg' }, gallery: [{ url: '/b.jpg' }] },
      { cover: null, gallery: null, hero: null, photos: [{ url: '/c.jpg' }] },
      {},
    ].forEach((content) => {
      expect(convertImageValues(content, fields)).toBe(content);
    });
    expect(convertImageValues(/** @type {any} */ (undefined), fields)).toBeUndefined();
  });
});
