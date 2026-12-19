import { describe, expect, test, vi } from 'vitest';

import { builtInAiServices } from '$lib/services/integrations/ai';

import { assistantModelPreference } from './model';

const { mockPrefs } = vi.hoisted(() => ({ mockPrefs: /** @type {Record<string, any>} */ ({}) }));

vi.mock('$lib/services/user/prefs.svelte', () => ({ prefs: mockPrefs }));

describe('assistantModelPreference', () => {
  test('lists every model, and saves the selected one in its own preferences', () => {
    const groups = assistantModelPreference.getOptionGroups();

    expect(groups).toHaveLength(Object.keys(builtInAiServices).length);
    expect(groups.flatMap(({ options }) => options)).toHaveLength(
      Object.values(builtInAiServices).flatMap(({ models }) => models).length,
    );

    assistantModelPreference.select('["openai","gpt-6-luna"]');
    expect(mockPrefs).toMatchObject({
      defaultAssistantService: 'openai',
      defaultAssistantModel: 'gpt-6-luna',
    });
    expect(assistantModelPreference.getSelected().model.id).toBe('gpt-6-luna');
  });
});
