import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';

vi.mock('$lib/services/app/dependencies', () => ({ loadChunk: vi.fn() }));
vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

/**
 * Get collectors holding the given messages.
 * @param {string[]} errors Errors.
 * @param {string[]} [warnings] Warnings.
 * @returns {any} Collectors.
 */
const getCollectors = (errors, warnings = []) => ({
  errors: new Set(errors),
  warnings: new Set(warnings),
});

describe('config messages', () => {
  /** @type {typeof import('./messages')} */
  let messages;

  beforeEach(async () => {
    vi.resetModules();
    messages = await import('./messages');
    vi.mocked(loadChunk).mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  test('lacks nothing where the strings aren’t split', () => {
    expect(messages.lacksConfigMessages(getCollectors(['a']))).toBe(false);
  });

  test('lacks the strings of messages in a build until they’re loaded', async () => {
    vi.stubEnv('VITE_SPLIT_STRINGS', 'true');

    expect(messages.lacksConfigMessages(getCollectors([]))).toBe(false);
    expect(messages.lacksConfigMessages(getCollectors(['a']))).toBe(true);
    expect(messages.lacksConfigMessages(getCollectors([], ['b']))).toBe(true);
    await expect(messages.loadConfigMessages()).resolves.toBe(true);
    expect(loadChunk).toHaveBeenCalledWith('config-messages');
    expect(messages.lacksConfigMessages(getCollectors(['a']))).toBe(false);
  });

  test('tells a failure to load, or a load taking too long', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('offline'));
    await expect(messages.loadConfigMessages()).resolves.toBe(false);

    vi.useFakeTimers();
    vi.mocked(loadChunk).mockReturnValueOnce(new Promise(() => {}));

    const result = messages.loadConfigMessages();

    await vi.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toBe(false);
  });

  test('replaces the messages without strings', () => {
    const collectors = getCollectors(['config.error.a'], ['config.warning.b']);

    messages.replaceUntranslatedMessages(collectors);
    expect([...collectors.errors]).toEqual(['config.error.details_unavailable']);
    expect(collectors.warnings.size).toBe(0);

    const warningsOnly = getCollectors([], ['config.warning.b']);

    messages.replaceUntranslatedMessages(warningsOnly);
    expect(warningsOnly.errors.size + warningsOnly.warnings.size).toBe(0);
  });
});
