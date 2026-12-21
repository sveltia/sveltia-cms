// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest';

import { ASPECT_RATIOS, createImageEditor, FREEFORM } from './editor.svelte';

/**
 * @import { ImageEditor } from './editor.svelte';
 */

/** @type {ImageEditor} */
let editor;

beforeEach(() => {
  editor = createImageEditor();
  editor.load({ width: 400, height: 200 });
});

describe('createImageEditor()', () => {
  test('starts with the whole image', () => {
    expect(editor.base).toEqual({ x: 0, y: 0, width: 400, height: 200, angle: 0 });
    expect(editor.region).toEqual(editor.base);
    expect(editor.angle).toBe(0);
    expect(editor).toMatchObject({
      width: 400,
      height: 200,
      aspectRatio: FREEFORM,
      locked: false,
      adjusted: false,
      modified: false,
    });
  });

  test('moves and resizes the crop', () => {
    const start = editor.getAdjustment();

    editor.resize({ direction: { x: 1, y: 0 }, delta: { x: -100, y: 0 }, minSize: 10, start });
    expect(editor.crop).toEqual({ x: -50, y: 0, width: 300, height: 200 });
    expect(editor).toMatchObject({ width: 300, height: 200, adjusted: true, modified: true });

    editor.move({ x: 20, y: 20 });
    expect(editor.crop).toEqual({ x: -30, y: 0, width: 300, height: 200 });

    // The distance is from where the drag started
    const moveStart = editor.getAdjustment();

    editor.move({ x: 10, y: 0 }, moveStart);
    editor.move({ x: 15, y: 0 }, moveStart);
    expect(editor.crop.x).toBe(-15);

    editor.restore(start);
    expect(editor.adjusted).toBe(false);
  });

  test('crops the image', () => {
    editor.setSize({ width: 100 });
    editor.move({ x: 50, y: 0 });
    editor.applyCrop();

    expect(editor.base).toEqual({ x: 50, y: 0, width: 100, height: 200, angle: 0 });
    expect(editor.crop).toEqual({ x: 0, y: 0, width: 100, height: 200 });
    expect(editor).toMatchObject({ width: 100, height: 200, adjusted: false, modified: true });

    editor.reset();
    expect(editor).toMatchObject({ width: 400, height: 200, modified: false });
  });

  test('rotates the image', () => {
    editor.rotate(90);
    expect(editor.angle).toBe(90);
    expect(editor.crop).toEqual({ x: 0, y: 0, width: 200, height: 400 });
    expect(editor).toMatchObject({ adjusted: true, modified: true });

    editor.rotate(270);
    expect(editor.angle).toBe(-90);

    // The whole image is back along with the angle
    editor.rotate(30);
    editor.rotate(0);
    expect(editor.modified).toBe(false);

    // The image can’t be the same upside down
    editor.rotate(180);
    editor.applyCrop();
    expect(editor).toMatchObject({ width: 400, height: 200, adjusted: false, modified: true });
  });

  test('keeps the crop over the same part of the image while it’s rotated', () => {
    editor.setSize({ width: 50 });
    editor.setSize({ height: 50 });
    editor.move({ x: 100, y: 0 });

    editor.rotate(45);
    editor.rotate(90);
    expect(editor.crop).toEqual({ x: 0, y: 100, width: 50, height: 50 });
  });

  test('brings the crop back along with the angle', () => {
    editor.setSize({ width: 300 });

    const { crop } = editor;

    for (let angle = 1; angle <= 20; angle += 1) {
      editor.rotate(angle);
    }

    expect(editor.crop.width).toBeLessThan(250);
    editor.rotate(0);
    expect(editor.crop).toEqual(crop);

    // Not once the crop has been changed
    editor.rotate(20);
    editor.move({ x: 1, y: 0 });
    editor.rotate(0);
    expect(editor.crop.width).toBeLessThan(250);
  });

  test('keeps the aspect ratio locked after a rotation', () => {
    editor.rotate(30);

    const { width, height } = editor.crop;

    editor.toggleLock();
    editor.rotate(31);
    expect(editor.crop.width / editor.crop.height).toBeCloseTo(width / height);
    editor.rotate(60);
    expect(editor.crop.width / editor.crop.height).toBeCloseTo(width / height);
  });

  test('keeps the exact aspect ratio whatever the crop is rounded to', () => {
    /**
     * Drag the bottom right corner.
     * @param {number} x Horizontal distance.
     */
    const drag = (x) => {
      editor.resize({
        direction: { x: 1, y: 1 },
        delta: { x, y: -4000 },
        minSize: 10,
        start: editor.getAdjustment(),
      });
    };

    editor.load({ width: 4000, height: 4000 });
    editor.setAspectRatio('16:9');
    drag(-3900);
    expect(editor.width).toBe(100);
    drag(1500);
    expect(Math.abs(editor.width / editor.height - 16 / 9)).toBeLessThan(0.002);
  });

  test('picks an aspect ratio', () => {
    editor.setAspectRatio('1:1');
    expect(editor).toMatchObject({ width: 200, height: 200, aspectRatio: '1:1', locked: true });

    // The largest crop with that ratio is kept
    editor.rotate(90);
    expect(editor.crop).toEqual({ x: 0, y: 0, width: 200, height: 200 });

    editor.setAspectRatio(FREEFORM);
    expect(editor).toMatchObject({ width: 200, aspectRatio: FREEFORM, locked: false });
  });

  test('offers the inverse of every aspect ratio, for swapping', () => {
    ASPECT_RATIOS.forEach((ratio) => {
      expect(ASPECT_RATIOS).toContain(ratio.split(':').reverse().join(':'));
    });
  });

  test('picks a portrait aspect ratio, and swaps it', () => {
    editor.setAspectRatio('4:5');
    expect(editor).toMatchObject({ width: 160, height: 200, aspectRatio: '4:5' });

    editor.swap();
    expect(editor.aspectRatio).toBe('5:4');
  });

  test('locks the current aspect ratio', () => {
    editor.toggleLock();
    expect(editor).toMatchObject({ aspectRatio: FREEFORM, locked: true });

    editor.resize({
      direction: { x: 1, y: 0 },
      delta: { x: -200, y: 0 },
      minSize: 10,
      start: editor.getAdjustment(),
    });
    expect(editor).toMatchObject({ width: 200, height: 100 });

    editor.toggleLock();
    expect(editor.locked).toBe(false);

    // A ratio in the list is no longer followed once unlocked
    editor.setAspectRatio('4:3');
    editor.toggleLock();
    expect(editor).toMatchObject({ aspectRatio: FREEFORM, locked: false });
  });

  test('swaps the width and height', () => {
    editor.setSize({ width: 100 });
    editor.setSize({ height: 50 });
    editor.swap();
    expect(editor).toMatchObject({ width: 50, height: 100, locked: false });

    editor.setAspectRatio('16:9');
    editor.swap();
    expect(editor).toMatchObject({ aspectRatio: '9:16', locked: true, height: 200 });

    editor.reset();
    editor.toggleLock();
    editor.swap();
    expect(editor).toMatchObject({ aspectRatio: FREEFORM, width: 100, height: 200 });
  });

  test('crops the image to the given size', () => {
    editor.setSize({ width: 100 });
    expect(editor.crop).toEqual({ x: 0, y: 0, width: 100, height: 200 });

    editor.setSize({ width: 1000 });
    expect(editor.width).toBe(400);

    // The crop is moved if there is no room for it
    editor.setSize({ width: 100 });
    editor.move({ x: 150, y: 0 });
    editor.setSize({ width: 300 });
    expect(editor.crop).toEqual({ x: 50, y: 0, width: 300, height: 200 });
  });

  test('scales the image to the given size with the aspect ratio locked', () => {
    editor.toggleLock();
    editor.setSize({ width: 100 });
    expect(editor).toMatchObject({ width: 100, height: 50, adjusted: false, modified: true });
    expect(editor.region).toEqual({ x: 0, y: 0, width: 400, height: 200, angle: 0 });

    editor.setSize({ height: 100 });
    expect(editor.width).toBe(200);

    // The size is that of the new image, also when it’s cropped
    editor.toggleLock();
    editor.setSize({ width: 50 });
    expect(editor).toMatchObject({ width: 50, height: 100 });
    expect(editor.crop.width).toBe(100);

    // An image isn’t enlarged
    editor.toggleLock();
    editor.setSize({ width: 1000 });
    expect(editor).toMatchObject({ width: 100, height: 200 });
  });

  test('ignores an invalid size', () => {
    editor.setSize({ width: undefined });
    editor.setSize({ width: 0 });
    editor.setSize({ height: -1 });
    editor.setSize({ height: NaN });
    expect(editor.modified).toBe(false);
  });
});
