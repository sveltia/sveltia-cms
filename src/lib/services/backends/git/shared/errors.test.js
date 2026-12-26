import { _ } from '@sveltia/i18n';
import { describe, expect, it, vi } from 'vitest';

import { branchSelection } from '$lib/services/backends/branch-selection';
import {
  createLastCommitError,
  createLocalizedError,
  createNoAccessError,
  createNoWriteAccessError,
  createPermissionError,
  getErrorMessage,
  NOT_COLLABORATOR_ERROR_MESSAGE,
  toRepositoryAccessError,
} from '$lib/services/backends/git/shared/errors';
import { NetworkError } from '$lib/services/utils/networking';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);

describe('NOT_COLLABORATOR_ERROR_MESSAGE', () => {
  it('should be the message checked by the sign-in flow', () => {
    expect(NOT_COLLABORATOR_ERROR_MESSAGE).toBe('Not a collaborator of the repository');
  });
});

describe('createLocalizedError', () => {
  it('should create an error with a localized cause including values', () => {
    const error = createLocalizedError('Failed to do something.', 'branch_not_found', {
      repo: 'my-repo',
      branch: 'main',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Failed to do something.');
    expect(error.cause).toBeInstanceOf(Error);
    expect(/** @type {Error} */ (error.cause).message).toBe(
      'branch_not_found:{"repo":"my-repo","branch":"main"}',
    );
    expect(_).toHaveBeenCalledWith('branch_not_found', {
      values: { repo: 'my-repo', branch: 'main' },
    });
  });

  it('should create an error with a localized cause without values', () => {
    const error = createLocalizedError('Cannot do something.', 'open_authoring.fork_declined');

    expect(error.message).toBe('Cannot do something.');
    expect(/** @type {Error} */ (error.cause).message).toBe('open_authoring.fork_declined');
    expect(_).toHaveBeenCalledWith('open_authoring.fork_declined');
  });
});

describe('getErrorMessage', () => {
  it('should return the localized message of an error created with createLocalizedError', () => {
    expect(
      getErrorMessage(
        createLocalizedError('The workflow branch is in use.', 'workflow.branch_in_use', {
          number: '!3',
        }),
        'fallback',
      ),
    ).toBe('workflow.branch_in_use:{"number":"!3"}');
  });

  it('should return the fallback message for any other error', () => {
    expect(
      getErrorMessage(
        new Error('Server responded with an error', {
          cause: { status: 409, message: 'Conflict' },
        }),
        'fallback',
      ),
    ).toBe('fallback');
    expect(
      getErrorMessage(
        new Error('Failed to send the request', { cause: new TypeError() }),
        'fallback',
      ),
    ).toBe('fallback');
    expect(getErrorMessage(new Error('Something failed'), 'fallback')).toBe('fallback');
    expect(getErrorMessage(undefined, 'fallback')).toBe('fallback');
  });
});

describe('getErrorMessage for a lost connection', () => {
  it('should say what has failed and that the server couldn’t be reached', () => {
    expect(getErrorMessage(new NetworkError('No answer'), 'fallback')).toBe(
      'fallback connection_error.unreachable',
    );
  });
});

describe('createNoAccessError', () => {
  it('should carry the shared message and say there is no access', () => {
    const error = createNoAccessError('repo');

    expect(error.message).toBe(NOT_COLLABORATOR_ERROR_MESSAGE);
    expect(getErrorMessage(error, 'fallback')).toBe('repository_no_access:{"repo":"repo"}');
  });
});

describe('createPermissionError', () => {
  it('should say write access is missing to a user who can read the repository', () => {
    expect(getErrorMessage(createPermissionError('repo', true), 'fallback')).toBe(
      'repository_no_write_access:{"repo":"repo"}',
    );
  });

  it('should say there is no access to a user who can’t', () => {
    expect(getErrorMessage(createPermissionError('repo', false), 'fallback')).toBe(
      'repository_no_access:{"repo":"repo"}',
    );
    expect(getErrorMessage(createPermissionError('repo'), 'fallback')).toBe(
      'repository_no_access:{"repo":"repo"}',
    );
  });
});

describe('createNoWriteAccessError', () => {
  it('should carry the shared message and say write access is missing', () => {
    const error = createNoWriteAccessError('repo');

    expect(error.message).toBe(NOT_COLLABORATOR_ERROR_MESSAGE);
    expect(/** @type {Error} */ (error.cause).message).toBe(
      'repository_no_write_access:{"repo":"repo"}',
    );
    expect(getErrorMessage(error, 'fallback')).toBe('repository_no_write_access:{"repo":"repo"}');
  });
});

describe('toRepositoryAccessError', () => {
  const repository = { owner: 'owner', repo: 'repo' };
  /**
   * Get the localized message of the given error.
   * @param {Error} error Error.
   * @returns {string} Message.
   */
  const getCause = (error) => /** @type {Error} */ (error.cause).message;

  it.each([401, 403, 404])('should report a %i as no access', (status) => {
    const error = toRepositoryAccessError(repository, status);

    expect(error.message).toBe(NOT_COLLABORATOR_ERROR_MESSAGE);
    expect(getCause(error)).toBe('repository_no_access:{"repo":"repo"}');
  });

  it.each([undefined, 429, 500])('should report a failed check for %s', (status) => {
    const error = toRepositoryAccessError(repository, status);

    expect(error.message).toBe('Failed to check the repository permission.');
    expect(getCause(error)).toBe('open_authoring.permission_check_failed:{"repo":"owner/repo"}');
  });
});

describe('createLastCommitError()', () => {
  it.each([
    ['repository_not_found', { repo: 'repo' }],
    ['branch_not_found', { repo: 'repo', branch: 'main' }],
  ])('creates an error with the localized %s message', (key, values) => {
    const error = createLastCommitError(/** @type {any} */ (key), values);

    expect(error.message).toBe('Failed to retrieve the last commit hash.');
    expect(/** @type {Error} */ (error.cause).message).toBe(_(key, { values }));
  });

  it('escapes a branch name from the URL, which is rendered as Markdown', () => {
    branchSelection.current = { branch: 'x', overridden: true };

    const error = createLastCommitError('branch_not_found', {
      repo: 'repo',
      branch: 'a [b](https://c.example)',
    });

    expect(/** @type {Error} */ (error.cause).message).toBe(
      _('branch_not_found', {
        values: { repo: 'repo', branch: 'a \\[b\\]\\(https\\://c\\.example\\)' },
      }),
    );
    branchSelection.current = { branch: undefined, overridden: false };
  });
});
