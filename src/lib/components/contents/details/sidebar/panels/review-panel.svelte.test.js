import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { workflowServices } from '$lib/services/workflow/backend';
import { initTestConfig } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';
import { addEntry, createDraft, reviewConfig } from '$lib/test/review-ui';

import ReviewPanel from './review-panel.svelte';

vi.mock('$lib/services/workflow/operations', () => ({ loadReviewActivity: vi.fn() }));

describe('ReviewPanel', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
  });

  // First, as the chunk stays loaded once it has been
  test('says it’s loading until the chunk is there', async () => {
    const load = vi
      .spyOn(workflowServices, 'load')
      .mockReturnValue(/** @type {any} */ (new Promise(() => {})));

    await renderWithDraft(ReviewPanel, { draft: createDraft(addEntry()) });

    await expect.element(page.getByRole('group', { name: 'Review' })).toBeInTheDocument();
    await expect.element(page.getByText('Loading…')).toBeInTheDocument();
    load.mockRestore();
  });

  test('shows the content from the chunk', async () => {
    await renderWithDraft(ReviewPanel, { draft: createDraft(addEntry()) });

    await expect.element(page.getByRole('button', { name: 'Review' })).toBeVisible();
  });
});
