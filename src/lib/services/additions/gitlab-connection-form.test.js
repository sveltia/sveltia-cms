import { describe, expect, test } from 'vitest';

import {
  createGitLabFormValues,
  formatTokenExpiry,
  getGitLabConnection,
  isGitLabFormReady,
} from '$lib/services/additions/gitlab-connection-form';

/**
 * Values of a form that’s been filled in.
 * @param {Record<string, any>} [overrides] Values to change.
 * @returns {import('$lib/services/additions/gitlab-connection-form').GitLabFormValues} Values.
 */
const createFilledValues = (overrides = {}) => ({
  ...createGitLabFormValues({ url: ' https://gitlab.com ', project: ' acme/site ' }),
  editorToken: ' glpat-editor ',
  viewerToken: 'glpat-viewer',
  ...overrides,
});

describe('createGitLabFormValues', () => {
  test('starts empty', () => {
    expect(createGitLabFormValues()).toEqual({
      url: '',
      project: '',
      editorToken: '',
      viewerToken: '',
      clientId: '',
      clientSecret: '',
      removeOAuth: false,
    });
  });

  test('fills in the instance and the project, but never the tokens', () => {
    expect(
      createGitLabFormValues({ url: 'https://gitlab.com', project: 'acme/site' }),
    ).toMatchObject({ url: 'https://gitlab.com', project: 'acme/site', editorToken: '' });
  });
});

describe('isGitLabFormReady', () => {
  test('needs the instance, the project and both tokens', () => {
    expect(isGitLabFormReady(createFilledValues())).toBe(true);
    expect(isGitLabFormReady(createGitLabFormValues())).toBe(false);

    ['url', 'project', 'editorToken', 'viewerToken'].forEach((key) => {
      expect(isGitLabFormReady(createFilledValues({ [key]: ' ' }))).toBe(false);
    });
  });

  test('needs both or neither of the OAuth fields, unless it’s being removed', () => {
    expect(isGitLabFormReady(createFilledValues({ clientId: 'id', clientSecret: 's' }))).toBe(true);
    expect(isGitLabFormReady(createFilledValues({ clientId: 'id' }))).toBe(false);
    expect(isGitLabFormReady(createFilledValues({ clientId: 'id', removeOAuth: true }))).toBe(true);
  });
});

describe('getGitLabConnection', () => {
  test('trims everything, and leaves out an empty OAuth application', () => {
    expect(getGitLabConnection(createFilledValues())).toEqual({
      url: 'https://gitlab.com',
      project: 'acme/site',
      editor_token: 'glpat-editor',
      viewer_token: 'glpat-viewer',
    });
  });

  test('includes a complete OAuth application, or removes it', () => {
    expect(
      getGitLabConnection(createFilledValues({ clientId: ' id ', clientSecret: ' secret ' })).oauth,
    ).toEqual({ client_id: 'id', client_secret: 'secret' });
    expect(
      getGitLabConnection(createFilledValues({ clientId: 'id', removeOAuth: true })).oauth,
    ).toBeNull();
  });
});

describe('formatTokenExpiry', () => {
  test('formats the calendar date the same day in any time zone', () => {
    expect(formatTokenExpiry('2027-03-01', 'en-US')).toBe('Mar 1, 2027');
    expect(formatTokenExpiry('2027-12-31', 'ja')).toBe('2027年12月31日');
  });
});
