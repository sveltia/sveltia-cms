import { describe, expect, test, vi } from 'vitest';

import { readEvents } from './events';

/**
 * Create a stream of bytes.
 * @param {(string | Uint8Array)[]} chunks Chunks.
 * @returns {ReadableStream<Uint8Array>} Stream.
 */
const createStream = (chunks) =>
  new ReadableStream({
    // eslint-disable-next-line jsdoc/require-jsdoc
    start: (controller) => {
      chunks.forEach((chunk) => {
        controller.enqueue(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
      });
      controller.close();
    },
  });

/**
 * Read the events in a stream.
 * @param {(string | Uint8Array)[]} chunks Chunks.
 * @returns {Promise<any[]>} Data of the events.
 */
const read = async (chunks) => {
  /** @type {any[]} */
  const events = [];

  await readEvents(createStream(chunks), (event) => events.push(event));

  return events;
};

describe('readEvents()', () => {
  test('reads the data of each event', async () => {
    expect(
      await read([
        ': comment\n\nevent: a\ndata: {"a":1}\n\ndata:{"a":\ndata: 2}\r\n\r\n\n',
        'data: [DONE]\n\n',
      ]),
    ).toEqual([{ a: 1 }, { a: 2 }]);
  });

  test('reads events split anywhere, even within a character', async () => {
    const bytes = new TextEncoder().encode('data: {"a":"日本"}\r\n\r\ndata: {"b":1}');

    expect(await read([...bytes].map((byte) => new Uint8Array([byte])))).toEqual([
      { a: '日本' },
      { b: 1 },
    ]);
  });

  test('ignores an event without data', async () => {
    expect(await read(['event: ping\ndata:\n\n', 'data: {"a":1}\n\ndata: \n\n'])).toEqual([
      { a: 1 },
    ]);
  });

  test('tells whether the stream had the end marker', async () => {
    expect(await readEvents(createStream(['data: {}\n\ndata: [DONE]\n\n']), () => {})).toBe(true);
    expect(await readEvents(createStream(['data: {}\n\n']), () => {})).toBe(false);
  });

  test('stops receiving on an error', async () => {
    const stream = createStream(['data: {"a":1}\n\n']);
    const cancel = vi.fn();

    vi.spyOn(stream, 'getReader').mockReturnValue(
      /** @type {any} */ ({
        read: vi.fn(async () => ({ value: new TextEncoder().encode('data: oops\n\n') })),
        cancel: cancel.mockRejectedValue(new Error('Closed')),
      }),
    );
    await expect(readEvents(stream, () => {})).rejects.toThrow(SyntaxError);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
