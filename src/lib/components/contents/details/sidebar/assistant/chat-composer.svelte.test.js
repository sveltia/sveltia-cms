import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { cmsConfig } from '$lib/services/config/state';
import { prefs } from '$lib/services/user/prefs.svelte';

import ChatComposer from './chat-composer.svelte';

/**
 * Create a chat, as far as the composer uses it.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Chat.
 */
const createChat = (props = {}) => {
  const chat = $state({
    pending: false,
    input: '',
    includeEntry: true,
    attachments: [],
    reading: 0,
    attachmentError: undefined,
    visionNeeded: false,
    /**
     * Whether the message can be sent.
     * @returns {boolean} Result.
     */
    get canSend() {
      return !!this.input;
    },
    ...props,
  });

  return Object.assign(chat, {
    stop: vi.fn(),
    attachFiles: vi.fn(),
    removeAttachment: vi.fn(),
  });
};

describe('ChatComposer', () => {
  const originalConfig = cmsConfig.current;

  beforeEach(() => {
    prefs.defaultAssistantService = undefined;
    prefs.defaultAssistantModel = undefined;
    prefs.assistantWebSearch = undefined;
    cmsConfig.current = originalConfig;
  });

  test('sends the message with the button or Enter, not Shift+Enter or during IME input', async () => {
    const chat = createChat();
    const onSend = vi.fn();

    await render(ChatComposer, { chat, localeLabel: undefined, onAttach: vi.fn(), onSend });

    const textbox = page.getByRole('textbox', { name: 'Message' });
    const send = page.getByRole('button', { name: 'Send' });

    await expect.element(send).toBeDisabled();

    // Nothing to send yet
    await textbox.click();
    await userEvent.keyboard('{Enter}');
    expect(onSend).not.toHaveBeenCalled();

    await textbox.fill('Hi');
    expect(chat.input).toBe('Hi');
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(onSend).not.toHaveBeenCalled();

    textbox
      .element()
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    expect(onSend).not.toHaveBeenCalled();
    // In Safari, the composition is already over
    textbox.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }));
    expect(onSend).not.toHaveBeenCalled();

    await userEvent.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledOnce();

    await send.click();
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  test('stops the request in flight', async () => {
    const chat = createChat({ pending: true, input: 'Hi' });

    await render(ChatComposer, {
      chat,
      localeLabel: undefined,
      onAttach: vi.fn(),
      onSend: vi.fn(),
    });

    expect(page.getByRole('button', { name: 'Send' }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('combobox', { name: 'Select Model' })).toBeDisabled();
    await page.getByRole('button', { name: 'Stop' }).click();
    expect(chat.stop).toHaveBeenCalledOnce();
  });

  test('shares the entry or not', async () => {
    const chat = createChat();

    await render(ChatComposer, { chat, localeLabel: 'French', onAttach: vi.fn(), onSend: vi.fn() });

    const toggle = page.getByRole('button', { name: 'Share this entry with the AI model' });

    await expect.element(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.element(toggle).toMatchTextContent('This entry (\u2068French\u2069)');
    await toggle.click();
    expect(chat.includeEntry).toBe(false);
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    expect(chat.includeEntry).toBe(true);
  });

  test('shows the attached files, which can be removed', async () => {
    const onAttach = vi.fn();

    const chat = createChat({
      attachments: [
        { id: '1', name: 'photo.png', image: { type: 'image/gif', data: 'R0lGODlhAQABAAAAACw=' } },
        { id: '2', name: 'notes.txt', text: 'Notes' },
      ],
      reading: 1,
      attachmentError: { name: 'a.bin', problem: 'unsupported' },
      visionNeeded: true,
    });

    await render(ChatComposer, { chat, localeLabel: undefined, onAttach, onSend: vi.fn() });

    const list = page.getByRole('list', { name: 'Attached Files' });

    await expect.element(list.getByText('photo.png')).toBeVisible();
    expect(list.element().querySelectorAll('img')).toHaveLength(1);
    await expect.element(page.getByRole('status')).toHaveTextContent('Reading files…');
    await expect
      .element(page.getByText(/neither an image nor a text file/))
      .toMatchTextContent('a.bin');
    await expect.element(page.getByText(/can’t see images/)).toBeVisible();

    await list.getByRole('button', { name: /Remove .*notes\.txt/ }).click();
    expect(chat.removeAttachment).toHaveBeenCalledExactlyOnceWith('2');
    await page.getByRole('button', { name: 'Attach Images or Text Files' }).click();
    expect(onAttach).toHaveBeenCalledOnce();
  });

  test('attaches pasted files, unless they come with text', async () => {
    const chat = createChat();

    await render(ChatComposer, {
      chat,
      localeLabel: undefined,
      onAttach: vi.fn(),
      onSend: vi.fn(),
    });

    /**
     * Paste a file.
     * @param {string} [text] Text that comes with it.
     * @returns {boolean} Whether the browser is left to paste it.
     */
    const paste = (text) => {
      const clipboardData = new DataTransfer();

      clipboardData.items.add(new File(['x'], 'image.png', { type: 'image/png' }));

      if (text) {
        clipboardData.setData('text/plain', text);
        clipboardData.setData('text/html', `<p>${text}</p>`);
      }

      return page
        .getByRole('textbox', { name: 'Message' })
        .element()
        .dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
        );
    };

    expect(paste('Cell')).toBe(true);
    expect(chat.attachFiles).not.toHaveBeenCalled();
    expect(paste()).toBe(false);
    expect(chat.attachFiles.mock.calls[0][0][0].name).toBe('image.png');
  });

  test('keeps a drag of text over the message box from the drop zone around it', async () => {
    const onDrag = vi.fn();

    const { container } = await render(ChatComposer, {
      chat: createChat(),
      localeLabel: undefined,
      onAttach: vi.fn(),
      onSend: vi.fn(),
    });

    const textbox = page.getByRole('textbox', { name: 'Message' }).element();
    const text = new DataTransfer();
    const files = new DataTransfer();

    text.setData('text/plain', 'Text');
    files.items.add(new File(['x'], 'a.txt'));
    container.addEventListener('dragover', onDrag);
    container.addEventListener('drop', onDrag);

    ['dragover', 'drop'].forEach((type) => {
      textbox.dispatchEvent(new DragEvent(type, { dataTransfer: text, bubbles: true }));
    });
    expect(onDrag).not.toHaveBeenCalled();
    textbox.dispatchEvent(new DragEvent('dragover', { dataTransfer: files, bubbles: true }));
    expect(onDrag).toHaveBeenCalledOnce();
  });

  test('turns web search on and off, if allowed', async () => {
    const chat = createChat();
    const props = { chat, localeLabel: undefined, onAttach: vi.fn(), onSend: vi.fn() };
    const { unmount } = await render(ChatComposer, props);
    const toggle = page.getByRole('button', { name: 'Search the web' });

    expect(toggle.elements()).toHaveLength(0);
    await unmount();

    await render(ChatComposer, { ...props, canSearchWeb: true });
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    expect(prefs.assistantWebSearch).toBe(true);
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    expect(prefs.assistantWebSearch).toBe(false);
    chat.pending = true;
    await expect.element(toggle).toBeDisabled();
  });

  test('doesn’t send to a model that can’t search the web while it’s on', async () => {
    cmsConfig.current = /** @type {any} */ ({
      ai_providers: [{ vendor: 'anthropic', models: [{ id: 'no-tools', toolCalling: false }] }],
    });
    prefs.defaultAssistantService = 'anthropic';
    prefs.defaultAssistantModel = 'no-tools';
    prefs.assistantWebSearch = true;

    const onSend = vi.fn();

    await render(ChatComposer, {
      chat: createChat({ input: 'Hi' }),
      localeLabel: undefined,
      canSearchWeb: true,
      onAttach: vi.fn(),
      onSend,
    });

    await expect.element(page.getByRole('alert')).toMatchTextContent('can’t search the web');
    await expect.element(page.getByRole('button', { name: 'Send' })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Message' }).click();
    await userEvent.keyboard('{Enter}');
    expect(onSend).not.toHaveBeenCalled();

    await page.getByRole('button', { name: 'Search the web' }).click();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  });
});
