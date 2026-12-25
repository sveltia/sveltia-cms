/**
 * Check content with `CMS.validateContent()` in Node.js, the way a site’s CI script does, using the
 * npm build. `specs/validate-content.e2e.js` runs it and reads the results it prints. The setup
 * is the one in the documentation, so keep the two in sync.
 */

import { Window } from 'happy-dom';

const window = new Window({ url: 'http://localhost/' });

// Add what a browser has but Node.js doesn’t, leaving the built-in globals as they are
Object.entries(Object.getOwnPropertyDescriptors(window)).forEach(([key, descriptor]) => {
  if (!(key in globalThis)) {
    Object.defineProperty(globalThis, key, { ...descriptor, configurable: true });
  }
});

globalThis.window = /** @type {any} */ (globalThis);

const { default: CMS } = await import(new URL('../../package/npm/index.js', import.meta.url).href);

const config = {
  backend: { name: 'github', repo: 'owner/repo' },
  media_folder: 'static/images',
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      fields: [
        { name: 'title', minlength: 3 },
        { name: 'date', widget: 'datetime', type: 'date', min: '2026-01-01' },
        { name: 'link', type: 'url', required: false },
        { name: 'status', widget: 'select', options: ['draft', 'published'] },
        { name: 'tags', widget: 'list', required: false },
        { name: 'featured', widget: 'boolean', default: false },
        { name: 'body', widget: 'richtext' },
      ],
    },
  ],
};

CMS.registerValidator({
  collection: 'posts',
  /**
   * Reject a placeholder title.
   * @param {{ data: Record<string, any> }} args Arguments.
   * @returns {Record<string, string>} Errors.
   */
  validate: ({ data }) => (/untitled/i.test(data.title) ? { title: 'Give it a real title' } : {}),
});

const valid = {
  title: 'Hello',
  date: '2026-02-01',
  link: 'mailto:me@example.com',
  status: 'draft',
  tags: ['a'],
  featured: true,
  body: 'Hello **world**',
};

const files = {
  valid,
  // As parsed by a YAML library
  date: { ...valid, date: new Date('2026-02-01') },
  outdated: { ...valid, date: '2025-12-31', status: 'archived', tags: [{ name: 'a' }] },
  incomplete: { title: 'Untitled', date: valid.date, status: 'draft' },
};

/** @type {Record<string, any>} */
const results = {};

/**
 * Keep the configuration the CMS logs out of the output.
 */
// eslint-disable-next-line no-console
console.debug = () => {};

await Promise.all(
  Object.entries(files).map(async ([name, data]) => {
    results[name] = await CMS.validateContent({ config, collection: 'posts', data });
  }),
);

// eslint-disable-next-line no-console
console.info(JSON.stringify(results));
