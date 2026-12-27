import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createDebouncer } from '$lib/services/contents/editor/live-preview/debounce';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createDebouncer()', () => {
  test('runs the task once the calls have stopped', () => {
    const task = vi.fn();
    const debouncer = createDebouncer(task);

    debouncer.schedule();
    vi.advanceTimersByTime(100);
    debouncer.schedule();
    vi.advanceTimersByTime(149);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledTimes(1);
  });

  test('forgets a scheduled run', () => {
    const task = vi.fn();
    const debouncer = createDebouncer(task, 10);

    debouncer.schedule();
    debouncer.cancel();
    vi.advanceTimersByTime(20);
    expect(task).not.toHaveBeenCalled();
  });
});
