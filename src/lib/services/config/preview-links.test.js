import { afterEach, describe, expect, test } from 'vitest';

import { canShowPreviewLinks, isShowingPreviewLinks } from '$lib/services/config/preview-links';
import { cmsConfig } from '$lib/services/config/state';

/**
 * Build a configuration or collection with the `show_preview_links` option.
 * @param {boolean} [value] Option value.
 * @returns {any} Object.
 */
const withOption = (value) => (value === undefined ? {} : { show_preview_links: value });

afterEach(() => {
  cmsConfig.current = undefined;
});

describe('isShowingPreviewLinks()', () => {
  test('defaults to showing the links', () => {
    expect(isShowingPreviewLinks()).toBe(true);
    expect(isShowingPreviewLinks({ config: withOption(), collection: withOption() })).toBe(true);
  });

  test('reads the current configuration by default', () => {
    cmsConfig.current = withOption(false);

    expect(isShowingPreviewLinks()).toBe(false);
  });

  test.each([true, false])('takes the global value %s without an override', (value) => {
    const config = withOption(value);

    expect(isShowingPreviewLinks({ config, collection: withOption() })).toBe(value);
  });

  test.each([true, false])('lets a collection override the global value with %s', (value) => {
    const config = withOption(!value);

    expect(isShowingPreviewLinks({ config, collection: withOption(value) })).toBe(value);
  });

  test.each([true, false])('lets a file override the others with %s', (value) => {
    const config = withOption(!value);
    const collectionFile = withOption(value);

    expect(isShowingPreviewLinks({ config, collection: withOption(!value), collectionFile })).toBe(
      value,
    );
    // So does a singleton, whose pseudo collection has no option of its own
    expect(isShowingPreviewLinks({ config, collection: withOption(), collectionFile })).toBe(value);
  });

  test('takes the collection value for a file without one', () => {
    expect(
      isShowingPreviewLinks({
        config: withOption(true),
        collection: withOption(false),
        collectionFile: withOption(),
      }),
    ).toBe(false);
  });
});

describe('canShowPreviewLinks()', () => {
  test('is true unless the links are off globally', () => {
    expect(canShowPreviewLinks()).toBe(true);
    expect(canShowPreviewLinks({ config: withOption(true) })).toBe(true);
    // An override turning them off somewhere leaves the rest on
    expect(
      canShowPreviewLinks({ config: /** @type {any} */ ({ collections: [withOption(false)] }) }),
    ).toBe(true);
  });

  test('is false when nothing turns them on again', () => {
    cmsConfig.current = withOption(false);
    expect(canShowPreviewLinks()).toBe(false);

    const config = /** @type {any} */ ({
      show_preview_links: false,
      collections: [{ divider: true }, {}, { files: [{ divider: true }, withOption(false)] }],
      singletons: [{ divider: true }, withOption(false)],
    });

    expect(canShowPreviewLinks({ config })).toBe(false);
  });

  test.each([
    ['a collection', { collections: [{ divider: true }, withOption(true)] }],
    ['a collection file', { collections: [{ files: [{}, withOption(true)] }] }],
    ['a singleton', { singletons: [{ divider: true }, withOption(true)] }],
  ])('is true when %s turns them on', (_name, lists) => {
    const config = /** @type {any} */ ({ show_preview_links: false, ...lists });

    expect(canShowPreviewLinks({ config })).toBe(true);
  });
});
