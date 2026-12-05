import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { pendingConfigStatus } from '$lib/services/config/pending';

import PendingConfigInfobar from './pending-config-infobar.svelte';

describe('PendingConfigInfobar', () => {
  afterEach(() => {
    pendingConfigStatus.current = 'none';
  });

  test('shows nothing without a pending configuration', async () => {
    const { container } = await render(PendingConfigInfobar, {});

    expect(container.querySelector('.infobar')).toBeNull();
  });

  test('tells that the saved configuration is used until it’s deployed', async () => {
    pendingConfigStatus.current = 'pending';
    await render(PendingConfigInfobar, {});

    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/are used in this browser until they’re deployed to the site/);
  });

  test('tells that a saved configuration changing the backend is used once deployed', async () => {
    pendingConfigStatus.current = 'waiting';
    await render(PendingConfigInfobar, {});

    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/include the backend options, so they’ll be used once they’re deployed/);
  });

  test('warns that the saved configuration is no longer used', async () => {
    pendingConfigStatus.current = 'discarded';
    await render(PendingConfigInfobar, {});

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/so your changes are no longer used/);
  });

  test('warns that the saved configuration has errors', async () => {
    pendingConfigStatus.current = 'failed';
    await render(PendingConfigInfobar, {});

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/have errors, so they’re no longer used/);
  });

  test('follows the status as it changes', async () => {
    const { container } = await render(PendingConfigInfobar, {});

    pendingConfigStatus.current = 'pending';
    await expect.element(page.getByRole('status')).toMatchTextContent(/until they’re deployed/);
    pendingConfigStatus.current = 'none';
    await expect.poll(() => container.querySelector('.infobar')).toBeNull();
  });
});
