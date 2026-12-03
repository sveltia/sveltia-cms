import { describe, expect, it } from 'vitest';

import { builtInAiServices } from '$lib/services/integrations/ai';
import { findModel, parseModelId } from '$lib/services/integrations/ai/models';

/**
 * @import { AiModel } from '$lib/types/private';
 */

/**
 * Create models with the given IDs.
 * @param {string[]} ids Model IDs.
 * @returns {AiModel[]} Models.
 */
const createModels = (ids) => ids.map((id) => ({ id, name: id }));

describe('parseModelId', () => {
  it.each([
    ['claude-haiku-5-5', 'claude-haiku', [5, 5]],
    ['gpt-6.2-sol', 'gpt-sol', [6, 2]],
    ['gpt-6-luna', 'gpt-luna', [6]],
    ['gemini-3.5-flash-lite', 'gemini-flash-lite', [3, 5]],
    ['gemini-4-carbon', 'gemini-carbon', [4]],
    ['mistral-large-4-0', 'mistral-large', [4, 0]],
    ['mistral-small-latest', 'mistral-small', [Infinity]],
    ['deepseek-v4-pro', 'deepseek-pro', [4]],
    ['deepseek-flash', 'deepseek-flash', []],
    ['claude-3-5-haiku-20241022', 'claude-haiku', [3, 5, 20_241_022]],
    ['qwen/qwen-4', 'qwen/qwen', [4]],
    ['llama3.1:8b', 'llama3.1:8b', []],
    ['4', '', [4]],
  ])('should split %s into the %s family and its version', (id, family, version) => {
    expect(parseModelId(id)).toEqual({ family, version });
  });
});

describe('findModel', () => {
  const models = createModels([
    'claude-haiku-6-5',
    'claude-sonnet-6-5',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-3.8-flash-lite',
    'claude-haiku-6-5-20270101',
  ]);

  it('should return nothing without an ID', () => {
    expect(findModel(models, undefined)).toBeUndefined();
    expect(findModel(models, '')).toBeUndefined();
  });

  it('should find a model by its ID', () => {
    expect(findModel(models, 'gemini-3.6-flash')?.id).toBe('gemini-3.6-flash');
  });

  it('should find the newest model of the same family for a model that has been replaced', () => {
    expect(findModel(models, 'claude-haiku-5-5')?.id).toBe('claude-haiku-6-5-20270101');
    expect(findModel(models, 'claude-sonnet-5-5')?.id).toBe('claude-sonnet-6-5');
    // Another family isn’t taken, even one whose name starts the same
    expect(findModel(models, 'gemini-3.5-flash')?.id).toBe('gemini-3.8-flash');
    expect(findModel(models, 'gemini-3.5-flash-lite')?.id).toBe('gemini-3.8-flash-lite');
  });

  it('should compare the versions number by number', () => {
    const list = createModels(['x-model-2-10', 'x-model-2-9', 'x-model-2', 'x-model-1-99']);

    expect(findModel(list, 'x-model-1')?.id).toBe('x-model-2-10');
    expect(findModel(createModels(['y-2', 'y-2-1']), 'y-1')?.id).toBe('y-2-1');
    expect(findModel(createModels(['y-2-1', 'y-2']), 'y-1')?.id).toBe('y-2-1');
    expect(findModel(createModels(['z-latest', 'z-9']), 'z-1')?.id).toBe('z-latest');
  });

  it('should find nothing for another family or an ID without one', () => {
    expect(findModel(models, 'claude-opus-5-5')).toBeUndefined();
    expect(findModel(models, 'gpt-6-luna')).toBeUndefined();
    expect(findModel(createModels(['5']), '4')).toBeUndefined();
  });

  it.each(Object.values(builtInAiServices))(
    'should tell apart the families of the $serviceLabel models',
    ({ models: builtInModels }) => {
      // Each built-in model is found by its own ID, not another model of the same family
      builtInModels.forEach(({ id }) => {
        expect(findModel(builtInModels, id)?.id).toBe(id);
      });
    },
  );
});
