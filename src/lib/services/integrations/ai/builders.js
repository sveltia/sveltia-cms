/* eslint-disable max-classes-per-file */

/**
 * Builders of a response from the events an AI service streams it in. They put together the same
 * data the service gives when a response isn’t streamed, so both are read the same way.
 */

/**
 * Separator of the messages in an answer of the Responses API. A code block at the beginning of a
 * message has to stay on its own line.
 */
export const MESSAGE_SEPARATOR = '\n\n';

/**
 * Builder of a response.
 * @typedef {object} ResponseBuilder
 * @property {(event: Record<string, any>) => string | undefined} add Add the data of an event, and
 * get the part of the answer in it, if any.
 * @property {(marked: boolean) => Record<string, any> | undefined} build Get the response, or
 * `undefined` if the stream has ended before the service has finished it. The argument is whether
 * the stream had the end marker.
 */

/**
 * Builder of a response of the Chat Completions API.
 * @implements {ResponseBuilder}
 * @see https://platform.openai.com/docs/api-reference/chat-streaming
 */
export class ChatCompletionsBuilder {
  /** Answer so far. */
  #content = '';

  /** @type {string | undefined} Reason the model has stopped. */
  #finishReason;

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string} Part of the answer, which can be empty.
   */
  add({ choices }) {
    const { delta, finish_reason: finishReason } = choices?.[0] ?? {};

    // Mistral gives a list of parts while a model thinks
    const text = Array.isArray(delta?.content)
      ? delta.content.map((/** @type {any} */ part) => part.text ?? '').join('')
      : (delta?.content ?? '');

    this.#finishReason = finishReason ?? this.#finishReason;
    this.#content += text;

    return text;
  }

  /**
   * Get the response.
   * @param {boolean} marked Whether the stream had the end marker. Some compatible services only
   * send that, without a reason.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build(marked) {
    return this.#finishReason || marked
      ? { choices: [{ message: { content: this.#content }, finish_reason: this.#finishReason }] }
      : undefined;
  }
}

/**
 * Builder of a response of the Responses API, whose last event holds the whole response.
 * @implements {ResponseBuilder}
 * @see https://platform.openai.com/docs/api-reference/responses-streaming
 */
export class ResponsesBuilder {
  /** @type {Record<string, any> | undefined} Whole response. */
  #response;

  /** @type {number | undefined} Index of the message being received. */
  #messageIndex;

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string | undefined} Part of the answer, if any.
   */
  add({ type, delta, response, output_index: messageIndex }) {
    if (type === 'response.completed' || type === 'response.incomplete') {
      this.#response = response;
    }

    if (type !== 'response.output_text.delta') {
      return undefined;
    }

    // An answer can consist of several messages, which are separated as in the complete one
    const isNextMessage = this.#messageIndex !== undefined && this.#messageIndex !== messageIndex;

    this.#messageIndex = messageIndex;

    return isNextMessage ? `${MESSAGE_SEPARATOR}${delta}` : delta;
  }

  /**
   * Get the response.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build() {
    return this.#response;
  }
}

/**
 * Builder of a response of the Messages API.
 * @implements {ResponseBuilder}
 * @see https://platform.claude.com/docs/en/build-with-claude/streaming
 */
export class MessagesBuilder {
  /** @type {string[]} Parts of the answer. */
  #texts = [];

  /** @type {string | undefined} Reason the model has stopped. */
  #stopReason;

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string | undefined} Part of the answer, if any.
   */
  add({ delta }) {
    this.#stopReason = delta?.stop_reason ?? this.#stopReason;

    // Other kinds of deltas, such as `thinking_delta`, aren’t part of the answer
    if (delta?.type !== 'text_delta') {
      return undefined;
    }

    this.#texts.push(delta.text);

    return delta.text;
  }

  /**
   * Get the response.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build() {
    return this.#stopReason
      ? {
          content: this.#texts.map((text) => ({ type: 'text', text })),
          stop_reason: this.#stopReason,
        }
      : undefined;
  }
}

/**
 * Builder of a response of the Gemini API. Each event is a response holding the next parts.
 * @implements {ResponseBuilder}
 * @see https://ai.google.dev/api/generate-content#method:-models.streamgeneratecontent
 */
export class GeminiBuilder {
  /** @type {Record<string, any>[]} Parts so far. */
  #parts = [];

  /** @type {string | undefined} Reason the model has stopped. */
  #finishReason;

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string} Part of the answer, which can be empty.
   */
  add({ candidates, promptFeedback }) {
    const { content, finishReason } = candidates?.[0] ?? {};
    /** @type {Record<string, any>[]} */
    const parts = content?.parts ?? [];

    // Without a candidate, the prompt has been blocked
    this.#finishReason = finishReason ?? promptFeedback?.blockReason ?? this.#finishReason;
    this.#parts.push(...parts);

    return parts
      .filter(({ thought }) => !thought)
      .map(({ text = '' }) => text)
      .join('');
  }

  /**
   * Get the response.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build() {
    return this.#finishReason
      ? { candidates: [{ content: { parts: this.#parts }, finishReason: this.#finishReason }] }
      : undefined;
  }
}
