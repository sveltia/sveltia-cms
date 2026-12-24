/* eslint-disable jsdoc/require-jsdoc */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getUnmovedEntry } from '$lib/services/workflow/recheck';

import { createBoardActions } from './board-actions.svelte';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => `message:${key}`) }));
vi.mock('$lib/services/workflow/errors', () => ({
  getWorkflowErrorMessage: vi.fn((_ex, key) => `failure:${key}`),
}));
vi.mock('$lib/services/workflow/recheck', () => ({ getUnmovedEntry: vi.fn() }));

const messages = { info: 'info_key', success: 'success_key', error: 'error_key' };

describe('createBoardActions', () => {
  /** @type {import('vitest').MockInstance} */
  let logError;

  beforeEach(() => {
    logError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('starts with no toast and nothing busy', () => {
    const actions = createBoardActions();

    expect(actions.toastStatus).toBe('info');
    expect(actions.toastMessage).toBe('');
    expect(actions.showToast).toBe(false);
    expect(actions.busyBranches).toEqual([]);
  });

  test('shows a message, which can be dismissed', () => {
    const actions = createBoardActions();

    actions.notify('error', 'Oops');
    expect(actions.toastStatus).toBe('error');
    expect(actions.toastMessage).toBe('Oops');
    expect(actions.showToast).toBe(true);

    actions.showToast = false;
    expect(actions.showToast).toBe(false);
  });

  test('keeps the state of each instance apart', () => {
    const actions = createBoardActions();

    createBoardActions().notify('success', 'Done');
    expect(actions.toastMessage).toBe('');
  });

  test('reports the progress and success of a request, showing a dismissed toast again', async () => {
    const actions = createBoardActions();
    const { promise, resolve } = Promise.withResolvers();
    const onSettled = vi.fn();
    const report = actions.reportRequest(promise, messages, onSettled);

    expect(actions.toastStatus).toBe('info');
    expect(actions.toastMessage).toBe('message:info_key');
    actions.showToast = false;

    resolve(undefined);
    await report;

    expect(actions.toastStatus).toBe('success');
    expect(actions.toastMessage).toBe('message:success_key');
    expect(actions.showToast).toBe(true);
    expect(onSettled).toHaveBeenCalledOnce();
    expect(logError).not.toHaveBeenCalled();
  });

  test('reports and logs a failed request with the `error` message by default', async () => {
    const actions = createBoardActions();
    const error = new Error('failed');
    const onSettled = vi.fn();

    await actions.reportRequest(Promise.reject(error), messages, onSettled);

    expect(actions.toastStatus).toBe('error');
    expect(actions.toastMessage).toBe('message:error_key');
    expect(logError).toHaveBeenCalledWith(error);
    expect(onSettled).toHaveBeenCalledOnce();
  });

  test('marks the branch as busy until its action has succeeded', async () => {
    const actions = createBoardActions();
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();
    const getErrorMessage = vi.fn();
    const firstRun = actions.runAction('a', first.promise, messages, getErrorMessage);
    const secondRun = actions.runAction('b', second.promise, messages, getErrorMessage);

    expect(actions.busyBranches).toEqual(['a', 'b']);

    first.resolve(undefined);
    await firstRun;
    expect(actions.busyBranches).toEqual(['b']);

    second.resolve(undefined);
    await secondRun;
    expect(actions.busyBranches).toEqual([]);
    expect(getErrorMessage).not.toHaveBeenCalled();
  });

  test('clears the busy state and reports the given message when an action fails', async () => {
    const actions = createBoardActions();
    const error = new Error('failed');
    const getErrorMessage = vi.fn(() => 'Refused');

    await actions.runAction('a', Promise.reject(error), messages, getErrorMessage);

    expect(getErrorMessage).toHaveBeenCalledWith(error, 'error_key');
    expect(actions.toastStatus).toBe('error');
    expect(actions.toastMessage).toBe('Refused');
    expect(actions.busyBranches).toEqual([]);
  });

  describe('checkEntry()', () => {
    const entry = /** @type {any} */ ({ id: 'a', workflow: { pullRequest: { branch: 'a' } } });
    const current = /** @type {any} */ ({ id: 'a', current: true });
    const keys = { entry, blockedKey: 'blocked_key', failureKey: 'failure_key' };

    beforeEach(() => {
      vi.mocked(getUnmovedEntry).mockReturnValue(current);
    });

    test('returns the current entry if it’s valid, keeping it busy meanwhile', async () => {
      const actions = createBoardActions();
      const { promise, resolve } = Promise.withResolvers();
      const check = actions.checkEntry({ ...keys, validate: () => promise });

      expect(actions.busyBranches).toEqual(['a']);
      // Another action on the entry settling in the meantime doesn’t end the busy state
      await actions.runAction('a', Promise.resolve(), messages, () => '');
      expect(actions.busyBranches).toEqual(['a']);

      actions.showToast = false;
      resolve(true);
      expect(await check).toBe(current);
      expect(getUnmovedEntry).toHaveBeenCalledWith(entry);
      expect(actions.busyBranches).toEqual([]);
      expect(actions.showToast).toBe(false);
    });

    test('says so if the entry is invalid', async () => {
      const actions = createBoardActions();

      expect(await actions.checkEntry({ ...keys, validate: async () => false })).toBeUndefined();
      expect(actions.toastStatus).toBe('error');
      expect(actions.toastMessage).toBe('message:blocked_key');
    });

    test.each([true, false])('drops an outdated action silently (valid: %s)', async (valid) => {
      const actions = createBoardActions();

      vi.mocked(getUnmovedEntry).mockReturnValue(undefined);
      expect(await actions.checkEntry({ ...keys, validate: async () => valid })).toBeUndefined();
      expect(actions.showToast).toBe(false);
    });

    test('reports and logs a failed validation', async () => {
      const actions = createBoardActions();
      const error = new Error('failed');

      expect(
        await actions.checkEntry({ ...keys, validate: () => Promise.reject(error) }),
      ).toBeUndefined();
      expect(logError).toHaveBeenCalledWith(error);
      expect(actions.toastMessage).toBe('failure:failure_key');
      expect(actions.busyBranches).toEqual([]);
    });
  });
});
