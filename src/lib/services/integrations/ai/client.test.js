import { beforeEach, describe, expect, it, vi } from 'vitest';

import anthropic from './anthropic.js';
import {
  complete,
  getApiType,
  getReasoningParams,
  getRequestHeaders,
  parseJsonAnswer,
  resolveEndpoint,
  resolveReasoningEffort,
} from './client.js';
import deepseek from './deepseek.js';
import google from './google.js';
import mistral from './mistral.js';
import openai from './openai.js';

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

// Mock fetch globally
global.fetch = vi.fn();

/**
 * Create a custom service.
 * @param {Partial<AiService>} [props] Properties.
 * @returns {AiService} Service.
 */
const createService = (props = {}) => ({
  serviceId: 'customendpoint:Test',
  serviceLabel: 'Test',
  apiLabel: 'Test',
  apiKeyPattern: /^\S+$/,
  apiKeyRequired: true,
  url: 'https://api.example.com',
  models: [],
  custom: true,
  ...props,
});

/**
 * Create a model.
 * @param {Partial<AiModel>} [props] Properties.
 * @returns {AiModel} Model.
 */
const createModel = (props = {}) => ({ id: 'test-model', name: 'Test Model', ...props });

/**
 * Get the URL, headers and parsed body of the first `fetch` call.
 * @returns {{ url: string, headers: Record<string, string>, body: Record<string, any> }} Request.
 */
const getRequest = () => {
  const [url, init] = vi.mocked(fetch).mock.calls[0];

  return {
    url: String(url),
    headers: /** @type {Record<string, string>} */ (init?.headers),
    body: JSON.parse(/** @type {string} */ (init?.body)),
  };
};

/**
 * Create a successful response of a Chat Completions API request.
 * @returns {Response} Response.
 */
const chatCompletionsResponse = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: ' chat ' } }] }), { status: 200 });

/**
 * Create a successful response of a Responses API request.
 * @returns {Response} Response.
 */
const responsesResponse = () =>
  new Response(JSON.stringify({ output_text: ' responses ' }), { status: 200 });

/**
 * Create a successful response of a Messages API request.
 * @returns {Response} Response.
 */
const messagesResponse = () =>
  new Response(JSON.stringify({ content: [{ type: 'text', text: ' messages ' }] }), {
    status: 200,
  });

/**
 * Create a successful response of a Gemini API request.
 * @returns {Response} Response.
 */
const generateContentResponse = () =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: ' gemini ' }] } }] }), {
    status: 200,
  });

const prompts = { systemPrompt: 'You are helpful.', userMessage: 'Hello!' };

describe('getApiType', () => {
  it('should use the model’s own API type first', () => {
    expect(
      getApiType(
        createService({ apiType: 'chat-completions', url: 'https://x.example/v1/responses' }),
        createModel({ apiType: 'messages', url: 'https://x.example/v1/responses' }),
      ),
    ).toBe('messages');
  });

  it('should use the service’s API type next', () => {
    expect(
      getApiType(
        createService({ apiType: 'responses' }),
        createModel({ url: 'https://x.example/v1/messages' }),
      ),
    ).toBe('responses');
    expect(getApiType(google, google.models[0])).toBe('generate-content');
  });

  it('should use the API type the model URL ends with next', () => {
    expect(
      getApiType(
        createService({ url: 'https://x.example/v1/chat/completions' }),
        createModel({ url: 'https://x.example/v1/messages/' }),
      ),
    ).toBe('messages');
  });

  it('should look at the path of a URL with a query string', () => {
    expect(
      getApiType(createService(), createModel({ url: 'https://x.example/v1/responses?v=1' })),
    ).toBe('responses');
  });

  it('should use the API type the service URL ends with next', () => {
    expect(
      getApiType(createService({ url: 'https://x.example/v1/responses' }), createModel()),
    ).toBe('responses');
  });

  it('should fall back to Chat Completions', () => {
    expect(getApiType(createService(), createModel())).toBe('chat-completions');
    expect(getApiType(createService({ url: undefined }), createModel())).toBe('chat-completions');
  });
});

describe('resolveEndpoint', () => {
  it('should keep a URL that already ends with an API path as is', () => {
    expect(resolveEndpoint('https://api.anthropic.com/v1/messages', 'messages')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    expect(resolveEndpoint('https://api.deepseek.com/chat/completions', 'chat-completions')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    // Even when the path is of another API type
    expect(resolveEndpoint('https://x.example/v1/responses', 'chat-completions')).toBe(
      'https://x.example/v1/responses',
    );
  });

  it('should keep a query string and a fragment', () => {
    expect(resolveEndpoint('https://gw.example/openai?api-version=1#x', 'chat-completions')).toBe(
      'https://gw.example/openai/v1/chat/completions?api-version=1#x',
    );
    expect(resolveEndpoint('https://gw.example/v1/responses/?api-version=1', 'responses')).toBe(
      'https://gw.example/v1/responses?api-version=1',
    );
  });

  it('should remove trailing slashes', () => {
    expect(resolveEndpoint('https://x.example/v1/responses//', 'responses')).toBe(
      'https://x.example/v1/responses',
    );
    expect(resolveEndpoint('http://localhost:11434/', 'chat-completions')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
  });

  it('should insert /v1 unless the URL ends with a version segment', () => {
    expect(resolveEndpoint('http://localhost:11434', 'chat-completions')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
    expect(resolveEndpoint('https://x.example/api', 'messages')).toBe(
      'https://x.example/api/v1/messages',
    );
    expect(resolveEndpoint('https://x.example/openai/v1', 'responses')).toBe(
      'https://x.example/openai/v1/responses',
    );
    expect(resolveEndpoint('https://x.example/v1beta/', 'chat-completions')).toBe(
      'https://x.example/v1beta/chat/completions',
    );
    expect(resolveEndpoint('https://x.example/V2', 'messages')).toBe(
      'https://x.example/V2/messages',
    );
    // A version segment that isn’t at the end doesn’t count
    expect(resolveEndpoint('https://x.example/v1/proxy', 'responses')).toBe(
      'https://x.example/v1/proxy/v1/responses',
    );
  });
});

describe('getRequestHeaders', () => {
  it('should send the key in x-api-key with the Messages API', () => {
    expect(
      getRequestHeaders({
        service: createService(),
        model: createModel(),
        apiType: 'messages',
        apiKey: 'key',
      }),
    ).toEqual({ 'Content-Type': 'application/json', 'x-api-key': 'key' });
  });

  it('should replace the default Content-Type with a configured one in any case', () => {
    expect(
      getRequestHeaders({
        service: createService(),
        model: createModel({
          requestHeaders: { 'content-type': 'application/json; charset=utf-8' },
        }),
        apiType: 'chat-completions',
        apiKey: '',
      }),
    ).toEqual({ 'content-type': 'application/json; charset=utf-8' });
  });

  it('should send the key as a Bearer token with the other APIs', () => {
    ['chat-completions', 'responses'].forEach((apiType) => {
      expect(
        getRequestHeaders({
          service: createService(),
          model: createModel(),
          apiType: /** @type {any} */ (apiType),
          apiKey: 'key',
        }),
      ).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer key' });
    });
  });

  it('should send no authentication header without a key', () => {
    expect(
      getRequestHeaders({
        service: createService(),
        model: createModel(),
        apiType: 'chat-completions',
        apiKey: '',
      }),
    ).toEqual({ 'Content-Type': 'application/json' });
  });

  it('should replace the default authentication header with a configured one', () => {
    expect(
      getRequestHeaders({
        service: createService({
          // eslint-disable-next-line no-template-curly-in-string
          requestHeaders: { 'API-Key': '${apiKey}' },
        }),
        model: createModel(),
        apiType: 'chat-completions',
        apiKey: 'key',
      }),
    ).toEqual({ 'Content-Type': 'application/json', 'API-Key': 'key' });

    expect(
      getRequestHeaders({
        service: createService(),
        // eslint-disable-next-line no-template-curly-in-string
        model: createModel({ requestHeaders: { authorization: 'Token ${apiKey}' } }),
        apiType: 'messages',
        apiKey: 'key',
      }),
    ).toEqual({ 'Content-Type': 'application/json', authorization: 'Token key' });
  });

  it('should replace every API key placeholder', () => {
    expect(
      getRequestHeaders({
        service: createService({
          // eslint-disable-next-line no-template-curly-in-string
          requestHeaders: { 'X-Custom': '${apiKey}:${apiKey}' },
        }),
        model: createModel(),
        apiType: 'chat-completions',
        apiKey: 'key',
      }),
    ).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer key',
      'X-Custom': 'key:key',
    });
  });

  it('should keep special replacement patterns in the API key as they are', () => {
    const apiKey = "a$$b$&c$`d$'e";

    expect(
      getRequestHeaders({
        service: createService({
          // eslint-disable-next-line no-template-curly-in-string
          requestHeaders: { Authorization: 'Bearer ${apiKey}' },
        }),
        model: createModel(),
        apiType: 'chat-completions',
        apiKey,
      }),
    ).toEqual({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    });
  });

  it('should let the model headers override the provider headers', () => {
    expect(
      getRequestHeaders({
        service: createService({ requestHeaders: { 'X-A': 'service', 'X-B': 'service' } }),
        model: createModel({ requestHeaders: { 'X-B': 'model' } }),
        apiType: 'chat-completions',
        apiKey: '',
      }),
    ).toEqual({ 'Content-Type': 'application/json', 'X-A': 'service', 'X-B': 'model' });
  });

  it('should send the headers of a built-in service', () => {
    expect(
      getRequestHeaders({
        service: anthropic,
        model: anthropic.models[0],
        apiType: 'messages',
        apiKey: 'key',
      }),
    ).toEqual({
      'Content-Type': 'application/json',
      'x-api-key': 'key',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  });
});

describe('resolveReasoningEffort', () => {
  it('should return the requested level when supported', () => {
    expect(resolveReasoningEffort('none', ['none', 'low', 'high'])).toBe('none');
    expect(resolveReasoningEffort('high', ['none', 'low', 'high'])).toBe('high');
  });

  it('should return the closest higher level when the requested one isn’t supported', () => {
    expect(resolveReasoningEffort('none', ['minimal', 'low', 'medium', 'high'])).toBe('minimal');
    expect(resolveReasoningEffort('none', ['low', 'medium', 'high'])).toBe('low');
    expect(resolveReasoningEffort('minimal', ['high', 'low'])).toBe('low');
  });

  it('should return undefined when no level is to be sent', () => {
    expect(resolveReasoningEffort(undefined, ['low'])).toBeUndefined();
    expect(resolveReasoningEffort('low', undefined)).toBeUndefined();
    expect(resolveReasoningEffort('low', [])).toBeUndefined();
    // No supported level is as high as the requested one
    expect(resolveReasoningEffort('max', ['low', 'high'])).toBeUndefined();
  });
});

describe('getReasoningParams', () => {
  const model = createModel({ supportsReasoningEffort: ['none', 'low', 'high'] });

  it('should send reasoning_effort with the Chat Completions API', () => {
    expect(getReasoningParams({ model, apiType: 'chat-completions', reasoning: 'none' })).toEqual({
      reasoning_effort: 'none',
    });
  });

  it('should send reasoning.effort with the Responses API', () => {
    expect(getReasoningParams({ model, apiType: 'responses', reasoning: 'low' })).toEqual({
      reasoning: { effort: 'low' },
    });
  });

  it('should send output_config.effort with the Messages API', () => {
    expect(getReasoningParams({ model, apiType: 'messages', reasoning: 'minimal' })).toEqual({
      output_config: { effort: 'low' },
    });
  });

  it('should follow the reasoningEffortFormat option', () => {
    expect(
      getReasoningParams({
        model: { ...model, reasoningEffortFormat: 'chat-completions' },
        apiType: 'responses',
        reasoning: 'high',
      }),
    ).toEqual({ reasoning_effort: 'high' });
    expect(
      getReasoningParams({
        model: { ...model, reasoningEffortFormat: 'responses' },
        apiType: 'chat-completions',
        reasoning: 'high',
      }),
    ).toEqual({ reasoning: { effort: 'high' } });
    expect(
      getReasoningParams({
        model: { ...model, reasoningEffortFormat: 'messages' },
        apiType: 'chat-completions',
        reasoning: 'high',
      }),
    ).toEqual({ output_config: { effort: 'high' } });
  });

  it('should turn thinking off with the Messages API for a thinking model without efforts', () => {
    expect(
      getReasoningParams({
        model: createModel({ thinking: true }),
        apiType: 'messages',
        reasoning: 'none',
      }),
    ).toEqual({ thinking: { type: 'disabled' } });
  });

  it('should send nothing when thinking can’t or needn’t be turned off', () => {
    // Not `none`
    expect(
      getReasoningParams({
        model: createModel({ thinking: true }),
        apiType: 'messages',
        reasoning: 'low',
      }),
    ).toEqual({});
    // Not a thinking model
    expect(
      getReasoningParams({ model: createModel(), apiType: 'messages', reasoning: 'none' }),
    ).toEqual({});
    // Not the Messages API
    expect(
      getReasoningParams({
        model: createModel({ thinking: true }),
        apiType: 'chat-completions',
        reasoning: 'none',
      }),
    ).toEqual({});
    // No reasoning requested
    expect(getReasoningParams({ model, apiType: 'chat-completions' })).toEqual({});
    // No supported level is high enough
    expect(getReasoningParams({ model, apiType: 'chat-completions', reasoning: 'max' })).toEqual(
      {},
    );
  });
});

describe('complete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should send a Chat Completions request to a custom endpoint', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(chatCompletionsResponse());

    const result = await complete({
      service: createService({ url: 'http://localhost:11434' }),
      model: createModel({
        supportsReasoningEffort: ['low', 'high'],
        modelOptions: { temperature: 0.2 },
      }),
      apiKey: '',
      ...prompts,
      reasoning: 'none',
    });

    expect(result).toBe('chat');

    const { url, headers, body } = getRequest();

    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(headers).toEqual({ 'Content-Type': 'application/json' });
    expect(body).toEqual({
      model: 'test-model',
      messages: [
        { role: 'system', content: prompts.systemPrompt },
        { role: 'user', content: prompts.userMessage },
      ],
      max_tokens: 16_000,
      stream: false,
      reasoning_effort: 'low',
      temperature: 0.2,
    });
  });

  it('should send an image in the format of each API', async () => {
    const image = { type: 'image/webp', data: 'AAAA' };
    const url = 'data:image/webp;base64,AAAA';

    /**
     * Get the body of a request with an image.
     * @param {AiService} service Service.
     * @returns {Promise<Record<string, any>>} Body.
     */
    const getBody = async (service) => {
      vi.mocked(fetch).mockClear();
      // The answer is of no interest here
      vi.mocked(fetch).mockResolvedValueOnce(
        /** @type {any} */ ({ ok: true, json: vi.fn(async () => ({})) }),
      );
      await expect(
        complete({ service, model: service.models[0], apiKey: 'key', ...prompts, image }),
      ).rejects.toThrow('Invalid response format');

      return getRequest().body;
    };

    const text = prompts.userMessage;

    expect((await getBody(anthropic)).messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'AAAA' } },
          { type: 'text', text },
        ],
      },
    ]);
    expect((await getBody(openai)).input).toEqual([
      {
        role: 'user',
        content: [
          { type: 'input_image', image_url: url },
          { type: 'input_text', text },
        ],
      },
    ]);
    expect((await getBody(mistral)).messages[1]).toEqual({
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url } },
        { type: 'text', text },
      ],
    });
    expect((await getBody(google)).contents).toEqual([
      { role: 'user', parts: [{ inlineData: { mimeType: 'image/webp', data: 'AAAA' } }, { text }] },
    ]);
  });

  it('should send a whole conversation in the format of each API, with the signal', async () => {
    const { signal } = new AbortController();
    const image = { type: 'image/webp', data: 'AAAA' };
    const url = 'data:image/webp;base64,AAAA';

    /** @type {import('$lib/types/private').AiMessage[]} */
    const conversation = [
      { role: 'user', text: 'Hi', images: [image] },
      { role: 'assistant', text: 'Hello' },
      { role: 'user', text: 'Shorten it' },
    ];

    /**
     * Send the conversation to the first model of a service and get the request.
     * @param {any} service Service.
     * @returns {Promise<any>} Request.
     */
    const send = async (service) => {
      vi.mocked(fetch).mockClear();
      vi.mocked(fetch).mockResolvedValueOnce(
        /** @type {any} */ ({ ok: true, json: vi.fn(async () => ({})) }),
      );
      await expect(
        complete({
          service,
          model: service.models[0],
          apiKey: 'key',
          systemPrompt: 'System',
          userMessage: 'Ignored',
          messages: conversation,
          signal,
        }),
      ).rejects.toThrow('Invalid response format');

      expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBe(signal);

      return getRequest().body;
    };

    expect((await send(anthropic)).messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'AAAA' } },
          { type: 'text', text: 'Hi' },
        ],
      },
      { role: 'assistant', content: 'Hello' },
      { role: 'user', content: 'Shorten it' },
    ]);
    expect((await send(openai)).input).toEqual([
      {
        role: 'user',
        content: [
          { type: 'input_image', image_url: url },
          { type: 'input_text', text: 'Hi' },
        ],
      },
      { role: 'assistant', content: 'Hello' },
      { role: 'user', content: 'Shorten it' },
    ]);
    expect((await send(mistral)).messages).toEqual([
      { role: 'system', content: 'System' },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url } },
          { type: 'text', text: 'Hi' },
        ],
      },
      { role: 'assistant', content: 'Hello' },
      { role: 'user', content: 'Shorten it' },
    ]);
    expect((await send(google)).contents).toEqual([
      {
        role: 'user',
        parts: [{ inlineData: { mimeType: 'image/webp', data: 'AAAA' } }, { text: 'Hi' }],
      },
      { role: 'model', parts: [{ text: 'Hello' }] },
      { role: 'user', parts: [{ text: 'Shorten it' }] },
    ]);
  });

  it('should send a Responses request with the model URL and API type', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(responsesResponse());

    const result = await complete({
      service: createService(),
      model: createModel({
        url: 'https://model.example/v1',
        apiType: 'responses',
        maxOutputTokens: 4096,
        supportsReasoningEffort: ['none', 'low'],
      }),
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    expect(result).toBe('responses');

    const { url, headers, body } = getRequest();

    expect(url).toBe('https://model.example/v1/responses');
    expect(headers.Authorization).toBe('Bearer key');
    expect(body.max_output_tokens).toBe(4096);
    expect(body.reasoning).toEqual({ effort: 'none' });
  });

  it('should ignore an output token limit that is not positive', async () => {
    await Promise.all(
      [0, -1].map(async (maxOutputTokens) => {
        vi.mocked(fetch).mockResolvedValueOnce(responsesResponse());

        await complete({
          service: createService(),
          model: createModel({
            url: 'https://model.example/v1',
            apiType: 'responses',
            maxOutputTokens,
          }),
          apiKey: 'key',
          ...prompts,
        });
      }),
    );

    vi.mocked(fetch).mock.calls.forEach(([, init]) => {
      expect(JSON.parse(/** @type {string} */ (init?.body)).max_output_tokens).toBe(16_000);
    });
  });

  it('should raise the output token limit on request, up to what the model generates', async () => {
    const cases = [
      { maxOutputTokens: 128_000, maxTokens: 30_000, expected: 30_000 },
      { maxOutputTokens: 20_000, maxTokens: 30_000, expected: 20_000 },
      { maxOutputTokens: 4096, maxTokens: 30_000, expected: 4096 },
      { maxOutputTokens: 128_000, maxTokens: 100, expected: 16_000 },
      { maxOutputTokens: undefined, maxTokens: 30_000, expected: 30_000 },
      { maxOutputTokens: 128_000, maxTokens: undefined, expected: 16_000 },
    ];

    await Promise.all(
      cases.map(async ({ maxOutputTokens, maxTokens }) => {
        vi.mocked(fetch).mockResolvedValueOnce(responsesResponse());

        await complete({
          service: createService(),
          model: createModel({
            url: 'https://model.example/v1',
            apiType: 'responses',
            maxOutputTokens,
          }),
          apiKey: 'key',
          ...prompts,
          maxTokens,
        });
      }),
    );

    expect(
      vi
        .mocked(fetch)
        .mock.calls.map(
          ([, init]) => JSON.parse(/** @type {string} */ (init?.body)).max_output_tokens,
        ),
    ).toEqual(cases.map(({ expected }) => expected));
  });

  it('should let the model options override the reasoning params', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(messagesResponse());

    await complete({
      service: createService({ apiType: 'messages' }),
      model: createModel({
        thinking: true,
        modelOptions: { thinking: { type: 'enabled', budget_tokens: 1024 } },
      }),
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    expect(getRequest().body.thinking).toEqual({ type: 'enabled', budget_tokens: 1024 });
  });

  it('should send a Messages request to Anthropic', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(messagesResponse());

    const result = await complete({
      service: anthropic,
      model: anthropic.models[0],
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    expect(result).toBe('messages');

    const { url, headers, body } = getRequest();

    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(headers['x-api-key']).toBe('key');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(body).toEqual({
      model: anthropic.models[0].id,
      max_tokens: 16_000,
      system: prompts.systemPrompt,
      messages: [{ role: 'user', content: prompts.userMessage }],
      thinking: { type: 'disabled' },
    });
  });

  it('should send the lowest effort to an Anthropic model that takes one', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(messagesResponse());

    await complete({
      service: anthropic,
      model: anthropic.models[1],
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    const { body } = getRequest();

    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body).not.toHaveProperty('thinking');
  });

  it('should send the DeepSeek model options', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(chatCompletionsResponse());

    await complete({
      service: deepseek,
      model: deepseek.models[0],
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    const { url, body } = getRequest();

    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(body.temperature).toBe(0.3);
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body).not.toHaveProperty('reasoning_effort');
  });

  it('should send the Mistral reasoning effort and model options', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(chatCompletionsResponse());

    await complete({
      service: mistral,
      model: mistral.models[0],
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    const { url, body } = getRequest();

    expect(url).toBe('https://api.mistral.ai/v1/chat/completions');
    expect(body.reasoning_effort).toBe('none');
    expect(body.temperature).toBe(0.3);
  });

  it('should send the OpenAI reasoning effort with the Responses API', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(responsesResponse());

    await complete({
      service: openai,
      model: openai.models[2],
      apiKey: 'key',
      ...prompts,
      reasoning: 'none',
    });

    const { url, body } = getRequest();

    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(body.reasoning).toEqual({ effort: 'low' });
    expect(body.max_output_tokens).toBe(16_000);
  });

  it('should send a Gemini request with the thinking level and JSON format', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(generateContentResponse());

    const model = { ...google.models[0], modelOptions: { topK: 10 } };

    const result = await complete({
      service: google,
      model,
      apiKey: 'AIzaKey',
      ...prompts,
      reasoning: 'none',
      json: true,
    });

    expect(result).toBe('gemini');

    const { url, headers, body } = getRequest();

    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${model.id}:generateContent`,
    );
    expect(headers['x-goog-api-key']).toBe('AIzaKey');
    expect(body.generationConfig).toEqual({
      temperature: 0.3,
      maxOutputTokens: 16_000,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: 'minimal' },
      topK: 10,
    });
  });

  it('should cap the Gemini output tokens and leave the thinking level to the model', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(generateContentResponse());

    await complete({
      service: google,
      model: { id: 'gemini-custom', name: 'Custom', maxOutputTokens: 2048 },
      apiKey: 'AIzaKey',
      ...prompts,
      reasoning: 'none',
    });

    expect(getRequest().body.generationConfig).toEqual({
      temperature: 0.3,
      maxOutputTokens: 2048,
    });
  });
});

describe('parseJsonAnswer', () => {
  it('should parse JSON, with or without a code fence', () => {
    expect(parseJsonAnswer('{"a": 1}')).toEqual({ a: 1 });
    expect(parseJsonAnswer('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(parseJsonAnswer('```\n[1]\n```')).toEqual([1]);
  });

  it('should return nothing for anything else', () => {
    expect(parseJsonAnswer('Sure! {"a": 1}')).toBeUndefined();
  });
});
