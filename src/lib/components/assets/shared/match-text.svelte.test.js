import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import MatchText from './match-text.svelte';

describe('MatchText', () => {
  test('shows the text, hidden from screen readers if asked', async () => {
    const { container } = await render(MatchText, { text: 'A red barn' });
    const line = /** @type {HTMLElement} */ (container.querySelector('.match'));

    expect(line).toHaveTextContent('A red barn');
    expect(line).not.toHaveAttribute('aria-hidden');

    const hidden = await render(MatchText, { text: 'A red barn', hidden: true });

    expect(hidden.container.querySelector('.match')).toHaveAttribute('aria-hidden', 'true');
  });

  test('shows nothing without text', async () => {
    const { container } = await render(MatchText, {});

    expect(container.querySelector('.match')).toBeNull();
  });
});
