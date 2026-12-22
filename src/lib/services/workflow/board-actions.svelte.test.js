import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createBoardActions } from './board-actions.svelte';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => `message:${key}`) }));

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
});
