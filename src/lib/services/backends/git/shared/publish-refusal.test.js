import { describe, expect, test } from 'vitest';

import {
  createEntryChangedRefusal,
  createRefusal,
  PUBLISH_REFUSED,
} from '$lib/services/backends/git/shared/publish-refusal';

describe('createRefusal()', () => {
  test('creates an error carrying the refusal', () => {
    const refusal = { reason: /** @type {const} */ ('other_changes'), paths: ['src/app.js'] };
    const error = createRefusal(refusal);

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(PUBLISH_REFUSED);
    expect(error.cause).toBe(refusal);
  });
});

describe('createEntryChangedRefusal()', () => {
  test('creates a refusal of an entry that has changed', () => {
    const error = createEntryChangedRefusal();

    expect(error.message).toBe(PUBLISH_REFUSED);
    expect(error.cause).toEqual({ reason: 'entry_changed', paths: [] });
  });
});
