import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import RequiredMark from './required-mark.svelte';

describe('RequiredMark', () => {
  test('shows an asterisk hidden from screen readers', async () => {
    const { container } = await render(RequiredMark);
    const mark = /** @type {HTMLElement} */ (container.querySelector('.required'));

    expect(mark).toHaveTextContent('*');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
  });
});
