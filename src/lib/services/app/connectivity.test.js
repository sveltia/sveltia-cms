// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  getConnectionErrorKey,
  getFailureMessage,
  offline,
  onReconnect,
} from '$lib/services/app/connectivity';
import { NetworkError } from '$lib/services/utils/networking';
import { setOnline } from '$lib/test/connectivity';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));

afterEach(() => {
  setOnline(true);
});

describe('offline', () => {
  test('follows the connection', () => {
    expect(offline.current).toBe(false);
    setOnline(false);
    expect(offline.current).toBe(true);
    setOnline(true);
    expect(offline.current).toBe(false);
  });
});

describe('onReconnect()', () => {
  test('calls the function once back online, until stopped', () => {
    /** @type {boolean[]} */
    const states = [];
    // The state is up to date by then
    const callback = vi.fn(() => void states.push(offline.current));
    const stop = onReconnect(callback);

    setOnline(false);
    expect(callback).not.toHaveBeenCalled();
    setOnline(true);
    expect(callback).toHaveBeenCalledOnce();
    expect(states).toEqual([false]);

    stop();
    setOnline(false);
    setOnline(true);
    expect(callback).toHaveBeenCalledOnce();
  });
});

describe('a page that was suspended', () => {
  test.each([
    ['shown again', () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))],
    ['restored', () => window.dispatchEvent(new Event('pageshow'))],
  ])('catches up with the connection once %s', (_, show) => {
    const callback = vi.fn();
    const stop = onReconnect(callback);

    setOnline(false);
    // Back online without an event
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    expect(offline.current).toBe(true);

    show();
    expect(offline.current).toBe(false);
    expect(callback).toHaveBeenCalledOnce();

    // Nothing has changed since
    show();
    expect(callback).toHaveBeenCalledOnce();
    stop();
  });
});

describe('getConnectionErrorKey()', () => {
  test('tells being offline from an unreachable server', () => {
    const error = new Error('saving_failed', { cause: new NetworkError('No answer') });

    expect(getConnectionErrorKey(error)).toBe('connection_error.unreachable');
    setOnline(false);
    expect(getConnectionErrorKey(error)).toBe('connection_error.offline');
  });

  test('leaves any other error alone, even while offline', () => {
    setOnline(false);
    expect(getConnectionErrorKey(new Error('Not Found'))).toBeUndefined();
    expect(getConnectionErrorKey(undefined)).toBeUndefined();
  });
});

describe('getFailureMessage()', () => {
  test('adds the reason, if any, to what has failed', () => {
    expect(getFailureMessage('delete_failed', undefined)).toBe('delete_failed');
    expect(getFailureMessage('delete_failed', 'connection_error.offline')).toBe(
      'delete_failed connection_error.offline',
    );
  });
});
