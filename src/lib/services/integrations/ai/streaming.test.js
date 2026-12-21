import { describe, expect, test, vi } from 'vitest';

import { chatCompletions, messages, responses } from './api';
import { generateContent } from './google-api';

global.fetch = vi.fn();

const options = {
  endpoint: 'https://api.example.com',
  headers: {},
  apiKey: 'key',
  model: 'model',
  systemPrompt: 'System',
  maxTokens: 100,
  messages: [{ role: /** @type {const} */ ('user'), text: 'Hi' }],
};

/**
 * Send a request whose response is streamed.
 * @param {(options: any) => Promise<string>} send Function to send it.
 * @param {any[]} events Data of the events.
 * @returns {Promise<{ result: string, received: string[], request: any[] }>} Answer, the text given
 * each time, and the arguments of the request.
 */
const stream = async (send, events) => {
  /** @type {string[]} */
  const received = [];

  vi.mocked(fetch).mockResolvedValueOnce(
    new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    }),
  );

  const result = await send({
    ...options,
    onText: vi.fn((text) => {
      received.push(text);
    }),
  });

  return { result, received, request: /** @type {any[]} */ (vi.mocked(fetch).mock.lastCall) };
};

const ANSWER = { result: 'Hello there', received: ['Hello', 'Hello there'] };

/**
 * APIs, with the events of an answer, those of one cut off at the token limit, and one that comes
 * before the end.
 * @type {[string, (options: any) => Promise<string>, any[], any[]][]}
 */
const APIS = [
  [
    'Chat Completions',
    chatCompletions,
    [
      { choices: [{ delta: { role: 'assistant', content: '' } }] },
      { choices: [{ delta: { content: 'Hello' } }] },
      {
        choices: [{ delta: { content: [{ type: 'thinking' }, { type: 'text', text: ' there' }] } }],
      },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: {} },
    ],
    [{ choices: [{ delta: { content: 'Hel' }, finish_reason: 'length' }] }],
  ],
  [
    'Responses',
    responses,
    [
      { type: 'response.created', response: { status: 'in_progress', error: null } },
      { type: 'response.output_text.delta', delta: 'Hello' },
      { type: 'response.output_text.delta', delta: ' there' },
      {
        type: 'response.completed',
        response: {
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello there' }] }],
        },
      },
    ],
    [
      {
        type: 'response.incomplete',
        response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
      },
    ],
  ],
  [
    'Messages',
    messages,
    [
      { type: 'message_start', message: {} },
      { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Hm' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: ' there' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    ],
    [{ type: 'message_delta', delta: { stop_reason: 'max_tokens' } }],
  ],
  [
    'Gemini',
    generateContent,
    [
      { candidates: [{ content: { parts: [{ text: 'Hm', thought: true }] } }] },
      { candidates: [{ content: { parts: [{ text: 'Hello' }] } }] },
      { candidates: [{ content: { parts: [{ text: ' there' }, {}] }, finishReason: 'STOP' }] },
      { usageMetadata: {} },
    ],
    [{ candidates: [{ finishReason: 'MAX_TOKENS' }] }],
  ],
];

describe('streaming', () => {
  test.each(APIS)('gives the answer of the %s API as it comes', async (label, send, events) => {
    const { result, received, request } = await stream(send, events);

    expect({ result, received }).toEqual(ANSWER);

    if (label === 'Gemini') {
      expect(request[0]).toMatch(/\/model:streamGenerateContent\?alt=sse$/);
    } else {
      expect(JSON.parse(request[1].body).stream).toBe(true);
    }
  });

  test.each(APIS)('reports a problem with the %s API', async (label, send, events, cutOff) => {
    await expect(stream(send, cutOff)).rejects.toThrow('cut off at the token limit');
    await expect(stream(send, events.slice(0, 2))).rejects.toThrow(
      `The connection to the ${label} API was closed before the end.`,
    );
    await expect(stream(send, [{ error: { message: 'Overloaded' } }])).rejects.toThrow(
      `${label} API error: Overloaded`,
    );
  });

  test('reports an error in any form', async () => {
    await expect(
      stream(responses, [{ type: 'response.failed', response: { error: { message: 'A' } } }]),
    ).rejects.toThrow('Responses API error: A');
    await expect(stream(responses, [{ type: 'error', message: 'B' }])).rejects.toThrow(
      'Responses API error: B',
    );
    await expect(stream(responses, [{ type: 'error' }])).rejects.toThrow('Unknown error');
    await expect(
      stream(generateContent, [{ promptFeedback: { blockReason: 'SAFETY' } }]),
    ).rejects.toThrow('Invalid response format from Gemini API.');
  });

  test('takes the end marker for the end of an answer without a reason', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );
    expect(await chatCompletions({ ...options, onText: vi.fn() })).toBe('Hi');
  });

  test('keeps every message of an answer of the Responses API', async () => {
    /**
     * Create an output item.
     * @param {string[]} texts Text parts.
     * @returns {any} Item.
     */
    const createItem = (...texts) => ({
      type: 'message',
      content: texts.map((text) => ({ type: 'output_text', text })),
    });

    const { result, received } = await stream(responses, [
      { type: 'response.output_text.delta', output_index: 1, delta: 'Let me ' },
      { type: 'response.output_text.delta', output_index: 1, delta: 'check.' },
      { type: 'response.output_text.delta', output_index: 2, delta: '```js' },
      {
        type: 'response.completed',
        response: {
          status: 'completed',
          output: [{ type: 'reasoning' }, createItem('Let me ', 'check.'), createItem('```js')],
        },
      },
    ]);

    expect(result).toBe('Let me check.\n\n```js');
    expect(received.at(-1)).toBe(result);
  });

  test('takes a whole response from an endpoint that doesn’t support streaming', async () => {
    const onText = vi.fn();

    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: 'Hi' } }] }),
    );
    expect(await chatCompletions({ ...options, onText })).toBe('Hi');
    expect(onText).not.toHaveBeenCalled();
  });
});
