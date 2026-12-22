import { describe, expect, test } from 'vitest';

import { createUpdateToast, UPDATE_TOAST_DEFAULT_STATE } from './update-toast';

describe('UPDATE_TOAST_DEFAULT_STATE', () => {
  test('has every flag off and a count of one', () => {
    const { count, ...flags } = UPDATE_TOAST_DEFAULT_STATE;

    expect(count).toBe(1);
    Object.values(flags).forEach((value) => expect(value).toBe(false));
  });
});

describe('createUpdateToast()', () => {
  test('returns a copy of the default state', () => {
    const state = createUpdateToast();

    expect(state).toEqual(UPDATE_TOAST_DEFAULT_STATE);
    expect(state).not.toBe(UPDATE_TOAST_DEFAULT_STATE);
  });

  test('applies the changes without changing the default state', () => {
    expect(createUpdateToast({ saved: true, count: 3 })).toEqual({
      ...UPDATE_TOAST_DEFAULT_STATE,
      saved: true,
      count: 3,
    });
    expect(UPDATE_TOAST_DEFAULT_STATE.saved).toBe(false);
    expect(UPDATE_TOAST_DEFAULT_STATE.count).toBe(1);
  });

  test('keeps a property that is passed as undefined', () => {
    expect(createUpdateToast({ count: undefined }).count).toBeUndefined();
  });
});
