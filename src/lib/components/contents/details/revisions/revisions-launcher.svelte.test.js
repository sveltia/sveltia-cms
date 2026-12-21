import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
import { createMockEntry, initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import RevisionsLauncher from './revisions-launcher.svelte';

vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({
  fetchRevision: vi.fn(async () => ({
    entry: createMockEntry({ slug: 'hello', content: { _default: { title: 'Old' } } }),
    files: {},
    deleted: false,
    unparsable: false,
  })),
}));

const fields = [{ name: 'title', widget: 'string' }];
const commits = [{ sha: 'c1', message: 'Create', authorName: 'Ada', date: new Date() }];

/**
 * Render the launcher for an entry.
 * @returns {Promise<any>} The component, which has the `open` method.
 */
const renderLauncher = async () => {
  const entry = createMockEntry({ slug: 'hello', content: { _default: { title: 'Old' } } });

  const draft = createMockDraft({
    fields,
    values: { _default: { title: 'Old' } },
    draft: { isNew: false, originalEntry: entry },
  });

  const { component } = await renderWithDraft(RevisionsLauncher, { draft });

  return component;
};

describe('RevisionsLauncher', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  test('opens the dialog once it has been loaded', async () => {
    const launcher = await renderLauncher();

    expect(await launcher.open({ commits, sha: 'c1' })).toBe(true);
    await expect.element(page.getByRole('dialog', { name: /Revisions of/ })).toBeVisible();
  });

  test('logs a failure to load the dialog', async () => {
    const error = new Error('Failed to load the revisions chunk.');
    const load = vi.spyOn(revisionsChunk, 'load').mockRejectedValueOnce(error);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const launcher = await renderLauncher();

      expect(await launcher.open({ commits })).toBe(false);
      expect(consoleError).toHaveBeenCalledWith(error);
    } finally {
      load.mockRestore();
      consoleError.mockRestore();
    }
  });
});
