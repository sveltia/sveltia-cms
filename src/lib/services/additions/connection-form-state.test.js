import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ConnectionFormState } from '$lib/services/additions/connection-form-state.svelte';
import { getAdditionsProvider } from '$lib/services/app/additions';

vi.mock('$lib/services/app/additions', () => ({ getAdditionsProvider: vi.fn() }));

describe('ConnectionFormState', () => {
  beforeEach(() => {
    vi.mocked(getAdditionsProvider).mockReturnValue('gitlab');
  });

  test('holds the values of GitLab’s form, sends them and forgets the secrets', () => {
    const state = new ConnectionFormState({
      url: 'https://gitlab.example',
      repository: 'acme/web/site',
    });

    expect(state.values).toMatchObject({
      url: 'https://gitlab.example',
      project: 'acme/web/site',
      editorToken: '',
    });
    expect(state.ready).toBe(false);

    // The fields are bound to the values
    state.values.editorToken = 'glpat-editor';
    state.values.viewerToken = 'glpat-viewer';
    expect(state.ready).toBe(true);
    expect(state.toRequest()).toMatchObject({
      project: 'acme/web/site',
      editor_token: 'glpat-editor',
      viewer_token: 'glpat-viewer',
    });

    state.clearSecrets();
    expect(state.values).toMatchObject({
      url: 'https://gitlab.example',
      project: 'acme/web/site',
      editorToken: '',
      viewerToken: '',
      clientSecret: '',
    });
    expect(state.ready).toBe(false);
  });

  test('fills the form in again, discarding what has been typed', () => {
    const state = new ConnectionFormState();

    expect(state.values).toMatchObject({ url: '', project: '' });

    state.values.editorToken = 'glpat-editor';
    state.fill({ url: 'https://gitlab.example', repository: 'acme/site' });
    expect(state.values).toMatchObject({
      url: 'https://gitlab.example',
      project: 'acme/site',
      editorToken: '',
    });

    state.fill();
    expect(state.values).toMatchObject({ url: '', project: '' });
  });

  test('uses the form of Gitea and Forgejo for those backends', () => {
    vi.mocked(getAdditionsProvider).mockReturnValue('forgejo');

    const state = new ConnectionFormState({
      url: 'https://git.example',
      repository: 'acme/site',
      bots: { editor: 'cms-editor', viewer: 'cms-viewer' },
    });

    expect(state.values).toMatchObject({
      repo: 'acme/site',
      editorLogin: 'cms-editor',
      viewerLogin: 'cms-viewer',
    });
    expect(state.ready).toBe(false);

    state.values.editorPassword = 'editor pass';
    state.values.viewerPassword = 'viewer pass';
    expect(state.ready).toBe(true);
    expect(state.toRequest()).toMatchObject({
      repo: 'acme/site',
      editor: { login: 'cms-editor', password: 'editor pass' },
    });

    state.clearSecrets();
    expect(state.values).toMatchObject({
      editorLogin: 'cms-editor',
      editorPassword: '',
      viewerPassword: '',
    });
  });
});
