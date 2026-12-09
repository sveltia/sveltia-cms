import { flushSync } from 'svelte';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import WidgetFrameModal from './widget-frame-modal.svelte';

/**
 * Get the widget iframe.
 * @returns {HTMLIFrameElement | null} Element.
 */
const getIframe = () => document.querySelector('iframe#widget');

describe('WidgetFrameModal', () => {
  test('keeps the iframe while closed, and replaces it once the key changes', async () => {
    const props = $state({
      open: false,
      /** @type {HTMLIFrameElement | undefined} */
      iframe: undefined,
      key: 1,
      src: 'about:blank',
      id: 'widget',
      title: 'Widget',
    });

    await render(WidgetFrameModal, props);

    const iframe = /** @type {HTMLIFrameElement} */ (getIframe());

    expect(iframe.title).toBe('Widget');
    expect(props.iframe).toBe(iframe);
    expect(iframe.closest('dialog')?.open).toBe(false);

    props.open = true;
    await expect.poll(() => iframe.closest('dialog')?.open).toBe(true);

    // The dialog can be dismissed
    iframe.closest('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    await expect.poll(() => props.open).toBe(false);
    expect(getIframe()).toBe(iframe);

    props.key = 2;
    flushSync();
    expect(getIframe()).not.toBe(iframe);
    expect(props.iframe).toBe(getIframe());
  });
});
