import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isSameAccount,
  isSessionEnded,
  isSessionEndedInStorage,
  isSignedOutMarker,
  readStoredUser,
  updateStoredAccount,
} from './stored-account';

const mockLocalStorage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));

vi.mock('@sveltia/utils/storage', () => ({ LocalStorage: mockLocalStorage }));

/** @type {any} */
const ALICE = {
  backendName: 'github',
  apiOrigin: 'https://api.github.com',
  id: 1,
  login: 'alice',
  token: 'token',
};

/** @type {any} */
const ADA = { backendName: 'github', login: 'ada', token: 'token' };
const BOB = { ...ALICE, id: 2, login: 'bob' };
const STUB = { backendName: 'github' };

beforeEach(() => {
  mockLocalStorage.get.mockReset();
  mockLocalStorage.set.mockReset();
});

describe('isSameAccount', () => {
  it('should tell accounts apart by the ID, or the username without one', () => {
    expect(isSameAccount(ALICE, { ...ALICE, login: 'renamed' })).toBe(true);
    expect(isSameAccount(ALICE, BOB)).toBe(false);
    expect(isSameAccount(ALICE, { ...ALICE, id: undefined })).toBe(false);
    expect(isSameAccount({ ...ALICE, id: null }, ALICE)).toBe(false);
    expect(isSameAccount(ADA, { ...ADA })).toBe(true);
    expect(isSameAccount(ADA, { ...ADA, login: 'bob' })).toBe(false);
  });

  it('should compare the backend and the host', () => {
    expect(isSameAccount(ALICE, { ...ALICE, backendName: 'gitlab' })).toBe(false);
    expect(isSameAccount(ALICE, { ...ALICE, apiOrigin: 'https://ghe.example.com' })).toBe(false);
    expect(isSameAccount(ALICE, { ...ALICE, apiOrigin: undefined })).toBe(true);
    expect(isSameAccount({ ...ALICE, apiOrigin: undefined }, ALICE)).toBe(true);
  });
});

describe('isSignedOutMarker', () => {
  it('should only match the marker', () => {
    expect(isSignedOutMarker({ signedOut: true })).toBe(true);
    expect(isSignedOutMarker({})).toBe(false);
    expect(isSignedOutMarker(null)).toBe(false);
    expect(isSignedOutMarker(undefined)).toBe(false);
  });
});

describe('isSessionEnded', () => {
  it('should be true after a sign-out, or once another account has signed in', () => {
    expect(isSessionEnded({ signedOut: true }, ALICE)).toBe(true);
    // Kept while a sign-in popup is open
    expect(isSessionEnded({ ...STUB, signedOut: true }, ALICE)).toBe(true);
    expect(isSessionEnded(BOB, ALICE)).toBe(true);
    expect(isSessionEnded({ ...ADA, login: 'bob' }, ADA)).toBe(true);
  });

  it('should be false otherwise', () => {
    [
      {},
      null,
      undefined,
      STUB,
      ALICE,
      { ...ALICE, login: 'renamed', token: 'new' },
      { ...BOB, backendName: 'gitlab' },
      { ...BOB, apiOrigin: 'https://ghe.example.com' },
      { ...BOB, token: '' },
    ].forEach((stored) => {
      expect(isSessionEnded(stored, ALICE)).toBe(false);
    });
  });
});

describe('readStoredUser', () => {
  it('should read the stored user', async () => {
    mockLocalStorage.get.mockResolvedValue(ALICE);

    await expect(readStoredUser()).resolves.toBe(ALICE);
    await expect(isSessionEndedInStorage(BOB)).resolves.toBe(true);
    expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
  });

  it('should treat a failure as nothing stored', async () => {
    mockLocalStorage.get.mockRejectedValue(new Error('SecurityError'));

    await expect(readStoredUser()).resolves.toBeUndefined();
    await expect(isSessionEndedInStorage(ALICE)).resolves.toBe(false);
  });
});

describe('updateStoredAccount', () => {
  it('should write only while the same account is stored', async () => {
    mockLocalStorage.get.mockResolvedValue(ALICE);
    await updateStoredAccount({ ...ALICE, token: 'new' });
    expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {
      ...ALICE,
      token: 'new',
    });

    mockLocalStorage.set.mockClear();

    await [{ signedOut: true }, { ...STUB, signedOut: true }, {}, null, BOB].reduce(
      async (previous, stored) => {
        await previous;
        mockLocalStorage.get.mockResolvedValue(stored);
        await updateStoredAccount(ALICE);
      },
      Promise.resolve(),
    );

    expect(mockLocalStorage.set).not.toHaveBeenCalled();
  });

  it('should write over the user stored while a sign-in popup is open', async () => {
    mockLocalStorage.get.mockResolvedValue(STUB);
    await updateStoredAccount(ALICE);
    expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', ALICE);
  });

  it('should ignore a storage error', async () => {
    mockLocalStorage.get.mockRejectedValue(new Error('SecurityError'));

    await expect(updateStoredAccount(ALICE)).resolves.toBeUndefined();
  });
});
