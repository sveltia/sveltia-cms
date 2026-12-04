import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createMockImageFile } from '$lib/test/config';

import FocalPointPicker from './focal-point-picker.svelte';

/**
 * Render the picker, labeled by a heading of its own, which is removed when the test finishes.
 * @param {{ x: number, y: number }} [focus] Focal point.
 * @param {string} [src] URL of the image. Default: a real image.
 * @returns {Promise<{ props: any, container: HTMLElement }>} Props, which the picker updates, and
 * the container.
 */
const renderPicker = async (focus, src) => {
  const label = document.createElement('h4');

  label.id = 'focus-label';
  label.textContent = 'Focal Point';
  document.body.append(label);
  onTestFinished(() => label.remove());

  const props = $state({
    src: src ?? URL.createObjectURL(await createMockImageFile()),
    focus,
    labelId: 'focus-label',
  });

  const { container } = await render(FocalPointPicker, props);

  return { props, container };
};

describe('FocalPointPicker', () => {
  test('moves the focal point with the keyboard, from the center', async () => {
    const { props } = await renderPicker();
    const slider = page.getByRole('slider', { name: 'Focal Point' });

    await expect
      .element(slider)
      .toHaveAttribute('aria-valuetext', '50% from the left, 50% from the top');
    await expect.element(page.getByRole('button', { name: 'Reset to Center' })).toBeDisabled();

    /** @type {HTMLElement} */ (slider.element()).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(props.focus).toEqual({ x: 51, y: 50 });
    await expect.element(page.getByRole('button', { name: 'Reset to Center' })).toBeEnabled();

    // Back at the center, there’s nothing to reset
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(page.getByRole('button', { name: 'Reset to Center' })).toBeDisabled();

    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowDown}{/Shift}');
    expect(props.focus).toEqual({ x: 51, y: 60 });

    // Other keys are left alone
    await userEvent.keyboard('{Enter}');
    expect(props.focus).toEqual({ x: 51, y: 60 });
  });

  test('puts the focal point back at the center', async () => {
    const { props } = await renderPicker({ x: 30, y: 70 });

    await expect
      .element(page.getByRole('slider', { name: 'Focal Point' }))
      .toHaveAttribute('aria-valuetext', '30% from the left, 70% from the top');

    await page.getByRole('button', { name: 'Reset to Center' }).click();
    expect(props.focus).toBe(undefined);
  });

  test('sets the focal point where the image is clicked', async () => {
    const { props, container } = await renderPicker({ x: 30, y: 70 });
    const slider = page.getByRole('slider', { name: 'Focal Point' });
    const image = /** @type {HTMLImageElement} */ (container.querySelector('.area img'));

    await expect.poll(() => image.getBoundingClientRect().width).toBeGreaterThan(0);

    const { width, height } = image.getBoundingClientRect();

    await slider.click({ position: { x: width / 4, y: height / 2 } });
    await expect.poll(() => props.focus?.x).toBeCloseTo(25, 0);
    expect(props.focus?.y).toBeCloseTo(50, 0);
  });

  test('shows an SVG image without a size of its own', async () => {
    const svg = new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">' +
          '<rect width="200" height="100" fill="red"/></svg>',
      ],
      { type: 'image/svg+xml' },
    );

    const { container } = await renderPicker(undefined, URL.createObjectURL(svg));
    const image = /** @type {HTMLImageElement} */ (container.querySelector('.area img'));

    await expect.poll(() => image.getBoundingClientRect().height).toBeGreaterThan(0);

    const { width, height } = image.getBoundingClientRect();

    // As large as the picker allows, keeping its aspect ratio
    expect(height).toBeLessThanOrEqual(240);
    expect(width / height).toBeCloseTo(2);
    expect(width === container.querySelector('.picker')?.clientWidth || height === 240).toBe(true);

    // And follows a narrower picker, such as in a smaller window
    /** @type {HTMLElement} */ (container.querySelector('.picker')).style.width = '200px';
    await expect.poll(() => image.getBoundingClientRect().width).toBe(200);
    expect(image.getBoundingClientRect().height).toBe(100);
  });

  test('moves the focal point while the marker is dragged', async () => {
    const { props, container } = await renderPicker();
    const area = /** @type {HTMLElement} */ (container.querySelector('.area'));

    await expect.poll(() => area.getBoundingClientRect().height).toBeGreaterThan(0);

    // The point is measured on the area, which the image fills
    const { left, top, width, height } = area.getBoundingClientRect();

    /**
     * Dispatch a pointer event at the given position on the image.
     * @param {string} type Event type.
     * @param {number} x Horizontal position, in percent.
     * @param {number} y Vertical position, in percent.
     */
    const dispatch = (type, x, y) => {
      area.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: left + (width * x) / 100,
          clientY: top + (height * y) / 100,
        }),
      );
    };

    // A synthetic event has no active pointer to capture
    vi.spyOn(area, 'setPointerCapture').mockImplementation(() => {});

    // Not with a right click
    area.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 2, clientX: left, clientY: top }),
    );
    expect(props.focus).toBe(undefined);

    dispatch('pointerdown', 20, 20);
    dispatch('pointermove', 80, 60);
    await expect.poll(() => props.focus).toEqual({ x: 80, y: 60 });
    // The capture ends when the pointer is released or the drag is cancelled
    dispatch('lostpointercapture', 80, 60);

    // The point stays where it was dropped
    dispatch('pointermove', 10, 10);
    expect(props.focus).toEqual({ x: 80, y: 60 });
  });

  test('leaves the focal point alone when the image has no size yet', async () => {
    // An image that never loads, so the area has no size
    const { props, container } = await renderPicker(undefined, '');
    const area = /** @type {HTMLElement} */ (container.querySelector('.area'));

    area.style.display = 'block';
    area.style.width = '0';
    vi.spyOn(area, 'setPointerCapture').mockImplementation(() => {});
    area.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));

    expect(props.focus).toBe(undefined);
  });
});
