import { randomUUID } from 'crypto';

import { fulfill } from './object-store.js';

/**
 * @import { Page, Route } from '@playwright/test';
 */

/**
 * @typedef {object} ImageKitFile
 * @property {string} fileId File ID.
 * @property {string} name File name.
 * @property {Buffer} body Content.
 */

/**
 * URL of the ImageKit Media Library widget, which the CMS embeds in an iframe.
 */
const WIDGET_URL = 'https://eml.imagekit.io/media-library-widget';

/**
 * An ImageKit account behind a mocked URL endpoint and Media Library widget. The CMS picks a file
 * through the widget, which it embeds in an iframe and talks to with `postMessage`, so no API
 * request is made.
 */
export class MockImageKit {
  /**
   * URL endpoint of the account.
   */
  urlEndpoint = 'https://ik.imagekit.io/e2e';

  /**
   * Stored files, the latest upload last.
   * @type {ImageKitFile[]}
   */
  files = [];

  /**
   * The query parameters of each widget the CMS has loaded.
   * @type {URLSearchParams[]}
   */
  widgetParams = [];

  /**
   * The settings the CMS has sent to the widget.
   * @type {Record<string, any>[]}
   */
  widgetSettings = [];

  /**
   * Add a file, as someone uploaded it before.
   * @param {string} name File name.
   * @param {Buffer} body Content.
   * @returns {ImageKitFile} File.
   */
  add(name, body) {
    const file = { fileId: randomUUID().replaceAll('-', ''), name, body };

    this.files.push(file);

    return file;
  }

  /**
   * Get the URL of a file.
   * @param {ImageKitFile} file File.
   * @returns {string} URL.
   */
  getURL({ name }) {
    return `${this.urlEndpoint}/${name}`;
  }

  /**
   * Route the requests to ImageKit.
   * @param {Page} page Page.
   */
  async install(page) {
    const context = page.context();

    await context.route(`${this.urlEndpoint}/**`, (route) => this.handleCDN(route));
    await context.route(`${WIDGET_URL}?*`, (route) => this.serveWidget(route));
    // Exposed to every frame of the page, including the widget’s, although it’s on another origin
    await page.exposeFunction('recordImageKitWidgetSettings', (/** @type {any} */ settings) => {
      this.widgetSettings.push(settings);
    });
  }

  /**
   * Serve a file from the URL endpoint.
   * @param {Route} route Route.
   */
  async handleCDN(route) {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    const file = this.files.find((f) => f.name === name);

    await (file
      ? fulfill(route, { contentType: 'image/png', body: file.body })
      : fulfill(route, { status: 404, body: '' }));
  }

  /**
   * Serve the widget, which the CMS embeds in an iframe. It records the settings the CMS sends, and
   * lists the files with a button to insert each, as well as a button to close it.
   * @param {Route} route Route.
   */
  async serveWidget(route) {
    this.widgetParams.push(new URL(route.request().url()).searchParams);

    const files = this.files.map((f) => ({
      fileId: f.fileId,
      name: f.name,
      filePath: `/${f.name}`,
      url: this.getURL(f),
      fileType: 'image',
    }));

    await route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body><script>
        const files = ${JSON.stringify(files)};

        window.addEventListener('message', ({ data }) => {
          window.recordImageKitWidgetSettings(JSON.parse(data).mlSettings);
        });

        files.forEach((file) => {
          const button = document.createElement('button');

          button.textContent = 'Insert ' + file.name;
          button.addEventListener('click', () => {
            window.parent.postMessage({ eventType: 'INSERT', data: [file] }, '*');
          });
          document.body.append(button);
        });

        const close = document.createElement('button');

        close.textContent = 'Close';
        close.addEventListener('click', () => {
          window.parent.postMessage({ eventType: 'CLOSE_MEDIA_LIBRARY_WIDGET' }, '*');
        });
        document.body.append(close);
      </script></body>`,
    });
  }
}
