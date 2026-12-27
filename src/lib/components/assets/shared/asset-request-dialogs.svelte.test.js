import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReview, setReviews } from '$lib/test/reviews';

import AssetRequestDialogs from './asset-request-dialogs.svelte';

describe('AssetRequestDialogs', () => {
  afterEach(() => {
    resetReviews();
  });

  test('warns of requested changes before publishing', async () => {
    setReviews(2, [createReview('Ann', 'changes_requested')]);
    await render(AssetRequestDialogs, {
      request: /** @type {any} */ ({
        branch: 'cms/=assets/aaaa1111',
        number: 2,
        files: [{ path: 'static/a.png' }],
      }),
      showPublish: true,
      onPublish: vi.fn(),
      onDiscard: vi.fn(),
    });

    await expect
      .element(page.getByRole('alertdialog').getByText(/requested changes/))
      .toBeVisible();
  });
});
