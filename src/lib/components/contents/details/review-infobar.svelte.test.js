import { beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';

import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';
import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { initTestConfig, setEntries } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';
import {
  addEntry,
  createDraft,
  createItem,
  publishedEntry,
  reviewConfig,
  setActivity,
} from '$lib/test/review-ui';

import ReviewInfobar from './review-infobar.svelte';

/**
 * Render the infobar.
 * @param {Record<string, any>} [draftProps] Draft properties.
 * @returns {Promise<any>} Result.
 */
const renderInfobar = (draftProps = {}) =>
  renderWithDraft(ReviewInfobar, { draft: createDraft(addEntry(), draftProps) });

describe('ReviewInfobar', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    setEntries([publishedEntry]);
    user.account = /** @type {any} */ ({ login: 'bob' });
    env.isSmallScreen = false;
    reviewActivities.current = {};
    reviewStates.current = {};
  });

  test('says who asked for changes, with a way to the Review panel', async () => {
    setActivity({
      reviews: [createItem('r1', { verdict: 'changes_requested', commitSHA: 'abc' })],
    });
    await renderInfobar();

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/Jane Doe.* requested changes\./);
    await page.getByRole('button', { name: 'View Review' }).click();
    expect(entryEditorSettings.current?.sidebarPanel).toBe('review');
  });

  test('adds that the entry has been updated since', async () => {
    setActivity({
      reviews: [
        createItem('r1', {
          verdict: 'changes_requested',
          body: '<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"old"} -->',
        }),
      ],
    });
    await renderInfobar();

    await expect.element(page.getByRole('alert')).toMatchTextContent(/updated since/);
  });

  test('shows nothing without a change request, or for a new entry', async () => {
    setActivity({ reviews: [createItem('r1', { verdict: 'approved' })] });
    await renderInfobar();
    await renderInfobar({ isNew: true });
    await renderWithDraft(ReviewInfobar, { draft: /** @type {any} */ (null) });

    expect(page.getByRole('alert').query()).toBeNull();
  });
});
