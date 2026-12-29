// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  customPreviewStyleRegistry,
  customPreviewTemplateRegistry,
} from '$lib/services/api/registries';
import { BUILT_IN_SIZES } from '$lib/services/contents/editor/preview-size';
import { env } from '$lib/services/user/env.svelte';

import { getPreviewViewportState, updatePreviewViewport } from './preview-viewport';

const { entryEditorSettings } = vi.hoisted(() => ({
  entryEditorSettings: { current: /** @type {any} */ (undefined) },
}));

vi.mock('$lib/services/contents/editor/settings', () => ({ entryEditorSettings }));

describe('getPreviewViewportState', () => {
  const pane = { mode: /** @type {const} */ ('preview'), locale: 'en' };

  const draft = /** @type {any} */ ({
    collectionName: 'posts',
    currentLocales: { en: true, fr: false },
  });

  beforeEach(() => {
    customPreviewStyleRegistry.clear();
    customPreviewTemplateRegistry.clear();
    env.isSmallScreen = false;
    entryEditorSettings.current = undefined;
  });

  test('is available with a style, in a preview pane on a large screen', () => {
    expect(getPreviewViewportState(draft, pane).available).toBe(false);

    customPreviewStyleRegistry.add({ url: 'style.css' });
    expect(getPreviewViewportState(draft, pane).available).toBe(true);
    expect(getPreviewViewportState(draft, { ...pane, mode: 'edit' }).available).toBe(false);
    expect(getPreviewViewportState(draft, { ...pane, locale: 'fr' }).available).toBe(false);
    expect(getPreviewViewportState(draft, null).available).toBe(false);
    expect(getPreviewViewportState(null, pane).available).toBe(false);

    env.isSmallScreen = true;
    expect(getPreviewViewportState(draft, pane).available).toBe(false);
  });

  test('is available with a live preview', () => {
    expect(getPreviewViewportState({ ...draft, canLivePreview: true }, pane).available).toBe(true);
  });

  test('is available with a template for the collection or file', () => {
    customPreviewTemplateRegistry.set(
      'posts',
      vi.fn(() => null),
    );
    expect(getPreviewViewportState(draft, pane).available).toBe(true);
    expect(getPreviewViewportState({ ...draft, collectionName: 'pages' }, pane).available).toBe(
      false,
    );
    expect(
      getPreviewViewportState({ ...draft, collectionName: 'x', fileName: 'posts' }, pane).available,
    ).toBe(true);
  });

  test('is only active where it’s available', () => {
    entryEditorSettings.current = { previewViewport: { enabled: true, width: 500, zoom: 1 } };
    expect(getPreviewViewportState(draft, pane)).toEqual({
      available: false,
      active: false,
      sizes: BUILT_IN_SIZES,
      viewport: { enabled: true, width: 500, height: undefined, zoom: 1 },
    });

    customPreviewStyleRegistry.add({ url: 'style.css' });
    expect(getPreviewViewportState(draft, pane).active).toBe(true);

    entryEditorSettings.current = { previewViewport: { enabled: false } };
    expect(getPreviewViewportState(draft, pane).active).toBe(false);
  });

  test('offers the sizes of the draft', () => {
    const previewSizes = [{ label: 'Kiosk', width: 400, height: 500 }];
    const { sizes, viewport } = getPreviewViewportState({ ...draft, previewSizes }, pane);

    expect(sizes).toEqual(previewSizes);
    expect(viewport).toMatchObject({ enabled: false, width: 400, height: 500 });
  });
});

describe('updatePreviewViewport', () => {
  test('saves the changes on top of the current state', () => {
    entryEditorSettings.current = undefined;
    updatePreviewViewport(BUILT_IN_SIZES, { enabled: true });
    expect(entryEditorSettings.current.previewViewport).toEqual({
      enabled: true,
      width: 390,
      height: 844,
      zoom: 'fit',
    });

    entryEditorSettings.current.syncScrolling = true;
    updatePreviewViewport(BUILT_IN_SIZES, { width: 500 });
    expect(entryEditorSettings.current).toEqual({
      syncScrolling: true,
      previewViewport: { enabled: true, width: 500, height: 844, zoom: 'fit' },
    });
  });
});
