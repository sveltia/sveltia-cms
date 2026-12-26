import { describe, expect, test, vi } from 'vitest';

import { createPairing } from './pairing';

describe('createPairing()', () => {
  test('pairs nested tokens, ignoring stray closing ones', () => {
    const onPair = vi.fn();
    const { open, wait, close } = createPairing(onPair);

    close(1);
    wait(open(), 2);
    wait(open(), 3);
    close(4);
    close(5);

    expect(onPair.mock.calls).toEqual([
      [3, 4],
      [2, 5],
    ]);
  });

  test('pairs more than one opening token with the same closing one', () => {
    const onPair = vi.fn();
    const { open, wait, close } = createPairing(onPair);
    const depth = open();

    wait(depth, 1);
    wait(depth, 2);
    close(3);

    expect(onPair.mock.calls).toEqual([
      [1, 3],
      [2, 3],
    ]);
  });
});
