import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { cmsConfig } from '$lib/services/config/state';
import { builtInAiServices } from '$lib/services/integrations/ai';
import { prefs } from '$lib/services/user/prefs.svelte';

import AiPanel from './ai-panel.svelte';

describe('AiPanel', () => {
  /** @type {typeof cmsConfig.current} */
  let originalConfig;

  beforeEach(() => {
    originalConfig = cmsConfig.current;
  });

  afterEach(() => {
    cmsConfig.current = originalConfig;
  });

  test('offers an API key input per AI service', async () => {
    const { container } = await render(AiPanel, {});

    await expect.element(page.getByRole('heading', { name: 'AI Service API Keys' })).toBeVisible();
    await expect.element(page.getByText('Manage API keys for AI services.')).toBeVisible();
    expect(container.querySelector('a')).toBeNull();
    expect([...container.querySelectorAll('h4')].map((h4) => h4.textContent)).toEqual([
      ...Object.values(builtInAiServices).map(({ serviceLabel }) => serviceLabel),
      'Firecrawl',
    ]);
    expect(page.getByRole('textbox').elements()).toHaveLength(
      Object.keys(builtInAiServices).length + 1,
    );
    await expect
      .element(page.getByRole('heading', { name: 'Web Search Service API Keys' }))
      .toBeVisible();
    expect(page.getByRole('textbox', { name: /Google Cloud Translation/ }).elements()).toHaveLength(
      0,
    );
  });

  test('offers an API key input for a custom endpoint that asks for one', async () => {
    cmsConfig.current = /** @type {any} */ ({
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'My Gateway',
          // eslint-disable-next-line no-template-curly-in-string
          apiKey: '${input:gatewayKey}',
          url: 'https://gateway.example.com/v1',
          models: [{ id: 'gpt-oss' }],
        },
        {
          vendor: 'customendpoint',
          name: 'Local Model',
          url: 'http://localhost:11434/v1',
          models: [{ id: 'llama-4' }],
        },
      ],
    });
    prefs.apiKeys = {};

    const onChange = vi.fn();
    const { container } = await render(AiPanel, { onChange });

    expect([...container.querySelectorAll('h4')].map((h4) => h4.textContent)).toEqual([
      ...Object.values(builtInAiServices).map(({ serviceLabel }) => serviceLabel),
      'My Gateway',
      'Firecrawl',
    ]);
    expect(page.getByRole('textbox', { name: /Local Model/ }).elements()).toHaveLength(0);

    const input = page.getByRole('textbox', { name: /My Gateway/ });

    await input.fill('gateway-key');
    await input.element().blur();
    expect(prefs.apiKeys?.['customendpoint:My Gateway@https://gateway.example.com']).toBe(
      'gateway-key',
    );
    expect(onChange).toHaveBeenCalledWith({ message: 'API key saved.', status: 'success' });
  });

  test('saves an API key', async () => {
    prefs.apiKeys = {};

    const onChange = vi.fn();

    await render(AiPanel, { onChange });

    const input = page.getByRole('textbox', { name: /OpenAI GPT/ });

    await input.fill('sk-'.padEnd(43, 'a'));
    await input.element().blur();
    expect(prefs.apiKeys?.openai).toBe('sk-'.padEnd(43, 'a'));
    expect(onChange).toHaveBeenCalledWith({ message: 'API key saved.', status: 'success' });
  });
});
