// @ts-nocheck

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_VALIDITY,
  finalizeValidity,
  setValidatorMessages,
  validateItemCount,
} from '$lib/services/contents/draft/validate/validity';

describe('DEFAULT_VALIDITY', () => {
  it('should have all validity flags set to false', () => {
    expect(DEFAULT_VALIDITY).toEqual({
      valueMissing: false,
      tooShort: false,
      tooLong: false,
      rangeUnderflow: false,
      rangeOverflow: false,
      patternMismatch: false,
      typeMismatch: false,
      customError: false,
      duplicateError: false,
      mapKeyDuplicate: false,
      mapKeyNumeric: false,
      changeHeld: false,
    });
  });

  it('should be a new object each time (not mutated)', () => {
    const copy1 = { ...DEFAULT_VALIDITY };
    const copy2 = { ...DEFAULT_VALIDITY };

    expect(copy1).toEqual(copy2);
    copy1.valueMissing = true;
    expect(copy2.valueMissing).toBe(false);
  });
});

describe('finalizeValidity', () => {
  it('should add a valid property that reflects all other properties', () => {
    expect(finalizeValidity({ ...DEFAULT_VALIDITY }).valid).toBe(true);
    expect(finalizeValidity({ ...DEFAULT_VALIDITY, valueMissing: true }).valid).toBe(false);
  });

  it('should return false if any validity flag is true', () => {
    const validity = finalizeValidity({
      valueMissing: false,
      tooShort: false,
      tooLong: true,
      rangeUnderflow: false,
      rangeOverflow: false,
      patternMismatch: false,
      typeMismatch: false,
    });

    expect(validity.valid).toBe(false);
  });

  it('should keep the other properties as plain own properties', () => {
    const validity = finalizeValidity({ ...DEFAULT_VALIDITY, valueMissing: true });

    expect(validity.valueMissing).toBe(true);
    expect(validity.tooShort).toBe(false);
    expect(Object.keys(validity)).toContain('valid');
  });
});

describe('validateItemCount', () => {
  /**
   * Run the check on a fresh validity state.
   * @param {object} args Arguments for `validateItemCount`.
   * @returns {Record<string, boolean>} Flags that were set.
   */
  const check = (args) => {
    const validity = { ...DEFAULT_VALIDITY };

    validateItemCount(validity, /** @type {any} */ (args));

    return Object.fromEntries(Object.entries(validity).filter(([, value]) => value));
  };

  it('should flag a required field without items', () => {
    expect(check({ count: 0, required: true, min: 2 })).toEqual({ valueMissing: true });
  });

  it('should flag too few or too many items', () => {
    expect(check({ count: 1, required: false, min: 2 })).toEqual({ rangeUnderflow: true });
    expect(check({ count: 4, required: false, max: 3 })).toEqual({ rangeOverflow: true });
  });

  it('should leave the state alone within the limits or without numeric limits', () => {
    expect(check({ count: 2, required: true, min: 1, max: 3 })).toEqual({});
    expect(check({ count: 0, required: false, min: '2', max: '1' })).toEqual({});
  });
});

describe('setValidatorMessages', () => {
  it('should set the messages and update the validity', () => {
    const validity = setValidatorMessages({ ...DEFAULT_VALIDITY, valid: true }, ['No']);

    expect(validity).toMatchObject({ valid: false, validatorMessages: ['No'] });
  });

  it('should remove the messages, leaving the other flags alone', () => {
    const invalid = setValidatorMessages({ ...DEFAULT_VALIDITY, valueMissing: true }, ['No']);

    expect(setValidatorMessages(invalid)).toEqual({
      ...DEFAULT_VALIDITY,
      valueMissing: true,
      valid: false,
    });
    expect(setValidatorMessages({ ...DEFAULT_VALIDITY }, [])).toEqual({
      ...DEFAULT_VALIDITY,
      valid: true,
    });
  });
});
