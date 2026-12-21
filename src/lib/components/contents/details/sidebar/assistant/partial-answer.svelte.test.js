import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import PartialAnswer from './partial-answer.svelte';

describe('PartialAnswer', () => {
  test('shows the text so far, and that changes are being written', async () => {
    const { rerender } = await render(PartialAnswer, { answer: 'Some **bold**' });

    await expect.element(page.getByText('bold')).toHaveProperty('tagName', 'STRONG');
    expect(page.getByRole('status').elements()).toHaveLength(0);

    await rerender({ answer: 'Some **bold** text\n\n```sveltia-edits\n[{"keyPath"' });
    await expect.element(page.getByRole('status')).toHaveTextContent('Writing the changes…');
    expect(page.getByText('keyPath').elements()).toHaveLength(0);

    await rerender({ answer: '```sveltia-edits\n[' });
    await expect.element(page.getByText('bold')).not.toBeInTheDocument();
  });
});
