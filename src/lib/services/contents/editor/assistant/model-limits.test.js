import { describe, expect, test } from 'vitest';

import {
  ANSWER_HEADROOM,
  getAnswerTokens,
  getValueLimits,
  MAX_VALUES_LENGTH,
  MIN_VALUE_LENGTH,
  MIN_VALUES_LENGTH,
} from './model-limits';

const defaults = { maxValueLength: MIN_VALUE_LENGTH, maxValuesLength: MIN_VALUES_LENGTH };
const invalid = [undefined, null, 0, -1, NaN, Infinity, '500000'];

describe('getValueLimits()', () => {
  test('gives the defaults without a model or token options', () => {
    expect(getValueLimits()).toEqual(defaults);
    expect(getValueLimits({})).toEqual(defaults);
    // The output limit alone says nothing about the input
    expect(getValueLimits({ maxOutputTokens: 128_000 })).toEqual(defaults);
  });

  test('ignores an invalid option', () => {
    invalid.forEach((value) => {
      const model = /** @type {any} */ ({ maxInputTokens: value, contextWindow: value });

      expect(getValueLimits(model)).toEqual(defaults);
      expect(getValueLimits({ ...model, maxOutputTokens: 128_000 })).toEqual(defaults);
      // An invalid output limit counts as missing
      expect(
        getValueLimits(/** @type {any} */ ({ maxInputTokens: 300_000, maxOutputTokens: value })),
      ).toEqual({ maxValueLength: MIN_VALUE_LENGTH, maxValuesLength: 150_000 });
    });
  });

  test('takes half of the input limit, within bounds', () => {
    /**
     * Get the limit for all values.
     * @param {number} maxInputTokens Input limit.
     * @returns {number} Limit.
     */
    const getTotal = (maxInputTokens) => getValueLimits({ maxInputTokens }).maxValuesLength;

    expect(getTotal(1_000)).toBe(MIN_VALUES_LENGTH);
    expect(getTotal(300_001)).toBe(150_000);
    expect(getTotal(1_000_000)).toBe(MAX_VALUES_LENGTH);
  });

  test('lets a value be as long as the output, within bounds', () => {
    /**
     * Get the limit for one value.
     * @param {number} maxOutputTokens Output limit.
     * @returns {number} Limit.
     */
    const getOne = (maxOutputTokens) =>
      getValueLimits({ maxInputTokens: 300_000, maxOutputTokens }).maxValueLength;

    expect(getOne(4_000)).toBe(MIN_VALUE_LENGTH);
    expect(getOne(65_536)).toBe(65_536);
    expect(getOne(384_000)).toBe(150_000);
  });

  test('falls back to the context window less the output', () => {
    expect(getValueLimits({ contextWindow: 400_000, maxOutputTokens: 100_000 })).toEqual({
      maxValueLength: 100_000,
      maxValuesLength: 150_000,
    });
    // 16,000 is taken off without an output limit
    expect(getValueLimits({ contextWindow: 316_000 }).maxValuesLength).toBe(150_000);
    // Nothing is left
    expect(getValueLimits({ contextWindow: 10_000 })).toEqual(defaults);
    expect(getValueLimits({ contextWindow: 16_000 })).toEqual(defaults);
    // The input limit comes first
    expect(
      getValueLimits({ maxInputTokens: 260_000, contextWindow: 1_000_000 }).maxValuesLength,
    ).toBe(130_000);
  });
});

describe('getAnswerTokens()', () => {
  const model = { maxInputTokens: 922_000, maxOutputTokens: 128_000 };

  test('asks for more when a value is too long for the default', () => {
    expect(getAnswerTokens(model, 50_000)).toBe(50_000 + ANSWER_HEADROOM);
    expect(getAnswerTokens(model, 12_001)).toBe(16_001);
  });

  test('keeps the default for a short value or an unknown limit', () => {
    expect(getAnswerTokens(model, 0)).toBeUndefined();
    expect(getAnswerTokens(model, 12_000)).toBeUndefined();

    invalid.forEach((maxOutputTokens) => {
      expect(
        getAnswerTokens(/** @type {any} */ ({ ...model, maxOutputTokens }), 50_000),
      ).toBeUndefined();
    });

    // A longer answer might not fit in the context window
    expect(getAnswerTokens({ maxOutputTokens: 128_000 }, 19_000)).toBeUndefined();
  });
});
