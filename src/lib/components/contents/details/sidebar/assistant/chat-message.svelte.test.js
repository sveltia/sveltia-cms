import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createMockDraft } from '$lib/test/draft';

import ChatMessage from './chat-message.svelte';

/**
 * Create a message.
 * @param {Record<string, any>} props Properties.
 * @returns {any} Message.
 */
const createMessage = (props) => ({ id: '1', createdAt: 0, ...props });

/**
 * Render a message. The chat and draft are only given by the tests that need them.
 * @param {Record<string, any>} props Props.
 * @returns {ReturnType<typeof render>} Render result.
 */
const renderMessage = (props) => {
  const componentProps = /** @type {any} */ (props);

  return render(ChatMessage, componentProps);
};

describe('ChatMessage', () => {
  test('shows a message of the user as plain text', async () => {
    await renderMessage({ message: createMessage({ role: 'user', text: '**Hi** <b>' }) });

    await expect.element(page.getByText('**Hi** <b>')).toBeVisible();
    expect(page.getByRole('button').elements()).toHaveLength(0);
    expect(page.getByRole('list').elements()).toHaveLength(0);
  });

  test('shows the files attached to a message', async () => {
    await renderMessage({
      message: createMessage({
        role: 'user',
        text: 'Hi',
        attachments: [{ id: '1', name: 'notes.txt', text: 'Notes' }],
      }),
    });

    await expect
      .element(page.getByRole('list', { name: 'Attached Files' }).getByText('notes.txt'))
      .toBeVisible();
    // It’s been sent, so it can’t be removed
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('renders an answer of the model from Markdown, safely, and copies it', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const text = '**Bold** answer\n\n![Pixel](https://example.com/p.png)<script>alert(1)</script>';

    await renderMessage({
      message: createMessage({ role: 'assistant', text, modelName: 'Claude Haiku 5.5' }),
    });

    await expect.element(page.getByText('Bold')).toHaveProperty('tagName', 'STRONG');
    // A remote image is only a link, so nothing is loaded from elsewhere
    await expect
      .element(page.getByRole('link', { name: 'Pixel' }))
      .toHaveAttribute('href', 'https://example.com/p.png');
    expect(
      page.getByText('Bold').element().parentElement?.parentElement?.querySelector('img, script'),
    ).toBeNull();
    await expect.element(page.getByText('Claude Haiku 5.5')).toBeVisible();

    await page.getByRole('button', { name: 'Copy' }).click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);

    // The browser can refuse, which isn’t reported as an unhandled rejection
    writeText.mockRejectedValueOnce(new DOMException('Not allowed', 'NotAllowedError'));
    await page.getByRole('button', { name: 'Copy' }).click();
    expect(writeText).toHaveBeenCalledTimes(2);
    writeText.mockRestore();
  });

  test('shows an error, with a button to try again if given', async () => {
    const onRetry = vi.fn();
    const message = createMessage({ role: 'error', text: 'Messages API error: 529' });
    const { rerender } = await renderMessage({ message });

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The AI model couldn’t answer. Messages API error: 529');
    expect(page.getByRole('button').elements()).toHaveLength(0);

    await rerender({ message, onRetry });
    await page.getByRole('button', { name: 'Try Again' }).click();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  test('shows the changes proposed in an answer apart from its text', async () => {
    const draft = createMockDraft({ fields: [], values: { _default: {} } });
    const block = '```sveltia-edits\n[{"keyPath":"title","value":"New"}]\n```';

    const edit = {
      id: '1',
      locale: '_default',
      keyPath: 'title',
      value: 'New',
      itemStates: [],
      status: 'proposed',
    };

    const { rerender } = await renderMessage({
      message: createMessage({ role: 'assistant', text: `Sure\n\n${block}`, edits: [edit] }),
      draft,
    });

    await expect.element(page.getByText('Sure')).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Proposed Changes' })).toBeVisible();
    expect(page.getByText('keyPath').elements()).toHaveLength(0);

    await rerender({
      message: createMessage({ role: 'assistant', text: '```sveltia-edits\n[oops\n```' }),
    });
    await expect
      .element(page.getByText('Some proposed changes couldn’t be read.', { exact: false }))
      .toBeVisible();
    await expect.element(page.getByRole('heading')).not.toBeInTheDocument();
  });

  test('lists the sources of an answer under it', async () => {
    await renderMessage({
      message: createMessage({
        role: 'assistant',
        text: 'Answer',
        modelName: 'Claude Haiku 5.5',
        sources: [{ url: 'https://example.com/', title: 'Example' }],
      }),
    });

    await expect.element(page.getByRole('link', { name: 'Example' })).toBeVisible();
  });
});
