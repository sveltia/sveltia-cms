import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
import { createImageViewport } from '$lib/services/assets/image-editor/viewport.svelte';
import { createMockImageFile } from '$lib/test/config';

import Stage from './stage.svelte';

/**
 * @import { ImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
 * @import { ImageViewport } from '$lib/services/assets/image-editor/viewport.svelte';
 */

const cropArea = page.getByRole('slider', { name: 'Crop Area' });
const rotator = page.getByRole('slider', { name: 'Rotation' });
/** @type {ImageEditor} */
let editor;
/** @type {ImageViewport} */
let viewport;
/** @type {HTMLElement} */
let stage;

/**
 * Fire a pointer event. The position is relative to the center of the image.
 * @param {string} type Event type.
 * @param {[x: number, y: number]} position Position.
 * @param {PointerEventInit} [init] Other properties.
 * @param {Element} [target] Event target.
 */
const firePointer = (type, [x, y], init = {}, target = stage) => {
  const { left, top } = stage.getBoundingClientRect();

  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      clientX: left + 300 + x,
      clientY: top + 200 + y,
      ...init,
    }),
  );
};

/**
 * Get one of the handles.
 * @param {number} x Horizontal direction.
 * @param {number} y Vertical direction.
 * @returns {Element} Handle.
 */
const getHandle = (x, y) =>
  /** @type {Element} */ (stage.querySelector(`.handle[data-x="${x}"][data-y="${y}"]`));

beforeEach(async () => {
  // Have the whole area in the viewport
  await page.viewport(800, 600);

  const width = 400;
  const height = 200;

  editor = createImageEditor();
  editor.load({ width, height });
  viewport = createImageViewport(editor);

  const url = URL.createObjectURL(await createMockImageFile({ width, height }));

  const { container } = await render(Stage, {
    image: { url, width, height },
    editor,
    viewport,
  });

  container.style.cssText = 'position: relative; width: 600px; height: 400px;';
  stage = /** @type {HTMLElement} */ (container.querySelector('.stage'));
  await expect.poll(() => viewport.size).toEqual({ width: 600, height: 400 });
  // Synthetic events have no actual pointer to capture
  vi.spyOn(stage, 'setPointerCapture').mockImplementation(() => {});
});

describe('Stage', () => {
  test('shows the image with the crop area over it', async () => {
    await expect.element(cropArea).toHaveAttribute('aria-valuetext', expect.stringContaining('0'));
    await expect.element(rotator).toHaveAttribute('aria-valuetext', '0°');
    expect(cropArea.element().getBoundingClientRect()).toMatchObject({ width: 400, height: 200 });
    expect(stage.querySelectorAll('.handle')).toHaveLength(8);
  });

  test('resizes and moves the crop area by dragging', async () => {
    firePointer('pointerdown', [200, 0], {}, getHandle(1, 0));
    firePointer('pointermove', [100, 50]);
    firePointer('lostpointercapture', [100, 50]);
    expect(editor.crop).toEqual({ x: -50, y: 0, width: 300, height: 200 });
    await expect.element(cropArea).toHaveFocus();

    firePointer('pointerdown', [0, 0], {}, cropArea.element());
    firePointer('pointermove', [20, 30]);
    expect(editor.crop).toEqual({ x: -30, y: 0, width: 300, height: 200 });
    firePointer('lostpointercapture', [20, 30]);

    // The drag has ended
    firePointer('pointermove', [50, 0]);
    firePointer('lostpointercapture', [50, 0]);
    expect(editor.crop.x).toBe(-30);
  });

  test('rotates the image by dragging around it', async () => {
    firePointer('pointerdown', [220, 0], {}, rotator.element());
    await expect.element(page.getByText('0°')).toBeVisible();
    await expect.element(rotator).toHaveFocus();

    firePointer('pointermove', [0, 220]);
    expect(editor.angle).toBe(90);
    await expect.element(page.getByText('90°')).toBeVisible();

    // By 15 degrees with the Shift key
    firePointer('pointermove', [220, 130], { shiftKey: true });
    expect(editor.angle).toBe(30);

    firePointer('lostpointercapture', [220, 130]);
    await expect.element(page.getByText('30°')).not.toBeInTheDocument();
  });

  test('shows a cursor for what can be dragged, also while dragging it', () => {
    /**
     * Get the cursor at a position relative to the center of the image.
     * @param {number} x X position.
     * @param {number} y Y position.
     * @returns {string} Cursor.
     */
    const getCursor = (x, y) => {
      const { left, top } = stage.getBoundingClientRect();

      return getComputedStyle(
        /** @type {Element} */ (document.elementFromPoint(left + 300 + x, top + 200 + y)),
      ).cursor;
    };

    expect(getCursor(-200, -100)).toBe('nwse-resize');
    expect(getCursor(200, -100)).toBe('nesw-resize');
    // Anywhere on the edges
    expect(getCursor(120, -100)).toBe('ns-resize');
    expect(getCursor(200, 60)).toBe('ew-resize');
    expect(getCursor(0, 0)).toBe('move');
    expect(getCursor(0, -130)).toBe('grab');

    firePointer('pointerdown', [200, 60], {}, getHandle(1, 0));
    flushSync();
    expect(getComputedStyle(stage).cursor).toBe('ew-resize');
    firePointer('lostpointercapture', [200, 60]);
    firePointer('pointerdown', [0, -130], {}, rotator.element());
    flushSync();
    expect(getComputedStyle(stage).cursor).toBe('grabbing');
    firePointer('lostpointercapture', [0, -130]);
    flushSync();
    expect(getComputedStyle(stage).cursor).toBe('grab');
  });

  test('moves the crop area with the keyboard', async () => {
    editor.setSize({ width: 100 });

    /** @type {HTMLElement} */ (cropArea.element()).focus();
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowLeft}{/Shift}{Enter}');
    expect(editor.crop.x).toBe(-9);
  });

  test('rotates the image with the keyboard', async () => {
    /** @type {HTMLElement} */ (rotator.element()).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowUp}{Enter}');
    expect(editor.angle).toBe(2);
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(editor.angle).toBe(-13);
    await expect.element(rotator).toHaveAttribute('aria-valuenow', '-13');
  });

  test('zooms with the wheel', () => {
    stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -10, ctrlKey: true }));
    expect(viewport.zoom).toBeGreaterThan(1);
  });
});
