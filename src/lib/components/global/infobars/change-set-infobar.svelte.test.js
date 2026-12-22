import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { goto, selectedPageName } from '$lib/services/app/navigation';
import { changeSet, switchChangeSet } from '$lib/services/backends/branch-selection';

import ChangeSetInfobar from './change-set-infobar.svelte';

vi.mock('$lib/services/app/navigation', async (importOriginal) => ({
  ...(await importOriginal()),
  goto: vi.fn(),
}));
vi.mock('$lib/services/backends/branch-selection', async (importOriginal) => ({
  ...(await importOriginal()),
  switchChangeSet: vi.fn(),
}));

vi.mock('$lib/services/workflow', async (importOriginal) => ({
  ...(await importOriginal()),
  workflowDataReady: { current: true },
}));

describe('ChangeSetInfobar', () => {
  afterEach(() => {
    changeSet.current = undefined;
    selectedPageName.current = '';
    globalThis.history.replaceState(null, '', globalThis.location.pathname);
  });

  test('is absent outside a change set', async () => {
    await render(ChangeSetInfobar);

    await expect.element(page.getByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
  });

  test('links to the review and leaves the set', async () => {
    changeSet.current = { id: 'spring', branch: 'cms/=changes/spring' };
    await render(ChangeSetInfobar);

    await expect.element(page.getByText('change set', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Review' }).click();
    expect(goto).toHaveBeenCalledWith('/workflow');
    await page.getByRole('button', { name: 'Leave' }).click();
    expect(switchChangeSet).toHaveBeenCalled();
  });

  test('is left out on the Workflow page, which shows the review', async () => {
    changeSet.current = { id: 'spring', branch: 'cms/=changes/spring' };
    selectedPageName.current = 'workflow';
    await render(ChangeSetInfobar);

    await expect.element(page.getByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
  });
});
