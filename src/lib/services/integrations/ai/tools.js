/**
 * Tool loop shared by the API formats: a request is repeated with the results of the tools the
 * model has called until it answers. Each format provides a function that sends a request with the
 * conversation so far, and reads the response in a common shape.
 */

import { isObject } from '@sveltia/utils/object';

import { MESSAGE_SEPARATOR } from '$lib/services/integrations/ai/builders';

/**
 * @import { AiTool } from '$lib/types/private';
 */

/**
 * Call of a tool a model has made.
 * @typedef {object} ToolCall
 * @property {string} name Name of the tool.
 * @property {Record<string, any> | undefined} args Arguments, or `undefined` if the model has
 * written something that isn’t a JSON object.
 */

/**
 * Result of a tool call, for the model.
 * @typedef {object} ToolResult
 * @property {string} content Result, or an error message.
 * @property {boolean} isError Whether the call has failed or hasn’t been made.
 */

/**
 * What a response holds.
 * @typedef {object} Round
 * @property {string | undefined} text Text of the response, trimmed, or `undefined` if it has none.
 * @property {ToolCall[]} calls Tool calls, in order.
 * @property {(results: ToolResult[]) => void} addResults Add the model’s turn and the results of
 * its calls, one for each and in the same order, to the conversation.
 */

/**
 * Function to send a request with the conversation so far.
 * @callback RoundRequest
 * @param {object} args Arguments.
 * @param {boolean} args.forbidCalls Whether the model must answer without calling a tool.
 * @param {((text: string) => void) | undefined} args.onText Function called with the text received.
 * @returns {Promise<Round>} Response.
 */

/**
 * Number of requests allowed on top of the number of tool calls allowed: one for the answer, and
 * some for calls that aren’t run, e.g. with invalid arguments. This ends a conversation with a
 * model that keeps calling tools even though it’s told not to.
 */
const EXTRA_ROUNDS = 3;

/**
 * Read the arguments of a tool call, which are a JSON object, either parsed or as a string. A call
 * without arguments can have an empty string or nothing.
 * @param {unknown} value Arguments.
 * @returns {Record<string, any> | undefined} Arguments, or `undefined` if they’re not valid.
 */
export const parseArguments = (value) => {
  if (value === undefined || value === null || value === '') {
    return {};
  }

  try {
    const args = typeof value === 'string' ? JSON.parse(value) : value;

    return isObject(args) ? args : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Get the request body parameters that define the tools. They’re added to any tools the model
 * options already define.
 * @param {object} args Arguments.
 * @param {AiTool[]} args.tools Tools. Nothing is returned without any.
 * @param {Record<string, any>} args.extraBody Additional body parameters.
 * @param {(tool: AiTool) => Record<string, any>} args.toDefinition Function to get the definition
 * of a tool in the format of the API.
 * @param {boolean} args.forbidCalls Whether the model must answer without calling a tool.
 * @param {string | Record<string, any>} args.noChoice Value of `tool_choice` that forbids calls.
 * @returns {Record<string, any>} Body parameters.
 */
export const getToolParams = ({ tools, extraBody, toDefinition, forbidCalls, noChoice }) =>
  tools.length
    ? {
        tools: [...(extraBody.tools ?? []), ...tools.map(toDefinition)],
        ...(forbidCalls ? { tool_choice: noChoice } : {}),
      }
    : {};

/**
 * Run a tool.
 * @param {AiTool} tool Tool.
 * @param {Record<string, any>} args Arguments.
 * @param {AbortSignal | undefined} signal Signal to cancel the request.
 * @returns {Promise<ToolResult>} Result.
 * @throws {Error} When the request is aborted.
 */
const runTool = async (tool, args, signal) => {
  signal?.throwIfAborted();

  try {
    const content = await tool.run(args, { signal });

    signal?.throwIfAborted();

    return { content, isError: false };
  } catch (error) {
    signal?.throwIfAborted();

    return { content: `Error: ${/** @type {any} */ (error)?.message ?? error}`, isError: true };
  }
};

/**
 * Run the tool calls of a response at the same time.
 * @param {object} args Arguments.
 * @param {ToolCall[]} args.calls Calls.
 * @param {AiTool[]} args.tools Tools.
 * @param {Map<string, number>} args.counts Number of calls run so far by tool name, which is
 * updated.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @returns {Promise<ToolResult[]>} Results, in the order of the calls.
 * @throws {Error} When the request is aborted.
 */
const runCalls = ({ calls, tools, counts, signal }) =>
  Promise.all(
    calls.map(({ name, args }) => {
      const tool = tools.find((t) => t.name === name);
      const count = counts.get(name) ?? 0;
      /**
       * Create the result of a call that isn’t run.
       * @param {string} message Reason.
       * @returns {ToolResult} Result.
       */
      const reject = (message) => ({ content: `Error: ${message}`, isError: true });

      if (!tool) {
        return reject(`There is no tool named "${name}".`);
      }

      if (!args) {
        return reject('The arguments are not a valid JSON object.');
      }

      if (count >= tool.maxCalls) {
        return reject(
          'The limit of calls to this tool has been reached. Answer with what you have.',
        );
      }

      // Count before running, so calls made at the same time can’t exceed the limit
      counts.set(name, count + 1);

      return runTool(tool, args, signal);
    }),
  );

/**
 * Send a request, and repeat it with the results of the tools the model calls until it answers. The
 * answer includes the text the model writes before a call.
 * @param {object} args Arguments.
 * @param {string} args.apiLabel API name, e.g. `Messages`, which is followed by `API`.
 * @param {RoundRequest} args.request Function to send a request with the conversation so far.
 * @param {AiTool[]} [args.tools] Tools the model can call.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @param {(text: string) => void} [args.onText] Function called with the text of the answer
 * received so far.
 * @returns {Promise<string>} Answer.
 * @throws {Error} When a request fails, the response is invalid, the model doesn’t stop calling
 * tools without saying anything, or the request is aborted.
 */
export const converse = async ({ apiLabel, request, tools = [], signal, onText }) => {
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {string[]} */
  const texts = [];
  const maxRounds = tools.reduce((sum, { maxCalls }) => sum + maxCalls, EXTRA_ROUNDS);

  for (let round = 1; ; round += 1) {
    const previousText = texts.join(MESSAGE_SEPARATOR);

    // eslint-disable-next-line no-await-in-loop
    const { text, calls, addResults } = await request({
      forbidCalls: !!tools.length && tools.every((t) => (counts.get(t.name) ?? 0) >= t.maxCalls),
      onText:
        onText && previousText
          ? (roundText) => {
              const addedText = roundText.trimStart();

              if (addedText) {
                onText(`${previousText}${MESSAGE_SEPARATOR}${addedText}`);
              }
            }
          : onText,
    });

    if (text) {
      texts.push(text);
    }

    const answer = texts.join(MESSAGE_SEPARATOR);

    // Calls made without any tool given can’t be answered
    if (!tools.length || !calls.length) {
      if (text === undefined && !answer) {
        throw new Error(`Invalid response format from ${apiLabel} API.`);
      }

      return answer;
    }

    if (round >= maxRounds) {
      if (!answer) {
        throw new Error(`The ${apiLabel} API kept calling tools instead of answering.`);
      }

      return answer;
    }

    // eslint-disable-next-line no-await-in-loop
    addResults(await runCalls({ calls, tools, counts, signal }));
  }
};
