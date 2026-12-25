import { beforeEach, describe, expect, test, vi } from 'vitest';

import { checkContent } from '$lib/services/contents/check';

import { validateContent } from './validate-content';

vi.mock('$lib/services/contents/check', () => ({
  checkContent: vi.fn(async () => ({ valid: true, errors: [] })),
}));

describe('CMS.validateContent()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('passes the arguments on', async () => {
    const args = { config: {}, collection: 'posts', file: 'a', locale: 'en', data: {} };

    await expect(validateContent(/** @type {any} */ (args))).resolves.toEqual({
      valid: true,
      errors: [],
    });
    expect(checkContent).toHaveBeenCalledWith(args);
    await expect(validateContent({ collection: 'posts', data: [] })).resolves.toBeDefined();
  });

  test.each([
    ['collection', undefined],
    ['collection', { data: {} }],
    ['collection', { collection: '', data: {} }],
    ['data', { collection: 'posts' }],
    ['data', { collection: 'posts', data: 'x' }],
    ['config', { collection: 'posts', data: {}, config: 'x' }],
    ['file', { collection: 'posts', data: {}, file: '' }],
    ['locale', { collection: 'posts', data: {}, locale: 1 }],
  ])('rejects a bad `%s` option: %o', async (option, args) => {
    const result = validateContent(/** @type {any} */ (args));

    await expect(result).rejects.toThrow(TypeError);
    await expect(result).rejects.toThrow(`The \`${option}\` option`);
    expect(checkContent).not.toHaveBeenCalled();
  });
});
