import { addMessages, locale as appLocale } from '@sveltia/i18n';
import { createElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';
import { page, userEvent } from 'vitest/browser';

import {
  customPreviewStyleRegistry,
  customPreviewTemplateRegistry,
} from '$lib/services/api/registries';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { env } from '$lib/services/user/env.svelte';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import EntryPreview from './entry-preview.svelte';

vi.mock('$lib/services/app/dependencies', () => ({
  getUnpkgURL: vi.fn((name) => `https://unpkg.com/${name}`),
  getLeafletMarkerIconURL: vi.fn(async () => ''),
  loadModule: vi.fn(() => import('immutable')),
  getChunkURLs: vi.fn(() => []),
  loadChunk: vi.fn((name) =>
    // The test configuration is validated against the schema
    name === 'config-schema'
      ? import('$lib/chunks/config-schema')
      : import('$lib/chunks/react-dom.js'),
  ),
}));

const fields = [{ name: 'title', label: 'Title', widget: 'string' }];

/**
 * Render the preview in an area of 600 × 500 pixels, and wait for the frame to be loaded.
 * @param {Record<string, any>} [draftProps] Draft properties.
 * @returns {Promise<{ container: HTMLElement, frame: HTMLIFrameElement }>} Container and frame.
 */
const renderPreview = async (draftProps = {}) => {
  const draft = createMockDraft({
    fields,
    values: { _default: { title: 'Hello' } },
    draft: draftProps,
  });

  const { container } = await renderWithDraft(EntryPreview, {
    draft,
    props: { locale: '_default' },
  });

  container.style.cssText = 'width: 600px; height: 500px;';

  await expect
    .poll(() => container.querySelector('iframe')?.contentDocument?.body.textContent)
    .toContain('Hello');

  return {
    container,
    frame: /** @type {HTMLIFrameElement} */ (container.querySelector('iframe')),
  };
};

/**
 * Save the state of the mode.
 * @param {Record<string, any>} viewport State.
 */
const setViewport = (viewport) => {
  entryEditorSettings.current = { previewViewport: /** @type {any} */ (viewport) };
};

/**
 * Get the saved state.
 * @returns {any} State.
 */
const getSaved = () => entryEditorSettings.current?.previewViewport;
/**
 * Get the root element of the frame’s document.
 * @param {HTMLIFrameElement} frame Frame.
 * @returns {HTMLElement} Element.
 */
const getRoot = (frame) => /** @type {Document} */ (frame.contentDocument).documentElement;

describe('PreviewViewport', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  beforeEach(async () => {
    await page.viewport(1280, 720);
    customPreviewStyleRegistry.add({ url: 'data:text/css,body{margin:0}' });
    entryEditorSettings.current = {};
  });

  afterEach(() => {
    customPreviewStyleRegistry.clear();
    customPreviewTemplateRegistry.clear();
    entryEditorSettings.current = {};
    env.isSmallScreen = false;
  });

  test('fills the pane while the mode is off', async () => {
    const { frame } = await renderPreview();

    expect(frame.getBoundingClientRect().width).toBe(600);
    expect(frame.getBoundingClientRect().height).toBe(500);
    await expect.element(page.getByRole('separator')).not.toBeInTheDocument();
    await expect.element(page.getByRole('group')).not.toBeInTheDocument();
  });

  test('keeps the same frame and document through toggling and resizing', async () => {
    const { frame } = await renderPreview();
    const { contentDocument, contentWindow } = frame;

    /** @type {any} */ (contentWindow).marker = 1;

    setViewport({ enabled: true, width: 1200, height: 900, zoom: 'fit' });

    await expect.element(page.getByRole('group', { name: 'Preview Size Controls' })).toBeVisible();
    await expect.poll(() => getRoot(frame).clientWidth).toBe(1200);
    // Scaled down to fit the width
    await expect.poll(() => frame.getBoundingClientRect().width).toBeCloseTo(600 - 24, 0);
    expect(frame.offsetWidth).toBe(1200);

    setViewport({ enabled: true, width: 300, height: 200, zoom: 0.5 });
    await expect.poll(() => frame.getBoundingClientRect().width).toBe(150);

    setViewport({ enabled: false, width: 300, height: 200, zoom: 'fit' });
    await expect.poll(() => frame.getBoundingClientRect().width).toBe(600);

    expect(document.querySelector('iframe')).toBe(frame);
    expect(frame.contentDocument).toBe(contentDocument);
    expect(/** @type {any} */ (frame.contentWindow).marker).toBe(1);
  });

  test('hides the scrollbars of a narrow frame', async () => {
    setViewport({ enabled: true, width: 390, height: 844, zoom: 'fit' });

    const { frame } = await renderPreview();

    // Applied although the mode was on before the frame loaded
    await expect.poll(() => getRoot(frame).style.scrollbarWidth).toBe('none');

    setViewport({ enabled: true, width: 1024, height: 844, zoom: 'fit' });
    await expect.poll(() => getRoot(frame).style.scrollbarWidth).toBe('');

    setViewport({ enabled: true, width: 1023, height: 844, zoom: 'fit' });
    await expect.poll(() => getRoot(frame).style.scrollbarWidth).toBe('none');

    setViewport({ enabled: false, width: 390, height: 844, zoom: 'fit' });
    await expect.poll(() => getRoot(frame).style.scrollbarWidth).toBe('');
  });

  test('fills the pane’s height without a height', async () => {
    setViewport({ enabled: true, width: 1000, zoom: 'fit' });

    const { frame } = await renderPreview();

    await expect.poll(() => frame.getBoundingClientRect().width).toBeCloseTo(576, 0);

    const stage = /** @type {HTMLElement} */ (document.querySelector('.stage'));

    await expect
      .poll(() => Math.abs(frame.getBoundingClientRect().height - (stage.clientHeight - 12)))
      .toBeLessThan(2);
    expect(stage.scrollHeight).toBeLessThanOrEqual(stage.clientHeight);
  });

  test('keeps every edge of a larger frame within reach', async () => {
    setViewport({ enabled: true, width: 2000, height: 1500, zoom: 1 });
    await renderPreview();

    const stage = /** @type {HTMLElement} */ (document.querySelector('.stage'));
    const area = /** @type {HTMLElement} */ (document.querySelector('.area'));

    await expect.poll(() => stage.scrollWidth).toBe(2024);
    expect(area.getBoundingClientRect().left).toBe(stage.getBoundingClientRect().left);
  });

  test('is not offered for a small screen', async () => {
    env.isSmallScreen = true;
    setViewport({ enabled: true, width: 390, height: 844, zoom: 'fit' });

    const { frame } = await renderPreview();

    expect(frame.getBoundingClientRect().width).toBe(600);
    await expect.element(page.getByRole('separator')).not.toBeInTheDocument();
  });

  test('works with a custom preview template', async () => {
    customPreviewStyleRegistry.clear();
    customPreviewTemplateRegistry.set(
      'posts',
      vi.fn(() => createElement('p', null, 'Hello')),
    );
    setViewport({ enabled: true, width: 390, height: 844, zoom: 1 });

    const { frame } = await renderPreview();

    await expect.poll(() => getRoot(frame).clientWidth).toBe(390);
  });

  test('offers the configured sizes', async () => {
    setViewport({ enabled: true, width: 400, height: 500, zoom: 'fit' });
    await renderPreview({ previewSizes: [{ label: 'Kiosk', width: 400, height: 500 }] });

    await expect
      .element(page.getByRole('combobox', { name: 'Preview Size', exact: true }))
      .toHaveTextContent('Kiosk');
  });

  test('saves what the controls of the bar change', async () => {
    setViewport({ enabled: true, width: 390, height: 844, zoom: 'fit' });
    await renderPreview();

    await page.getByRole('button', { name: 'Rotate' }).click();
    expect(getSaved()).toMatchObject({ width: 844, height: 390 });
  });

  test('resizes with the keyboard', async () => {
    setViewport({ enabled: true, width: 390, height: 844, zoom: 'fit' });
    await renderPreview();

    const side = page.getByRole('separator', { name: 'Resize Preview Width' });
    const bottom = page.getByRole('separator', { name: 'Resize Preview Height' });

    await expect.element(side).toHaveAttribute('aria-valuenow', '390');
    await expect.element(side).toHaveAttribute('aria-orientation', 'vertical');
    await expect.element(bottom).toHaveAttribute('aria-orientation', 'horizontal');
    await expect.element(bottom).toHaveAttribute('aria-valuemin', '50');
    await expect.element(bottom).toHaveAttribute('aria-valuemax', '5000');

    /** @type {HTMLElement} */ (side.element()).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(getSaved().width).toBe(400);
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}{Enter}');
    expect(getSaved().width).toBe(350);
    await expect.element(side).toHaveAttribute('aria-valuetext', '350px');

    /** @type {HTMLElement} */ (bottom.element()).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(getSaved().height).toBe(854);
  });

  /**
   * Dispatch a pointer event.
   * @param {HTMLElement} element Element.
   * @param {string} type Event type.
   * @param {number} clientX Horizontal position.
   * @param {number} clientY Vertical position.
   * @param {number} [button] Button.
   */
  const point = (element, type, clientX, clientY, button = 0) => {
    element.dispatchEvent(new PointerEvent(type, { clientX, clientY, button, bubbles: true }));
  };

  /**
   * Get a handle, with pointer capture replaced as the events aren’t real.
   * @param {string} name Class name of the handle.
   * @returns {HTMLElement} Handle.
   */
  const getHandle = (name) => {
    const handle = /** @type {HTMLElement} */ (document.querySelector(`.handle.${name}`));

    vi.spyOn(handle, 'setPointerCapture').mockImplementation(() => {});

    return handle;
  };

  test('resizes by dragging, saving at the end', async () => {
    setViewport({ enabled: true, width: 400, height: 300, zoom: 0.5 });

    const { frame } = await renderPreview();
    const side = getHandle('side');
    const bottom = getHandle('bottom');
    const corner = getHandle('corner');

    expect(corner.getAttribute('aria-hidden')).toBe('true');
    expect(corner.hasAttribute('tabindex')).toBe(false);

    // Not with the secondary button, nor without one
    point(side, 'pointerdown', 500, 100, 2);
    point(side, 'pointermove', 510, 100);
    point(side, 'pointerup', 510, 100);
    expect(getSaved().width).toBe(400);

    // Nor without moving
    const settings = entryEditorSettings.current;

    point(side, 'pointerdown', 500, 100);
    point(side, 'pointerup', 500, 100);
    expect(entryEditorSettings.current).toBe(settings);

    point(side, 'pointerdown', 500, 100);
    point(side, 'pointermove', 510, 100);
    // Twice the distance over the scale
    await expect.poll(() => frame.offsetWidth).toBe(440);
    expect(getSaved().width).toBe(400);
    point(side, 'pointerup', 510, 100);
    // A second event, as the capture is released
    point(side, 'lostpointercapture', 510, 100);
    expect(getSaved()).toMatchObject({ width: 440, height: 300 });

    point(bottom, 'pointerdown', 500, 100);
    point(bottom, 'pointermove', 500, 120);
    point(bottom, 'pointerup', 500, 120);
    expect(getSaved()).toMatchObject({ width: 440, height: 340 });

    point(corner, 'pointerdown', 500, 100);
    point(corner, 'pointermove', 490, 90);
    point(corner, 'lostpointercapture', 490, 90);
    expect(getSaved()).toMatchObject({ width: 400, height: 320 });
  });

  test('keeps the scale during a drag, and starts from the rendered height', async () => {
    setViewport({ enabled: true, width: 1152, zoom: 'fit' });

    const { frame } = await renderPreview();

    await expect.poll(() => frame.getBoundingClientRect().width).toBeCloseTo(576, 0);

    const height = frame.offsetHeight;
    const bottom = getHandle('bottom');

    point(bottom, 'pointerdown', 500, 100);
    point(bottom, 'pointermove', 500, 110);
    await expect.poll(() => frame.offsetHeight).toBe(height + 20);
    // Refitting waits for the end
    expect(frame.getBoundingClientRect().width).toBeCloseTo(576, 0);
    point(bottom, 'pointerup', 500, 110);
    expect(getSaved().height).toBe(height + 20);
  });

  test('keeps the edge under the pointer when the frame fills the width', async () => {
    setViewport({ enabled: true, width: 1152, height: 300, zoom: 'fit' });

    const { frame } = await renderPreview();

    await expect.poll(() => frame.getBoundingClientRect().width).toBeCloseTo(576, 0);

    const side = getHandle('side');
    const { right } = frame.getBoundingClientRect();

    point(side, 'pointerdown', 500, 100);
    point(side, 'pointermove', 480, 100);
    await expect.poll(() => frame.getBoundingClientRect().right).toBeCloseTo(right - 20, 0);
    point(side, 'pointermove', 520, 100);
    await expect.poll(() => frame.getBoundingClientRect().right).toBeCloseTo(right + 20, 0);
    point(side, 'pointerup', 520, 100);
    expect(getSaved().width).toBe(1192);
  });

  test('is mirrored in a right-to-left layout', async () => {
    // The strings fall back to English
    addMessages('ar', {});
    await appLocale.set('ar');
    document.documentElement.dir = 'rtl';
    onTestFinished(async () => {
      document.documentElement.removeAttribute('dir');
      await appLocale.set('en-US');
    });
    setViewport({ enabled: true, width: 400, height: 300, zoom: 1 });

    const { frame } = await renderPreview();
    const side = getHandle('side');
    const clip = /** @type {HTMLElement} */ (document.querySelector('.clip'));

    // The frame isn’t shifted out of its box, and the handle is on its left
    await expect
      .poll(() => frame.getBoundingClientRect().left)
      .toBeCloseTo(clip.getBoundingClientRect().left, 0);
    expect(side.getBoundingClientRect().left).toBeLessThan(clip.getBoundingClientRect().left);

    point(side, 'pointerdown', 500, 100);
    point(side, 'pointermove', 490, 100);
    point(side, 'pointerup', 490, 100);
    expect(getSaved().width).toBe(420);

    side.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(getSaved().width).toBe(430);
  });
});
