import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { switchChangeSet } from '$lib/services/backends/branch-selection';

import ChangeSetCard from './change-set-card.svelte';

vi.mock('$lib/services/backends/branch-selection', async (importOriginal) => ({
  ...(await importOriginal()),
  switchChangeSet: vi.fn(),
}));

const request = /** @type {any} */ ({
  branch: 'cms/=changes/spring-3f2a9c',
  title: 'Spring',
  status: 'draft',
  files: [{ path: 'a.md' }, { path: 'b.md' }],
  author: { name: 'Alex' },
  updatedDate: new Date(),
});

describe('ChangeSetCard', () => {
  afterEach(() => {
    globalThis.history.replaceState(null, '', globalThis.location.pathname);
  });

  test('shows the change set and opens it', async () => {
    await render(ChangeSetCard, { request });

    await expect.element(page.getByText('Spring', { exact: true })).toBeVisible();
    await expect.element(page.getByText('2 files')).toBeVisible();
    await expect.element(page.getByText('Alex')).toBeVisible();
    await page.getByRole('button', { name: 'Open \u2068Spring\u2069' }).click();

    expect(switchChangeSet).toHaveBeenCalledWith('spring-3f2a9c');
  });

  test('leaves out an unknown author', async () => {
    await render(ChangeSetCard, { request: { ...request, author: undefined } });

    await expect.element(page.getByText('Alex')).not.toBeInTheDocument();
  });
});
