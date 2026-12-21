/**
 * Reader of server-sent events, the format the AI services stream a response in. `EventSource`
 * can’t be used, as it only sends `GET` requests without custom headers.
 * @see https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation
 */

/**
 * Data that ends a stream of the Chat Completions API. It’s not JSON, unlike the rest.
 */
const END_MARKER = '[DONE]';

/**
 * Read the events in a stream, whose data is JSON.
 * @param {ReadableStream<Uint8Array>} stream Response body.
 * @param {(data: Record<string, any>) => void} onEvent Function called with the data of each event.
 * An error it throws ends the reading.
 * @returns {Promise<boolean>} Whether the stream had the marker that tells it’s complete. Most
 * services tell that in an event instead.
 */
export const readEvents = async (stream, onEvent) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  /** @type {string[]} */
  let dataLines = [];
  let marked = false;

  /**
   * Process a line.
   * @param {string} line Line.
   */
  const processLine = (line) => {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    } else if (!line && dataLines.length) {
      // An empty line ends an event
      const data = dataLines.join('\n');

      dataLines = [];

      if (data === END_MARKER) {
        marked = true;
      } else if (data) {
        // An event without data, e.g. one that keeps the connection open, is to be ignored
        onEvent(JSON.parse(data));
      }
    }
  };

  try {
    let done = false;

    while (!done) {
      // eslint-disable-next-line no-await-in-loop
      const result = await reader.read();

      done = result.done;
      buffer += decoder.decode(result.value, { stream: !done });

      const lines = buffer.split(/\r\n|\n/);

      // The last line may go on in the next chunk
      buffer = /** @type {string} */ (lines.pop());
      lines.forEach(processLine);
    }

    // The last event may not be followed by an empty line
    processLine(buffer);
    processLine('');

    return marked;
  } finally {
    // Don’t keep receiving a response nobody reads anymore, e.g. after an error
    reader.cancel().catch(() => {});
  }
};
