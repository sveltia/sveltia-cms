import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { cmsConfig } from '$lib/services/config';
import { exitPreviewFullscreenFromPage } from '$lib/services/contents/editor/preview-fullscreen.svelte';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import LivePreviewPage from './live-preview-page.svelte';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  post: vi.fn(),
  destroy: vi.fn(),
  createPageConnection: vi.fn(),
  getPreviewData: vi.fn(),
  highlightEditorField: vi.fn(),
  buildEntryMessage: vi.fn(),
}));

vi.mock('$lib/services/contents/editor/preview-fullscreen.svelte', () => ({
  exitPreviewFullscreenFromPage: vi.fn(),
}));
vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: mocks.getPreviewData,
  buildEntryMessage: mocks.buildEntryMessage,
}));
vi.mock('$lib/services/contents/editor/live-preview/page-connection', () => ({
  createPageConnection: mocks.createPageConnection,
}));
vi.mock('$lib/services/contents/editor/fields', () => ({
  highlightEditorField: mocks.highlightEditorField,
}));

const fallback = createRawSnippet(() => ({
  /**
   * Get the markup.
   * @returns {string} HTML.
   */
  render: () => '<p>Built-in</p>',
}));

/**
 * Render the preview.
 * @returns {Promise<any>} Render result.
 */
const renderPreview = () =>
  renderWithDraft(LivePreviewPage, {
    draft: createMockDraft(),
    props: { locale: '_default', fallback },
  });

/**
 * Get the arguments the connection was made with.
 * @returns {any} Arguments.
 */
const connectionArgs = () => mocks.createPageConnection.mock.lastCall?.[0];

describe('LivePreviewPage', () => {
  beforeEach(() => {
    mocks.navigate.mockReset();
    mocks.post.mockReset();
    mocks.getPreviewData.mockReset().mockResolvedValue({ url: '/blog/a/' });
    mocks.createPageConnection.mockReset().mockReturnValue({
      navigate: mocks.navigate,
      post: mocks.post,
      destroy: mocks.destroy,
    });
    entryEditorSettings.current = { syncScrolling: true };
    mocks.buildEntryMessage
      .mockReset()
      .mockImplementation(async ({ data }) => ({ type: 'entry', url: data.url }));
  });

  test('loads the page, then gives it each change without loading it again', async () => {
    const { entryDraft } = await renderPreview();

    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);
    expect(mocks.navigate).toHaveBeenCalledWith(`${window.location.origin}/blog/a/`);
    await expect.element(page.getByText('Built-in')).toBeVisible();
    connectionArgs().onReady();
    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith({ type: 'entry', url: '/blog/a/' });

    mocks.getPreviewData.mockResolvedValue({ url: '/blog/b/' });
    entryDraft.current.currentPath = 'x';
    await expect
      .poll(() => mocks.post.mock.lastCall?.[0])
      .toEqual({ type: 'entry', url: '/blog/b/' });
    expect(mocks.navigate).toHaveBeenCalledTimes(1);

    connectionArgs().onFocus('title');
    expect(mocks.highlightEditorField).toHaveBeenCalledWith({
      locale: '_default',
      keyPath: 'title',
    });

    connectionArgs().onEscapeKey();
    expect(exitPreviewFullscreenFromPage).toHaveBeenCalledExactlyOnceWith(
      document.querySelector('iframe'),
    );

    connectionArgs().onLost();
    await expect.element(page.getByText('Connecting to the live preview…')).toBeVisible();
    connectionArgs().onTimeout();
    await expect
      .element(page.getByText('Live preview isn’t available', { exact: false }))
      .toBeVisible();
  });

  test.each([
    ['on the CMS’s origin', undefined],
    ['on another origin', 'https://site.example'],
  ])('replaces the frame of a lost page %s, but not over and over', async (_name, baseURL) => {
    cmsConfig.current = /** @type {any} */ (baseURL ? { _baseURL: baseURL } : undefined);

    const { entryDraft } = await renderPreview();

    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    for (let count = 1; count <= 3; count += 1) {
      const frame = document.querySelector('iframe');

      connectionArgs().onReady();
      connectionArgs().onLost();
      // eslint-disable-next-line no-await-in-loop
      await expect.poll(() => mocks.navigate.mock.calls.length).toBe(count + 1);
      expect(document.querySelector('iframe')).not.toBe(frame);
      expect(mocks.destroy).toHaveBeenCalled();
    }

    connectionArgs().onReady();
    connectionArgs().onLost();
    await expect
      .element(page.getByText('Live preview isn’t available', { exact: false }))
      .toBeVisible();
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(mocks.navigate).toHaveBeenCalledTimes(4);

    // Tried again after a change
    entryDraft.current.currentPath = 'x';
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(5);
    cmsConfig.current = undefined;
  });

  test('gives up on a page that only gets lost after a while each time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let time = 0;

    vi.spyOn(performance, 'now').mockImplementation(() => time);
    await renderPreview();
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    for (let count = 1; count <= 3; count += 1) {
      connectionArgs().onReady();
      connectionArgs().onLost();
      time += 15000;
      // eslint-disable-next-line no-await-in-loop
      await expect.poll(() => mocks.navigate.mock.calls.length).toBe(count + 1);
    }

    connectionArgs().onReady();
    connectionArgs().onLost();
    await expect
      .element(page.getByText('Live preview isn’t available', { exact: false }))
      .toBeVisible();
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('keeps being lost'));
    vi.mocked(performance.now).mockRestore();
  });

  test('forgets the losses of long ago', async () => {
    let time = 0;

    vi.spyOn(performance, 'now').mockImplementation(() => time);
    await renderPreview();
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    for (let count = 1; count <= 5; count += 1) {
      connectionArgs().onReady();
      connectionArgs().onLost();
      time += 45000;
      // eslint-disable-next-line no-await-in-loop
      await expect.poll(() => mocks.navigate.mock.calls.length).toBe(count + 1);
    }

    vi.mocked(performance.now).mockRestore();
  });

  test('gives a page at a new address a new frame while it isn’t live', async () => {
    const { entryDraft } = await renderPreview();

    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    const frame = document.querySelector('iframe');

    mocks.getPreviewData.mockResolvedValue({ url: '/blog/b/' });
    entryDraft.current.currentPath = 'x';
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(2);
    expect(mocks.navigate).toHaveBeenLastCalledWith(`${window.location.origin}/blog/b/`);
    expect(document.querySelector('iframe')).not.toBe(frame);
  });

  test('scrolls the page to the focused field when scrolling is synced', async () => {
    const root = document.createElement('div');

    root.className = 'content-editor';
    root.innerHTML =
      '<div class="pane" data-mode="edit"><div class="field" data-key-path="title">' +
      '<input></div></div><input class="other">';
    document.body.append(root);
    await renderPreview();
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    const input = /** @type {HTMLElement} */ (root.querySelector('input'));

    input.focus();
    expect(mocks.post).toHaveBeenCalledWith({ type: 'sveltia-cms:scroll-to', keyPath: 'title' });
    mocks.post.mockClear();
    /** @type {HTMLElement} */ (root.querySelector('.other')).focus();
    entryEditorSettings.current = { syncScrolling: false };
    input.focus();
    expect(mocks.post).not.toHaveBeenCalled();
    root.remove();
  });

  test('says when the page address isn’t known yet, and when the draft can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getPreviewData.mockResolvedValueOnce({ url: undefined });

    const { entryDraft } = await renderPreview();

    await expect
      .element(page.getByText('The page address can’t be worked out yet.', { exact: false }))
      .toBeVisible();
    mocks.getPreviewData.mockRejectedValue(new Error('Missing file'));
    entryDraft.current.currentPath = 'x';
    await expect.element(page.getByText('Missing file')).toBeVisible();
  });

  test('drops the results of an earlier draft', async () => {
    /** @type {((value: any) => void)[]} */
    const resolvers = [];

    mocks.getPreviewData.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const { entryDraft, unmount } = await renderPreview();

    await expect.poll(() => resolvers.length).toBe(1);
    entryDraft.current.currentPath = 'x';
    await expect.poll(() => resolvers.length).toBe(2);
    resolvers[0]({ url: '/a/' });
    await Promise.resolve();
    expect(mocks.navigate).not.toHaveBeenCalled();
    await unmount();
    expect(mocks.destroy).toHaveBeenCalled();
    entryDraft.current = undefined;
  });

  test('drops a message superseded while it was being built, and a gone draft', async () => {
    /** @type {((value: any) => void)[]} */
    const resolvers = [];

    mocks.buildEntryMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const { entryDraft } = await renderPreview();

    await expect.poll(() => resolvers.length).toBe(1);
    entryDraft.current.currentPath = 'x';
    await expect.poll(() => resolvers.length).toBe(2);
    resolvers[0]({});
    await Promise.resolve();
    expect(mocks.navigate).not.toHaveBeenCalled();
    mocks.getPreviewData.mockClear();
    entryDraft.current = undefined;
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(mocks.getPreviewData).not.toHaveBeenCalled();
  });

  test('ignores a failure of an earlier draft', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    /** @type {((reason: any) => void)[]} */
    const rejecters = [];

    mocks.getPreviewData.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejecters.push(reject);
        }),
    );

    const { entryDraft } = await renderPreview();

    await expect.poll(() => rejecters.length).toBe(1);
    entryDraft.current.currentPath = 'x';
    await expect.poll(() => rejecters.length).toBe(2);
    rejecters[0](new Error('Old'));
    await expect.poll(() => error.mock.calls.length).toBe(1);
    await expect.element(page.getByText('Old')).not.toBeInTheDocument();
  });

  test('sandboxes a page on the CMS’s origin without `allow-same-origin`', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await renderPreview();
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);

    const iframe = /** @type {HTMLIFrameElement} */ (document.querySelector('iframe'));

    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups');
    expect(connectionArgs().opaque).toBe(true);
    connectionArgs().onTimeout();
    await expect
      .element(page.getByText('served with CORS headers', { exact: false }))
      .toBeVisible();
  });

  test('gives a page on another origin its own origin, and drops it if it comes back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    cmsConfig.current = /** @type {any} */ ({ _baseURL: 'https://site.example' });

    const { entryDraft } = await renderPreview();

    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);
    expect(mocks.navigate).toHaveBeenCalledWith('https://site.example/blog/a/');
    expect(document.querySelector('iframe')?.getAttribute('sandbox')).toBe(
      'allow-same-origin allow-scripts allow-forms allow-popups',
    );
    expect(connectionArgs().opaque).toBe(false);

    connectionArgs().onTimeout();
    await expect
      .element(page.getByText('Live preview isn’t available, so the built-in preview is shown.'))
      .toBeVisible();

    connectionArgs().onEscape();
    await expect
      .element(page.getByText('redirected to the CMS’s origin', { exact: false }))
      .toBeVisible();
    expect(document.querySelector('iframe')).toBeNull();
    expect(mocks.destroy).toHaveBeenCalled();
    entryDraft.current.currentPath = 'x';
    await new Promise((resolve) => {
      setTimeout(resolve, 300);
    });
    expect(mocks.createPageConnection).toHaveBeenCalledOnce();
    cmsConfig.current = undefined;
  });

  test('keeps a value in the path from leading to another origin', async () => {
    const url = ['javascript', 'alert(1)'].join(':');

    mocks.getPreviewData.mockResolvedValue({ url });
    await renderPreview();
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);
    expect(mocks.navigate).toHaveBeenCalledWith(`${window.location.origin}/${url}`);
  });
});
