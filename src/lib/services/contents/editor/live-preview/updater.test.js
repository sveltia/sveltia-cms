import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { UPDATE_DELAY } from '$lib/services/contents/editor/live-preview/constants';
import { getPreviewData } from '$lib/services/contents/editor/live-preview/draft-data';
import { trackDraft } from '$lib/services/contents/editor/live-preview/track.svelte';
import { createPreviewUpdater } from '$lib/services/contents/editor/live-preview/updater';

vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: vi.fn(),
}));
vi.mock('$lib/services/contents/editor/live-preview/track.svelte', () => ({
  trackDraft: vi.fn(),
}));

describe('createPreviewUpdater()', () => {
  const draft = /** @type {any} */ ({ id: 'draft' });
  const data = /** @type {any} */ ({ url: '/posts/a', path: 'posts/a.md' });
  const show = vi.fn();
  const onError = vi.fn();

  /**
   * Create an updater.
   * @param {object} [overrides] Arguments to replace.
   * @returns {ReturnType<typeof createPreviewUpdater>} Updater.
   */
  const create = (overrides) =>
    createPreviewUpdater({
      getDraft: () => draft,
      getLocale: () => 'en',
      isReady: () => true,
      show,
      onError,
      ...overrides,
    });

  /**
   * Wait for the scheduled update.
   * @returns {Promise<any>} Promise.
   */
  const wait = () => vi.advanceTimersByTimeAsync(UPDATE_DELAY);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getPreviewData).mockResolvedValue(data);
    show.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('shows the draft once the edits pause', async () => {
    const updater = create();

    updater.schedule();
    updater.schedule();
    expect(getPreviewData).not.toHaveBeenCalled();
    await wait();
    expect(getPreviewData).toHaveBeenCalledExactlyOnceWith({ draft, locale: 'en' });
    expect(show).toHaveBeenCalledExactlyOnceWith({ draft, data, isLatest: expect.any(Function) });
    expect(onError).not.toHaveBeenCalled();
  });

  test('tracks the draft', async () => {
    create().follow();
    expect(trackDraft).toHaveBeenCalledExactlyOnceWith(draft);
    await wait();
    expect(show).toHaveBeenCalledOnce();
  });

  test('does nothing without a draft or a frame', async () => {
    create({ getDraft: () => null }).follow();
    create({ isReady: () => false }).schedule();
    await wait();
    expect(trackDraft).not.toHaveBeenCalled();
    expect(getPreviewData).not.toHaveBeenCalled();
  });

  test('says that the page has no URL yet', async () => {
    vi.mocked(getPreviewData).mockResolvedValue({ ...data, url: undefined });
    create().schedule();
    await wait();
    expect(onError).toHaveBeenCalledExactlyOnceWith({ code: 'no-url' });
    expect(show).not.toHaveBeenCalled();
  });

  test('drops an update overtaken by another', async () => {
    /** @type {PromiseWithResolvers<any>} */
    const slow = Promise.withResolvers();
    const updater = create();

    vi.mocked(getPreviewData).mockReturnValueOnce(slow.promise);
    updater.schedule();
    await wait();
    updater.schedule();
    await wait();
    slow.resolve({ ...data, url: undefined });
    await wait();
    expect(show).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    expect(show.mock.calls[0][0].isLatest()).toBe(true);
  });

  test('drops the scheduled update and the one being made when stopped', async () => {
    /** @type {PromiseWithResolvers<any>} */
    const slow = Promise.withResolvers();
    const updater = create();

    vi.mocked(getPreviewData).mockReturnValueOnce(slow.promise);
    updater.schedule();
    await wait();
    updater.schedule();
    updater.stop();
    slow.resolve(data);
    await wait();
    expect(getPreviewData).toHaveBeenCalledOnce();
    expect(show).not.toHaveBeenCalled();
  });

  test('reports an error, unless the update is no longer the latest', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const updater = create();

    show.mockRejectedValue(new Error('broken'));
    updater.schedule();
    await wait();
    expect(onError).toHaveBeenCalledExactlyOnceWith({ code: 'render-failed', message: 'broken' });

    /** @type {PromiseWithResolvers<any>} */
    const slow = Promise.withResolvers();

    show.mockReturnValue(slow.promise);
    updater.schedule();
    await wait();
    updater.stop();
    slow.reject(new Error('late'));
    await wait();
    expect(log).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledOnce();
  });
});
