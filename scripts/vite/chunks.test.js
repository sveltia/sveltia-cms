import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';

import { buildChunks } from './chunks.js';

vi.mock('vite', async (importOriginal) => ({ ...(await importOriginal()), build: vi.fn() }));

// It reads the whole source, which takes a while on a busy machine
describe('buildChunks()', { timeout: 30000 }, () => {
  it('names no file with a leading underscore, which Jekyll leaves out', async () => {
    await /** @type {() => Promise<void>} */ (buildChunks({ resolve: {} }).closeBundle)();

    const { output } = /** @type {any} */ (vi.mocked(build).mock.calls[0][0]).build.rolldownOptions;
    const names = output.codeSplitting.groups.map((/** @type {any} */ group) => group.name);

    expect(names).toEqual(['shared-modules']);
  });
});
