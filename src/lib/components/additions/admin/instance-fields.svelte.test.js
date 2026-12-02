import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import InstanceFields from './instance-fields.svelte';

describe('InstanceFields', () => {
  test('binds the instance URL and the path, labelled as the Git host calls it', async () => {
    const props = $state({ url: 'https://gitlab.com', path: 'acme/site', pathLabel: 'Project' });

    await render(InstanceFields, props);

    const url = page.getByRole('textbox', { name: 'Instance URL' });
    const path = page.getByRole('textbox', { name: 'Project' });

    await expect.element(url).toHaveValue('https://gitlab.com');
    await expect.element(url).toHaveAttribute('inputmode', 'url');
    await expect.element(path).toHaveValue('acme/site');

    await url.fill('https://git.example.com');
    await path.fill('group/site');
    expect(props.url).toBe('https://git.example.com');
    expect(props.path).toBe('group/site');

    // And the other way round
    props.path = 'other/site';
    await expect.element(path).toHaveValue('other/site');
  });

  test('can be disabled', async () => {
    await render(InstanceFields, { url: '', path: '', pathLabel: 'Repository', disabled: true });

    await expect
      .element(page.getByRole('textbox', { name: 'Repository' }))
      .toHaveAttribute('aria-disabled', 'true');
  });
});
