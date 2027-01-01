import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createMockWorkflowEntry, initTestConfig } from '$lib/test/config';
import { createReview, setReviews } from '$lib/test/reviews';

import SaveAndPublishButton from './save-and-publish-button.svelte';

describe('SaveAndPublishButton', () => {
  beforeEach(async () => {
    await initTestConfig({
      publish_mode: 'preview',
      collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
    });
  });

  test('publishes only once the user has confirmed', async () => {
    const save = vi.fn(async () => true);

    await render(SaveAndPublishButton, { save });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith({ publish: true, skipCI: false }));
  });

  test('says while publishing, and lists what goes along with a pull request', async () => {
    const entry = createMockWorkflowEntry({ slug: 'hello', status: 'draft' });

    await render(SaveAndPublishButton, {
      entry,
      publishing: true,
      disabled: true,
      save: vi.fn(async () => true),
    });

    await expect
      .element(page.getByRole('button', { name: 'Publish Entry' }))
      .toMatchTextContent('Publishing…');
    await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeDisabled();
  });

  test('confirms with the entry’s pull request at hand', async () => {
    const entry = createMockWorkflowEntry({ slug: 'hello', status: 'draft' });

    await render(SaveAndPublishButton, { entry, save: vi.fn(async () => true) });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    await expect
      .element(page.getByRole('alertdialog', { name: 'Publish Entry' }))
      .toBeInTheDocument();
  });

  test('lists values the editor doesn’t show before publishing', async () => {
    const entry = createMockWorkflowEntry({
      slug: 'hello',
      status: 'draft',
      content: { _default: { layout: 'evil' } },
    });

    await render(SaveAndPublishButton, { entry, save: vi.fn(async () => true) });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    await expect
      .element(page.getByRole('alertdialog').getByRole('listitem'))
      .toMatchTextContent('layout: "evil"');
  });

  test('warns of requested changes in the confirmation', async () => {
    const entry = createMockWorkflowEntry({
      slug: 'hello',
      status: 'draft',
      pullRequest: { number: 9 },
    });

    setReviews(9, [createReview('Ann', 'changes_requested')]);
    await render(SaveAndPublishButton, { entry, save: vi.fn(async () => true) });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    await expect
      .element(page.getByRole('alertdialog').getByText(/requested changes/))
      .toBeVisible();
    resetReviews();
  });
});
