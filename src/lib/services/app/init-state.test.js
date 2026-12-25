import { describe, expect, test, vi } from 'vitest';

import { isCmsInitialized, runExclusively, setCmsInitialized, waitForTasks } from './init-state';

describe('init state', () => {
  test('remembers that the CMS has been initialized', () => {
    expect(isCmsInitialized()).toBe(false);
    setCmsInitialized();
    expect(isCmsInitialized()).toBe(true);
  });

  test('runs queued tasks in order, even after one fails', async () => {
    /** @type {string[]} */
    const log = [];
    const resolvers = Promise.withResolvers();

    const first = runExclusively(async () => {
      await resolvers.promise;
      log.push('first');
      throw new Error('failed');
    });

    const second = runExclusively(async () => log.push('second'));
    const waiting = waitForTasks();

    expect(waiting).toBeInstanceOf(Promise);
    await vi.waitFor(() => expect(log).toEqual([]));
    resolvers.resolve(undefined);
    await expect(first).rejects.toThrow('failed');
    await second;
    await waiting;
    expect(log).toEqual(['first', 'second']);
    expect(waitForTasks()).toBeUndefined();
  });
});
