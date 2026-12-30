/**
 * How much of an entry the AI Assistant sends to a model, and how long an answer it asks for,
 * depending on the token limits of the model, which are those of VS Code’s model configuration.
 * One character is counted as one token, which is cautious for English and about right for
 * Japanese.
 */

import { DEFAULT_MAX_TOKENS } from '$lib/services/integrations/ai/api';

/**
 * @import { AiModel } from '$lib/types/private';
 */

/**
 * Maximum length of a field value sent to a model whose input limit isn’t known, and the least any
 * model gets. A longer value, e.g. a very long article, is cut short, so the request stays within
 * the context window of a small model.
 */
export const MIN_VALUE_LENGTH = 20_000;
/**
 * Maximum length of all the values sent to a model whose input limit isn’t known, and the least any
 * model gets, so an entry with many long fields doesn’t overflow the context window either.
 */
export const MIN_VALUES_LENGTH = 100_000;
/**
 * Maximum length of all the values sent to any model, so a request to a large model doesn’t become
 * slow and costly.
 */
export const MAX_VALUES_LENGTH = 200_000;

/**
 * Room left in an answer above the longest value it may have to give back, for the JSON escaping
 * and the rest of the reply.
 */
export const ANSWER_HEADROOM = 4_000;

/**
 * Get a token limit of a model, if it’s a valid one.
 * @param {unknown} value Value of the option.
 * @returns {number | undefined} Number of tokens, or `undefined` if it isn’t a finite number
 * greater than 0.
 */
const getTokenLimit = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

/**
 * Get the number of input tokens a model takes: `maxInputTokens`, or else what `contextWindow`
 * leaves after the output.
 * @param {Partial<AiModel>} model Model.
 * @returns {number | undefined} Number of tokens, or `undefined` if unknown.
 */
const getInputTokenLimit = ({ maxInputTokens, contextWindow, maxOutputTokens }) => {
  const inputLimit = getTokenLimit(maxInputTokens);

  if (inputLimit) {
    return inputLimit;
  }

  const total = getTokenLimit(contextWindow);
  const rest = total ? total - (getTokenLimit(maxOutputTokens) ?? DEFAULT_MAX_TOKENS) : 0;

  return rest > 0 ? rest : undefined;
};

/**
 * Get the maximum lengths of the entry values sent to a model. Half of the input is left for the
 * values, and a single one can be as long as what the model can write back.
 * @param {Partial<AiModel>} [model] Model.
 * @returns {{ maxValueLength: number, maxValuesLength: number }} Maximum length of one value, and
 * of all the values.
 */
export const getValueLimits = (model = {}) => {
  const inputLimit = getInputTokenLimit(model);

  if (!inputLimit) {
    return { maxValueLength: MIN_VALUE_LENGTH, maxValuesLength: MIN_VALUES_LENGTH };
  }

  const maxValuesLength = Math.min(
    Math.max(Math.floor(inputLimit / 2), MIN_VALUES_LENGTH),
    MAX_VALUES_LENGTH,
  );

  const outputLimit = getTokenLimit(model.maxOutputTokens) ?? DEFAULT_MAX_TOKENS;

  return {
    maxValueLength: Math.min(Math.max(outputLimit, MIN_VALUE_LENGTH), maxValuesLength),
    maxValuesLength,
  };
};

/**
 * Get the number of output tokens to ask a model for, so it can give back the longest value it’s
 * been sent, e.g. to translate it. A model whose input or output limit isn’t known is asked for the
 * default number, as more might not fit in its context window along with the input.
 * @param {Partial<AiModel>} model Model.
 * @param {number} longestValueLength Length of the longest value the model may give back.
 * @returns {number | undefined} Number of tokens, or `undefined` if the default is enough. It can
 * exceed what the model generates, which the client takes care of.
 */
export const getAnswerTokens = (model, longestValueLength) => {
  const tokens = longestValueLength + ANSWER_HEADROOM;

  return tokens > DEFAULT_MAX_TOKENS &&
    getTokenLimit(model.maxOutputTokens) &&
    getInputTokenLimit(model)
    ? tokens
    : undefined;
};
