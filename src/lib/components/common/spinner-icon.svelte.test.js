import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import SpinnerIcon from './spinner-icon.svelte';

describe('SpinnerIcon', () => {
  test('shows a turning icon hidden from assistive technologies', async () => {
    const { container } = await render(SpinnerIcon);
    const icon = /** @type {HTMLElement} */ (container.querySelector('.icon'));

    expect(icon).toHaveTextContent('progress_activity');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.getAnimations()).toHaveLength(1);
  });
});
