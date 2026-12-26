import { afterEach, describe, expect, test, vi } from 'vitest';

import { createRequestSignal } from './signal';

describe('createRequestSignal()', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('aborts after 10 seconds, with or without a signal of the caller', () => {
    const timeout = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    const signals = [createRequestSignal(), createRequestSignal(new AbortController().signal)];

    expect(timeoutSpy.mock.calls).toEqual([[10000], [10000]]);
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);

    timeout.abort();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  });

  test('aborts along with the signal of the caller', () => {
    const controller = new AbortController();
    const signal = createRequestSignal(controller.signal);

    expect(signal.aborted).toBe(false);
    controller.abort();
    expect(signal.aborted).toBe(true);
  });
});
