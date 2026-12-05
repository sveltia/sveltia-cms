import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { rawCmsConfig } from '$lib/services/config';

import ConfigViewer from './config-viewer.svelte';

describe('ConfigViewer', () => {
  afterEach(() => {
    Object.keys(rawCmsConfig).forEach((key) => {
      delete (/** @type {Record<string, any>} */ (rawCmsConfig)[key]);
    });
  });

  test('shows the raw configuration as YAML', async () => {
    Object.assign(rawCmsConfig, { backend: { name: 'github', repo: 'acme/site' } });

    await render(ConfigViewer, {});

    await expect
      .element(page.getByRole('blockquote', { name: 'CMS Configuration' }))
      .toHaveTextContent('backend: name: github repo: acme/site');
  });
});
