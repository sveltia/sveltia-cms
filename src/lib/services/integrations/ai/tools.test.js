import { beforeEach, describe, expect, test, vi } from 'vitest';

import { chatCompletions, messages, responses } from './api';
import { MessagesBuilder } from './builders';
import { complete } from './client';
import { generateContent } from './google-api';
import { converse, getToolParams, parseArguments } from './tools';

/**
 * @import { AiTool } from '$lib/types/private';
 */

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
 * Run the search tool.
 * @type {AiTool['run']}
 */
const searchWeb = async ({ q }) => `Result for ${q}`;
const run = vi.fn(searchWeb);

/**
 * Create a tool.
 * @param {Partial<AiTool>} [props] Properties.
 * @returns {AiTool} Tool.
 */
const createTool = (props = {}) => ({
  name: 'search',
  description: 'Search the web.',
  parameters: { type: 'object', properties: { q: { type: 'string' } } },
  maxCalls: 5,
  run,
  ...props,
});

/**
 * Queue responses of a request that isn’t streamed.
 * @param {...Record<string, any>} bodies Response bodies.
 */
const respond = (...bodies) => {
  bodies.forEach((body) => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(body));
  });
};

/**
 * Queue responses of a request that’s streamed.
 * @param {...any[]} rounds Data of the events of each response.
 */
const respondStream = (...rounds) => {
  rounds.forEach((events) => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );
  });
};

/**
 * Get the body of a request.
 * @param {number} index Index of the request.
 * @returns {Record<string, any>} Body.
 */
const getBody = (index) =>
  JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[index][1]?.body));

/**
 * Create a tool call of the Chat Completions API.
 * @param {string} id ID.
 * @param {string} args Arguments.
 * @param {string} [name] Tool name.
 * @returns {Record<string, any>} Call.
 */
const chatCall = (id, args, name = 'search') => ({
  id,
  type: 'function',
  function: { name, arguments: args },
});

/**
 * Create a response of the Chat Completions API.
 * @param {Record<string, any>} message Message.
 * @returns {Record<string, any>} Response.
 */
const chatResponse = (message) => ({ choices: [{ message, finish_reason: 'stop' }] });
/**
 * Create a Responses API message item.
 * @param {string} text Text.
 * @returns {Record<string, any>} Item.
 */
const messageItem = (text) => ({ type: 'message', content: [{ type: 'output_text', text }] });

/**
 * Create a Responses API function call item.
 * @param {string} id Call ID.
 * @param {string} q Query.
 * @returns {Record<string, any>} Item.
 */
const functionCallItem = (id, q) => ({
  type: 'function_call',
  call_id: id,
  name: 'search',
  arguments: JSON.stringify({ q }),
});

beforeEach(() => {
  vi.mocked(fetch).mockReset();
  run.mockClear();
});

describe('Chat Completions', () => {
  test('runs parallel calls and sends back the turn and results', async () => {
    respond(
      chatResponse({
        content: 'Looking.',
        reasoning_content: 'Hm',
        tool_calls: [chatCall('a', '{"q":"x"}'), chatCall('b', '{"q":"y"}')],
      }),
      chatResponse({ content: 'Done.' }),
    );

    expect(await chatCompletions({ ...options, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(getBody(0).tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'search',
          description: 'Search the web.',
          parameters: createTool().parameters,
        },
      },
    ]);
    expect(getBody(0).tool_choice).toBeUndefined();
    expect(getBody(1).messages.slice(2)).toEqual([
      {
        role: 'assistant',
        content: 'Looking.',
        reasoning_content: 'Hm',
        tool_calls: [chatCall('a', '{"q":"x"}'), chatCall('b', '{"q":"y"}')],
      },
      { role: 'tool', tool_call_id: 'a', content: 'Result for x' },
      { role: 'tool', tool_call_id: 'b', content: 'Result for y' },
    ]);
  });

  test('handles calls without an ID, type or valid arguments', async () => {
    respond(
      chatResponse({
        tool_calls: [
          { function: { name: 'search', arguments: '{bad' } },
          { function: { name: 'search', arguments: { q: 'o' } } },
          { function: { name: 'search', arguments: '' } },
          null,
        ],
      }),
      chatResponse({ content: 'Done.' }),
    );

    expect(await chatCompletions({ ...options, tools: [createTool()] })).toBe('Done.');

    const [assistant, ...results] = getBody(1).messages.slice(2);

    expect(assistant.content).toBeNull();
    expect(assistant.tool_calls.map((/** @type {any} */ c) => c.function.arguments)).toEqual([
      '{}',
      '{"q":"o"}',
      '{}',
    ]);
    expect(assistant.tool_calls.map((/** @type {any} */ c) => c.id)).toEqual([
      'call_2_0',
      'call_2_1',
      'call_2_2',
    ]);
    expect(results[0].content).toBe('Error: The arguments are not a valid JSON object.');
    expect(results[1].content).toBe('Result for o');
  });

  test('keeps the parts of a Mistral answer', async () => {
    const parts = [
      { type: 'thinking', thinking: [{ type: 'text', text: 'Hm' }] },
      { type: 'text', text: 'Looking.' },
    ];

    respond(
      chatResponse({ content: parts, tool_calls: [chatCall('a', '{"q":"x"}')] }),
      chatResponse({ content: [{ type: 'thinking' }, { type: 'text', text: 'Done.' }] }),
    );

    expect(await chatCompletions({ ...options, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(getBody(1).messages[2].content).toEqual(parts);
  });

  test('puts streamed calls and parts together', async () => {
    respondStream(
      [
        { choices: [{ delta: { reasoning_content: 'H' } }] },
        { choices: [{ delta: { reasoning_content: 'm' } }] },
        { choices: [{ delta: { content: [{ type: 'thinking' }] } }] },
        { choices: [{ delta: { content: [{ type: 'thinking', thinking: [{ text: 'a' }] }] } }] },
        { choices: [{ delta: { content: [{ type: 'thinking', thinking: [{ text: 'b' }] }] } }] },
        { choices: [{ delta: { content: [{ type: 'thinking' }] } }] },
        { choices: [{ delta: { content: [{ type: 'text', text: 'Look' }] } }] },
        { choices: [{ delta: { content: [{ type: 'text' }] } }] },
        { choices: [{ delta: { content: 'ing.' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'a', type: 'function', function: { name: 'search' } },
                  { index: 1, id: 'b', function: { name: 'search', arguments: '{"q":' } },
                ],
              },
            },
          ],
        },
        {
          choices: [
            { delta: { tool_calls: [{ index: 0, function: { arguments: '{"q":"x"}' } }] } },
          ],
        },
        {
          choices: [
            { delta: { tool_calls: [{ index: 1, id: '', function: { arguments: '"y"}' } }] } },
          ],
        },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      ],
      [
        { choices: [{ delta: { content: '  \n' } }] },
        { choices: [{ delta: { content: 'Done.' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ],
    );

    const onText = vi.fn();

    expect(await chatCompletions({ ...options, onText, tools: [createTool()] })).toBe(
      'Looking.\n\nDone.',
    );
    expect(onText.mock.calls.map(([text]) => text)).toEqual([
      'Look',
      'Looking.',
      'Looking.\n\nDone.',
    ]);

    const [assistant, ...results] = getBody(1).messages.slice(2);

    expect(assistant).toEqual({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: [{ text: 'a' }, { text: 'b' }] },
        { type: 'text', text: 'Looking.' },
      ],
      reasoning_content: 'Hm',
      tool_calls: [chatCall('a', '{"q":"x"}'), chatCall('b', '{"q":"y"}')],
    });
    expect(results.map((/** @type {any} */ r) => r.content)).toEqual([
      'Result for x',
      'Result for y',
    ]);
  });

  test('takes whole calls without an index, or with the same one', async () => {
    respondStream(
      [
        {
          choices: [{ delta: { tool_calls: [chatCall('a', '{"q":"x"}')] } }],
        },
        { choices: [{ delta: { tool_calls: [{ id: 'a', function: {} }] } }] },
        { choices: [{ delta: { tool_calls: [{ function: { arguments: '' } }] } }] },
        {
          choices: [
            { delta: { tool_calls: [{ index: 0, id: 'b', function: { name: 'search' } }] } },
          ],
        },
        {
          choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: { q: 'y' } } }] } }],
        },
        {
          choices: [{ delta: { tool_calls: [{ function: { name: 'search', arguments: '{}' } }] } }],
        },
        { choices: [{ delta: { tool_calls: [{ index: 3 }] } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ],
      [{ choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }] }],
    );

    await chatCompletions({ ...options, onText: vi.fn(), tools: [createTool()] });

    const [assistant] = getBody(1).messages.slice(2);

    expect(assistant.tool_calls.map((/** @type {any} */ c) => c.function.arguments)).toEqual([
      '{"q":"x"}',
      '{"q":"y"}',
      '{}',
      '{}',
    ]);
  });
});

describe('Responses', () => {
  const output = [
    { type: 'reasoning', encrypted_content: 'secret' },
    messageItem('Looking.'),
    functionCallItem('a', 'x'),
    functionCallItem('b', 'y'),
  ];

  test('sends back every output item and the results', async () => {
    respond({ output }, { output: [messageItem('Done.')] });

    expect(await responses({ ...options, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(getBody(0)).toMatchObject({
      input: [{ role: 'user', content: 'Hi' }],
      store: false,
      include: ['reasoning.encrypted_content'],
      tools: [{ type: 'function', name: 'search', description: 'Search the web.' }],
    });
    expect(getBody(1).input.slice(1)).toEqual([
      ...output,
      { type: 'function_call_output', call_id: 'a', output: 'Result for x' },
      { type: 'function_call_output', call_id: 'b', output: 'Result for y' },
    ]);
  });

  test('streams every round', async () => {
    respondStream(
      [
        { type: 'response.output_text.delta', output_index: 1, delta: 'Looking.' },
        { type: 'response.completed', response: { output } },
      ],
      [
        { type: 'response.output_text.delta', output_index: 0, delta: 'Done.' },
        { type: 'response.completed', response: { output: [messageItem('Done.')] } },
      ],
    );

    const onText = vi.fn();

    expect(await responses({ ...options, onText, tools: [createTool()] })).toBe(
      'Looking.\n\nDone.',
    );
    expect(onText.mock.lastCall?.[0]).toBe('Looking.\n\nDone.');
  });

  test('forbids calls when every limit is used up', async () => {
    respond({ output: [functionCallItem('a', 'x')] }, { output: [messageItem('Done.')] });

    await responses({
      ...options,
      extraBody: { tools: [{ type: 'web_search' }], tool_choice: 'required' },
      tools: [createTool({ maxCalls: 1 })],
    });

    expect(getBody(0).tool_choice).toBe('required');
    expect(getBody(0).tools.map((/** @type {any} */ t) => t.type)).toEqual([
      'web_search',
      'function',
    ]);
    expect(getBody(1).tool_choice).toBe('none');
    expect(getBody(1).tools).toHaveLength(2);
  });
});

describe('Messages', () => {
  const content = [
    { type: 'thinking', thinking: 'Hm', signature: 'sig' },
    { type: 'redacted_thinking', data: 'xyz' },
    { type: 'text', text: 'Looking.' },
    { type: 'text', text: '' },
    { type: 'tool_use', id: 'a', name: 'search', input: { q: 'x' } },
    { type: 'tool_use', id: 'b', name: 'nope', input: {} },
  ];

  test('sends back the blocks and the results', async () => {
    respond(
      { content, stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' },
    );

    expect(await messages({ ...options, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(getBody(0).tools).toEqual([
      { name: 'search', description: 'Search the web.', input_schema: createTool().parameters },
    ]);
    expect(getBody(1).messages.slice(1)).toEqual([
      { role: 'assistant', content: content.filter((b) => b.text !== '') },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'a', content: 'Result for x' },
          {
            type: 'tool_result',
            tool_use_id: 'b',
            content: 'Error: There is no tool named "nope".',
            is_error: true,
          },
        ],
      },
    ]);
  });

  test('doesn’t send back a blank text block, which the API rejects', async () => {
    respond(
      { content: [{ type: 'text', text: '\n\n' }, content[4]], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' },
    );

    expect(await messages({ ...options, tools: [createTool()] })).toBe('Done.');
    expect(getBody(1).messages[1]).toEqual({ role: 'assistant', content: [content[4]] });
  });

  test('forbids calls when every limit is used up', async () => {
    respond(
      { content: [content[4]], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Done.' }] },
    );

    await messages({ ...options, tools: [createTool({ maxCalls: 1 })] });
    expect(getBody(1).tool_choice).toEqual({ type: 'none' });
  });

  test.each(['__proto__', 'constructor', 4_294_967_294])(
    'takes any index of a streamed block as is: %s',
    (index) => {
      const builder = new MessagesBuilder();

      builder.add({ index, delta: { type: 'text_delta', text: 'Hi' } });
      builder.add({ delta: { stop_reason: 'end_turn' } });

      expect(builder.build()).toEqual({
        content: [{ type: 'text', text: 'Hi' }],
        stop_reason: 'end_turn',
      });
      expect(/** @type {any} */ ([]).text).toBeUndefined();
      expect(/** @type {any} */ (Array).text).toBeUndefined();
    },
  );

  test('rebuilds the blocks of a stream', async () => {
    /**
     * Create a `content_block_start` event.
     * @param {number} index Index.
     * @param {Record<string, any>} block Block.
     * @returns {Record<string, any>} Event.
     */
    const start = (index, block) => ({
      type: 'content_block_start',
      index,
      content_block: block,
    });

    /**
     * Create a `content_block_delta` event.
     * @param {number} index Index.
     * @param {Record<string, any>} value Delta.
     * @returns {Record<string, any>} Event.
     */
    const delta = (index, value) => ({ type: 'content_block_delta', index, delta: value });

    respondStream(
      [
        { type: 'message_start', message: {} },
        start(0, { type: 'thinking', thinking: '', signature: '' }),
        delta(0, { type: 'thinking_delta', thinking: 'H' }),
        delta(0, { type: 'thinking_delta', thinking: 'm' }),
        delta(0, { type: 'signature_delta', signature: 'sig' }),
        { type: 'content_block_stop', index: 0 },
        start(1, { type: 'redacted_thinking', data: 'xyz' }),
        start(2, { type: 'text', text: '' }),
        delta(2, { type: 'text_delta', text: 'Looking.' }),
        delta(2, { type: 'citations_delta', citation: { n: 1 } }),
        delta(2, { type: 'citations_delta', citation: { n: 2 } }),
        delta(2, { type: 'unknown_delta' }),
        start(3, { type: 'text', text: '' }),
        start(4, { type: 'tool_use', id: 'a', name: 'search', input: {} }),
        delta(4, { type: 'input_json_delta', partial_json: '' }),
        delta(4, { type: 'input_json_delta', partial_json: '{"q":' }),
        delta(4, { type: 'input_json_delta', partial_json: '"x"}' }),
        start(6, { type: 'tool_use', id: 'b', name: 'search', input: {} }),
        delta(6, { type: 'input_json_delta', partial_json: '{bad' }),
        start(7, { type: 'tool_use', id: 'c', name: 'search', input: {} }),
        { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
      ],
      [
        delta(0, { type: 'text_delta', text: 'Done.' }),
        { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      ],
    );

    const onText = vi.fn();

    expect(await messages({ ...options, onText, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(onText.mock.lastCall?.[0]).toBe('Looking.\n\nDone.');

    const [assistant, results] = getBody(1).messages.slice(1);

    expect(assistant.content).toEqual([
      { type: 'thinking', thinking: 'Hm', signature: 'sig' },
      { type: 'redacted_thinking', data: 'xyz' },
      { type: 'text', text: 'Looking.', citations: [{ n: 1 }, { n: 2 }] },
      { type: 'tool_use', id: 'a', name: 'search', input: { q: 'x' } },
      { type: 'tool_use', id: 'b', name: 'search', input: {} },
      { type: 'tool_use', id: 'c', name: 'search', input: {} },
    ]);
    expect(results.content[1]).toMatchObject({ is_error: true, tool_use_id: 'b' });
  });

  test('keeps refusal and truncation in later rounds', async () => {
    respond({ content: [content[4]] }, { content: [], stop_reason: 'refusal' });
    await expect(messages({ ...options, tools: [createTool()] })).rejects.toThrow('declined');
    respond({ content: [content[4]] }, { content: [], stop_reason: 'max_tokens' });
    await expect(messages({ ...options, tools: [createTool()] })).rejects.toThrow('cut off');
  });
});

describe('Gemini', () => {
  const parts = [
    { text: 'Hm', thought: true },
    { text: 'Looking.' },
    {},
    { functionCall: { id: '1', name: 'search', args: { q: 'x' } }, thoughtSignature: 'sig' },
    { functionCall: { name: 'search' } },
    { functionCall: { name: 'nope', args: {} } },
  ];

  const final = { candidates: [{ content: { parts: [{ text: 'Done.' }] } }] };

  test('sends back the parts and the responses', async () => {
    respond({ candidates: [{ content: { role: 'model', parts } }] }, final);

    expect(await generateContent({ ...options, tools: [createTool()] })).toBe('Looking.\n\nDone.');
    expect(getBody(0).tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'search',
            description: 'Search the web.',
            parametersJsonSchema: createTool().parameters,
          },
        ],
      },
    ]);
    expect(getBody(0).toolConfig).toBeUndefined();
    expect(getBody(1).contents.slice(1)).toEqual([
      { role: 'model', parts: parts.filter((part) => Object.keys(part).length) },
      {
        role: 'user',
        parts: [
          { functionResponse: { id: '1', name: 'search', response: { result: 'Result for x' } } },
          { functionResponse: { name: 'search', response: { result: 'Result for undefined' } } },
          {
            functionResponse: {
              name: 'nope',
              response: { error: 'Error: There is no tool named "nope".' },
            },
          },
        ],
      },
    ]);
  });

  test('forbids calls when every limit is used up, and streams', async () => {
    respondStream(
      [
        { candidates: [{ content: { parts: [{ text: 'Looking.' }] } }] },
        { candidates: [{ content: { parts: [parts[3]] }, finishReason: 'STOP' }] },
      ],
      [{ candidates: [{ content: { parts: [{ text: 'Done.' }] }, finishReason: 'STOP' }] }],
    );

    const onText = vi.fn();

    expect(
      await generateContent({ ...options, onText, tools: [createTool({ maxCalls: 1 })] }),
    ).toBe('Looking.\n\nDone.');
    expect(onText.mock.lastCall?.[0]).toBe('Looking.\n\nDone.');
    expect(getBody(1).toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
    expect(getBody(1).contents[1].parts).toEqual([{ text: 'Looking.' }, parts[3]]);
  });

  test('keeps truncation in later rounds', async () => {
    respond(
      { candidates: [{ content: { parts: [parts[3]] } }] },
      { candidates: [{ finishReason: 'MAX_TOKENS' }] },
    );
    await expect(generateContent({ ...options, tools: [createTool()] })).rejects.toThrow('cut off');
  });
});

describe('complete', () => {
  test.each([
    ['chat-completions', chatResponse({ content: 'OK' })],
    ['responses', { output: [messageItem('OK')] }],
    ['messages', { content: [{ type: 'text', text: 'OK' }] }],
    ['generate-content', { candidates: [{ content: { parts: [{ text: 'OK' }] } }] }],
  ])('passes the tools to the %s API', async (apiType, response) => {
    respond(response);

    await complete({
      service: /** @type {any} */ ({ url: 'https://api.example.com', apiType }),
      model: /** @type {any} */ ({ id: 'model' }),
      apiKey: 'key',
      systemPrompt: 'System',
      userMessage: 'Hi',
      tools: [createTool()],
    });

    expect(getBody(0).tools).toHaveLength(1);
  });
});

describe('converse', () => {
  const call = { name: 'search', args: { q: 'x' } };

  /**
   * Run a conversation with the given responses.
   * @param {Partial<import('./tools').Round>[]} rounds Responses, the last of which repeats.
   * @param {Partial<Parameters<typeof converse>[0]>} [args] Arguments.
   * @returns {{ promise: Promise<string>, addResults: import('vitest').Mock }} Conversation.
   */
  const start = (rounds, args = {}) => {
    const addResults = vi.fn();
    let index = 0;

    const promise = converse({
      apiLabel: 'Test',
      tools: [createTool({ maxCalls: 1 })],
      ...args,
      /**
       * Give the next response.
       * @type {import('./tools').RoundRequest}
       */
      request: async () => {
        const round = rounds[Math.min(index, rounds.length - 1)];

        index += 1;

        return { text: undefined, calls: [], addResults, ...round };
      },
    });

    return { promise, addResults };
  };

  test('runs a limited number of calls, counted before running', async () => {
    const { promise, addResults } = start([{ calls: [call, call] }, { text: 'Done.' }]);

    expect(await promise).toBe('Done.');
    expect(run).toHaveBeenCalledTimes(1);
    expect(addResults.mock.calls[0][0]).toEqual([
      { content: 'Result for x', isError: false },
      {
        content:
          'Error: The limit of calls to this tool has been reached. Answer with what you have.',
        isError: true,
      },
    ]);
  });

  test('stops a model that keeps calling tools', async () => {
    await expect(start([{ calls: [call] }]).promise).rejects.toThrow(
      'The Test API kept calling tools instead of answering.',
    );

    const { promise, addResults } = start([{ text: 'A', calls: [call] }, { calls: [call] }]);

    expect(await promise).toBe('A');
    expect(addResults).toHaveBeenCalledTimes(3);
  });

  test('ignores calls without tools', async () => {
    expect(await start([{ text: 'A', calls: [call] }], { tools: [] }).promise).toBe('A');
    await expect(start([{ calls: [call] }], { tools: undefined }).promise).rejects.toThrow(
      'Invalid response format from Test API.',
    );
    expect(run).not.toHaveBeenCalled();
  });

  test('accepts an empty final round only after some text', async () => {
    expect(await start([{ text: 'A', calls: [call] }, {}]).promise).toBe('A');
    await expect(start([{ calls: [call] }, {}]).promise).rejects.toThrow('Invalid response');
  });

  test('tells the model about an error thrown by a tool', async () => {
    const { promise, addResults } = start([{ calls: [call] }, { text: 'A' }], {
      tools: [createTool({ run: vi.fn().mockRejectedValue(new Error('Offline')) })],
    });

    await promise;
    expect(addResults.mock.calls[0][0]).toEqual([{ content: 'Error: Offline', isError: true }]);

    const other = start([{ calls: [call] }, { text: 'A' }], {
      tools: [createTool({ run: vi.fn().mockRejectedValue('Nope') })],
    });

    await other.promise;
    expect(other.addResults.mock.calls[0][0][0].content).toBe('Error: Nope');
  });

  test.each([
    [
      'rejects',
      vi.fn(async () => {
        throw new Error('Offline');
      }),
    ],
    ['resolves', vi.fn(async () => 'OK')],
  ])('rethrows the abort error when the tool %s', async (_, toolRun) => {
    const controller = new AbortController();

    const { promise, addResults } = start([{ calls: [call] }], {
      signal: controller.signal,
      tools: [
        createTool({
          /**
           * Abort while running.
           * @type {AiTool['run']}
           */
          run: async (args, { signal }) => {
            expect(signal).toBe(controller.signal);
            controller.abort();

            return toolRun();
          },
        }),
      ],
    });

    await expect(promise).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }));
    expect(addResults).not.toHaveBeenCalled();
  });

  test('runs nothing once aborted', async () => {
    const controller = new AbortController();

    controller.abort();
    await expect(start([{ calls: [call] }], { signal: controller.signal }).promise).rejects.toThrow(
      expect.objectContaining({ name: 'AbortError' }),
    );
    expect(run).not.toHaveBeenCalled();
  });
});

describe('parseArguments', () => {
  test('reads a JSON object', () => {
    expect(parseArguments('{"a":1}')).toEqual({ a: 1 });
    expect(parseArguments({ a: 1 })).toEqual({ a: 1 });
    expect(parseArguments(undefined)).toEqual({});
    expect(parseArguments(null)).toEqual({});
    expect(parseArguments('')).toEqual({});
    expect(parseArguments('[1]')).toBeUndefined();
    expect(parseArguments('{')).toBeUndefined();
  });
});

describe('getToolParams', () => {
  test('gives nothing without tools', () => {
    expect(
      getToolParams({
        tools: [],
        extraBody: {},
        /**
         * Define a tool.
         * @type {(tool: AiTool) => Record<string, any>}
         */
        toDefinition: (tool) => tool,
        forbidCalls: false,
        noChoice: 'none',
      }),
    ).toEqual({});
  });
});
