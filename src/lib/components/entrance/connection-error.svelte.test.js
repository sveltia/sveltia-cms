import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { setOnline } from '$lib/test/connectivity';

import ConnectionError from './connection-error.svelte';

describe('ConnectionError', () => {
  afterEach(() => {
    setOnline(true);
  });

  test('tries again on request and once back online', async () => {
    const onRetry = vi.fn();

    const { rerender, unmount } = await render(ConnectionError, {
      message: 'You’re offline.',
      onRetry,
    });

    await expect.element(page.getByRole('alert')).toHaveTextContent('You’re offline.');
    await page.getByRole('button', { name: 'Try Again' }).click();
    expect(onRetry).toHaveBeenCalledOnce();

    setOnline(false);
    expect(onRetry).toHaveBeenCalledOnce();
    setOnline(true);
    expect(onRetry).toHaveBeenCalledTimes(2);

    await rerender({ autoRetry: false });
    setOnline(false);
    setOnline(true);
    expect(onRetry).toHaveBeenCalledTimes(2);
    await rerender({ autoRetry: true });

    await unmount();
    setOnline(false);
    setOnline(true);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
});
