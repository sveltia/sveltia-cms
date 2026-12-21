import { describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

import { mathChunk } from '$lib/services/contents/fields/rich-text/math';

import MathStyles from './math-styles.svelte';

describe('MathStyles', () => {
  test('adds the styles once Temml is loaded', async () => {
    mathChunk.reset();

    const { container } = await render(MathStyles, { trigger: 1 });

    await expect.poll(() => container.querySelector('style')?.textContent).toContain('@font-face');
  });

  test('reports a failure to load Temml', async () => {
    mathChunk.reset();

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.spyOn(mathChunk, 'load').mockRejectedValue(new Error('offline'));
    const { container } = await render(MathStyles, { trigger: 1 });

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalled();
    });
    expect(container.querySelector('style')).toBeNull();
    load.mockRestore();
    log.mockRestore();
  });

  test('tries again when the trigger changes', async () => {
    mathChunk.reset();

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.spyOn(mathChunk, 'load').mockRejectedValueOnce(new Error('offline'));
    const props = $state({ trigger: 1 });
    const { container } = await render(MathStyles, props);

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalled();
    });
    props.trigger = 2;
    await expect.poll(() => container.querySelector('style')).not.toBeNull();
    load.mockRestore();
    log.mockRestore();
  });
});
