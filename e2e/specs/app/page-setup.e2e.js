import { stringify } from 'yaml';

import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { PHONE, signIn } from '../mobile/helpers.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Change the HTML of the admin page, the way a site sets the CMS up. A single route has to make
 * every change, as a later route would fetch the original page again.
 * @param {Page} page Page.
 * @param {(html: string) => string} edit Function that returns the changed HTML.
 */
const editAdminPage = async (page, edit) => {
  await page.route('**/admin/', async (route) => {
    const response = await route.fetch();

    await route.fulfill({ response, body: edit(await response.text()) });
  });
};

/**
 * Add `<link rel="cms-config-url">` elements to the head of the admin page.
 * @param {Page} page Page.
 * @param {{ href: string, type?: string }[]} links Links to the config files, in order.
 */
const addConfigLinks = async (page, links) => {
  const elements = links
    .map(
      ({ href, type }) =>
        `<link href="${href}"${type ? ` type="${type}"` : ''} rel="cms-config-url" />`,
    )
    .join('');

  await editAdminPage(page, (html) => html.replace('</head>', `${elements}</head>`));
};

/**
 * Answer the requests for a config file. The CMS appends a timestamp to the URL to bypass the
 * cache, hence the `?*` in the pattern.
 * @param {Page} page Page.
 * @param {string} path Path of the file, e.g. `/admin/notes.json`.
 * @param {string} body Content of the file.
 * @param {number} [status] HTTP status.
 */
const serveConfigFile = async (page, path, body, status = 200) => {
  await page.route(`**${path}?*`, (route) => route.fulfill({ status, body }));
};

/**
 * The Notes collection, added by another config file.
 */
const NOTES_COLLECTION = {
  name: 'notes',
  label: 'Notes',
  folder: 'content/notes',
  create: true,
  fields: [{ name: 'title', label: 'Title' }],
};

test.describe('config files linked from the admin page', () => {
  // The admin page of the dev server links its own config file
  test.skip(process.env.E2E_TARGET === 'dev', 'The dev server’s admin page can’t be changed');

  test('loads YAML, JSON and TOML files, and merges them in order', async ({ cms, page }) => {
    // `config.yml` is the base config. The JSON file adds a collection and a title, which the TOML
    // file then overrides
    await addConfigLinks(page, [
      { href: '/admin/config.yml', type: 'application/yaml' },
      { href: '/admin/notes.json', type: 'application/json' },
      { href: '/admin/branding.toml', type: 'application/toml' },
    ]);
    await serveConfigFile(
      page,
      '/admin/notes.json',
      JSON.stringify({ app_title: 'Notes Admin', collections: [NOTES_COLLECTION] }),
    );
    await serveConfigFile(page, '/admin/branding.toml', 'app_title = "Acme Admin"\n');
    await cms.open();

    await expect(page.getByRole('heading', { name: 'Acme Admin' })).toBeVisible();
    await cms.signIn();

    // The `collections` arrays are concatenated rather than replaced
    await expect(
      page.getByRole('tree', { name: 'Collection List' }).getByRole('treeitem'),
    ).toHaveText([/Posts/, /Notes/]);
  });

  test('loads only the linked files, as YAML without a `type`', async ({ cms, page }) => {
    /** @type {string[]} */
    const configRequests = [];

    page.on('request', (request) => {
      if (request.url().includes('config.yml')) {
        configRequests.push(request.url());
      }
    });

    // The `.yaml` file is a complete config, and `text/yaml` is the legacy type of YAML
    await addConfigLinks(page, [
      { href: '/cms/site.yaml' },
      { href: '/cms/notes.yaml', type: 'text/yaml' },
    ]);
    await serveConfigFile(page, '/cms/site.yaml', stringify(BASE_CONFIG));
    await serveConfigFile(page, '/cms/notes.yaml', stringify({ collections: [NOTES_COLLECTION] }));
    await cms.open();
    await cms.signIn();

    await expect(
      page.getByRole('tree', { name: 'Collection List' }).getByRole('treeitem'),
    ).toHaveText([/Posts/, /Notes/]);
    // The default `config.yml` next to the admin page isn’t requested
    expect(configRequests).toEqual([]);
  });

  test('shows an error when a linked file is missing', async ({ cms, page }) => {
    /** @type {string[]} */
    const consoleErrors = [];

    page.on('console', (message) => {
      if (message.type() === 'error') {
        consoleErrors.push(message.text());
      }
    });

    await addConfigLinks(page, [{ href: '/admin/config.yml' }, { href: '/admin/missing.yml' }]);
    await serveConfigFile(page, '/admin/missing.yml', 'Not Found', 404);
    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The configuration file could not be retrieved.',
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
    // The cause is logged for the developer
    expect(consoleErrors.join('\n')).toContain('HTTP response returned with status 404.');
  });

  test('shows an error when a linked file can’t be loaded', async ({ cms, page }) => {
    await addConfigLinks(page, [{ href: 'https://cms.example.com/config.yml' }]);
    await page.route('https://cms.example.com/**', (route) => route.abort());
    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The configuration file could not be retrieved.',
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
  });

  test('shows an error when a linked file can’t be parsed', async ({ cms, page }) => {
    await addConfigLinks(page, [
      { href: '/admin/config.yml' },
      { href: '/admin/broken.json', type: 'application/json' },
    ]);
    await serveConfigFile(page, '/admin/broken.json', '{ "app_title": "Acme Admin", }');
    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The configuration file could not be parsed.',
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
  });

  test('shows an error for a file type it can’t parse', async ({ cms, page }) => {
    await addConfigLinks(page, [{ href: '/admin/config.yml', type: 'text/plain' }]);
    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The configuration file could not be parsed.',
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
  });

  test('refuses a file on an insecure URL', async ({ cms, page }) => {
    /** @type {string[]} */
    const requests = [];

    page.on('request', (request) => {
      if (request.url().startsWith('http://cms.example.com/')) {
        requests.push(request.url());
      }
    });

    await addConfigLinks(page, [
      { href: '/admin/config.yml' },
      { href: 'http://cms.example.com/config.yml' },
    ]);
    await cms.open();

    await expect(page.getByRole('alert')).toContainText(
      'The configuration file URLs must use HTTPS protocol or localhost addresses.',
    );
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
    // Not even the file on the secure URL is requested ahead of time
    expect(requests).toEqual([]);
  });
});

test.describe('loading message', () => {
  test.skip(process.env.E2E_TARGET === 'dev', 'The dev server’s admin page can’t be changed');

  /**
   * The rule the documentation tells sites to hide their loading message with. It relies on the
   * `.app-shell` class of Sveltia UI. If the class is ever renamed, keep the old name as well
   * rather than change the rule here, or the message would stay on the sites that have copied it.
   * @see https://sveltiacms.app/docs/installation#loading-message
   */
  const MESSAGE_STYLE = '<style>body:has(.app-shell) #cms-loading { display: none; }</style>';
  const MESSAGE = '<div id="cms-loading">Loading the editor…</div>';

  [
    { name: 'on `<body>`', mountElement: '' },
    { name: 'on a custom mount element', mountElement: '<div id="nc-root"></div>' },
  ].forEach(({ name, mountElement }) => {
    test(`is shown until the CMS is mounted ${name}`, async ({ cms, page }) => {
      const { promise: scriptHeld, resolve: releaseScript } = Promise.withResolvers();

      await editAdminPage(page, (html) =>
        html
          .replace('</head>', `${MESSAGE_STYLE}</head>`)
          .replace('<body>', `<body>${MESSAGE}${mountElement}`),
      );
      await page.route('**/dist/sveltia-cms.js', async (route) => {
        await scriptHeld;
        await route.continue();
      });

      // The page isn’t loaded until the script is, so don’t wait for it yet
      const opened = cms.open();
      const message = page.getByText('Loading the editor…');

      await expect(message).toBeVisible();
      releaseScript(undefined);
      await opened;

      await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeVisible();
      await expect(message).toBeHidden();
    });
  });
});

test.describe('custom mount element', () => {
  test.skip(process.env.E2E_TARGET === 'dev', 'The dev server’s admin page can’t be changed');

  /**
   * The site’s own header, which the CMS has to leave alone.
   */
  const SITE_HEADER = '<header><a href="/">Acme Site</a></header>';
  /**
   * The site’s own footer.
   */
  const SITE_FOOTER = '<footer>Acme Inc.</footer>';

  /**
   * Layout of a site that shows its header and footer around the CMS.
   */
  const FRAMED_LAYOUT_STYLE = `<style>
    body { display: flex; flex-direction: column; margin: 0; height: 100dvh; }
    body > :is(header, footer) { flex: none; height: 60px; }
    #nc-root { flex: auto; position: relative; }
  </style>`;

  test('mounts the CMS on `<div id="nc-root">`, beside the page content', async ({ cms, page }) => {
    await editAdminPage(page, (html) =>
      html.replace('<body>', `<body>${SITE_HEADER}<div id="nc-root"></div>`),
    );
    await cms.open();

    const root = page.locator('#nc-root');

    await expect(root.getByRole('button', { name: 'Work with Test Repository' })).toBeVisible();
    await cms.signIn();
    await expect(root.getByRole('main', { name: /Posts.*Collection/ })).toBeVisible();
    // The page content outside the mount element stays
    await expect(page.getByRole('banner').getByRole('link', { name: 'Acme Site' })).toBeVisible();
    // The app isn’t mounted on `<body>` as well
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toHaveCount(0);
    await expect(page.locator('body > :not(header, #nc-root, script)')).toHaveCount(0);
  });

  test('waits for a mount element that comes after the CMS `<script>`', async ({ cms, page }) => {
    // The element isn’t there yet when the CMS script runs, so it waits for the page to load
    await editAdminPage(page, (html) =>
      html.replace('</body>', `${SITE_HEADER}<div id="nc-root"></div></body>`),
    );
    await cms.open();

    await expect(
      page.locator('#nc-root').getByRole('button', { name: 'Work with Test Repository' }),
    ).toBeVisible();
    await cms.signIn();
    await expect(
      page.locator('#nc-root').getByRole('main', { name: /Posts.*Collection/ }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Acme Site' })).toBeVisible();
  });

  /**
   * Check that an element fills the mount element, sharing the window with the site’s header and
   * footer. The page transition that opens an overlay moves it, so the position is polled.
   * @param {Page} page Page.
   * @param {Locator} locator Element in the CMS.
   */
  const expectToFillMountElement = async (page, locator) => {
    const root = await page.locator('#nc-root').boundingBox();

    await expect.poll(() => locator.boundingBox()).toEqual(root);
    await expect(page.getByRole('link', { name: 'Acme Site' })).toBeInViewport({ ratio: 1 });
    // Clicks reach the header and footer rather than an overlay on top of them
    await page.getByRole('link', { name: 'Acme Site' }).click({ trial: true });
    await page.getByText('Acme Inc.').click({ trial: true });
  };

  [
    { name: 'on a desktop', isPhone: false, options: { viewport: { width: 1280, height: 800 } } },
    {
      name: 'on a phone',
      isPhone: true,
      options: { ...PHONE, viewport: { width: 390, height: 800 } },
    },
  ].forEach(({ name, isPhone, options }) => {
    test.describe(`between a header and a footer ${name}`, () => {
      test.use({ config: MEDIA_CONFIG, ...options });

      test.beforeEach(async ({ cms, page }) => {
        await editAdminPage(page, (html) =>
          html
            .replace('</head>', `${FRAMED_LAYOUT_STYLE}</head>`)
            .replace('<body>', `<body>${SITE_HEADER}<div id="nc-root"></div>${SITE_FOOTER}`),
        );
        await cms.open();
        await cms.seed(MEDIA_FILES);
        await (isPhone ? signIn(page) : cms.signIn());
        expect(await page.locator('#nc-root').boundingBox()).toMatchObject({ y: 60, height: 680 });
      });

      test('keeps the entry editor within the mount element', async ({ cms, page }) => {
        await page.goto(`${cms.adminPath}#/collections/notes/new`);

        const editor = page.getByRole('group', { name: 'Content Editor' });

        await expect(editor.getByRole('textbox', { name: 'Title' })).toBeVisible();
        await expectToFillMountElement(page, editor);
      });

      test('keeps the asset editor within the mount element', async ({ cms, page }) => {
        await page.goto(`${cms.adminPath}#/assets/static/uploads/forest.png`);

        const editor = page.getByRole('group', { name: 'Asset Editor' });

        await expect(editor.getByRole('img', { name: 'forest.png' })).toBeVisible();
        await expectToFillMountElement(page, editor);
      });

      if (isPhone) {
        test('keeps the floating button above the bottom navigation', async ({ cms, page }) => {
          await page.goto(`${cms.adminPath}#/collections/notes`);

          const button = page
            .getByRole('main', { name: /Notes.*Collection/ })
            .getByRole('button', { name: 'New' });

          const navigation = page.getByRole('toolbar', { name: 'Global' });

          await expect
            .poll(async () => {
              const buttonBox = await button.boundingBox();
              const navigationBox = await navigation.boundingBox();

              return (
                !!buttonBox && !!navigationBox && buttonBox.y + buttonBox.height <= navigationBox.y
              );
            })
            .toBe(true);
        });
      }
    });
  });

  // A site can leave room beside the mount element as well. Without one, the CMS takes the window
  [
    { name: 'a mount element narrower than the screen', margin: 20 },
    { name: 'the whole screen', margin: 0 },
  ].forEach(({ name, margin }) => {
    test.describe(`rich text editors on a phone, with ${name}`, () => {
      const fields = [{ name: 'text', label: 'Text', widget: 'richtext' }];
      const [posts] = BASE_CONFIG.collections;

      test.use({
        ...PHONE,
        viewport: { width: 390, height: 800 },
        config: {
          ...BASE_CONFIG,
          collections: [
            {
              ...posts,
              fields: [
                { name: 'title', label: 'Title' },
                ...fields,
                { name: 'section', label: 'Section', widget: 'object', fields },
                { name: 'items', label: 'Items', widget: 'list', fields },
              ],
            },
          ],
        },
      });

      test('fit in the fields they’re in', async ({ cms, page }) => {
        if (margin) {
          const style = `position: relative; margin: 0 ${margin}px; height: 100dvh`;

          await editAdminPage(page, (html) =>
            html.replace(
              '<body>',
              `<body style="margin: 0"><div id="nc-root" style="${style}"></div>`,
            ),
          );
        }

        await cms.open();
        await cms.seed({
          'content/posts/a.md':
            '---\ntitle: A\ntext: One\nsection:\n  text: Two\nitems:\n  - text: Three\n---\n',
        });
        await signIn(page);
        await page.goto(`${cms.adminPath}#/collections/posts/entries/a`);

        const editors = page
          .getByRole('group', { name: 'Content Editor' })
          .getByRole('textbox', { name: 'Text' });

        await expect(editors).toHaveCount(3);

        /**
         * Get the horizontal edges of the editors.
         * @returns {Promise<number[][]>} Left and right edges.
         */
        const getEdges = () =>
          editors.evaluateAll((elements) =>
            elements.map((element) => {
              const { left, right } = element.getBoundingClientRect();

              return [left, right];
            }),
          );

        // The one at the top level goes from edge to edge, and the nested ones leave the same room
        // on both sides
        await expect
          .poll(getEdges)
          .toEqual([[margin, 390 - margin], ...Array(2).fill([margin + 14, 390 - margin - 14])]);
      });
    });
  });
});
