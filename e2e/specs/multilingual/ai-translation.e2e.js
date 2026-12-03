import {
  markdown,
  MULTILINGUAL_CONFIG,
  MULTILINGUAL_FILES,
} from '../../fixtures/configs/multilingual.js';
import { expect, test } from '../../fixtures/test.js';

import { getEditPane, save, showLocale } from './helpers.js';

/**
 * @import { Page, Request } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

/**
 * @typedef {object} Provider
 * @property {string} label Service name in the Settings dialog.
 * @property {string} model Name of the model picked in the Settings dialog.
 * @property {Record<string, any>} [config] Options added to the CMS configuration.
 * @property {string} endpoint URL the CMS sends the request to.
 * @property {string} apiKey A made-up API key, in the format the CMS accepts for the service.
 * @property {(request: Request) => string | undefined} getKey Get the API key a request carries.
 * @property {(body: Record<string, any>) => { system: string, user: string }} getPrompts Get the
 * system prompt and the user message from a request body.
 * @property {(text: string) => Record<string, any>} reply Wrap the reply text the way the service
 * returns it.
 */

/* eslint-disable jsdoc/require-jsdoc -- the functions are documented with the `Provider` type */
/**
 * The AI services the CMS can translate with, each with its own API.
 * @type {Provider[]}
 */
const PROVIDERS = [
  {
    label: 'Anthropic Claude',
    model: 'Claude Haiku 5.5',
    endpoint: 'https://api.anthropic.com/v1/messages',
    apiKey: `sk-ant-api03-${'a'.repeat(80)}`,
    getKey: (request) => request.headers()['x-api-key'],
    getPrompts: ({ system, messages }) => ({ system, user: messages[0].content }),
    reply: (text) => ({ content: [{ type: 'text', text }] }),
  },
  {
    label: 'OpenAI GPT',
    model: 'GPT-6 Luna',
    endpoint: 'https://api.openai.com/v1/responses',
    apiKey: `sk-${'a'.repeat(48)}`,
    getKey: (request) => request.headers().authorization?.replace('Bearer ', ''),
    getPrompts: ({ instructions, input }) => ({ system: instructions, user: input }),
    reply: (text) => ({
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    }),
  },
  {
    label: 'Google Gemini',
    model: 'Gemini 3.5 Flash-Lite',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/*:generateContent',
    apiKey: `AIza${'a'.repeat(35)}`,
    getKey: (request) => request.headers()['x-goog-api-key'],
    getPrompts: ({ system_instruction: system, contents }) => ({
      system: system.parts[0].text,
      user: contents[0].parts[0].text,
    }),
    reply: (text) => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  },
  {
    label: 'Mistral',
    model: 'Mistral Small 4',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    apiKey: 'a'.repeat(32),
    getKey: (request) => request.headers().authorization?.replace('Bearer ', ''),
    getPrompts: ({ messages }) => ({ system: messages[0].content, user: messages[1].content }),
    reply: (text) => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
  },
  {
    label: 'DeepSeek',
    model: 'DeepSeek V4.1 Flash',
    endpoint: 'https://api.deepseek.com/chat/completions',
    apiKey: `sk-${'a'.repeat(32)}`,
    getKey: (request) => request.headers().authorization?.replace('Bearer ', ''),
    getPrompts: ({ messages }) => ({ system: messages[0].content, user: messages[1].content }),
    reply: (text) => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
  },
  {
    // A model of a built-in provider other than its first one
    label: 'Anthropic Claude Sonnet',
    model: 'Claude Sonnet 5.5',
    endpoint: 'https://api.anthropic.com/v1/messages',
    apiKey: `sk-ant-api03-${'a'.repeat(80)}`,
    getKey: (request) => request.headers()['x-api-key'],
    getPrompts: ({ system, messages }) => ({ system, user: messages[0].content }),
    reply: (text) => ({ content: [{ type: 'text', text }] }),
  },
  {
    // A custom endpoint in the `ai_providers` option, which takes a key in any format
    label: 'Custom Endpoint',
    model: 'Llama Test',
    config: {
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'Local LLM',
          // eslint-disable-next-line no-template-curly-in-string
          apiKey: '${input:llmKey}',
          url: 'https://llm.example.com',
          models: [{ id: 'llama-test', name: 'Llama Test' }],
        },
      ],
    },
    endpoint: 'https://llm.example.com/v1/chat/completions',
    apiKey: 'local-key',
    getKey: (request) => request.headers().authorization?.replace('Bearer ', ''),
    getPrompts: ({ messages }) => ({ system: messages[0].content, user: messages[1].content }),
    reply: (text) => ({ choices: [{ message: { role: 'assistant', content: text } }] }),
  },
];
/* eslint-enable jsdoc/require-jsdoc */

/**
 * Pick the default translation service in the Settings dialog.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {string} model Model name.
 */
const selectService = async (cms, page, model) => {
  const dialog = page.getByRole('dialog', { name: 'Settings' });

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Account Menu' }),
    page.getByRole('menuitem', { name: 'Settings' }),
  );
  await dialog.getByRole('tab', { name: 'Internationalization' }).click();
  await cms.chooseMenuItem(
    dialog.getByRole('combobox', { name: 'Select Service' }),
    page.getByRole('option', { name: model, exact: true }),
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
};

test.use({ config: MULTILINGUAL_CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed(MULTILINGUAL_FILES);
  await cms.signIn();
});

PROVIDERS.forEach(({ label, model, config, endpoint, apiKey, getKey, getPrompts, reply }) => {
  test.describe(label, () => {
    if (config) {
      test.use({ config: { ...MULTILINGUAL_CONFIG, ...config } });
    }

    /**
     * Answer the service’s requests: translate each text by tagging it with the target language,
     * as the system prompt names it, and keep the requests to check them.
     * @param {Page} page Page.
     * @param {object} [options] Options.
     * @param {number} [options.status] HTTP status, to make the request fail.
     * @returns {Promise<{ key?: string, system: string, texts: string[] }[]>} Requests received
     * so far.
     */
    const mockService = async (page, { status = 200 } = {}) => {
      /** @type {{ key?: string, system: string, texts: string[] }[]} */
      const requests = [];

      await page.route(endpoint, (route) => {
        const request = route.request();
        const { system, user } = getPrompts(request.postDataJSON());
        // The user message holds the texts as a JSON array, on its second line
        const texts = JSON.parse(user.split('\n')[1]);
        const target = system.match(/ to (\w+)\./)?.[1] ?? '';

        requests.push({ key: getKey(request), system, texts });

        if (status !== 200) {
          return route.fulfill({ status, json: { error: { message: 'Invalid API key' } } });
        }

        return route.fulfill({
          json: reply(
            JSON.stringify(texts.map((/** @type {string} */ text) => `${target}: ${text}`)),
          ),
        });
      });

      return requests;
    };

    test('translates a field with the service picked in the settings', async ({ cms, page }) => {
      const requests = await mockService(page);

      await selectService(cms, page, model);
      await page.getByRole('button', { name: 'Create New Entry' }).first().click();

      const english = getEditPane(page, 'English');

      await english.getByRole('textbox', { name: 'Title' }).fill('Night Markets');
      await english.getByRole('textbox', { name: 'Date' }).fill('2026-05-01');
      await english.getByRole('textbox', { name: 'Author' }).fill('Lina Saleh');
      await english.getByRole('textbox', { name: 'Summary' }).fill('Eat after dark.');
      await english.getByRole('textbox', { name: 'Body' }).click();
      await page.keyboard.type('Follow the lanterns.');

      const french = await showLocale(page, 1, 'French');
      const field = french.getByRole('group', { name: /Summary.*Field/ });

      await cms.chooseMenuItem(
        field.getByRole('button', { name: 'Translate' }),
        page.getByRole('menuitem', { name: /Translate from.*English/ }),
      );

      const keyDialog = page.getByRole('alertdialog', { name: 'Translate Field' });

      // A typed key is only taken on OK, as one matching the pattern may still be incomplete
      await keyDialog.getByRole('textbox', { name: 'API Key' }).fill(apiKey);
      await keyDialog.getByRole('button', { name: 'OK' }).click();
      await expect(
        page.getByRole('status').filter({ hasText: /Field translated from/ }),
      ).toBeVisible();
      await expect(field.getByRole('textbox', { name: 'Summary' })).toHaveValue(
        'French: Eat after dark.',
      );

      // The prompt names the languages, and the key goes with the request
      expect(requests).toEqual([
        {
          key: apiKey,
          system: expect.stringContaining('Translate the given texts from English to French.'),
          texts: ['Eat after dark.'],
        },
      ]);

      await french.getByRole('textbox', { name: 'Title' }).fill('Marchés de nuit');
      await french.getByRole('textbox', { name: 'Body' }).click();
      await page.keyboard.type('Suivez les lanternes.');

      const arabic = await showLocale(page, 1, 'Arabic');

      await arabic.getByRole('textbox', { name: 'Title' }).fill('أسواق الليل');
      await arabic.getByRole('textbox', { name: 'Body' }).click();
      await page.keyboard.type('اتبع الفوانيس.');
      await save(page);

      expect((await cms.readRepo())['content/articles/night-markets.fr.md']).toBe(
        markdown(
          {
            title: 'Marchés de nuit',
            date: '2026-05-01',
            tags: [],
            summary: 'French: Eat after dark.',
          },
          'Suivez les lanternes.',
        ),
      );
    });

    test('says when the service refuses the request', async ({ cms, page }) => {
      const requests = await mockService(page, { status: 401 });

      await selectService(cms, page, model);
      await page.getByRole('button', { name: 'Create New Entry' }).first().click();
      await getEditPane(page, 'English').getByRole('textbox', { name: 'Summary' }).fill('Hi.');

      const french = await showLocale(page, 1, 'French');
      const field = french.getByRole('group', { name: /Summary.*Field/ });

      await cms.chooseMenuItem(
        field.getByRole('button', { name: 'Translate' }),
        page.getByRole('menuitem', { name: /Translate from.*English/ }),
      );

      const keyDialog = page.getByRole('alertdialog', { name: 'Translate Field' });

      // A typed key is only taken on OK, as one matching the pattern may still be incomplete
      await keyDialog.getByRole('textbox', { name: 'API Key' }).fill(apiKey);
      await keyDialog.getByRole('button', { name: 'OK' }).click();

      await expect(
        page.getByRole('alert').filter({ hasText: 'Translation failed.' }),
      ).toBeVisible();
      await expect(field.getByRole('textbox', { name: 'Summary' })).toHaveValue('');
      // The failure is the selected service’s answer
      expect(requests).toHaveLength(1);
    });
  });
});

test.describe('Custom Endpoint without an API key', () => {
  test.use({
    config: {
      ...MULTILINGUAL_CONFIG,
      ai_providers: [
        {
          vendor: 'customendpoint',
          name: 'Ollama',
          apiType: 'chat-completions',
          models: [{ id: 'llama3.1:8b', url: 'http://localhost:11434' }],
        },
      ],
    },
  });

  test('translates without asking for a key', async ({ cms, page }) => {
    /** @type {{ authorization?: string, body: Record<string, any> }[]} */
    const requests = [];

    await page.route('http://localhost:11434/v1/chat/completions', (route) => {
      const request = route.request();
      const body = request.postDataJSON();
      const texts = JSON.parse(body.messages[1].content.split('\n')[1]);

      requests.push({ authorization: request.headers().authorization, body });

      return route.fulfill({
        json: {
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify(texts.map((/** @type {string} */ t) => `French: ${t}`)),
              },
            },
          ],
        },
      });
    });

    // A model without a name is listed under its ID
    await selectService(cms, page, 'llama3.1:8b');
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await getEditPane(page, 'English').getByRole('textbox', { name: 'Summary' }).fill('Hi.');

    const french = await showLocale(page, 1, 'French');
    const field = french.getByRole('group', { name: /Summary.*Field/ });

    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Translate' }),
      page.getByRole('menuitem', { name: /Translate from.*English/ }),
    );
    await expect(
      page.getByRole('status').filter({ hasText: /Field translated from/ }),
    ).toBeVisible();
    await expect(field.getByRole('textbox', { name: 'Summary' })).toHaveValue('French: Hi.');
    await expect(page.getByRole('alertdialog', { name: 'Translate Field' })).toBeHidden();

    // No key and no extension the endpoint may not know, such as a reasoning effort, is sent
    expect(requests).toHaveLength(1);
    expect(requests[0].authorization).toBeUndefined();
    expect(Object.keys(requests[0].body).sort()).toEqual([
      'max_tokens',
      'messages',
      'model',
      'stream',
    ]);
    expect(requests[0].body.model).toBe('llama3.1:8b');
  });
});
