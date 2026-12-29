import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';

import ReviewForm from './review-form.svelte';

describe('ReviewForm', () => {
  test('writes the summary, without a comment on the whole if there’s no file for it', async () => {
    const draft = new ReviewDraft();

    await render(ReviewForm, { draft });

    await page.getByRole('textbox', { name: 'Summary' }).fill('Fine');
    expect(draft.summary).toBe('Fine');
    expect(page.getByRole('button').query()).toBeNull();
    draft.error = 'Failed';
    await expect.element(page.getByRole('alert')).toHaveTextContent('Failed');
  });
});
