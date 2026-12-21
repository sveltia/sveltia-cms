import { describe, expect, test, vi } from 'vitest';

import { markListItem } from './marker';

/**
 * Create a value map with two items.
 * @returns {Record<string, any>} Value map.
 */
const createValueMap = () => ({ 'gallery.0.src': 'a', 'gallery.1.src': 'b', title: 'T' });

/**
 * Move the keys of an item.
 * @param {Record<string, any>} valueMap Value map.
 * @param {string} from Key path of the item.
 * @param {string} [to] New key path. If omitted, the item is removed.
 */
const moveKeys = (valueMap, from, to) => {
  Object.keys(valueMap).forEach((key) => {
    if (key.startsWith(`${from}.`)) {
      if (to) {
        valueMap[`${to}${key.slice(from.length)}`] = valueMap[key];
      }

      delete valueMap[key];
    }
  });
};

describe('markListItem()', () => {
  test('finds a field in an item that has moved', () => {
    const valueMap = createValueMap();
    const marker = markListItem(() => valueMap, 'gallery.1.src');

    expect(marker.locate()).toBe('gallery.1.src');
    moveKeys(valueMap, 'gallery.1', 'gallery.2');
    expect(marker.locate()).toBe('gallery.2.src');
    marker.remove();
    expect(valueMap).toEqual({ 'gallery.0.src': 'a', 'gallery.2.src': 'b', title: 'T' });
  });

  test('finds a field in a nested list', () => {
    const valueMap = { 'blocks.0.images.1.cover.src': 'a' };
    const marker = markListItem(() => valueMap, 'blocks.0.images.1.cover.src');

    moveKeys(valueMap, 'blocks.0', 'blocks.3');
    expect(marker.locate()).toBe('blocks.3.images.1.cover.src');
  });

  test('tells that the item has been removed', () => {
    const valueMap = createValueMap();
    const marker = markListItem(() => valueMap, 'gallery.0.src');

    moveKeys(valueMap, 'gallery.0');
    expect(marker.locate()).toBeUndefined();
    marker.remove();
    expect(valueMap).toEqual({ 'gallery.1.src': 'b', title: 'T' });
  });

  test('leaves no mark in an item duplicated in the meantime', () => {
    const valueMap = createValueMap();
    const marker = markListItem(() => valueMap, 'gallery.0.src');

    Object.entries(valueMap).forEach(([key, value]) => {
      if (key.startsWith('gallery.0.')) {
        valueMap[key.replace('gallery.0', 'gallery.2')] = value;
      }
    });
    expect(marker.locate()).toBe('gallery.0.src');
    marker.remove();
    expect(valueMap).toEqual({ ...createValueMap(), 'gallery.2.src': 'a' });
  });

  test('keeps the key path of any other field', () => {
    const getValueMap = vi.fn(() => ({ 'images.0': 'a' }));

    ['cover.src', 'images.0'].forEach((keyPath) => {
      const marker = markListItem(getValueMap, keyPath);

      expect(marker.locate()).toBe(keyPath);
      marker.remove();
    });
    expect(getValueMap).toHaveBeenCalledOnce();
    expect(getValueMap()).toEqual({ 'images.0': 'a' });
  });
});
