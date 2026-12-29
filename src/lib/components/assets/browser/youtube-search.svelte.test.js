import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  searchYouTubeVideos,
  YouTubeSearchError,
} from '$lib/services/integrations/media-libraries/youtube/search';
import { prefs } from '$lib/services/user/prefs.svelte';

import YouTubeSearch from './youtube-search.svelte';

vi.mock('$lib/services/integrations/media-libraries/youtube/search', { spy: true });

const query = page.getByRole('textbox', { name: 'Search terms' });
const keyInput = page.getByRole('textbox', { name: '\u2068YouTube\u2069 API Key' });
const searchButton = page.getByRole('button', { name: 'Search', exact: true });
const saveButton = page.getByRole('button', { name: 'Save' });
const moreButton = page.getByRole('button', { name: 'Load More' });
const alert = page.getByRole('alert');
const status = page.getByRole('status');

/**
 * Make a result.
 * @param {string} id Video ID.
 * @param {Record<string, string>} [props] Other properties.
 * @returns {any} Result.
 */
const result = (id, props = {}) => ({
  id,
  title: `Title ${id}`,
  channelTitle: 'Channel',
  publishedAt: '2026-01-02T12:00:00Z',
  ...props,
});

const A = 'aaaaaaaaaa1';
const B = 'bbbbbbbbbb2';
/**
 * Get the option of a result.
 * @param {string} id Video ID.
 * @returns {any} Locator.
 */
const option = (id) => page.getByRole('option', { name: `Title ${id}` });

/**
 * Run a search.
 * @param {string} [terms] Search terms.
 */
const searchFor = async (terms = 'cats') => {
  await query.fill(terms);
  await searchButton.click();
};

describe('YouTubeSearch', () => {
  beforeEach(() => {
    prefs.apiKeys = { youtube: 'my-key' };
    vi.mocked(searchYouTubeVideos).mockReset();
  });

  test('asks for an API key without one, and takes it', async () => {
    prefs.apiKeys = {};
    await render(YouTubeSearch, { onPick: vi.fn() });

    await expect.element(page.getByRole('link', { name: 'Get an API key' })).toBeInTheDocument();
    await expect.element(query).not.toBeInTheDocument();
    await expect.element(saveButton).toBeDisabled();
    await keyInput.fill('  ');
    await userEvent.keyboard('{Enter}');
    expect(prefs.apiKeys?.youtube).toBeUndefined();

    await keyInput.fill(' AIza-key ');
    await userEvent.keyboard('{Enter}');
    expect(prefs.apiKeys?.youtube).toBe('AIza-key');
    await expect.element(query).toBeInTheDocument();
  });

  test('links to the terms and the privacy policy', async () => {
    await render(YouTubeSearch, { onPick: vi.fn() });

    await expect
      .element(page.getByRole('link', { name: 'YouTube Terms of Service' }))
      .toHaveAttribute('href', 'https://www.youtube.com/t/terms');
    await expect
      .element(page.getByRole('link', { name: 'Google Privacy Policy' }))
      .toHaveAttribute('href', 'https://policies.google.com/privacy');
  });

  test('searches only on request, and lists the results as they are', async () => {
    vi.mocked(searchYouTubeVideos).mockResolvedValue({
      videos: [result(B, { title: 'Title <b>', publishedAt: '' }), result(A)],
    });
    await render(YouTubeSearch, { onPick: vi.fn() });

    await expect.element(searchButton).toBeDisabled();
    await query.fill(' cats ');
    expect(searchYouTubeVideos).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByRole('region', { name: 'Results from YouTube' })).toBeVisible();
    await expect.element(page.getByRole('option').nth(0)).toHaveAccessibleName('Title <b>');
    await expect.element(option(A)).toBeInTheDocument();
    await expect.element(moreButton).not.toBeInTheDocument();
    expect(vi.mocked(searchYouTubeVideos).mock.calls[0][0]).toMatchObject({
      query: 'cats',
      apiKey: 'my-key',
      locale: 'en-US',
    });
  });

  test('says when nothing is found', async () => {
    vi.mocked(searchYouTubeVideos).mockResolvedValue({ videos: [] });
    await render(YouTubeSearch, { onPick: vi.fn() });
    await searchFor();
    await expect.element(status).toHaveTextContent('No videos found.');
  });

  test('loads more without repeating a video', async () => {
    vi.mocked(searchYouTubeVideos)
      .mockResolvedValueOnce({ videos: [result(A)], nextPageToken: 't2' })
      .mockResolvedValueOnce({ videos: [result(A), result(B)] });
    await render(YouTubeSearch, { onPick: vi.fn() });
    await searchFor();
    await moreButton.click();
    await expect.element(option(B)).toBeInTheDocument();
    expect(page.getByRole('option').elements()).toHaveLength(2);
    expect(vi.mocked(searchYouTubeVideos).mock.calls[1][0].pageToken).toBe('t2');
  });

  test('selects one video, or several', async () => {
    vi.mocked(searchYouTubeVideos).mockResolvedValue({ videos: [result(A), result(B)] });

    const onPick = vi.fn();
    const { rerender, unmount } = await render(YouTubeSearch, { onPick });

    await searchFor();
    await option(B).click();
    await expect.poll(() => onPick.mock.lastCall?.[0]).toEqual([B]);
    await rerender({ onPick, selectedIds: [B] });
    await option(A).click();
    await expect.poll(() => onPick.mock.calls.some(([ids]) => ids[0] === A)).toBe(true);

    await unmount();

    const multi = await render(YouTubeSearch, { onPick, multiple: true });

    await searchFor('dogs');
    await multi.rerender({ onPick, multiple: true, selectedIds: [B] });
    await option(A).click();
    await expect.poll(() => onPick.mock.lastCall?.[0]).toEqual([A, B]);
    await multi.rerender({ onPick, multiple: true, selectedIds: [A, B] });
    await option(A).click();
    await expect.poll(() => onPick.mock.lastCall?.[0]).toEqual([B]);
  });

  test('drops the picks on a new search', async () => {
    vi.mocked(searchYouTubeVideos).mockResolvedValue({ videos: [result(A)] });

    const onPick = vi.fn();

    await render(YouTubeSearch, { onPick, selectedIds: [A] });
    await searchFor();
    expect(onPick).toHaveBeenCalledWith([]);
  });

  test.each([
    ['quota', 'daily search quota'],
    ['not_enabled', 'isn’t enabled'],
    ['network', 'Couldn’t reach YouTube'],
    ['failed', 'The search failed'],
  ])('reports a %s error', async (reason, message) => {
    vi.mocked(searchYouTubeVideos).mockRejectedValue(
      new YouTubeSearchError(/** @type {any} */ (reason)),
    );
    await render(YouTubeSearch, { onPick: vi.fn() });
    await searchFor();
    await expect.element(alert).toMatchTextContent(message);
  });

  test('asks for a new key once rejected', async () => {
    vi.mocked(searchYouTubeVideos).mockRejectedValue(new YouTubeSearchError('invalid_key'));
    await render(YouTubeSearch, { onPick: vi.fn() });
    await searchFor();
    await expect.element(alert).toMatchTextContent('rejected the API key');
    await keyInput.fill('another');
    await saveButton.click();
    await expect.element(alert).not.toBeInTheDocument();
    await expect.element(query).toHaveValue('cats');
  });

  test('ignores a response after the panel is gone', async () => {
    const { promise, reject, resolve } = /** @type {PromiseWithResolvers<any>} */ (
      Promise.withResolvers()
    );

    vi.mocked(searchYouTubeVideos).mockReturnValueOnce(promise);

    const onPick = vi.fn();
    const { unmount } = await render(YouTubeSearch, { onPick });

    await searchFor();
    await expect.element(status).toHaveTextContent('Searching…');
    await unmount();
    expect(vi.mocked(searchYouTubeVideos).mock.calls[0][0].signal?.aborted).toBe(true);
    resolve({ videos: [] });
    reject(new Error('late'));
    expect(onPick).not.toHaveBeenCalled();
  });

  test('ignores a failure after the panel is gone', async () => {
    const { promise, reject } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(searchYouTubeVideos).mockReturnValueOnce(promise);

    const { unmount } = await render(YouTubeSearch, { onPick: vi.fn() });

    await searchFor();
    await unmount();
    reject(new Error('late'));
    await expect(promise).rejects.toThrow();
  });

  test('leaves Enter alone while an input method composes, or with nothing to search', async () => {
    await render(YouTubeSearch, { onPick: vi.fn() });
    await query.click();
    await userEvent.keyboard('{Enter}');
    await query.fill('cats');
    query
      .element()
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      );
    expect(searchYouTubeVideos).not.toHaveBeenCalled();
  });

  test('names a video without a title by its ID', async () => {
    vi.mocked(searchYouTubeVideos).mockResolvedValue({ videos: [result(A, { title: '' })] });
    await render(YouTubeSearch, { onPick: vi.fn() });
    await searchFor();
    await expect.element(page.getByRole('option', { name: A })).toBeInTheDocument();
  });
});
