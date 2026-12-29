/**
 * State of the responsive design mode of the Preview Pane, saved in the entry editor settings.
 */

import { getPreviewTemplate } from '$lib/services/contents/editor/preview-frame';
import { getPreviewSizes, getViewport } from '$lib/services/contents/editor/preview-size';
import { getPreviewStyleURLs } from '$lib/services/contents/editor/preview-styles';
import { entryEditorSettings } from '$lib/services/contents/editor/settings';
import { env } from '$lib/services/user/env.svelte';

/**
 * @import {
 * EntryDraft,
 * EntryEditorPane,
 * PreviewSize,
 * PreviewViewportSettings,
 * } from '$lib/types/private';
 */

/**
 * State of the responsive design mode in a pane.
 * @typedef {object} PreviewViewportState
 * @property {boolean} available Whether the mode is offered in the pane.
 * @property {boolean} active Whether the mode is offered and turned on.
 * @property {PreviewSize[]} sizes Sizes offered.
 * @property {PreviewViewportSettings} viewport Saved state, or the default one. It’s shared by the
 * entries, so it can be enabled where the mode isn’t available.
 */

/**
 * Get the state of the responsive design mode in a pane. The mode takes a preview rendered in a
 * frame, which only a custom preview template, preview style or live preview gives, and a screen
 * large enough.
 * The preview of a disabled locale isn’t rendered, so there’s nothing to resize.
 * @param {EntryDraft | null | undefined} draft Entry draft.
 * @param {EntryEditorPane | null | undefined} pane Mode and locale of the pane.
 * @returns {PreviewViewportState} State.
 */
export const getPreviewViewportState = (draft, pane) => {
  const { collectionName, fileName, currentLocales, previewSizes, canLivePreview } = draft ?? {};
  const sizes = getPreviewSizes(previewSizes);
  const viewport = getViewport(entryEditorSettings.current?.previewViewport, sizes);

  const available =
    pane?.mode === 'preview' &&
    !!currentLocales?.[pane.locale] &&
    !env.isSmallScreen &&
    (!!canLivePreview ||
      !!getPreviewTemplate({ collectionName, fileName }) ||
      !!getPreviewStyleURLs({ collectionName, fileName }).length);

  return { available, active: available && viewport.enabled, sizes, viewport };
};

/**
 * Save changes to the state of the responsive design mode.
 * @param {PreviewSize[]} sizes Sizes offered.
 * @param {Partial<PreviewViewportSettings>} changes Changes.
 */
export const updatePreviewViewport = (sizes, changes) => {
  const viewport = getViewport(entryEditorSettings.current?.previewViewport, sizes);

  entryEditorSettings.current = {
    ...entryEditorSettings.current,
    previewViewport: { ...viewport, ...changes },
  };
};
