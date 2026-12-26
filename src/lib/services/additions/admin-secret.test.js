import { describe, expect, test } from 'vitest';

import { generateAdminSecret } from './admin-secret';

/**
 * A copy of the service’s `isWeakAdminSecret()`, which refuses secrets that don’t look random.
 * @param {string} secret Secret.
 * @returns {boolean} Result.
 */
const isWeakAdminSecret = (secret) => {
  /** @type {Map<string, number>} */
  const counts = new Map();

  [...secret].forEach((char) => counts.set(char, (counts.get(char) ?? 0) + 1));

  return (
    counts.size < 8 ||
    Math.max(...counts.values()) > secret.length / 3 ||
    Array.from({ length: Math.floor(secret.length / 2) }, (_, index) => index + 1).some(
      (period) => secret.slice(period) === secret.slice(0, -period),
    ) ||
    /^[A-Z]?[a-z]+(?:[ ._-]+[A-Z]?[a-z]+){3,}[ ._\d!?-]*$/.test(secret)
  );
};

describe('generateAdminSecret', () => {
  test('encodes 32 bytes in standard Base64', () => {
    const secret = generateAdminSecret();

    expect(secret).toHaveLength(44);
    expect(secret).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(Uint8Array.fromBase64(secret)).toHaveLength(32);
  });

  test('returns a new value every time', () => {
    expect(generateAdminSecret()).not.toBe(generateAdminSecret());
  });

  test('passes the service’s check for weak secrets', () => {
    expect(Array.from({ length: 1000 }, generateAdminSecret).filter(isWeakAdminSecret)).toEqual([]);
  });
});
