// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createImageEditor } from './editor.svelte';
import { createImageGestures } from './gestures.svelte';
import { createImageViewport } from './viewport.svelte';

/**
 * @import { ImageEditor } from './editor.svelte';
 * @import { ImageGestures } from './gestures.svelte';
 * @import { ImageViewport } from './viewport.svelte';
 */

/** @type {ImageEditor} */
let editor;
/** @type {ImageViewport} */
let viewport;
/** @type {ImageGestures} */
let gestures;
/** @type {HTMLElement} */
let stage;
/** @type {() => void} */
let detach;
/**
 * Get an element in the stage.
 * @param {string} selector Selector.
 * @returns {HTMLElement} Element.
 */
const get = (selector) => /** @type {HTMLElement} */ (stage.querySelector(selector));

/**
 * Fire an event, given its position relative to the center of the image. The element is at the
 * origin of the viewport, as there is no layout.
 * @param {string} type Event type.
 * @param {[x: number, y: number]} position Position.
 * @param {Record<string, any>} [props] Event properties.
 * @param {Element} [target] Event target.
 */
const fire = (type, [x, y], props = {}, target = stage) => {
  const event = new Event(type, { bubbles: true, cancelable: true });

  Object.assign(event, {
    button: 0,
    pointerId: 1,
    clientX: 300 + x,
    clientY: 200 + y,
    shiftKey: false,
    ...props,
  });
  target.dispatchEvent(event);
};

beforeEach(() => {
  editor = createImageEditor();
  editor.load({ width: 400, height: 200 });
  viewport = createImageViewport(editor);
  viewport.size = { width: 600, height: 400 };
  gestures = createImageGestures({ editor, viewport });

  document.body.innerHTML = `
    <div class="stage">
      <div class="rotator" tabindex="0"></div>
      <div class="crop" tabindex="0" style="cursor: move">
        <div class="handle" data-x="1" data-y="0" style="cursor: ew-resize"></div>
      </div>
    </div>
  `;
  stage = /** @type {HTMLElement} */ (document.querySelector('.stage'));
  stage.setPointerCapture = vi.fn();
  stage.addEventListener('pointerdown', gestures.onPointerDown);
  stage.addEventListener('pointermove', gestures.onPointerMove);
  stage.addEventListener('lostpointercapture', gestures.onPointerEnd);
  stage.addEventListener('wheel', gestures.onWheel);
  detach = /** @type {() => void} */ (gestures.attachPinch(stage));
});

describe('createImageGestures()', () => {
  test('resizes the crop area with a handle', () => {
    fire('pointerdown', [200, 0], {}, get('.handle'));
    expect(stage.setPointerCapture).toHaveBeenCalledWith(1);
    expect(gestures.cursor).toBe('ew-resize');
    expect(document.activeElement).toBe(get('.crop'));

    fire('pointermove', [100, 50]);
    expect(editor.crop).toEqual({ x: -50, y: 0, width: 300, height: 200 });

    fire('lostpointercapture', [100, 50]);
    expect(gestures.cursor).toBeUndefined();

    // The drag has ended
    fire('pointermove', [0, 0]);
    fire('lostpointercapture', [0, 0]);
    expect(editor.crop.width).toBe(300);
  });

  test('moves the crop area', () => {
    editor.setSize({ width: 100 });
    fire('pointerdown', [0, 0], {}, get('.crop'));
    expect(gestures.cursor).toBe('move');
    fire('pointermove', [20, 30]);
    expect(editor.crop).toEqual({ x: 20, y: 0, width: 100, height: 200 });
  });

  test('rotates the image', () => {
    fire('pointerdown', [220, 0], {}, get('.rotator'));
    expect(gestures.rotating).toBe(true);
    expect(gestures.cursor).toBe('grabbing');
    expect(document.activeElement).toBe(get('.rotator'));

    fire('pointermove', [0, 220]);
    expect(editor.angle).toBe(90);
    // The image isn’t fitted again until the drag is over
    expect(viewport.zoom).toBe(1);

    // By 15 degrees with the Shift key
    fire('pointermove', [220, 130], { shiftKey: true });
    expect(editor.angle).toBe(30);

    fire('lostpointercapture', [220, 130]);
    expect(gestures.rotating).toBe(false);
  });

  test('ignores a right click', () => {
    fire('pointerdown', [0, 0], { button: 2 }, get('.crop'));
    fire('pointermove', [20, 0]);
    expect(stage.setPointerCapture).not.toHaveBeenCalled();
    expect(editor.adjusted).toBe(false);
  });

  test('zooms and pans with a pinch', () => {
    // The first finger starts rotating the image
    fire('pointerdown', [-50, 0]);
    fire('pointermove', [-50, 20]);
    expect(editor.angle).not.toBe(0);

    fire('pointerdown', [50, 20], { pointerId: 2 });
    expect(editor.angle).toBe(0);
    // A third finger does nothing
    fire('pointerdown', [0, 0], { pointerId: 3 });

    fire('pointermove', [150, 20], { pointerId: 2 });
    expect(viewport.zoom).toBeCloseTo(2);

    // Nothing is dragged with the finger left
    fire('lostpointercapture', [150, 20], { pointerId: 2 });
    fire('pointermove', [-60, 20]);
    expect(editor.adjusted).toBe(false);

    // Pinch again with the same finger
    const { x } = viewport.center;

    fire('pointerdown', [40, 20], { pointerId: 2 });
    fire('pointermove', [-70, 20]);
    fire('pointermove', [30, 20], { pointerId: 2 });
    expect(viewport.center.x).not.toBe(x);
    expect(viewport.zoom).toBeCloseTo(2);
  });

  test('zooms and pans with the wheel', () => {
    fire('wheel', [0, 0], { deltaX: 0, deltaY: -10, ctrlKey: true });
    expect(viewport.zoom).toBeCloseTo(Math.exp(0.1));
    // A large step is limited
    fire('wheel', [0, 0], { deltaX: 0, deltaY: -100, metaKey: true });
    expect(viewport.zoom).toBeCloseTo(Math.exp(0.35));

    viewport.zoomTo(2);
    fire('wheel', [0, 0], { deltaX: 20, deltaY: 10 });
    expect(viewport.center).toEqual({ x: 280, y: 190 });
  });

  test('zooms with a trackpad pinch in Safari', () => {
    fire('gesturestart', [0, 0], { scale: 1 });
    fire('gesturechange', [0, 0], { scale: 1.5 });
    expect(viewport.zoom).toBeCloseTo(1.5);

    // The fingers are handled with the pointer events on a touch screen
    fire('pointerdown', [0, 0]);
    fire('gesturechange', [0, 0], { scale: 3 });
    expect(viewport.zoom).toBeCloseTo(1.5);
    fire('lostpointercapture', [0, 0]);

    detach();
    fire('gesturechange', [0, 0], { scale: 3 });
    expect(viewport.zoom).toBeCloseTo(1.5);
  });
});
