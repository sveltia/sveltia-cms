// @vitest-environment happy-dom

import { beforeEach, describe, expect, test } from 'vitest';

import { createImageEditor } from './editor.svelte';
import { createImageViewport, MAX_ZOOM } from './viewport.svelte';

/**
 * @import { ImageEditor } from './editor.svelte';
 * @import { ImageViewport } from './viewport.svelte';
 */

/** @type {ImageEditor} */
let editor;
/** @type {ImageViewport} */
let viewport;

beforeEach(() => {
  editor = createImageEditor();
  editor.load({ width: 1800, height: 800 });
  viewport = createImageViewport(editor);
  viewport.size = { width: 1000, height: 560 };
  viewport.bottomInset = 60;
});

describe('createImageViewport()', () => {
  test('fits the image above the toolbar', () => {
    expect(viewport.size).toEqual({ width: 1000, height: 560 });
    expect(viewport.bottomInset).toBe(60);
    // A margin of 50 pixels on each side
    expect(viewport.zoom).toBe(0.5);
    expect(viewport.minZoom).toBe(0.5);
    expect(viewport.fitted).toBe(true);
    expect(viewport.center).toEqual({ x: 500, y: 250 });
  });

  test('doesn’t enlarge a small image', () => {
    editor.load({ width: 10, height: 10 });
    expect(viewport.zoom).toBe(1);
  });

  test('has a zoom level even without a size', () => {
    viewport.size = { width: 0, height: 0 };
    expect(viewport.zoom).toBeGreaterThan(0);
  });

  test('zooms around the center', () => {
    viewport.zoomTo(1);
    expect(viewport.zoom).toBe(1);
    expect(viewport.fitted).toBe(false);
    expect(viewport.center).toEqual({ x: 500, y: 250 });

    viewport.zoomTo(100);
    expect(viewport.zoom).toBe(MAX_ZOOM);

    viewport.zoomTo(0);
    expect(viewport.fitted).toBe(true);
  });

  test('zooms around the given point', () => {
    viewport.zoomTo(1, { x: 600, y: 300 });
    // The point was 100 pixels away from the center on the left, and is now twice as far
    expect(viewport.center).toEqual({ x: 400, y: 200 });
  });

  test('pans the image as far as its edges', () => {
    // The whole image is visible
    viewport.pan({ x: 100, y: 100 });
    expect(viewport.center).toEqual({ x: 500, y: 250 });

    viewport.zoomTo(1);
    viewport.pan({ x: 100, y: -50 });
    expect(viewport.center).toEqual({ x: 600, y: 200 });

    viewport.pan({ x: 10000, y: -10000 });
    // The left edge is 50 pixels away from that of the area
    expect(viewport.center).toEqual({ x: 950, y: 50 });

    viewport.fit();
    expect(viewport.fitted).toBe(true);
    expect(viewport.center).toEqual({ x: 500, y: 250 });
  });

  test('holds the zoom level while the image is rotated', () => {
    viewport.hold(true);
    editor.rotate(90);
    expect(viewport.zoom).toBe(0.5);

    viewport.hold(false);
    expect(viewport.zoom).toBeCloseTo(400 / 1800);
    expect(viewport.fitted).toBe(true);
  });

  test('holds the position while the image is rotated', () => {
    viewport.zoomTo(1);
    viewport.pan({ x: 1000, y: 0 });

    const { center } = viewport;

    viewport.hold(true);
    editor.rotate(90);
    expect(viewport.center).toEqual(center);

    // The image is narrower now
    viewport.hold(false);
    expect(viewport.center.x).toBeLessThan(center.x);

    // Nothing is held any longer once another image is shown
    viewport.hold(true);
    viewport.fit();
    expect(viewport.fitted).toBe(true);
  });
});
