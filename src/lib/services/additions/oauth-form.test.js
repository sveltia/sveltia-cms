import { describe, expect, test } from 'vitest';

import { getOAuthProperty, isOAuthComplete } from '$lib/services/additions/oauth-form';

describe('isOAuthComplete', () => {
  test('takes both or neither of the fields, unless the application is being removed', () => {
    const empty = { clientId: '', clientSecret: '', removeOAuth: false };

    expect(isOAuthComplete(empty)).toBe(true);
    expect(isOAuthComplete({ ...empty, clientId: 'id', clientSecret: 's' })).toBe(true);
    expect(isOAuthComplete({ ...empty, clientId: 'id' })).toBe(false);
    expect(isOAuthComplete({ ...empty, clientSecret: 's' })).toBe(false);
    expect(isOAuthComplete({ ...empty, clientId: 'id', removeOAuth: true })).toBe(true);
  });
});

describe('getOAuthProperty', () => {
  test('keeps, replaces or removes the application', () => {
    const empty = { clientId: '', clientSecret: '', removeOAuth: false };

    expect(getOAuthProperty(empty)).toEqual({});
    expect(getOAuthProperty({ ...empty, clientId: ' id ', clientSecret: ' s ' })).toEqual({
      oauth: { client_id: 'id', client_secret: 's' },
    });
    expect(getOAuthProperty({ ...empty, clientId: 'id', removeOAuth: true })).toEqual({
      oauth: null,
    });
  });
});
