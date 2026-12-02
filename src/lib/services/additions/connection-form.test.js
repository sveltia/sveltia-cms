import { describe, expect, test } from 'vitest';

import { getConnectionForm } from '$lib/services/additions/connection-form';

describe('getConnectionForm', () => {
  test('fills GitLab’s form in with the instance and the project, and sends tokens', () => {
    const form = getConnectionForm('gitlab');

    const values = {
      ...form.create({ url: 'https://gitlab.example', repository: 'acme/web/site' }),
      editorToken: 'glpat-editor',
      viewerToken: 'glpat-viewer',
      clientId: 'app',
      clientSecret: 'secret',
    };

    expect(values).toMatchObject({ url: 'https://gitlab.example', project: 'acme/web/site' });
    expect(form.create()).toMatchObject({ url: '', project: '' });
    expect(form.isReady(values)).toBe(true);
    expect(form.toRequest(values)).toMatchObject({
      project: 'acme/web/site',
      editor_token: 'glpat-editor',
      viewer_token: 'glpat-viewer',
    });
    expect(form.clearSecrets(values)).toMatchObject({
      project: 'acme/web/site',
      editorToken: '',
      viewerToken: '',
      clientSecret: '',
    });
  });

  test('fills the form of Gitea and Forgejo in with the bot accounts, and sends passwords', () => {
    ['gitea', 'forgejo'].forEach((provider) => {
      const form = getConnectionForm(provider);

      const values = {
        ...form.create({
          url: 'https://git.example',
          repository: 'acme/site',
          bots: { editor: 'cms-editor', viewer: 'cms-viewer' },
        }),
        editorPassword: 'editor pass',
        viewerPassword: 'viewer pass',
      };

      expect(values).toMatchObject({
        repo: 'acme/site',
        editorLogin: 'cms-editor',
        viewerLogin: 'cms-viewer',
      });
      expect(form.create()).toMatchObject({ url: '', repo: '', editorLogin: '', viewerLogin: '' });
      expect(form.isReady(values)).toBe(true);
      expect(form.toRequest(values)).toMatchObject({
        repo: 'acme/site',
        editor: { login: 'cms-editor', password: 'editor pass' },
      });
      expect(form.clearSecrets(values)).toMatchObject({
        editorLogin: 'cms-editor',
        editorPassword: '',
        viewerPassword: '',
        clientSecret: '',
      });
    });
  });
});
