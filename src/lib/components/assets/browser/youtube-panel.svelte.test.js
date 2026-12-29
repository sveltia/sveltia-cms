import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
import { searchYouTubeVideos } from '$lib/services/integrations/media-libraries/youtube/search';
import { prefs } from '$lib/services/user/prefs.svelte';

import YouTubePanel from './youtube-panel.svelte';

vi.mock('$lib/services/integrations/media-libraries/youtube', { spy: true });
vi.mock('$lib/services/integrations/media-libraries/youtube/search', { spy: true });

const ID = 'dQw4w9WgXcQ';
const URL_VALUE = `https://www.youtube.com/watch?v=${ID}`;
const input = page.getByRole('textbox', { name: 'Paste a YouTube link or video ID:' });
const status = page.getByRole('status');
const card = page.getByRole('group');

/**
 * Stub the response of the lookup.
 * @param {any} info Information returned.
 */
const respond = (info) => {
  vi.mocked(fetchYouTubeVideoInfo).mockResolvedValue(info);
};

/**
 * Render the panel.
 * @param {Record<string, any>} [overrides] Props to override.
 * @returns {Promise<{ onSelect: any, unmount: () => any }>} Callback and a function to remove the
 * panel.
 */
const renderPanel = async (overrides = {}) => {
  const onSelect = vi.fn();
  const { unmount } = await render(YouTubePanel, { onSelect, ...overrides });

  return { onSelect, unmount };
};

describe('YouTubePanel', () => {
  afterEach(() => {
    vi.mocked(fetchYouTubeVideoInfo).mockReset();
  });

  test('selects a video in the format, and shows it', async () => {
    respond({ title: 'A title', authorName: 'A channel', thumbnailURL: '' });

    const { onSelect } = await renderPanel({ format: 'embed_url' });

    await input.fill(`https://youtu.be/${ID}?t=90`);
    await expect.element(card).toHaveAccessibleName('A title');
    await expect.element(card).toMatchTextContent('A channel');
    await expect.element(status).toHaveTextContent('The video is selected.');
    expect(onSelect).toHaveBeenLastCalledWith([
      { url: `https://www.youtube-nocookie.com/embed/${ID}?start=90` },
    ]);
  });

  test('takes a bare ID, and deselects once the input changes', async () => {
    respond({ title: '', authorName: '', thumbnailURL: '' });

    const { onSelect } = await renderPanel();

    await input.fill(ID);
    await expect.element(card).toHaveAccessibleName(ID);
    expect(onSelect).toHaveBeenLastCalledWith([{ url: URL_VALUE }]);

    await input.fill('https://example.com/');
    await expect.element(status).toHaveTextContent('This isn’t a YouTube video link or ID.');
    await expect.element(card).not.toBeInTheDocument();
    expect(onSelect).toHaveBeenLastCalledWith([]);

    await input.fill('');
    await expect.element(status).toHaveTextContent('');
  });

  test('does not select an unavailable video', async () => {
    respond(undefined);

    const { onSelect } = await renderPanel();

    await input.fill(URL_VALUE);
    await expect
      .element(status)
      .toHaveTextContent('This video doesn’t exist, is private or can’t be embedded.');
    await expect.element(card).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('selects a video that couldn’t be checked', async () => {
    vi.mocked(fetchYouTubeVideoInfo).mockRejectedValue(new TypeError('Failed to fetch'));

    const { onSelect } = await renderPanel();

    await input.fill(URL_VALUE);
    await expect.element(status).toMatchTextContent('The video couldn’t be checked');
    await expect.element(card).toHaveAccessibleName(ID);
    expect(onSelect).toHaveBeenLastCalledWith([{ url: URL_VALUE }]);
  });

  test('waits for the typing to stop, and ignores a stale response', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(fetchYouTubeVideoInfo).mockReturnValueOnce(promise);

    const { onSelect } = await renderPanel();

    await input.fill('abcdefghij1');
    await input.fill('abcdefghij2');
    await vi.waitFor(() => expect(fetchYouTubeVideoInfo).toHaveBeenCalledOnce());
    expect(vi.mocked(fetchYouTubeVideoInfo).mock.calls[0][0]).toBe('abcdefghij2');
    await expect.element(status).toHaveTextContent('Checking the video…');

    respond(undefined);
    await input.fill(ID);
    expect(vi.mocked(fetchYouTubeVideoInfo).mock.calls[0][1]?.signal?.aborted).toBe(true);
    resolve({ title: 'Stale', authorName: '', thumbnailURL: '' });
    await expect.element(status).toMatchTextContent('can’t be embedded');
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('cancels the lookup once the panel is gone', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(fetchYouTubeVideoInfo).mockReturnValueOnce(promise);

    const { onSelect, unmount } = await renderPanel();

    await input.fill(ID);
    await vi.waitFor(() => expect(fetchYouTubeVideoInfo).toHaveBeenCalledOnce());
    await unmount();
    expect(vi.mocked(fetchYouTubeVideoInfo).mock.calls[0][1]?.signal?.aborted).toBe(true);
    resolve({ title: 'Late', authorName: '', thumbnailURL: '' });
    await promise;
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('lets a search result and the pasted link take over from each other', async () => {
    const other = 'aaaaaaaaaa1';

    prefs.apiKeys = { youtube: 'key' };
    respond({ title: 'Pasted', authorName: '', thumbnailURL: '' });
    vi.mocked(searchYouTubeVideos).mockResolvedValue({
      videos: [{ id: other, title: 'Found', channelTitle: '', publishedAt: '' }],
    });

    const { onSelect } = await renderPanel({ format: 'id' });
    const found = page.getByRole('option', { name: 'Found' });

    await page.getByRole('textbox', { name: 'Search terms' }).fill('cats');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await input.fill(ID);
    await expect.element(card).toBeInTheDocument();
    await found.click();
    await expect.poll(() => onSelect.mock.lastCall?.[0]).toEqual([{ url: other }]);
    await expect.element(input).toHaveValue('');
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(found).toHaveAttribute('aria-selected', 'true');

    await input.fill(ID);
    await expect.element(found).toHaveAttribute('aria-selected', 'false');
    await expect.poll(() => onSelect.mock.lastCall?.[0]).toEqual([{ url: ID }]);

    // A new search drops the picks, and leaves a pasted selection alone
    onSelect.mockClear();
    await page.getByRole('textbox', { name: 'Search terms' }).fill('dogs');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.element(found).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();

    // While one with a pick drops it
    await found.click();
    await expect.poll(() => onSelect.mock.lastCall?.[0]).toEqual([{ url: other }]);
    await page.getByRole('textbox', { name: 'Search terms' }).fill('fish');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect.poll(() => onSelect.mock.lastCall?.[0]).toEqual([]);
  });
});
