import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getBackups } from '$lib/services/contents/draft/backup/storage';
import { initTestConfig, setEntries } from '$lib/test/config';

import SitePanel from './site-panel.svelte';

vi.mock('$lib/services/contents/draft/backup/storage', async (importOriginal) => ({
  ...(await importOriginal()),
  getBackups: vi.fn(async () => []),
}));

const fields = [{ name: 'title', widget: 'string' }];

describe('SitePanel', () => {
  beforeEach(async () => {
    await initTestConfig({
      singletons: [
        { name: 'about', label: 'About', file: 'data/about.yml', fields },
        { name: 'site', label: 'Site Info', file: 'data/site.yml', fields, admin: true },
      ],
    });
    setEntries([]);
    window.location.hash = '#/admin/site';
  });

  test('lists the singletons with the `admin` option, and opens one', async () => {
    await render(SitePanel, { title: 'Site Settings' });

    const grid = page.getByRole('main', { name: 'Site Settings' }).getByRole('grid', {
      name: 'Files',
    });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    await grid.getByRole('row').click();
    await expect.poll(() => window.location.hash).toBe('#/collections/_singletons/entries/site');
  });

  test('marks a file with edits that are only kept in this browser', async () => {
    vi.mocked(getBackups).mockResolvedValue([
      /** @type {any} */ ({ collectionName: '_singletons', slug: 'site', timestamp: new Date() }),
    ]);

    await render(SitePanel, { title: 'Site Settings' });

    await expect
      .element(page.getByRole('grid', { name: 'Files' }).getByRole('row'))
      .toMatchTextContent(/Site Info\s+Not Saved/);
  });
});
