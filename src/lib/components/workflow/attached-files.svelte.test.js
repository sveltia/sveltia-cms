import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { allAssets } from '$lib/services/assets/state';
import { createMockAsset, createMockWorkflowEntry, initTestConfig } from '$lib/test/config';

import AttachedFiles from './attached-files.svelte';

describe('AttachedFiles', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  afterEach(() => {
    allAssets.current = [];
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

  test('renders nothing without files', async () => {
    const { container } = await render(AttachedFiles, { entry: createMockWorkflowEntry() });

    expect(container.querySelector('.attached-files')).toBeNull();
  });
});
