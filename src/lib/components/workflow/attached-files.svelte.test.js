import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { allEntries } from '$lib/services/contents';
import { createMockAsset, createMockWorkflowEntry, initTestConfig } from '$lib/test/config';

import AttachedFiles from './attached-files.svelte';

describe('AttachedFiles', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  afterEach(() => {
    allAssets.current = [];
    allEntries.current = [];
    assetMetadataFiles.current = [];
  });

  test('lists the new and replaced files', async () => {
    allAssets.current = [createMockAsset({ name: 'logo.png' })];

    await render(AttachedFiles, {
      entry: createMockWorkflowEntry({
        pullRequest: {
          files: [
            { path: 'content/posts/hello.md', deleted: false },
            { path: 'static/uploads/photo.png', deleted: false },
            { path: 'static/uploads/logo.png', deleted: false },
          ],
        },
      }),
    });

    const list = page.getByRole('list', {
      name: 'These files will be published along with the entry:',
    });

    await expect
      .element(list.getByRole('listitem').nth(0))
      .toHaveTextContent('static/uploads/logo.png Replaces the published file');
    await expect
      .element(list.getByRole('listitem').nth(1))
      .toHaveTextContent('static/uploads/photo.png New');
    expect(list.getByRole('listitem').elements()).toHaveLength(2);
  });

  test('says what happens to the details of a file', async () => {
    const path = '.sveltia/media/static/uploads';

    assetMetadataFiles.current = /** @type {any[]} */ ([
      { path: `${path}/b.png.json` },
      { path: `${path}/c.png.json` },
    ]);

    await render(AttachedFiles, {
      entry: createMockWorkflowEntry({
        pullRequest: {
          files: [
            { path: `${path}/a.png.json`, deleted: false },
            { path: `${path}/b.png.json`, deleted: false },
            { path: `${path}/c.png.json`, deleted: true },
          ],
        },
      }),
    });

    const items = page.getByRole('listitem');

    await expect.element(items.nth(0)).toHaveTextContent('static/uploads/a.png File details added');
    await expect
      .element(items.nth(1))
      .toHaveTextContent('static/uploads/b.png File details changed');
    await expect
      .element(items.nth(2))
      .toHaveTextContent('static/uploads/c.png File details removed');
  });

  test('lists the companion entries, new or changed', async () => {
    /**
     * Create an entry.
     * @param {string} slug Slug.
     * @returns {any} Entry.
     */
    const createEntry = (slug) => ({
      id: slug,
      slug,
      subPath: slug,
      locales: { _default: { slug, path: `content/pages/${slug}.md`, content: {} } },
    });

    const entry = createMockWorkflowEntry();

    allEntries.current = [createEntry('about')];
    entry.workflow.companions = [
      { collectionName: 'pages', entry: createEntry('about'), edited: true },
      { collectionName: 'pages', entry: createEntry('new') },
    ];

    await render(AttachedFiles, { entry });

    const list = page.getByRole('list', {
      name: 'These entries will be published along with the entry:',
    });

    await expect
      .element(list.getByRole('listitem').nth(0))
      .toHaveTextContent('about Changed content/pages/about.md');
    await expect
      .element(list.getByRole('listitem').nth(1))
      .toHaveTextContent('new New content/pages/new.md');
  });

  test('lists companion entries sharing a file', async () => {
    const entry = createMockWorkflowEntry();

    entry.workflow.companions = ['0', '1'].map((slug) => ({
      collectionName: 'links',
      entry: /** @type {any} */ ({
        id: slug,
        slug,
        subPath: slug,
        locales: { _default: { slug, path: 'data/links.yaml', content: {} } },
      }),
    }));

    await render(AttachedFiles, { entry });
    await expect
      .element(page.getByRole('listitem').nth(1))
      .toHaveTextContent('1 New data/links.yaml');
  });

  test('renders nothing without files', async () => {
    const { container } = await render(AttachedFiles, { entry: createMockWorkflowEntry() });

    expect(container.querySelector('.attached-files')).toBeNull();
  });
});
