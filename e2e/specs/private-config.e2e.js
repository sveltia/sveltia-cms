import { BASE_CONFIG, expect, GITHUB_CONFIG, test } from '../fixtures/test.js';
import { getEntryRows } from '../fixtures/ui.js';

const FIRST_POST = '---\ntitle: First Post\n---\n\nHello, world!\n';

/**
 * Private configuration file holding everything but the backend, in YAML.
 * @param {string} label Label of the collection.
 * @returns {string} File content.
 */
const getPrivateConfig = (label) => `
media_folder: static/images
collections:
  - name: posts
    label: ${label}
    folder: content/posts
    fields:
      - { name: title, label: Title }
      - { name: body, label: Body, widget: text }
`;

test.describe('test backend', () => {
  test.use({
    config: {
      app_title: 'Acme CMS',
      backend: { name: 'test-repo', private_config: '.sveltia/config.yml' },
    },
  });

  test('reads the collections from the private config file once signed in', async ({
    cms,
    page,
  }) => {
    await cms.open();
    await expect(page.getByRole('heading', { name: 'Acme CMS' })).toBeVisible();
    await cms.seed({
      '.sveltia/config.yml': getPrivateConfig('Articles'),
      'content/posts/first-post.md': FIRST_POST,
    });
    await cms.signIn();

    await expect(page.getByRole('treeitem', { name: /^Articles/ })).toBeVisible();
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });

  test('reads the file again when someone signs in next', async ({ cms, page }) => {
    await cms.start({
      '.sveltia/config.yml': getPrivateConfig('Articles'),
      'content/posts/first-post.md': FIRST_POST,
    });
    await expect(page.getByRole('treeitem', { name: /^Articles/ })).toBeVisible();

    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Show Account Menu' }),
      page.getByRole('menuitem', { name: 'Sign Out' }),
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeVisible();

    await cms.seed({ '.sveltia/config.yml': getPrivateConfig('News') });
    await cms.signIn();

    await expect(page.getByRole('treeitem', { name: /^News/ })).toBeVisible();
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });

  test('tells the user the file is missing', async ({ cms, page }) => {
    await cms.open();
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'The private configuration file “\u2068.sveltia/config.yml\u2069” could not be found.',
    );
    // The user can sign in again, e.g. with another account
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeVisible();
  });

  test('shows the errors in the merged config', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({ '.sveltia/config.yml': 'media_folder: static/images\n' });
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();

    await expect(page.getByRole('alert')).toContainText('Collections are not defined.');
  });
});

test.describe('test backend without a private config file', () => {
  test.use({ config: { backend: BASE_CONFIG.backend } });

  test('still requires the collections before sign-in', async ({ cms, page }) => {
    await cms.open();

    await expect(page.getByRole('alert')).toContainText('Collections are not defined.');
  });
});

test.describe('GitHub', () => {
  test.use({
    config: { backend: { ...GITHUB_CONFIG.backend, private_config: '.sveltia/config.yml' } },
  });

  test('reads the private config file from the repository', async ({ cms, github, page }) => {
    github.commit({
      '.sveltia/config.yml': getPrivateConfig('Articles'),
      'content/posts/first-post.md': FIRST_POST,
    });

    await cms.open();

    await expect(page.getByRole('treeitem', { name: /^Articles/ })).toBeVisible();
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });

  test('tells the user the file is missing', async ({ cms, github, page }) => {
    github.commit({ 'content/posts/first-post.md': FIRST_POST });

    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The private configuration file “\u2068.sveltia/config.yml\u2069” could not be found.',
    );
  });

  test('tells a user who can’t see the repository so, rather than that the file is missing', async ({
    cms,
    github,
    page,
  }) => {
    github.commit({ '.sveltia/config.yml': getPrivateConfig('Articles') });
    github.canRead = false;

    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      /You don’t have access to the .*e2e-site.* repository/,
    );
  });
});
