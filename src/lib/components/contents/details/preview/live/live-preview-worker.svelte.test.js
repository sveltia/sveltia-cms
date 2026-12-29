import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { gitConfigFiles } from '$lib/services/backends/git/shared/config';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import LivePreviewWorker from './live-preview-worker.svelte';

const mocks = vi.hoisted(() => ({
  render: vi.fn(),
  syncFiles: vi.fn(),
  show: vi.fn(),
  destroy: vi.fn(),
  createFrameController: vi.fn(),
  getPreviewData: vi.fn(),
  clickThroughOverlay: vi.fn(),
  scrollThroughOverlay: vi.fn(),
}));

vi.mock('$lib/services/contents/editor/live-preview/client', () => ({
  /**
   * Test double.
   * @returns {any} Result.
   */
  getRendererClient: () => ({ render: mocks.render, syncFiles: mocks.syncFiles }),
}));
vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: mocks.getPreviewData,
  buildRenderMessage: vi.fn((data) => data),
}));
vi.mock('$lib/services/contents/editor/live-preview/frame', () => ({
  createFrameController: mocks.createFrameController,
}));
vi.mock('$lib/services/contents/editor/live-preview/interaction', () => ({
  clickThroughOverlay: mocks.clickThroughOverlay,
  scrollThroughOverlay: mocks.scrollThroughOverlay,
}));

const fallback = createRawSnippet(() => ({
  /**
   * Get the markup.
   * @returns {string} HTML.
   */
  render: () => '<p>Built-in</p>',
}));

const data = { url: '/blog/a/', path: 'a.md', assets: [], movedFolders: new Map() };

/**
 * Render the preview.
 * @param {object} [props] Props.
 * @returns {Promise<any>} Render result.
 */
const renderPreview = (props = {}) =>
  renderWithDraft(LivePreviewWorker, {
    draft: createMockDraft(),
    props: { rendererURL: '/r.js', locale: '_default', fallback, ...props },
  });

/**
 * Get the arguments the frame controller was made with.
 * @returns {any} Arguments.
 */
const frameArgs = () => mocks.createFrameController.mock.lastCall?.[0];

describe('LivePreviewWorker', () => {
  beforeEach(() => {
    mocks.getPreviewData.mockReset().mockResolvedValue(data);
    mocks.render.mockReset().mockResolvedValue({ type: 'rendered', html: '<p>x</p>' });
    mocks.show.mockReset().mockResolvedValue(true);
    mocks.createFrameController
      .mockReset()
      .mockReturnValue({ show: mocks.show, destroy: mocks.destroy });
  });

  test('shows the rendered page, replacing the built-in preview', async () => {
    const onFrameLoad = vi.fn();

    // The `site_url` origin mustn’t be where the page’s files are looked for
    cmsConfig.current = /** @type {any} */ ({ _baseURL: 'https://example.com' });

    await renderPreview({ onFrameLoad });
    await expect.element(page.getByText('Connecting to the live preview…')).toBeVisible();
    await expect.element(page.getByText('Built-in')).toBeVisible();
    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
    expect(mocks.show).toHaveBeenCalledWith(
      expect.objectContaining({ html: '<p>x</p>', pageURL: `${window.location.origin}/blog/a/` }),
    );
    frameArgs().onLoad();
    expect(onFrameLoad).toHaveBeenCalledWith(document.querySelector('iframe'));
    allEntries.current = [];
    await expect.poll(() => mocks.syncFiles.mock.calls.length).toBeGreaterThan(1);

    const count = mocks.syncFiles.mock.calls.length;

    // Another of the listed files
    gitConfigFiles.current = [];
    await expect.poll(() => mocks.syncFiles.mock.calls.length).toBeGreaterThan(count);
  });

  test('covers the frame when its events can’t be listened to', async () => {
    await renderPreview();
    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
    frameArgs().onOverlayNeeded(true);

    /**
     * Test double.
     * @returns {any} Result.
     */
    const getOverlay = () => /** @type {HTMLElement} */ (document.querySelector('.overlay'));

    await expect.poll(getOverlay).toBeTruthy();

    const overlay = getOverlay();

    overlay.click();
    expect(mocks.clickThroughOverlay).toHaveBeenCalled();
    overlay.dispatchEvent(new WheelEvent('wheel', { deltaY: 2 }));
    expect(mocks.scrollThroughOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ deltaY: 2 }),
    );
    overlay.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 2, deltaMode: WheelEvent.DOM_DELTA_LINE }),
    );
    expect(mocks.scrollThroughOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ deltaY: 32 }),
    );

    /**
     * Dispatch a touch event.
     * @param {string} type Event type.
     * @param {number} clientY Position.
     */
    const touch = (type, clientY) => {
      const event = new Event(type, { bubbles: true });

      Object.defineProperty(event, 'touches', { value: [{ clientX: 0, clientY }] });
      overlay.dispatchEvent(event);
    };

    touch('touchstart', 50);
    touch('touchmove', 40);
    expect(mocks.scrollThroughOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ deltaX: 0, deltaY: 10 }),
    );
  });

  test.each([
    [{ type: 'unavailable' }, 'Live preview isn’t available, so the built-in preview is shown.'],
    [{ type: 'error', code: 'not-found', message: '' }, 'The site has no page for this entry.'],
  ])('explains %o', async (result, text) => {
    mocks.render.mockResolvedValue(result);
    await renderPreview();
    await expect
      .element(page.getByRole(result.type === 'error' ? 'alert' : 'status'))
      .toMatchTextContent(text);
    await expect.element(page.getByText('Built-in')).toBeVisible();
  });

  test('drops an earlier error once the renderer is unavailable', async () => {
    mocks.render.mockResolvedValue({ type: 'error', code: 'render-failed', message: 'Oops' });

    const { entryDraft } = await renderPreview();

    await expect.element(page.getByText('Oops')).toBeVisible();
    mocks.render.mockResolvedValue({ type: 'unavailable' });
    entryDraft.current.currentPath = 'x';
    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent('Live preview isn’t available');
    await expect.element(page.getByText('Oops')).not.toBeInTheDocument();
  });

  test('keeps the last page shown when a later one fails', async () => {
    const { entryDraft } = await renderPreview();

    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
    mocks.render.mockResolvedValue({ type: 'error', code: 'render-failed', message: 'Oops' });
    entryDraft.current.currentPath = 'x';
    await expect.element(page.getByText('The preview is out of date.')).toBeVisible();
    await expect.element(page.getByText('Oops')).toBeVisible();
    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
  });

  test('says when the page address isn’t known yet', async () => {
    mocks.getPreviewData.mockResolvedValue({ ...data, url: undefined });
    await renderPreview();
    await expect
      .element(page.getByText('The page address can’t be worked out yet.', { exact: false }))
      .toBeVisible();
    expect(mocks.render).not.toHaveBeenCalled();
  });

  test('shows what keeps the draft from being turned into files', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getPreviewData.mockRejectedValue(new Error('Missing file'));
    await renderPreview();
    await expect.element(page.getByText('Missing file')).toBeVisible();
  });

  test.each([
    ['an outdated result', { type: 'outdated' }, true],
    ['a page that isn’t shown', { type: 'rendered', html: '' }, false],
  ])('ignores %s', async (_name, result, shown) => {
    mocks.render.mockResolvedValue(result);
    mocks.show.mockResolvedValue(shown);
    await renderPreview();
    await expect.poll(() => mocks.render.mock.calls.length).toBe(1);
    await expect.element(page.getByText('Built-in')).toBeVisible();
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
    resolvers[0](data);
    await Promise.resolve();
    expect(mocks.render).not.toHaveBeenCalled();
    await unmount();
    expect(mocks.destroy).toHaveBeenCalled();
    resolvers[1](data);
    await Promise.resolve();
    expect(mocks.render).not.toHaveBeenCalled();
  });

  test('does nothing without a draft', async () => {
    const { entryDraft } = await renderPreview();

    await expect.element(page.getByText('Built-in')).not.toBeInTheDocument();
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
});
