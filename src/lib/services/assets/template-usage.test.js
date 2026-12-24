// @vitest-environment happy-dom
// @ts-nocheck
import { afterEach, beforeAll, describe, expect, test } from 'vitest';

import { getAssetUsedEntries } from '$lib/services/assets/details';
import { getAssetFolder } from '$lib/services/assets/folders';
import { findTemplatesByAssets, getTemplateUsageSource } from '$lib/services/assets/template-usage';
import { filterUnusedAssets } from '$lib/services/assets/view/unused';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { createMockAsset, initTestConfig, setAssets, setEntries } from '$lib/test/config';

const fields = [
  { name: 'title', widget: 'string' },
  { name: 'cover', widget: 'image', required: false },
  { name: 'body', widget: 'markdown', required: false },
];

/**
 * Build an entry template file.
 * @param {string} path Path below the templates folder.
 * @param {any} content Content.
 * @returns {any} File.
 */
const createFile = (path, content) => ({
  path: `.sveltia/templates/${path}`,
  text: JSON.stringify({ content }),
});

/**
 * Get the IDs of the templates using each asset.
 * @param {any[]} assets Assets.
 * @returns {string[][]} IDs.
 */
const getIds = (assets) =>
  findTemplatesByAssets(assets).map((usages) => usages.map(({ template }) => template.id));

describe('assets/template-usage', () => {
  const cover = createMockAsset({ name: 'cover.jpg' });
  const inline = createMockAsset({ name: 'in line.jpg' });
  const other = createMockAsset({ name: 'other.jpg' });

  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    await initTestConfig({
      collections: [
        { name: 'posts', folder: 'content/posts', fields },
        {
          name: 'blog',
          folder: 'content/blog',
          path: '{{slug}}/index',
          media_folder: '',
          public_folder: '',
          fields,
        },
        {
          name: 'menus',
          folder: 'content/menus',
          fields: [{ name: 'items', widget: 'list', root: true, field: fields[1] }],
        },
        { name: 'pages', files: [{ name: 'about', file: 'content/about.md', fields }] },
      ],
    });

    setEntries([]);
    setAssets([cover, inline, other]);
  });

  afterEach(() => {
    entryTemplateFiles.current = [];
  });

  test('finds templates using an asset in a media field or a Markdown body', () => {
    entryTemplateFiles.current = [
      createFile('posts/a.json', { _default: { cover: '/uploads/cover.jpg' } }),
      createFile('posts/b.json', { en: { body: '![x](/uploads/in%20line.jpg#center)' } }),
    ];

    expect(getIds([cover, inline, other])).toEqual([['a'], ['b'], []]);
  });

  test('reads the values of a root list field', () => {
    entryTemplateFiles.current = [createFile('menus/a.json', { _default: ['/uploads/cover.jpg'] })];

    expect(getIds([cover])).toEqual([['a']]);
  });

  test('ignores templates of unknown or file collections, and missing content', () => {
    entryTemplateFiles.current = [
      createFile('gone/a.json', { _default: { cover: '/uploads/cover.jpg' } }),
      createFile('pages/b.json', { _default: { cover: '/uploads/cover.jpg' } }),
      createFile('posts/c.json', {}),
      createFile('posts/d.json', { _default: ['/uploads/cover.jpg'] }),
    ];

    expect(getIds([cover])).toEqual([[]]);
    expect(findTemplatesByAssets([])).toEqual([]);
  });

  test('doesn’t guess the asset an entry-relative path refers to', () => {
    const relative = {
      ...createMockAsset({ name: 'photo.jpg', folderPath: 'content/blog' }),
      folder: getAssetFolder({ collectionName: 'blog' }),
    };

    setAssets([relative]);

    entryTemplateFiles.current = [
      createFile('blog/a.json', {
        _default: { cover: 'photo.jpg', body: '![x](./photo.jpg) ![y](../x/photo.jpg)' },
      }),
    ];

    expect(getIds([relative])).toEqual([[]]);
    setAssets([cover, inline, other]);
  });

  test('makes an asset used by a template only used, until the templates change', async () => {
    expect(filterUnusedAssets([cover, other])).toEqual([cover, other]);

    const source = getTemplateUsageSource();

    entryTemplateFiles.current = [
      createFile('posts/a.json', { _default: { cover: '/uploads/cover.jpg' } }),
    ];

    expect(getTemplateUsageSource()).not.toBe(source);
    expect(filterUnusedAssets([cover, other])).toEqual([other]);
    // Entries given explicitly are searched alone
    expect(filterUnusedAssets([cover], { entries: [] })).toEqual([cover]);
    // Renaming, moving and deleting never see templates
    await expect(getAssetUsedEntries(cover)).resolves.toEqual([]);

    entryTemplateFiles.current = [];
    expect(filterUnusedAssets([cover, other])).toEqual([cover, other]);
  });
});
