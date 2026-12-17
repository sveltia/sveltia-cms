import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import { getImageCreationMethods } from './methods';

/**
 * Get the names of the methods offered with the given options.
 * @param {any} [siteOptions] Site-level `image_creation` option.
 * @param {any} [fieldOptions] Field-level `image_creation` option.
 * @returns {string[]} Names.
 */
const getNames = (siteOptions, fieldOptions) => {
  cmsConfig.current = /** @type {any} */ ({ media_libraries: { image_creation: siteOptions } });

  const fieldConfig = /** @type {any} */ ({
    name: 'image',
    widget: 'image',
    media_libraries: { image_creation: fieldOptions },
  });

  return getImageCreationMethods({ fieldConfig }).map(({ name }) => name);
};

describe('getImageCreationMethods()', () => {
  beforeEach(() => {
    cmsConfig.current = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('offers the camera and the screen if the browser supports them', () => {
    const getUserMedia = vi.fn();

    // A phone
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    expect(getNames({})).toEqual(['ai', 'camera', 'qr_code']);

    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, getDisplayMedia: vi.fn() } });
    expect(getNames({})).toEqual(['ai', 'camera', 'screenshot', 'qr_code']);
    expect(getNames({ methods: ['screenshot'] })).toEqual(['screenshot']);

    // An insecure context
    vi.stubGlobal('navigator', {});
    expect(getNames({})).toEqual(['ai', 'qr_code']);
  });

  test('offers all the methods by default', () => {
    expect(getImageCreationMethods()).toEqual([
      { name: 'ai', icon: 'auto_awesome' },
      { name: 'qr_code', icon: 'qr_code_2' },
    ]);
    expect(getNames({})).toEqual(['ai', 'qr_code']);
  });

  test('offers the configured methods only', () => {
    expect(getNames({ methods: ['qr_code', 'unknown'] })).toEqual(['qr_code']);
    expect(getNames({ methods: [] })).toEqual([]);
  });

  test('offers nothing if turned off', () => {
    expect(getNames(false)).toEqual([]);
  });

  test('lets a field override the site-level option', () => {
    expect(getNames({}, false)).toEqual([]);
    expect(getNames(false, {})).toEqual(['ai', 'qr_code']);
    expect(getNames({ methods: [] }, { methods: ['qr_code'] })).toEqual(['qr_code']);
  });
});
