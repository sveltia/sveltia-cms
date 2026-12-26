import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chatCompletions, messages, responses } from './api.js';

// Mock fetch globally
global.fetch = vi.fn();

const defaultOptions = {
  endpoint: 'https://api.example.com/v1/messages',
  headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-api-key' },
  model: 'test-model',
  systemPrompt: 'You are helpful.',
  messages: [{ role: /** @type {const} */ ('user'), text: 'Hello!' }],
};

describe('AI API Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('messages', () => {
    describe('request', () => {
      it('should send a POST request to the endpoint with the given headers', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
            status: 200,
          }),
        );

        await messages(defaultOptions);

        expect(fetch).toHaveBeenCalledWith(
          defaultOptions.endpoint,
          expect.objectContaining({
            method: 'POST',
            headers: defaultOptions.headers,
            redirect: 'error',
          }),
        );
      });
    });

    describe('request body', () => {
      it('should include model, max_tokens, system, and messages without temperature', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
            status: 200,
          }),
        );

        await messages(defaultOptions);

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.model).toBe(defaultOptions.model);
        expect(body.max_tokens).toBe(16_000);
        expect(body).not.toHaveProperty('temperature');
        expect(body.system).toBe(defaultOptions.systemPrompt);
        expect(body.messages).toEqual([{ role: 'user', content: 'Hello!' }]);
      });

      it('should use custom maxTokens', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
            status: 200,
          }),
        );

        await messages({ ...defaultOptions, maxTokens: 2000 });

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.max_tokens).toBe(2000);
      });

      it('should include extra body parameters', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), {
            status: 200,
          }),
        );

        const extraBody = { custom_param: 'custom_value' };

        await messages({ ...defaultOptions, extraBody });

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.custom_param).toBe('custom_value');
      });
    });

    describe('response handling', () => {
      it('should return trimmed text from content array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [{ type: 'text', text: '  response text  ' }] }), {
            status: 200,
          }),
        );

        const result = await messages(defaultOptions);

        expect(result).toBe('response text');
      });

      it('should skip leading thinking blocks and return the text block', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [
                { type: 'thinking', thinking: '', signature: 'sig' },
                { type: 'text', text: '  response text  ' },
              ],
            }),
            { status: 200 },
          ),
        );

        const result = await messages(defaultOptions);

        expect(result).toBe('response text');
      });

      it('should join the text blocks', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [
                { type: 'text', text: ' ["a", ' },
                { type: 'text', text: '"b"] ' },
              ],
            }),
            { status: 200 },
          ),
        );

        const result = await messages(defaultOptions);

        expect(result).toBe('["a", "b"]');
      });

      it('should throw when the request is declined', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [],
              stop_reason: 'refusal',
              stop_details: { type: 'refusal', category: 'general_harms' },
            }),
            { status: 200 },
          ),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'The request was declined by the Messages API.',
        );
      });

      it('should throw when the response is cut off at the token limit', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [{ type: 'text', text: '["a", "b' }],
              stop_reason: 'max_tokens',
            }),
            { status: 200 },
          ),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'The response from the Messages API was cut off at the token limit.',
        );
      });

      it('should throw when there is no text block', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: [null, { type: 'thinking', thinking: '', signature: 'sig' }],
            }),
            { status: 200 },
          ),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Invalid response format from Messages API.',
        );
      });

      it('should throw on missing content array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Invalid response format from Messages API.',
        );
      });

      it('should throw on empty content array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: [] }), { status: 200 }),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Invalid response format from Messages API.',
        );
      });

      it('should throw on non-array content', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ content: 'not-an-array' }), { status: 200 }),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Invalid response format from Messages API.',
        );
      });
    });

    describe('error handling', () => {
      it('should throw with status and message on non-OK response', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Invalid key' } }), {
            status: 401,
            statusText: 'Unauthorized',
          }),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Messages API error: 401 Unauthorized - Invalid key',
        );
      });

      it('should throw with status only when error message is missing', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({}), { status: 500, statusText: 'Internal Error' }),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Messages API error: 500 Internal Error',
        );
      });

      it('should throw when error body is not valid JSON', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response('not json', { status: 503, statusText: 'Unavailable' }),
        );

        await expect(messages(defaultOptions)).rejects.toThrow(
          'Messages API error: 503 Unavailable',
        );
      });
    });
  });

  describe('chatCompletions', () => {
    describe('request', () => {
      it('should send a POST request to the endpoint with the given headers', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ choices: [{ message: { content: 'response' } }] }), {
            status: 200,
          }),
        );

        await chatCompletions(defaultOptions);

        expect(fetch).toHaveBeenCalledWith(
          defaultOptions.endpoint,
          expect.objectContaining({
            method: 'POST',
            headers: defaultOptions.headers,
            redirect: 'error',
          }),
        );
      });

      it('should include messages array with system and user messages', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: 'response' } }],
            }),
            { status: 200 },
          ),
        );

        await chatCompletions(defaultOptions);

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.messages).toEqual([
          { role: 'system', content: defaultOptions.systemPrompt },
          { role: 'user', content: 'Hello!' },
        ]);
      });

      it('should include max_tokens and extra body parameters', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: 'response' } }],
            }),
            { status: 200 },
          ),
        );

        await chatCompletions({
          ...defaultOptions,
          maxTokens: 1000,
          extraBody: { reasoning_effort: 'high', temperature: 0.3 },
        });

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.model).toBe(defaultOptions.model);
        expect(body.max_tokens).toBe(1000);
        expect(body.reasoning_effort).toBe('high');
        expect(body.temperature).toBe(0.3);
      });

      it('should set stream to false', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: 'response' } }],
            }),
            { status: 200 },
          ),
        );

        await chatCompletions(defaultOptions);

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.stream).toBe(false);
      });
    });

    describe('response handling', () => {
      it('should return trimmed text from choices array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: '  response text  ' } }],
            }),
            { status: 200 },
          ),
        );

        const result = await chatCompletions(defaultOptions);

        expect(result).toBe('response text');
      });

      it('should throw when the response is cut off at the token limit', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: '["Bonjour", "Comment' }, finish_reason: 'length' }],
            }),
            { status: 200 },
          ),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'The response from the Chat Completions API was cut off at the token limit.',
        );
      });

      it('should throw on missing choices array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Invalid response format from Chat Completions API.',
        );
      });

      it('should throw on empty choices array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ choices: [] }), { status: 200 }),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Invalid response format from Chat Completions API.',
        );
      });

      it('should throw when message.content is missing', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: {} }],
            }),
            { status: 200 },
          ),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Invalid response format from Chat Completions API.',
        );
      });
    });

    describe('error handling', () => {
      it('should throw with status and message on non-OK response', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'API error' } }), {
            status: 400,
            statusText: 'Bad Request',
          }),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Chat Completions API error: 400 Bad Request - API error',
        );
      });

      it('should read an error message at the top level of the body', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Unauthorized' }), {
            status: 401,
            statusText: 'Unauthorized',
          }),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Chat Completions API error: 401 Unauthorized - Unauthorized',
        );
      });

      it('should throw with status only when error message is missing', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({}), { status: 502, statusText: 'Bad Gateway' }),
        );

        await expect(chatCompletions(defaultOptions)).rejects.toThrow(
          'Chat Completions API error: 502 Bad Gateway',
        );
      });
    });
  });

  describe('responses', () => {
    describe('request', () => {
      it('should send a POST request to the endpoint with the given headers', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ output_text: 'response' }), { status: 200 }),
        );

        await responses(defaultOptions);

        expect(fetch).toHaveBeenCalledWith(
          defaultOptions.endpoint,
          expect.objectContaining({
            method: 'POST',
            headers: defaultOptions.headers,
            redirect: 'error',
          }),
        );
      });

      it('should include instructions, input, store, and max_output_tokens', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ output_text: 'response' }), { status: 200 }),
        );

        await responses(defaultOptions);

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.instructions).toBe(defaultOptions.systemPrompt);
        expect(body.input).toBe('Hello!');
        expect(body.store).toBe(false);
        expect(body.max_output_tokens).toBe(16_000);
        expect(body).not.toHaveProperty('reasoning');
      });

      it('should include max_output_tokens and extra body parameters', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ output_text: 'response' }), { status: 200 }),
        );

        await responses({
          ...defaultOptions,
          maxTokens: 1000,
          extraBody: { reasoning: { effort: 'low' } },
        });

        const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

        expect(body.model).toBe(defaultOptions.model);
        expect(body.max_output_tokens).toBe(1000);
        expect(body.reasoning).toEqual({ effort: 'low' });
      });
    });

    describe('response handling', () => {
      it('should return trimmed text from output_text field', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ output_text: '  response text  ' }), { status: 200 }),
        );

        const result = await responses(defaultOptions);

        expect(result).toBe('response text');
      });

      it('should parse message with output_text type from output array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              output: [
                {
                  type: 'message',
                  content: [{ type: 'output_text', text: '  text content  ' }],
                },
              ],
            }),
            { status: 200 },
          ),
        );

        const result = await responses(defaultOptions);

        expect(result).toBe('text content');
      });

      it('should throw when the response is cut off at the token limit', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status: 'incomplete',
              incomplete_details: { reason: 'max_output_tokens' },
              output_text: '["Bonjour", "Comment',
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'The response from the Responses API was cut off at the token limit.',
        );
      });

      it('should not report an incomplete response for another reason as cut off', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status: 'incomplete',
              incomplete_details: { reason: 'content_filter' },
              output: [],
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Invalid response format from Responses API.',
        );
      });

      it('should throw when output_text is not found', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              output: [
                {
                  type: 'message',
                  content: [{ type: 'other_type', data: 'value' }],
                },
              ],
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Invalid response format from Responses API.',
        );
      });

      it('should throw when message content is not an array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              output: [
                {
                  type: 'message',
                  content: 'not-an-array',
                },
              ],
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Invalid response format from Responses API.',
        );
      });

      it('should throw when message is not found in output', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              output: [{ type: 'other_type', content: [] }],
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Invalid response format from Responses API.',
        );
      });

      it('should handle output as empty array when output is not an array', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              output: 'not-an-array',
            }),
            { status: 200 },
          ),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Invalid response format from Responses API.',
        );
      });
    });

    describe('error handling', () => {
      it('should throw with status and message on non-OK response', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
            status: 429,
            statusText: 'Too Many Requests',
          }),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Responses API error: 429 Too Many Requests - Rate limited',
        );
      });

      it('should throw with status only when error message is missing', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
          new Response(JSON.stringify({}), { status: 500, statusText: 'Server Error' }),
        );

        await expect(responses(defaultOptions)).rejects.toThrow(
          'Responses API error: 500 Server Error',
        );
      });
    });
  });
});
