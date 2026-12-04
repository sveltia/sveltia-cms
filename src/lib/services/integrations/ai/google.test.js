import { describe, expect, it } from 'vitest';

import google from './google.js';

describe('Google Gemini service definition', () => {
  it('should use the Gemini API with a key', () => {
    expect(google.serviceId).toBe('google-ai');
    expect(google.apiType).toBe('generate-content');
    expect(google.apiKeyRequired).toBe(true);
    expect(google.models.length).toBeGreaterThan(0);
    google.models.forEach((model) => {
      expect(model.thinking).toBe(true);
      expect(model.maxOutputTokens).toBe(65_536);
    });
  });
});
