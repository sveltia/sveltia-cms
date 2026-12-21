import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { prefs } from '$lib/services/user/prefs.svelte';
import { initTestConfig } from '$lib/test/config';

import ContentsPanel from './contents-panel.svelte';

describe('ContentsPanel', () => {
  test('offers the editor preferences', async () => {
    prefs.useDraftBackup = true;
    prefs.closeOnSave = false;
    prefs.closeWithEscape = true;

    await render(ContentsPanel, {});

    const switches = page.getByRole('switch');

    expect(switches.elements()).toHaveLength(3);
    await expect.element(switches.nth(0)).toBeChecked();
    await expect.element(switches.nth(1)).not.toBeChecked();

    await switches.nth(1).click();
    await expect.poll(() => prefs.closeOnSave).toBe(true);
  });

  test('lets the model for SEO be selected', async () => {
    prefs.defaultSeoService = undefined;
    prefs.defaultSeoModel = undefined;
    await initTestConfig();
    await render(ContentsPanel, {});

    const select = page.getByRole('combobox', { name: 'Select Model' });

    await expect.element(select).toHaveTextContent('Claude Haiku 5.5');
    await select.click();
    await page.getByRole('option', { name: 'Gemini 3.6 Flash' }).click();
    await expect.poll(() => prefs.defaultSeoService).toBe('google-ai');
    expect(prefs.defaultSeoModel).toBe('gemini-3.6-flash');
  });
});
