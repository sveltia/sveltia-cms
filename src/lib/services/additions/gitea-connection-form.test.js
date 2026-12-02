import { describe, expect, test } from 'vitest';

import {
  createGiteaFormValues,
  getGiteaConnection,
  isGiteaFormReady,
} from '$lib/services/additions/gitea-connection-form';

/**
 * Values of a form that’s been filled in.
 * @param {Record<string, any>} [overrides] Values to change.
 * @returns {import('$lib/services/additions/gitea-connection-form').GiteaFormValues} Values.
 */
const createFilledValues = (overrides = {}) => ({
  ...createGiteaFormValues({
    url: ' https://git.example.com ',
    repo: ' acme/site ',
    editorLogin: ' acme-editor ',
    viewerLogin: ' acme-viewer ',
  }),
  editorPassword: ' editor secret ',
  viewerPassword: 'viewer secret',
  ...overrides,
});

describe('createGiteaFormValues', () => {
  test('starts empty', () => {
    expect(createGiteaFormValues()).toEqual({
      url: '',
      repo: '',
      editorLogin: '',
      editorPassword: '',
      viewerLogin: '',
      viewerPassword: '',
      clientId: '',
      clientSecret: '',
      removeOAuth: false,
    });
  });

  test('fills in what’s known, but never the passwords', () => {
    expect(
      createGiteaFormValues({
        url: 'https://git.example.com',
        repo: 'acme/site',
        editorLogin: 'acme-editor',
        viewerLogin: 'acme-viewer',
      }),
    ).toEqual({
      url: 'https://git.example.com',
      repo: 'acme/site',
      editorLogin: 'acme-editor',
      editorPassword: '',
      viewerLogin: 'acme-viewer',
      viewerPassword: '',
      clientId: '',
      clientSecret: '',
      removeOAuth: false,
    });
  });
});

describe('isGiteaFormReady', () => {
  test('needs the instance, the repository and both bot accounts', () => {
    expect(isGiteaFormReady(createFilledValues())).toBe(true);
    expect(isGiteaFormReady(createGiteaFormValues())).toBe(false);

    ['url', 'repo', 'editorLogin', 'viewerLogin'].forEach((key) => {
      expect(isGiteaFormReady(createFilledValues({ [key]: '  ' }))).toBe(false);
    });

    ['editorPassword', 'viewerPassword'].forEach((key) => {
      expect(isGiteaFormReady(createFilledValues({ [key]: '' }))).toBe(false);
    });
  });

  test('needs both or neither of the OAuth fields, unless it’s being removed', () => {
    expect(isGiteaFormReady(createFilledValues({ clientId: 'id', clientSecret: 's' }))).toBe(true);
    expect(isGiteaFormReady(createFilledValues({ clientId: 'id' }))).toBe(false);
    expect(isGiteaFormReady(createFilledValues({ clientSecret: 's' }))).toBe(false);
    expect(isGiteaFormReady(createFilledValues({ clientId: ' ', clientSecret: '' }))).toBe(true);
    expect(isGiteaFormReady(createFilledValues({ clientId: 'id', removeOAuth: true }))).toBe(true);
  });
});

describe('getGiteaConnection', () => {
  test('trims everything but the passwords, and leaves out an empty OAuth application', () => {
    expect(getGiteaConnection(createFilledValues())).toEqual({
      url: 'https://git.example.com',
      repo: 'acme/site',
      editor: { login: 'acme-editor', password: ' editor secret ' },
      viewer: { login: 'acme-viewer', password: 'viewer secret' },
    });
  });

  test('includes a complete OAuth application', () => {
    expect(
      getGiteaConnection(createFilledValues({ clientId: ' id ', clientSecret: ' secret ' })).oauth,
    ).toEqual({ client_id: 'id', client_secret: 'secret' });
  });

  test('leaves out an incomplete OAuth application', () => {
    expect(getGiteaConnection(createFilledValues({ clientId: 'id' }))).not.toHaveProperty('oauth');
  });

  test('removes the OAuth application, whatever its fields say', () => {
    expect(
      getGiteaConnection(
        createFilledValues({ clientId: 'id', clientSecret: 'secret', removeOAuth: true }),
      ).oauth,
    ).toBeNull();
  });
});
