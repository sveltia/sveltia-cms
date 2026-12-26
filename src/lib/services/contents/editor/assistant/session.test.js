import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  createAttachment,
  MAX_ATTACHMENTS,
} from '$lib/services/contents/editor/assistant/attachments';
import {
  applyEdit,
  createEdits,
  getEditState,
  undoEdit,
} from '$lib/services/contents/editor/assistant/edits';
import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
import { readChat, writeChat } from '$lib/services/contents/editor/assistant/storage';
import { trackPendingFieldUpdate } from '$lib/services/contents/editor/pending';
import { complete } from '$lib/services/integrations/ai/client';

import {
  AssistantChat,
  getAssistantChat,
  getRequestMessages,
  MAX_SENT_MESSAGES,
} from './session.svelte';

const { selected } = vi.hoisted(() => ({
  selected: {
    service: { serviceId: 'anthropic' },
    model: { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
  },
}));

vi.mock('$lib/services/contents/editor/assistant/attachments', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  createAttachment: vi.fn(),
}));
vi.mock('$lib/services/contents/editor/assistant/context', () => ({
  createContext: vi.fn(({ includeEntry }) => ({
    systemPrompt: `system ${includeEntry}`,
    truncatedKeyPaths: ['body'],
    canEdit: includeEntry,
  })),
}));
vi.mock('$lib/services/contents/editor/assistant/edits', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  applyEdit: vi.fn(),
  createEdits: vi.fn(() => []),
  getEditState: vi.fn(() => ({ changed: false })),
  undoEdit: vi.fn(),
}));
vi.mock('$lib/services/contents/editor/assistant/model', () => ({
  assistantModelPreference: {
    getSelected: vi.fn(() => selected),
    request: vi.fn(async () => ({ ...selected, apiKey: 'key' })),
  },
}));
vi.mock('$lib/services/contents/editor/assistant/storage', () => ({
  getChatStore: vi.fn(() => ({ id: 'github:a/b' })),
  getOpenChatId: vi.fn((key) => JSON.stringify(key)),
  openChats: new Map(),
  readChat: vi.fn(async () => []),
  writeChat: vi.fn(async () => {}),
}));
vi.mock('$lib/services/integrations/ai/client', () => ({ complete: vi.fn() }));

const draft = /** @type {any} */ ({ id: 'draft', currentValues: { en: { title: 'Hello' } } });

/**
 * Create a chat whose stored messages have been read.
 * @param {any[]} [stored] Stored messages.
 * @returns {Promise<AssistantChat>} Chat.
 */
const createChat = async (stored = []) => {
  vi.mocked(readChat).mockResolvedValueOnce(stored);

  const chat = new AssistantChat(['posts', 'a']);

  await vi.waitFor(() => expect(chat.loaded).toBe(true));

  return chat;
};

/**
 * Create a message.
 * @param {'user' | 'assistant' | 'error'} role Role.
 * @param {string} text Text.
 * @returns {any} Message.
 */
const msg = (role, text) => ({ id: text, role, text, createdAt: 0 });

describe('getRequestMessages()', () => {
  test('drops errors, starts with the user and joins messages of the same role', () => {
    expect(
      getRequestMessages([
        msg('assistant', 'Hello'),
        msg('user', 'A'),
        msg('error', 'Oops'),
        msg('assistant', ' '),
        msg('user', 'B'),
        msg('assistant', 'C'),
      ]),
    ).toEqual([
      { role: 'user', text: 'A\n\nB' },
      { role: 'assistant', text: 'C' },
    ]);
    expect(getRequestMessages([msg('assistant', 'Hello')])).toEqual([]);
  });

  test('sends the attached files, the latest ones first as far as there’s room', () => {
    const image = { type: 'image/webp', data: 'AAAA' };
    const images = Array.from({ length: 6 }, (_, id) => ({ id: String(id), name: 'a.png', image }));

    const messages = [
      { ...msg('user', 'A'), attachments: images },
      { ...msg('user', 'B'), attachments: images },
      msg('assistant', 'C'),
      { ...msg('user', 'D'), attachments: [{ id: 'x', name: 'x.txt', text: 'X' }] },
    ];

    const [first, , last] = getRequestMessages(messages, { vision: true });

    // All of those in the second message, and the rest of the first
    expect(first.images).toHaveLength(10);
    expect(first.text.match(/which is not included/g)).toHaveLength(2);
    expect(first.text).toMatch(/^\[Attached image "a\.png"\]/);
    expect(first.text).toMatch(/\n\nA\n\n\[Attached image[^]+\n\nB$/);
    expect(last).toEqual({
      role: 'user',
      text: '<attachment name="x.txt">\nX\n</attachment>\n\nD',
    });
    expect(getRequestMessages(messages)[0]).not.toHaveProperty('images');
    expect(
      getRequestMessages([msg('user', 'A'), { ...msg('user', 'B'), attachments: [images[0]] }], {
        vision: true,
      }),
    ).toEqual([{ role: 'user', text: 'A\n\n[Attached image "a.png"]\n\nB', images: [image] }]);
  });

  test('sends the latest messages only', () => {
    const messages = Array.from({ length: MAX_SENT_MESSAGES + 2 }, (_, index) =>
      msg(index % 2 ? 'assistant' : 'user', String(index)),
    );

    expect(getRequestMessages(messages)).toHaveLength(MAX_SENT_MESSAGES);
    expect(getRequestMessages(messages)[0].text).toBe('2');
  });
});

describe('AssistantChat', () => {
  beforeEach(() => {
    vi.mocked(complete).mockResolvedValue('Answer');
  });

  test('reads the stored messages, keeping one sent in the meantime after them', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(readChat).mockReturnValueOnce(/** @type {any} */ (promise));

    const chat = new AssistantChat(['posts', 'a']);

    expect(readChat).toHaveBeenCalledWith(['posts', 'a']);
    chat.messages.push(msg('user', 'New'));
    resolve([msg('user', 'Old')]);
    await vi.waitFor(() => expect(chat.loaded).toBe(true));
    expect(chat.messages.map(({ text }) => text)).toEqual(['Old', 'New']);
  });

  test('sends the message with the entry and saves the answer', async () => {
    const chat = await createChat([msg('user', 'Old'), msg('assistant', 'Reply')]);
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(complete).mockReturnValueOnce(/** @type {any} */ (promise));
    chat.input = '  Hi  ';

    const sending = chat.send({ draft, locale: 'en' });

    await vi.waitFor(() => expect(chat.pending).toBe(true));
    expect(chat.input).toBe('');
    // The question is saved before the answer comes
    expect(vi.mocked(writeChat).mock.lastCall?.[1].map(({ text }) => text)).toEqual([
      'Old',
      'Reply',
      'Hi',
    ]);
    resolve('Answer');
    await sending;

    expect(complete).toHaveBeenCalledWith({
      service: { serviceId: 'anthropic' },
      model: { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
      apiKey: 'key',
      systemPrompt: 'system true',
      messages: [
        { role: 'user', text: 'Old' },
        { role: 'assistant', text: 'Reply' },
        { role: 'user', text: 'Hi' },
      ],
      signal: expect.any(AbortSignal),
      onText: expect.any(Function),
    });
    expect(chat.pending).toBe(false);
    expect(chat.messages.at(-1)).toMatchObject({
      role: 'assistant',
      text: 'Answer',
      modelName: 'Claude Haiku 5.5',
      id: expect.any(String),
      createdAt: expect.any(Number),
    });
    expect(vi.mocked(writeChat).mock.lastCall?.[1].map(({ text }) => text)).toEqual([
      'Old',
      'Reply',
      'Hi',
      'Answer',
    ]);
  });

  test('leaves out the entry if the user asks', async () => {
    const chat = await createChat();

    chat.input = 'Hi';
    chat.includeEntry = false;
    await chat.send({ draft, locale: 'en' });
    expect(vi.mocked(complete).mock.lastCall?.[0].systemPrompt).toBe('system false');
  });

  test('keeps the changes proposed in an answer, to be reviewed', async () => {
    const answer = 'Sure\n\n```sveltia-edits\n[{"keyPath":"title","value":"New"}]\n```';
    const edit = /** @type {any} */ ({ id: '1', keyPath: 'title', status: 'proposed' });
    const chat = await createChat();

    vi.mocked(complete).mockResolvedValue(answer);
    vi.mocked(createEdits).mockReturnValueOnce([edit]);
    chat.input = 'Change the title';
    await chat.send({ draft, locale: 'en' });
    expect(createEdits).toHaveBeenCalledExactlyOnceWith({
      draft,
      locale: 'en',
      proposals: [{ keyPath: 'title', value: 'New' }],
      baseValues: { en: { title: 'Hello' } },
      truncatedKeyPaths: ['body'],
    });

    const message = /** @type {any} */ (chat.messages.at(-1));

    expect(message).toMatchObject({ text: answer, edits: [edit] });

    vi.mocked(writeChat).mockClear();
    await chat.applyEdits(draft, message.edits);
    expect(applyEdit).toHaveBeenCalledExactlyOnceWith(draft, message.edits[0]);
    await chat.undoEdit(draft, message.edits[0]);
    expect(undoEdit).toHaveBeenCalledExactlyOnceWith(draft, message.edits[0]);
    chat.discardEdit(message.edits[0]);
    expect(message.edits[0].status).toBe('discarded');
    expect(writeChat).toHaveBeenCalledTimes(3);

    // None is taken from a model that hasn’t seen the entry
    chat.input = 'Again';
    chat.includeEntry = false;
    await chat.send({ draft, locale: 'en' });
    expect(createEdits).toHaveBeenCalledOnce();
    expect(chat.messages.at(-1)).not.toHaveProperty('edits');
  });

  test('waits for what was just typed, without overwriting it', async () => {
    const edits = /** @type {any[]} */ ([{ id: '1' }, { id: '2' }, { id: '3' }]);
    const chat = await createChat();
    const { promise, resolve } = Promise.withResolvers();

    // The user has been told that the second field has changed, but not that the third one has
    vi.mocked(getEditState).mockImplementation(
      (_draft, { id }) => /** @type {any} */ ({ changed: id === '2' }),
    );
    trackPendingFieldUpdate(/** @type {any} */ (promise));

    const applying = chat.applyEdits(draft, edits);

    expect(applyEdit).not.toHaveBeenCalled();
    vi.mocked(getEditState).mockImplementation(
      (_draft, { id }) => /** @type {any} */ ({ changed: id !== '1' }),
    );
    resolve(undefined);
    await applying;
    expect(vi.mocked(applyEdit).mock.calls.map(([, { id }]) => id)).toEqual(['1', '2']);
  });

  test('sends nothing without a message, while waiting, or without an API key', async () => {
    const chat = await createChat();

    chat.input = '  ';
    await chat.send({ draft, locale: 'en' });

    chat.input = 'Hi';
    chat.pending = true;
    await chat.send({ draft, locale: 'en' });
    chat.pending = false;

    vi.mocked(assistantModelPreference.request).mockResolvedValueOnce(undefined);
    await chat.send({ draft, locale: 'en' });
    expect(chat.input).toBe('Hi');

    // The message was changed while the user was entering the key
    vi.mocked(assistantModelPreference.request).mockImplementationOnce(async () => {
      chat.input = 'Hello';

      return /** @type {any} */ ({ ...selected, apiKey: 'key' });
    });
    await chat.send({ draft, locale: 'en' });

    expect(complete).not.toHaveBeenCalled();
    expect(chat.messages).toEqual([]);
  });

  test('attaches files to a message', async () => {
    const image = { type: 'image/webp', data: 'AAAA' };
    const chat = await createChat();

    vi.mocked(createAttachment).mockImplementation(async ({ name }) =>
      name.endsWith('.bin')
        ? { problem: 'unsupported' }
        : {
            attachment: { id: name, name, ...(name.endsWith('.png') ? { image } : { text: 'T' }) },
          },
    );

    const attaching = chat.attachFiles([new File([], 'a.txt'), new File([], 'b.bin')]);

    chat.input = 'Hi';
    expect(chat.reading).toBe(2);
    expect(chat.canSend).toBe(false);
    await attaching;
    expect(chat.canSend).toBe(true);
    expect(chat.attachments).toEqual([{ id: 'a.txt', name: 'a.txt', text: 'T' }]);
    expect(chat.attachmentError).toEqual({ name: 'b.bin', problem: 'unsupported' });

    // The selected model doesn’t accept images
    await chat.attachFiles([new File([], 'c.png')]);
    expect(chat.attachmentError).toBeUndefined();
    expect(chat.visionNeeded).toBe(true);
    await chat.send({ draft, locale: 'en' });
    expect(complete).not.toHaveBeenCalled();
    chat.removeAttachment('c.png');
    expect(chat.visionNeeded).toBe(false);

    await chat.send({ draft, locale: 'en' });
    expect(chat.attachments).toEqual([]);
    expect(chat.messages[0]).toMatchObject({
      text: 'Hi',
      attachments: [{ id: 'a.txt', name: 'a.txt', text: 'T' }],
    });

    await chat.attachFiles(
      Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, index) => new File([], `${index}.txt`)),
    );
    expect(chat.attachments).toHaveLength(MAX_ATTACHMENTS);
    expect(chat.attachmentError).toEqual({ name: '10.txt', problem: 'too_many' });
  });

  test('shows the answer as it comes, and keeps it if it’s stopped', async () => {
    const chat = await createChat();

    vi.mocked(complete).mockImplementation(
      ({ signal, onText }) =>
        new Promise((resolve, reject) => {
          onText?.('So');
          onText?.('Some text\n\n```sveltia-edits\n[{');
          signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    );
    chat.input = 'Hi';

    const sending = chat.send({ draft, locale: 'en' });

    await vi.waitFor(() => expect(chat.partialAnswer).toMatch(/^Some text/));
    chat.stop();
    await sending;
    expect(chat.partialAnswer).toBe('');
    expect(chat.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Some text' });

    // An answer cut off by an error can be asked for again
    vi.mocked(complete).mockImplementation(async ({ onText }) => {
      onText?.('Some');
      throw new Error('Closed');
    });
    chat.input = 'Hi';
    await chat.send({ draft, locale: 'en' });
    expect(chat.messages.at(-1)).toMatchObject({ role: 'error', text: 'Closed' });
    expect(chat.partialAnswer).toBe('');
  });

  test('takes an empty answer for an error', async () => {
    const chat = await createChat();

    vi.mocked(complete).mockResolvedValueOnce('\n');
    chat.input = 'Hi';
    await chat.send({ draft, locale: 'en' });
    expect(chat.messages.at(-1)).toMatchObject({ role: 'error', text: 'The answer is empty.' });
  });

  test('shows an error, which can be retried', async () => {
    const chat = await createChat();

    vi.mocked(complete).mockRejectedValueOnce(new Error('Overloaded'));
    chat.input = 'Hi';
    await chat.send({ draft, locale: 'en' });
    expect(chat.messages.map(({ role, text }) => [role, text])).toEqual([
      ['user', 'Hi'],
      ['error', 'Overloaded'],
    ]);

    // Not while waiting, nor without an API key
    chat.pending = true;
    await chat.retry({ draft, locale: 'en' });
    chat.pending = false;
    vi.mocked(assistantModelPreference.request).mockResolvedValueOnce(undefined);
    await chat.retry({ draft, locale: 'en' });
    expect(complete).toHaveBeenCalledOnce();

    await chat.retry({ draft, locale: 'en' });
    expect(chat.messages.map(({ role, text }) => [role, text])).toEqual([
      ['user', 'Hi'],
      ['assistant', 'Answer'],
    ]);

    // Nothing to retry now
    await chat.retry({ draft, locale: 'en' });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  test('stops waiting for the answer, keeping the question', async () => {
    const chat = await createChat();

    vi.mocked(complete).mockImplementationOnce(
      ({ signal }) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    );
    chat.input = 'Hi';

    const sending = chat.send({ draft, locale: 'en' });

    await vi.waitFor(() => expect(chat.pending).toBe(true));
    chat.stop();
    await sending;
    flushSync();
    expect(chat.pending).toBe(false);
    expect(chat.messages.map(({ role }) => role)).toEqual(['user']);

    // Nothing to stop
    chat.stop();
  });
});

describe('getAssistantChat()', () => {
  test('keeps a chat for each key', () => {
    const chat = getAssistantChat(['posts', 'x']);

    expect(getAssistantChat(['posts', 'x'])).toBe(chat);
    expect(getAssistantChat(['posts', 'y'])).not.toBe(chat);
  });

  test('saves a chat under the key it has been given', async () => {
    const chat = getAssistantChat(['posts', '?_draft=z']);

    chat.key = ['posts', 'z'];
    await vi.waitFor(() => expect(chat.loaded).toBe(true));
    vi.mocked(complete).mockResolvedValueOnce('Answer');
    chat.input = 'Hi';
    await chat.send({ draft, locale: 'en' });
    expect(vi.mocked(writeChat).mock.lastCall?.[0]).toEqual(['posts', 'z']);
    // The store it was opened with, even if the user has signed in to another repository
    expect(vi.mocked(writeChat).mock.lastCall?.[2]).toEqual({ id: 'github:a/b' });
  });
});
