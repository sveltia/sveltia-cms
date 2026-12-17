import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import AppFrame from './app-frame.svelte';

describe('AppFrame', () => {
  const children = createRawSnippet(() => ({
    // eslint-disable-next-line jsdoc/require-jsdoc
    render: () => '<p>Hello</p>',
  }));

  test('wraps the content without affecting the layout', async () => {
    const { container } = await render(AppFrame, { children });
    const wrapper = /** @type {HTMLElement} */ (container.querySelector('p')?.parentElement);

    expect(wrapper).toHaveClass('app-frame');
    expect(getComputedStyle(wrapper).display).toBe('contents');
  });

  test('leaves the content as it is while it’s not on the background', async () => {
    const { container, rerender } = await render(AppFrame, { active: false, children });
    const paragraph = container.querySelector('p');

    expect(paragraph?.parentElement).not.toHaveClass('app-frame');
    await rerender({ active: true });
    // The content isn’t rendered again
    expect(container.querySelector('p')).toBe(paragraph);
    expect(paragraph?.parentElement).toHaveClass('app-frame');
  });
});
