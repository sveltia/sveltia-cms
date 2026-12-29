import { describe, expect, test, vi } from 'vitest';

import { createTaskQueue } from './queue';

describe('createTaskQueue()', () => {
  test('runs queued tasks in order, even after one fails', async () => {
    const { run, wait } = createTaskQueue();
    /** @type {string[]} */
    const log = [];
    const resolvers = Promise.withResolvers();

    const first = run(async () => {
      await resolvers.promise;
      log.push('first');
      throw new Error('failed');
    });

    const second = run(async () => log.push('second'));
    const waiting = wait();

    expect(waiting).toBeInstanceOf(Promise);
    await vi.waitFor(() => expect(log).toEqual([]));
    resolvers.resolve(undefined);
    await expect(first).rejects.toThrow('failed');
    await expect(second).resolves.toBe(2);
    await waiting;
    expect(log).toEqual(['first', 'second']);
    expect(wait()).toBeUndefined();
  });

  test('keeps queues apart', async () => {
    const first = createTaskQueue();
    const second = createTaskQueue();
    const resolvers = Promise.withResolvers();
    const blocked = first.run(() => resolvers.promise);

    await expect(second.run(async () => 'done')).resolves.toBe('done');
    expect(first.wait()).toBeInstanceOf(Promise);
    resolvers.resolve('unblocked');
    await expect(blocked).resolves.toBe('unblocked');
  });
});
