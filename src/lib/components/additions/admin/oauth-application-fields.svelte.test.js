import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import OAuthApplicationFields from './oauth-application-fields.svelte';

describe('OAuthApplicationFields', () => {
  test('replaces the values it’s given, keeping the other fields of the form', async () => {
    const props = $state({
      values: {
        url: 'https://git.example.com',
        clientId: '',
        clientSecret: '',
        removeOAuth: false,
      },
      description: 'Create an OAuth application.',
    });

    await render(OAuthApplicationFields, props);

    await expect
      .element(page.getByRole('group', { name: 'OAuth Application (Optional)' }))
      .toHaveAccessibleDescription('Create an OAuth application.');
    await page.getByRole('textbox', { name: 'Client ID' }).fill(' client ');
    await page.getByLabelText('Client secret', { exact: true }).fill('secret');

    expect(props.values).toEqual({
      url: 'https://git.example.com',
      clientId: ' client ',
      clientSecret: 'secret',
      removeOAuth: false,
    });
    // Removing the application is only offered when replacing a connection
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
  });

  test('offers to remove the application when replacing a connection', async () => {
    const props = $state({
      values: { clientId: 'client', clientSecret: '', removeOAuth: false },
      description: '',
      replacing: true,
    });

    await render(OAuthApplicationFields, props);
    await page.getByRole('checkbox', { name: 'Remove the OAuth application' }).click();

    expect(props.values.removeOAuth).toBe(true);
    await expect.element(page.getByRole('textbox', { name: 'Client ID' })).toBeDisabled();
    await expect.element(page.getByLabelText('Client secret', { exact: true })).toBeDisabled();
  });
});
