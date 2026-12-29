import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { editorFirstPane } from '$lib/services/contents/editor';
import { complete } from '$lib/services/integrations/ai/client';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import AssistantChat from './assistant-chat.svelte';

vi.mock('$lib/services/integrations/ai/client', () => ({ complete: vi.fn() }));

const fields = [{ name: 'title', label: 'Title', widget: 'string' }];

/**
 * Render the chat about a new draft of its own, so every test starts with an empty chat.
 * @param {Record<string, any>} [options] Options for `createMockDraft()`.
 * @returns {Promise<any>} Render result.
 */
const renderChat = (options = {}) =>
  renderWithDraft(AssistantChat, {
    draft: createMockDraft({
      fields,
      values: { _default: { title: 'Hello' } },
      ...options,
      draft: { id: crypto.randomUUID(), ...options.draft },
    }),
  });

describe('AssistantChat', () => {
  beforeEach(() => {
    prefs.apiKeys = { anthropic: `sk-ant-api03-${'a'.repeat(40)}` };
    vi.mocked(complete).mockResolvedValue('**Short** answer');
  });

  afterEach(() => {
    prefs.apiKeys = {};
    editorFirstPane.current = null;
  });

  test('sends a suggested message along with the entry, and shows the answer', async () => {
    await renderChat();

    const log = page.getByRole('log', { name: 'Messages' });

    await expect
      .element(log)
      .toMatchTextContent('Ask the AI model about this entry, or have it review and draft');
    await expect
      .element(page.getByRole('button', { name: 'Share this entry with the AI model' }))
      .toMatchTextContent(/This entry$/);

    await page.getByRole('button', { name: 'Summarize this entry.' }).click();

    await expect.element(log.getByText('Short')).toBeVisible();
    await expect.element(log).toMatchTextContent(/^\s*Summarize this entry\.\s*Short answer/);
    expect(page.getByRole('button', { name: 'Proofread this entry.' }).elements()).toHaveLength(0);

    const [[{ systemPrompt, messages }]] = vi.mocked(complete).mock.calls;

    expect(systemPrompt).toContain('"title": "Hello"');
    expect(messages).toEqual([{ role: 'user', text: 'Summarize this entry.' }]);
  });

  test('names a locale without a language name by its code', async () => {
    await renderChat({
      i18n: { i18nEnabled: true, allLocales: ['pt_BR'], defaultLocale: 'pt_BR' },
      values: { pt_BR: { title: 'Olá' } },
    });

    await expect
      .element(page.getByRole('button', { name: 'Share this entry with the AI model' }))
      .toMatchTextContent(/\u2068pt_BR\u2069/);
  });

  test('doesn’t let a suggested message replace the text the user has written', async () => {
    await renderChat();

    const message = page.getByRole('textbox', { name: 'Message' });
    const suggestion = page.getByRole('button', { name: 'Summarize this entry.' });

    await expect.element(suggestion).toBeEnabled();
    await message.fill('My question');
    await expect.element(suggestion).toBeDisabled();
    await message.fill('');
    await expect.element(suggestion).toBeEnabled();
  });

  test('lets the user review the changes proposed in an answer', async () => {
    vi.mocked(complete).mockResolvedValue(
      'Sure\n\n```sveltia-edits\n[{"keyPath":"title","value":"New"}]\n```',
    );
    await renderChat();
    await page.getByRole('button', { name: 'Proofread this entry.' }).click();

    const log = page.getByRole('log');

    await expect.element(log.getByRole('heading', { name: 'Proposed Changes' })).toBeVisible();
    await log.getByRole('button', { name: 'Discard' }).click();
    await expect.element(log.getByRole('status')).toHaveTextContent('Discarded');
  });

  test('goes on with the chat once the panel is opened again', async () => {
    const { entryDraft, unmount } = await renderChat();
    const textbox = page.getByRole('textbox', { name: 'Message' });
    const send = page.getByRole('button', { name: 'Send' });

    await textbox.fill('Hi');
    await expect.element(send).toBeEnabled();
    await unmount();

    await renderWithDraft(AssistantChat, { draft: entryDraft.current });
    await expect.element(textbox).toHaveValue('Hi');
    await textbox.fill('');
    await expect.element(send).toBeDisabled();
    await textbox.fill('Hello');
    await send.click();
    await expect.element(page.getByText('Short')).toBeVisible();
  });

  test('sends the files the user has picked', async () => {
    const { container } = await renderChat();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    await page.getByRole('button', { name: 'Attach Images or Text Files' }).click();
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();

    const picker = /** @type {HTMLInputElement} */ (container.querySelector('input[type="file"]'));
    const transfer = new DataTransfer();

    transfer.items.add(new File(['Some notes'], 'notes.md'));
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.element(page.getByText('notes.md')).toBeVisible();

    await page.getByRole('textbox', { name: 'Message' }).fill('Use it');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('Short')).toBeVisible();
    expect(vi.mocked(complete).mock.lastCall?.[0].messages).toEqual([
      {
        role: 'user',
        text: '<attachment name="notes.md">\nSome notes\n</attachment>\n\nUse it',
      },
    ]);
  });

  test('tells about the locale of the first pane', async () => {
    editorFirstPane.current = { mode: 'edit', locale: 'fr' };
    await renderChat({
      i18n: { i18nEnabled: true, allLocales: ['en', 'fr'], defaultLocale: 'en' },
      values: { en: { title: 'Hello' }, fr: { title: 'Bonjour' } },
    });

    await expect
      .element(page.getByRole('button', { name: 'Share this entry with the AI model' }))
      .toMatchTextContent('This entry (\u2068French\u2069)');

    await page.getByRole('textbox', { name: 'Message' }).fill('Hi');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('Short')).toBeVisible();
    expect(vi.mocked(complete).mock.lastCall?.[0].systemPrompt).toContain('"title": "Bonjour"');
  });

  test('shows an error that can be retried, and the wait that can be stopped', async () => {
    await renderChat();

    vi.mocked(complete).mockRejectedValueOnce(new Error('Overloaded'));
    await page.getByRole('textbox', { name: 'Message' }).fill('Hi');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect.element(page.getByRole('alert')).toMatchTextContent('Overloaded');

    vi.mocked(complete).mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    );
    await page.getByRole('button', { name: 'Try Again' }).click();
    await expect.element(page.getByRole('status')).toHaveTextContent('Thinking…');
    await expect.element(page.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    // An error is only retried while nothing is pending
    expect(page.getByRole('button', { name: 'Try Again' }).elements()).toHaveLength(0);

    await page.getByRole('button', { name: 'Stop' }).click();
    await expect.element(page.getByRole('status')).not.toBeInTheDocument();
    flushSync();
    expect(page.getByRole('alert').elements()).toHaveLength(0);
  });

  test('follows an answer as it comes, unless the user has scrolled up', async () => {
    /** @type {((text: string) => void) | undefined} */
    let sendText;
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(complete).mockImplementation(({ onText }) => {
      sendText = onText;

      return /** @type {Promise<string>} */ (promise);
    });
    await renderChat();

    const log = page.getByRole('log').element();
    const container = /** @type {HTMLElement} */ (log.parentElement).parentElement;

    /** @type {HTMLElement} */ (container).style.height = '300px';
    await page.getByRole('button', { name: 'Proofread this entry.' }).click();
    await vi.waitFor(() => expect(sendText).toBeDefined());

    sendText?.('Line\n\n'.repeat(50));
    await vi.waitFor(() => {
      expect(log.scrollTop).toBeGreaterThan(0);
      expect(log.scrollTop + log.clientHeight).toBeGreaterThanOrEqual(log.scrollHeight - 1);
    });
    await expect.element(page.getByRole('status')).not.toBeInTheDocument();

    const { scrollHeight } = log;

    log.scrollTo({ top: 10, behavior: 'instant' });
    await vi.waitFor(() => expect(log.scrollTop).toBe(10));
    // Let the `scroll` event be handled
    await new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(done));
    });
    sendText?.('Line\n\n'.repeat(100));
    await vi.waitFor(() => expect(log.scrollHeight).toBeGreaterThan(scrollHeight));
    expect(log.scrollTop).toBe(10);

    resolve('Line\n\n'.repeat(100));
    await expect.element(page.getByText('Claude Haiku 5.5').last()).toBeInTheDocument();
    expect(log.scrollTop).toBe(10);
  });

  test('scrolls to the latest message', async () => {
    vi.mocked(complete).mockResolvedValue('Line\n\n'.repeat(100));
    await renderChat();

    const log = page.getByRole('log').element();
    // The panel has a fixed height in the sidebar
    const container = /** @type {HTMLElement} */ (log.parentElement).parentElement;

    /** @type {HTMLElement} */ (container).style.height = '300px';
    await page.getByRole('button', { name: 'Proofread this entry.' }).click();

    await vi.waitFor(() => {
      expect(log.scrollHeight).toBeGreaterThan(log.clientHeight);
      expect(log.scrollTop + log.clientHeight).toBeGreaterThanOrEqual(log.scrollHeight - 1);
    });
  });

  test('shows what is being searched for, and the sources once answered', async () => {
    prefs.assistantWebSearch = true;
    prefs.apiKeys = { ...prefs.apiKeys, firecrawl: `fc-${'a'.repeat(32)}` };

    /** @type {((text: string) => void) | undefined} */
    let sendText;
    /** @type {any} */
    let tool;
    const { promise, resolve } = Promise.withResolvers();
    const search = Promise.withResolvers();

    vi.mocked(complete).mockImplementation(({ onText, tools }) => {
      sendText = onText;
      [tool] = /** @type {any[]} */ (tools);

      return /** @type {Promise<string>} */ (promise);
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => search.promise),
    );

    await renderChat();
    await page.getByRole('button', { name: 'Proofread this entry.' }).click();
    await vi.waitFor(() => expect(tool).toBeDefined());

    const running = tool.run({ query: 'news' }, {});
    const status = page.getByRole('status');

    await expect.element(status).toHaveTextContent('Searching the web for “\u2068news\u2069”…');
    sendText?.('So far');
    await expect.element(page.getByText('So far')).toBeVisible();
    await expect.element(status).toMatchTextContent('Searching the web');

    search.resolve(
      new Response(
        JSON.stringify({ data: { web: [{ url: 'https://example.com/', title: 'News' }] } }),
      ),
    );
    await running;
    await expect.element(status).not.toBeInTheDocument();
    resolve('Done');
    await expect.element(page.getByRole('link', { name: 'News' })).toBeVisible();

    vi.unstubAllGlobals();
    prefs.assistantWebSearch = false;
  });
});
