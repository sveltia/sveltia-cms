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

  /** @type {Record<string, any>[]} Parts of the content, if it has come as a list of them. */
  #parts = [];

  /** Whether the content has come as a list of parts. */
  #hasParts = false;

  /** Reasoning so far, which some services want back after a tool call. */
  #reasoning = '';

  /** @type {{ index: number | undefined, call: Record<string, any> }[]} Tool calls so far. */
  #calls = [];

  /** @type {string | undefined} Reason the model has stopped. */
  #finishReason;

  /**
   * Add a part of the content, joining it to the previous one of the same kind.
   * @param {Record<string, any>} part Part.
   */
  #addPart(part) {
    const last = this.#parts.at(-1);

    if (last?.type === 'text' && part.type === 'text') {
      last.text += part.text ?? '';
    } else if (last?.type === 'thinking' && part.type === 'thinking') {
      last.thinking = [...(last.thinking ?? []), ...(part.thinking ?? [])];
    } else {
      this.#parts.push({ ...part });
    }
  }

  /**
   * Add a piece of a tool call. The first piece has the ID and the name, and the arguments come in
   * pieces. Some compatible services send a whole call at once, without an index.
   * @param {Record<string, any>} piece Piece.
   */
  #addCallPiece({ index, function: { arguments: args, ...func } = {}, ...rest }) {
    const entry =
      index === undefined ? this.#calls.at(-1) : this.#calls.findLast((c) => c.index === index);

    const isNewCall =
      !entry ||
      (!!rest.id && !!entry.call.id && rest.id !== entry.call.id) ||
      (index === undefined && !rest.id && !!func.name);

    if (isNewCall) {
      this.#calls.push({
        index,
        call: { ...rest, function: { ...func, arguments: args ?? '' } },
      });

      return;
    }

    const { call } = entry;

    Object.assign(call, Object.fromEntries(Object.entries(rest).filter(([, value]) => value)));
    call.function.name ||= func.name;

    if (typeof args === 'string') {
      call.function.arguments += args;
    } else if (args) {
      call.function.arguments = args;
    }
  }

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string} Part of the answer, which can be empty.
   */
  add({ choices }) {
    const { delta, finish_reason: finishReason } = choices?.[0] ?? {};
    const { content, reasoning_content: reasoning, tool_calls: calls } = delta ?? {};
    let text = '';

    // Mistral gives a list of parts while a model thinks
    if (Array.isArray(content)) {
      this.#hasParts = true;
      content.forEach((part) => this.#addPart(part));
      text = content.map((/** @type {any} */ part) => part.text ?? '').join('');
    } else if (content) {
      this.#addPart({ type: 'text', text: content });
      text = content;
    }

    this.#finishReason = finishReason ?? this.#finishReason;
    this.#content += text;
    this.#reasoning += reasoning ?? '';
    calls?.forEach((/** @type {any} */ piece) => this.#addCallPiece(piece));

    return text;
  }

  /**
   * Get the response.
   * @param {boolean} marked Whether the stream had the end marker. Some compatible services only
   * send that, without a reason.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build(marked) {
    if (!this.#finishReason && !marked) {
      return undefined;
    }

    const message = {
      content: this.#content,
      ...(this.#hasParts ? { contentParts: this.#parts } : {}),
      ...(this.#reasoning ? { reasoning_content: this.#reasoning } : {}),
      ...(this.#calls.length ? { tool_calls: this.#calls.map(({ call }) => call) } : {}),
    };

    return { choices: [{ message, finish_reason: this.#finishReason }] };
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
 * Builder of a response of the Messages API. The content blocks are put back together as they are,
 * since a turn with a tool call has to be sent back intact.
 * @implements {ResponseBuilder}
 * @see https://platform.claude.com/docs/en/build-with-claude/streaming
 */
export class MessagesBuilder {
  /**
   * Content blocks by index, in order. A map, as the index comes from the service, and could be
   * anything, e.g. `__proto__`.
   * @type {Map<unknown, Record<string, any>>}
   */
  #blocks = new Map();

  /**
   * JSON of the input of a tool call so far, by the index of its block.
   * @type {Map<unknown, string>}
   */
  #inputs = new Map();

  /** @type {string | undefined} Reason the model has stopped. */
  #stopReason;

  /**
   * Add the data of an event.
   * @param {Record<string, any>} event Data.
   * @returns {string | undefined} Part of the answer, if any.
   */
  add({ index = 0, content_block: contentBlock, delta }) {
    if (contentBlock) {
      this.#blocks.set(index, { ...contentBlock });
    }

    this.#stopReason = delta?.stop_reason ?? this.#stopReason;

    if (!delta?.type) {
      return undefined;
    }

    const block = this.#blocks.get(index) ?? { type: 'text', text: '' };

    this.#blocks.set(index, block);

    /**
     * Append a piece of a string field of the block.
     * @param {'text' | 'thinking' | 'signature'} key Field name.
     * @param {string} value Piece.
     */
    const append = (key, value) => {
      block[key] = `${block[key] ?? ''}${value}`;
    };

    switch (delta.type) {
      case 'text_delta':
        append('text', delta.text);

        return delta.text;

      case 'thinking_delta':
        append('thinking', delta.thinking);
        break;

      case 'signature_delta':
        append('signature', delta.signature);
        break;

      case 'input_json_delta':
        this.#inputs.set(index, `${this.#inputs.get(index) ?? ''}${delta.partial_json}`);
        break;

      case 'citations_delta':
        block.citations = [...(block.citations ?? []), delta.citation];
        break;

      default:
    }

    return undefined;
  }

  /**
   * Get the response.
   * @returns {Record<string, any> | undefined} Response, if it’s complete.
   */
  build() {
    if (!this.#stopReason) {
      return undefined;
    }

    const content = [...this.#blocks].flatMap(([index, block]) => {
      // The API rejects an empty text block sent back
      if (block.type === 'text' && !block.text) {
        return [];
      }

      const json = this.#inputs.get(index);

      if (!json) {
        return [block];
      }

      try {
        return [{ ...block, input: JSON.parse(json) }];
      } catch {
        // Keep the string, so the call is reported as invalid
        return [{ ...block, input: json }];
      }
    });

    return { content, stop_reason: this.#stopReason };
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
