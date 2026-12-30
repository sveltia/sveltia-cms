import { describe, expect, test } from 'vitest';

import { findFieldByKeyPath, selectProperties } from './expanded-fields';

describe('findFieldByKeyPath()', () => {
  const src = { name: 'src', widget: 'image' };
  const gallery = { name: 'gallery', widget: 'list', fields: [src] };
  const fields = /** @type {any[]} */ ([gallery]);

  test('finds a field, stepping through list items', () => {
    expect(findFieldByKeyPath(fields, 'gallery')).toBe(gallery);
    expect(findFieldByKeyPath(fields, 'fields.gallery.*.src')).toBe(src);
    expect(findFieldByKeyPath(fields, 'gallery.0.src')).toBe(src);
  });

  test('returns nothing for an unknown key path', () => {
    expect(findFieldByKeyPath(fields, 'missing')).toBeUndefined();
    expect(findFieldByKeyPath(fields, 'gallery.missing')).toBeUndefined();
  });
});

describe('selectProperties()', () => {
  const args = {
    /**
     * Get the property of an item.
     * @param {any} item Item.
     * @returns {string | undefined} Property.
     */
    getProperty: (item) => (item === 'x' ? undefined : (item.property ?? item)),
    required: 'src',
  };

  test('skips invalid and repeated items and adds the required property', () => {
    expect(selectProperties(['x', 'alt', { property: 'alt', name: 'other' }], args)).toEqual([
      { property: 'src', options: { name: 'src' } },
      { property: 'alt', options: { name: 'alt' } },
    ]);
  });

  test('keeps the required property where it’s listed', () => {
    expect(selectProperties(['alt', { property: 'src', name: 'file' }], args)).toEqual([
      { property: 'alt', options: { name: 'alt' } },
      { property: 'src', options: { name: 'file' } },
    ]);
  });
});
