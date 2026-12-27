import { describe, expect, test, vi } from 'vitest';

import { ReviewAction } from '$lib/services/workflow/reviews/action.svelte';

describe('workflow/reviews/action', () => {
  test('is busy until the action is done', async () => {
    const action = new ReviewAction();
    /** @type {PromiseWithResolvers<void>} */
    const { promise, resolve } = Promise.withResolvers();
    const result = action.run(() => promise, String);

    expect(action.busy).toBe(true);
    resolve();
    expect(await result).toBe(true);
    expect(action.busy).toBe(false);
    expect(action.error).toBe('');
  });

  test('keeps the message of a failure until the next run', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const action = new ReviewAction();
    const error = new Error('Boom');

    const result = await action.run(
      () => Promise.reject(error),
      (ex) => `Failed: ${/** @type {Error} */ (ex).message}`,
    );

    expect(result).toBe(false);
    expect(action.busy).toBe(false);
    expect(action.error).toBe('Failed: Boom');
    expect(consoleError).toHaveBeenCalledWith(error);

    await action.run(async () => undefined, String);
    expect(action.error).toBe('');
  });
});
