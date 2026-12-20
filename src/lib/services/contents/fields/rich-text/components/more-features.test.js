import { describe, expect, test, vi } from 'vitest';

import { getMoreFeatureOverrides } from '$lib/services/contents/fields/rich-text/components/more-features';

/**
 * Get the overrides for the given format, with mocks of the shared features.
 * @param {boolean} isMdx Whether the field holds MDX.
 * @returns {any} Overrides and mocks.
 */
const setUp = (isMdx) => {
  const createNode = vi.fn();
  const handleImportAfterStartMatch = vi.fn(() => [true, 0]);
  const exportNode = vi.fn();

  const overrides = getMoreFeatureOverrides(
    {
      createNode,
      transformer: /** @type {any} */ ({ handleImportAfterStartMatch, export: exportNode }),
    },
    { isMdx },
  );

  return { ...overrides, mocks: { createNode, handleImportAfterStartMatch, exportNode } };
};

describe('getMoreFeatureOverrides() in MDX', () => {
  test('writes a new tag as an MDX comment', () => {
    const { createNode, mocks } = setUp(true);

    createNode();

    expect(mocks.createNode).toHaveBeenCalledWith({ source: '{/* more */}' }, undefined);
  });

  test('keeps a tag read from the content as written', () => {
    const { createNode, mocks } = setUp(true);

    createNode({ source: '<!--more-->' });

    expect(mocks.createNode).toHaveBeenCalledWith({ source: '<!--more-->' }, undefined);
  });
});

describe('getMoreFeatureOverrides() in Markdown', () => {
  test('leaves the MDX form as text', () => {
    const { transformer, mocks } = setUp(false);

    /**
     * Import a line.
     * @param {string} line Line.
     * @returns {any} Result.
     */
    const importLine = (line) =>
      transformer.handleImportAfterStartMatch({ lines: [line], startLineIndex: 0 });

    expect(importLine('{/* more */}')).toBeNull();
    expect(mocks.handleImportAfterStartMatch).not.toHaveBeenCalled();
    expect(importLine('<!--more-->')).toEqual([true, 0]);
  });

  test.each([
    ['{/* more */}', '<!--more-->'],
    ['<!-- more -->', '<!-- more -->'],
    [null, null],
  ])('writes %j as %j', (exported, expected) => {
    const { transformer, mocks } = setUp(false);

    mocks.exportNode.mockReturnValue(exported);

    expect(transformer.export({})).toBe(expected);
  });
});
