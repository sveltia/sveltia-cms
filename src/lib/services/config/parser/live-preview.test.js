import { describe, expect, test, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

import { parseCmsConfig } from '.';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({
    strings: { 'config.warning.live_preview_without_preview_path': 'No preview path' },
    locale: 'en-US',
  }),
);

/**
 * Parse a site with the given options, and count the live preview warnings.
 * @param {Record<string, any>} options Options added to the configuration.
 * @returns {number} Number of warnings.
 */
const countWarnings = (options) => {
  const collectors = createCollectors();

  parseCmsConfig(
    /** @type {any} */ ({
      backend: { name: 'github', repo: 'a/b' },
      media_folder: 'static',
      ...options,
    }),
    collectors,
  );

  return [...collectors.warnings].filter((message) => message.includes('No preview path')).length;
};

const fields = [{ name: 'title', widget: 'string' }];
const data = { name: 'data', folder: 'data', fields };
const posts = { name: 'posts', folder: 'posts', fields, preview_path: '/{{slug}}' };
const on = { live_preview: true };

/**
 * Get a file collection.
 * @param {Record<string, any>} [file] File options.
 * @param {Record<string, any>} [options] Collection options.
 * @returns {Record<string, any>} Collection.
 */
const pages = (file = {}, options = {}) => ({
  name: 'pages',
  files: [{ name: 'a', file: 'a.yml', fields, ...file }],
  ...options,
});

describe('live preview warnings', () => {
  test('doesn’t warn for what inherits the option', () => {
    expect(countWarnings({ editor: on, collections: [posts, data, pages()] })).toBe(0);
  });

  test('warns once if the option is on at the root and nothing has a page', () => {
    expect(countWarnings({ editor: on, collections: [data, pages()] })).toBe(1);
  });

  test('finds a page of a file or a singleton', () => {
    const file = pages({ preview_path: '/a' });

    expect(countWarnings({ editor: on, collections: [data, file] })).toBe(0);
    expect(countWarnings({ editor: on, singletons: file.files })).toBe(0);
  });

  test('warns where the option is set', () => {
    expect(countWarnings({ collections: [{ ...data, editor: on }] })).toBe(1);
    expect(countWarnings({ collections: [{ ...data, index_file: { editor: on } }] })).toBe(1);
    expect(countWarnings({ collections: [pages({ editor: on })] })).toBe(1);
    expect(countWarnings({ collections: [pages({}, { editor: on })] })).toBe(1);
    expect(countWarnings({ collections: [pages({ preview_path: '/a' }, { editor: on })] })).toBe(0);
  });
});
