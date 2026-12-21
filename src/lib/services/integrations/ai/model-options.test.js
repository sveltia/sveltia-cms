import { describe, expect, it } from 'vitest';

import { findAiService, getModelOptionGroups, getModelOptionValue } from './model-options';

const services = /** @type {any} */ ({
  anthropic: {
    serviceId: 'anthropic',
    serviceLabel: 'Anthropic Claude',
    providerLabel: 'Anthropic',
    models: [
      { id: 'small', name: 'Small' },
      { id: 'large', name: 'Large', vision: true },
    ],
  },
  'customendpoint:My @ Gateway@https://b.example.com': {
    serviceId: 'customendpoint:My @ Gateway@https://b.example.com',
    serviceLabel: 'My @ Gateway',
    custom: true,
    models: [{ id: 'org/model', name: 'Model' }],
  },
});

describe('findAiService()', () => {
  it('should find a service by its ID', () => {
    expect(findAiService(services, 'anthropic')).toBe(services.anthropic);
    expect(findAiService(services, 'toString')).toBeUndefined();
  });

  it('should find a custom endpoint moved to another host by its name', () => {
    expect(
      findAiService(services, 'customendpoint:My @ Gateway@https://a.example.com')?.serviceLabel,
    ).toBe('My @ Gateway');
    expect(findAiService(services, 'customendpoint:Other@https://b.example.com')).toBeUndefined();
  });
});

describe('getModelOptionValue()', () => {
  it('should hold the service ID and the model ID, if any, in a JSON array', () => {
    expect(getModelOptionValue('google')).toBe('["google"]');
    expect(getModelOptionValue('customendpoint:Local', 'org/model')).toBe(
      '["customendpoint:Local","org/model"]',
    );
  });
});

describe('getModelOptionGroups()', () => {
  it('should list the models of each service, or only some of them', () => {
    expect(getModelOptionGroups(Object.values(services)).map(({ label }) => label)).toEqual([
      'Anthropic',
      'My @ Gateway',
    ]);
    expect(getModelOptionGroups([services.anthropic], ({ models }) => models.slice(1))).toEqual([
      { label: 'Anthropic', options: [{ label: 'Large', value: '["anthropic","large"]' }] },
    ]);
  });
});
