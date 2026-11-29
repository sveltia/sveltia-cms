import { describe, expect, test } from 'vitest';

import {
  isDeadlineExceeded,
  isRefusedBeforeCommit,
  isTooManyRequests,
  isUploadFailure,
} from '$lib/services/backends/git/shared/commit-errors';

/**
 * Create an error a failed request throws.
 * @param {Record<string, any>} cause Cause, with the status and message.
 * @returns {Error} Error.
 */
const createError = (cause) => new Error('Server responded with an error', { cause });

describe('isUploadFailure', () => {
  test('tells a request that took too long from other failures', () => {
    expect(isUploadFailure(new Error('Failed to send the request'))).toBe(true);

    [408, 413, 499, 502, 504].forEach((status) => {
      expect(isUploadFailure(createError({ status }))).toBe(true);
    });

    expect(isUploadFailure(createError({ status: 422 }))).toBe(false);
    expect(isUploadFailure(new Error('Failed to fetch'))).toBe(false);
    expect(isUploadFailure(undefined)).toBe(false);
  });
});

describe('isRefusedBeforeCommit', () => {
  test('tells a request refused before it got to the repository from other failures', () => {
    [401, 403, 404, 429].forEach((status) => {
      expect(isRefusedBeforeCommit(createError({ status }))).toBe(true);
    });

    // A repeat of a commit that has landed is refused with one of these
    expect(isRefusedBeforeCommit(createError({ status: 409 }))).toBe(false);
    expect(isRefusedBeforeCommit(createError({ status: 422 }))).toBe(false);
    expect(isRefusedBeforeCommit(createError({ status: 500 }))).toBe(false);
    expect(isRefusedBeforeCommit(new Error('Failed to send the request'))).toBe(false);
    expect(isRefusedBeforeCommit(undefined)).toBe(false);
  });

  test('takes the other statuses a service refuses a request with', () => {
    expect(isRefusedBeforeCommit(createError({ status: 422 }), [422])).toBe(true);
    expect(isRefusedBeforeCommit(createError({ status: 403 }), [422])).toBe(true);
  });
});

describe('isTooManyRequests', () => {
  test('tells a 429 from other failures', () => {
    expect(isTooManyRequests({ cause: { status: 429 } })).toBe(true);
    expect(isTooManyRequests({ cause: { status: 403 } })).toBe(false);
    expect(isTooManyRequests(new Error('Failed to send the request'))).toBe(false);
    expect(isTooManyRequests(undefined)).toBe(false);
  });
});

describe('isDeadlineExceeded', () => {
  test('detects a Gitaly deadline', () => {
    expect(isDeadlineExceeded(createError({ status: 400, message: '4:Deadline Exceeded.' }))).toBe(
      true,
    );
    expect(isDeadlineExceeded(createError({ status: 400, message: 'Bad' }))).toBe(false);
    expect(isDeadlineExceeded(createError({ status: 400 }))).toBe(false);
    expect(isDeadlineExceeded(createError({ status: 500, message: 'Deadline Exceeded' }))).toBe(
      false,
    );
    expect(isDeadlineExceeded(undefined)).toBe(false);
  });
});
