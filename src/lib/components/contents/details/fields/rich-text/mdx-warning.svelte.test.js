import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import MdxWarning from './mdx-warning.svelte';

describe('MdxWarning', () => {
  test('tells which tag isn’t closed until it’s fixed', async () => {
    const props = $state({ value: 'a\n<Callout type="info">' });

    await render(MdxWarning, props);
    await expect.element(page.getByRole('alert')).toMatchTextContent(/<Callout>.* tag on line/);

    props.value = 'a\n<Callout type="info"></Callout>';
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('tells the line with syntax that can’t be read', async () => {
    await render(MdxWarning, { value: 'a\n{b' });
    await expect.element(page.getByRole('alert')).toMatchTextContent(/The MDX syntax on line/);
  });
});
