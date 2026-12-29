import { tick } from 'svelte';
import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { reviewNotice } from '$lib/services/workflow/reviews/state';
import { waitForToastsToHide } from '$lib/test/toast';

import ReviewNoticeToast from './review-notice-toast.svelte';

const KEY = 'workflow.review.approval_failed';

describe('ReviewNoticeToast', () => {
  afterEach(() => {
    reviewNotice.current = undefined;
  });

  test('shows nothing without a notice', async () => {
    const { container } = await render(ReviewNoticeToast, {});

    await tick();
    expect(container.children).toHaveLength(0);
  });

  test('shows a notice, then forgets it, and shows it again when raised again', async () => {
    await render(ReviewNoticeToast, {});
    reviewNotice.current = { key: KEY };

    await expect.element(page.getByRole('alert')).toMatchTextContent(/couldn’t be recorded/);
    expect(reviewNotice.current).toBeUndefined();
    await waitForToastsToHide();

    reviewNotice.current = { key: KEY };
    await expect.element(page.getByRole('alert')).toMatchTextContent(/couldn’t be recorded/);
    expect(reviewNotice.current).toBeUndefined();
    await waitForToastsToHide();
  }, 30000);
});
