import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { searchTerms } from '$lib/services/search';
import {
  createMockAsset,
  createMockEntry,
  initTestConfig,
  setAssets,
  setEntries,
} from '$lib/test/config';

import AssetResultItem from './asset-result-item.svelte';

describe('AssetResultItem', () => {
  test('shows the asset with its folder, and opens it', async () => {
    window.location.hash = '#/search/photo';

    const { container } = await render(AssetResultItem, {
      asset: createMockAsset({ name: 'photo.png' }),
    });

    expect(container.querySelector('.collection')).toHaveTextContent('Global Assets');
    expect(container.querySelector('.title')).toHaveTextContent('photo.png');

    await page.getByRole('row').click();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/photo.png');
  });

  test('shows the entry text the asset is found by', async () => {
    await initTestConfig({
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title' }, { name: 'cover', widget: 'image' }],
        },
      ],
    });

    const asset = createMockAsset({ name: 'photo.png' });

    setAssets([asset]);
    setEntries([
      createMockEntry({
        slug: 'barn',
        content: { _default: { title: 'The Old Barn', cover: '/uploads/photo.png' } },
      }),
    ]);
    searchTerms.current = 'barn';

    const { container } = await render(AssetResultItem, { asset });

    expect(container.querySelector('.match')).toHaveTextContent('The Old Barn');

    searchTerms.current = '';
    setEntries([]);
  });
});
