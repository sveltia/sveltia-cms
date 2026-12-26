// @ts-nocheck
// @vitest-environment happy-dom
/* eslint-disable jsdoc/require-jsdoc */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries.js';

import {
  getComponentDef,
  getCustomComponentId,
  getCustomComponentName,
  isCustomComponentId,
  stripCustomComponentPrefix,
} from './definitions.js';
import { getImageComponentDefs } from './image';

// Mock dependencies
vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

describe('definitions', () => {
  it('should add, detect and remove the prefix of a custom component ID', () => {
    expect(getCustomComponentId('youtube')).toBe('x-youtube');
    expect(isCustomComponentId('x-youtube')).toBe(true);
    expect(isCustomComponentId('image')).toBe(false);
    expect(stripCustomComponentPrefix('x-youtube')).toBe('youtube');
    expect(stripCustomComponentPrefix('image')).toBe('image');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    customComponentRegistry.clear();
  });

  describe('customComponentRegistry', () => {
    it('should be a Map instance', () => {
      expect(customComponentRegistry).toBeInstanceOf(Map);
    });

    it('should allow adding custom components', () => {
      const customComponent = {
        id: 'custom-test',
        label: 'Custom Test',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('custom-test', customComponent);

      expect(customComponentRegistry.has('custom-test')).toBe(true);
      expect(customComponentRegistry.get('custom-test')).toBe(customComponent);
    });

    it('should allow removing custom components', () => {
      const customComponent = {
        id: 'removable-test',
        label: 'Removable Test',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('removable-test', customComponent);
      expect(customComponentRegistry.has('removable-test')).toBe(true);

      customComponentRegistry.delete('removable-test');
      expect(customComponentRegistry.has('removable-test')).toBe(false);
    });
  });

  describe('getCustomComponentName', () => {
    it('should return undefined for an empty name', () => {
      expect(getCustomComponentName(undefined)).toBeUndefined();
      expect(getCustomComponentName('')).toBeUndefined();
    });

    it('should resolve a registered name as is', () => {
      customComponentRegistry.set('youtube', { id: 'youtube', fields: [] });

      expect(getCustomComponentName('youtube')).toBe('youtube');
    });

    it('should resolve a prefixed ID to the registered name', () => {
      customComponentRegistry.set('youtube', { id: 'youtube', fields: [] });

      expect(getCustomComponentName('x-youtube')).toBe('youtube');
    });

    it('should prefer a name registered with the prefix', () => {
      customComponentRegistry.set('x-youtube', { id: 'x-youtube', fields: [] });

      expect(getCustomComponentName('x-youtube')).toBe('x-youtube');
      expect(getCustomComponentName('x-x-youtube')).toBe('x-youtube');
      expect(getCustomComponentName('youtube')).toBeUndefined();
    });

    it('should return undefined for a built-in or unknown component', () => {
      expect(getCustomComponentName('image')).toBeUndefined();
      expect(getCustomComponentName('x-image')).toBeUndefined();
      expect(getCustomComponentName('x-unknown')).toBeUndefined();
    });
  });

  describe('getComponentDef', () => {
    it('should return built-in image component by id', () => {
      const imageDef = getComponentDef('image');

      expect(imageDef).toBeDefined();
      expect(imageDef?.id).toBe('image');
      expect(imageDef?.label).toBeDefined();
      expect(Array.isArray(imageDef?.fields)).toBe(true);
      expect(typeof imageDef?.toBlock).toBe('function');
      expect(typeof imageDef?.toPreview).toBe('function');
    });

    it('should return built-in linked-image component by id', () => {
      const linkedImageDef = getComponentDef('linked-image');

      expect(linkedImageDef).toBeDefined();
      expect(linkedImageDef?.id).toBe('linked-image');
      expect(linkedImageDef?.label).toBeDefined();
      expect(Array.isArray(linkedImageDef?.fields)).toBe(true);
      expect(typeof linkedImageDef?.toBlock).toBe('function');
      expect(typeof linkedImageDef?.toPreview).toBe('function');
    });

    it('should add a pattern to a component written as a JSX element', () => {
      customComponentRegistry.set(
        'jsx-component',
        /** @type {any} */ ({ id: 'jsx-component', fields: [], jsx: { name: 'Foo' } }),
      );

      const def = /** @type {any} */ (getComponentDef('jsx-component'));

      expect('<Foo />'.match(def.pattern)?.[0]).toBe('<Foo />');
      expect(def.toBlock({})).toBe('<Foo />');
    });

    it('should return custom component by id', () => {
      const customComponent = {
        id: 'custom-component',
        label: 'Custom Component',
        fields: [],
        pattern: /custom/,
        toBlock: () => 'custom',
        toPreview: () => '<div>custom</div>',
      };

      customComponentRegistry.set('custom-component', customComponent);

      const result = getComponentDef('custom-component');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-custom-component');
      expect(result?.label).toBe('Custom Component');
      expect(result?.pattern).toEqual(/custom/);
      expect(result?.toBlock).toBe(customComponent.toBlock);
      expect(result?.toPreview).toBe(customComponent.toPreview);
    });

    it('should resolve a pattern-based inline component', () => {
      const onInsert = vi.fn();

      customComponentRegistry.set('wikilink', {
        id: 'wikilink',
        type: 'inline',
        pattern: /^\[\[(.+?)\]\]/,
        trigger: '[[',
        fromInline: (match) => ({ page: match[1] }),
        toInline: ({ page = '' }) => `[[${page}]]`,
        onInsert,
      });

      const result = getComponentDef('wikilink');

      expect(result?.id).toBe('x-wikilink');
      expect(result?.label).toBe('wikilink');
      expect(result?.fields).toEqual([]);
      expect(result?.pattern).toEqual(/\[\[(.+?)\]\]/);
      // The trigger text is no toolbar UI
      expect(result?.trigger).toBeUndefined();
      expect(result?.inlinePattern).toEqual({ trigger: '[[', onInsert, onEdit: undefined });
      expect(result?.fromBlock?.(/** @type {any} */ (['[[A]]', 'A']))).toEqual({ page: 'A' });
      expect(result?.toBlock({ page: 'A' })).toBe('[[A]]');
    });

    it('should fall back to the registered name for a custom component without a label', () => {
      customComponentRegistry.set('no-label', {
        id: 'no-label',
        fields: [],
        pattern: /no-label/,
        toBlock: () => 'no-label',
      });

      const result = getComponentDef('x-no-label');

      expect(result?.id).toBe('x-no-label');
      expect(result?.label).toBe('no-label');
      expect(result?.toPreview).toBeUndefined();
    });

    it('should prioritize custom components over built-in ones', () => {
      const customImageComponent = {
        id: 'image',
        label: 'Custom Image Component',
        fields: [],
        pattern: /custom-image/,
        toBlock: () => 'custom-image',
        toPreview: () => '<div>custom-image</div>',
      };

      customComponentRegistry.set('image', customImageComponent);

      const result = getComponentDef('image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-image');
      expect(result?.label).toBe('Custom Image Component');
      expect(result?.pattern).toEqual(/custom-image/);
      expect(result?.toBlock).toBe(customImageComponent.toBlock);
      expect(result?.toPreview).toBe(customImageComponent.toPreview);
    });

    it('should return custom component by prefixed id', () => {
      const customComponent = {
        id: 'youtube',
        label: 'YouTube',
        fields: [{ name: 'id', label: 'ID', required: true }],
        pattern: /youtube/,
        toBlock: () => 'youtube',
      };

      customComponentRegistry.set('youtube', customComponent);

      const result = getComponentDef('x-youtube');

      expect(result?.id).toBe('x-youtube');
      expect(result?.label).toBe('YouTube');
      expect(result?.fields).toBe(customComponent.fields);
      // Resolving the ID again gives the same definition
      expect(getComponentDef(/** @type {string} */ (result?.id))?.id).toBe('x-youtube');
    });

    it('should not strip the prefix from a built-in or unknown component', () => {
      expect(getComponentDef('x-image')).toBeUndefined();
      expect(getComponentDef('x-linked-image')).toBeUndefined();
      expect(getComponentDef('x-non-existent')).toBeUndefined();
    });

    it('should return undefined for non-existent component', () => {
      const result = getComponentDef('non-existent');

      expect(result).toBeUndefined();
    });

    it('should handle empty string id', () => {
      const result = getComponentDef('');

      expect(result).toBeUndefined();
    });

    it('should test image component functionality', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        // Test toBlock method
        const blockResult = imageDef.toBlock({
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        });

        expect(typeof blockResult).toBe('string');
        expect(blockResult).toContain('![Test image]');
        expect(blockResult).toContain('https://example.com/image.jpg');

        // Test toPreview method
        const previewResult = imageDef.toPreview({
          src: 'https://example.com/image.jpg',
          alt: 'Test image',
          title: 'Test title',
        });

        expect(typeof previewResult).toBe('string');
        expect(previewResult).toContain('<img');
        expect(previewResult).toContain('src=');
        expect(previewResult).toContain('alt=');
        expect(previewResult).toContain('title=');
      }
    });

    it('should handle empty props for image component', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        const blockResult = imageDef.toBlock({});

        expect(blockResult).toBe('');

        const previewResult = imageDef.toPreview({});

        expect(typeof previewResult).toBe('string');
        expect(previewResult).toContain('<img');
      }
    });

    it('should handle image component with only src', () => {
      const imageDef = getComponentDef('image');

      if (imageDef) {
        const props = { src: 'https://example.com/image.jpg' };
        const blockResult = imageDef.toBlock(props);

        expect(blockResult).toBe('![](https://example.com/image.jpg)');
      }
    });

    it('should verify image component fields structure', () => {
      const imageDef = getComponentDef('image');

      if (imageDef?.fields) {
        const srcField = imageDef.fields.find((field) => field.name === 'src');
        const altField = imageDef.fields.find((field) => field.name === 'alt');
        const titleField = imageDef.fields.find((field) => field.name === 'title');

        expect(srcField).toBeDefined();
        expect(srcField?.widget).toBe('image');

        expect(altField).toBeDefined();
        expect(altField?.required).toBe(false);

        expect(titleField).toBeDefined();
        expect(titleField?.required).toBe(false);
      }
    });

    it('should localize component labels using _ (line 77)', async () => {
      // This tests the localization path where _(...) is called
      const { _ } = await import('@sveltia/i18n');

      vi.clearAllMocks();

      // Mock _ to return a localized string
      vi.mocked(_).mockImplementation((key) => `localized_${key}`);

      const builtInDefs = getImageComponentDefs();

      // Should have localized labels
      builtInDefs.forEach((def) => {
        expect(typeof def.label).toBe('string');
        // Labels should be present (either from mock or actual localization)
        expect(def.label.length).toBeGreaterThan(0);
      });

      // Verify that _ was called for i18n (specifically for labels)
      expect(vi.mocked(_)).toHaveBeenCalled();
    });

    it('should include localized field labels in built-in components', () => {
      // More tests for the localization paths in getImageComponentDefs
      const builtInDefs = getImageComponentDefs();

      builtInDefs.forEach((def) => {
        // Check that fields exist and have localized labels
        if (def.fields && Array.isArray(def.fields)) {
          def.fields.forEach((field) => {
            expect(typeof field.label).toBe('string');
            expect(field.label.length).toBeGreaterThan(0);
          });
        }
      });
    });

    it('should return components with correct field structure', () => {
      // Verify the common image props structure is used correctly
      const builtInDefs = getImageComponentDefs();
      const imageDef = builtInDefs.find((def) => def.id === 'image');

      expect(imageDef).toBeDefined();
      expect(imageDef?.fields).toBeInstanceOf(Array);
      expect(imageDef?.fields.length).toBeGreaterThan(0);

      // Each field should have required structure
      imageDef?.fields.forEach((field) => {
        expect(field).toHaveProperty('name');
        expect(field).toHaveProperty('label');

        // Not all fields have the `widget` property, so just check it exists if present
        if (field.widget) {
          expect(typeof field.widget).toBe('string');
        }
      });
    });
  });

  describe('getComponentDef', () => {
    it('should return undefined for non-existent component', () => {
      const result = getComponentDef('non-existent-component');

      expect(result).toBeUndefined();
    });

    it('should return image component definition', () => {
      const result = getComponentDef('image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('image');
      // The label depends on the i18n mock behavior
      expect(typeof result?.label).toBe('string');
      expect(result?.label.length).toBeGreaterThan(0);
    });

    it('should return linked-image component definition', () => {
      const result = getComponentDef('linked-image');

      expect(result).toBeDefined();
      expect(result?.id).toBe('linked-image');
      expect(result?.fields).toBeInstanceOf(Array);
      expect(result?.fields.length).toBeGreaterThan(3); // Has link field
    });

    it('should return custom registered component', () => {
      const customComponent = {
        id: 'custom',
        label: 'Custom',
        fields: [],
        pattern: /test/,
        toBlock: () => 'test',
        toPreview: () => '<div>test</div>',
      };

      customComponentRegistry.set('custom', customComponent);

      const result = getComponentDef('custom');

      expect(result).toBeDefined();
      expect(result?.id).toBe('x-custom');
      expect(result?.label).toBe('Custom');
      expect(result?.pattern).toEqual(/test/);
      expect(result?.toBlock).toBe(customComponent.toBlock);
      expect(result?.toPreview).toBe(customComponent.toPreview);

      customComponentRegistry.delete('custom');
    });
  });

  describe('More Tag', () => {
    it('should resolve the built-in component', () => {
      expect(getComponentDef('more')).toMatchObject({ id: 'more', divider: true });
    });

    it('should not show a custom component with a `divider` property as a divider', () => {
      customComponentRegistry.set('rule', /** @type {any} */ ({ id: 'rule', divider: true }));

      expect(/** @type {any} */ (getComponentDef('rule')).divider).toBe(false);
      customComponentRegistry.clear();
    });

    it('should give way to a custom component of the same name', () => {
      customComponentRegistry.set('more', /** @type {any} */ ({ id: 'more', fields: [] }));

      expect(getComponentDef('more')?.id).toBe('x-more');
      customComponentRegistry.clear();
    });
  });

  describe('a component with `delimiters`', () => {
    it('should get a pattern that balances the delimiters', () => {
      customComponentRegistry.set('box', {
        id: 'box',
        fields: [],
        pattern: /^<box>([\s\S]*?)<\/box>$/,
        delimiters: { open: '<box>', close: '</box>' },
        toBlock: () => '',
      });

      const source = '<box><box></box></box>';

      expect(source.match(getComponentDef('box').pattern)?.[1]).toBe('<box></box>');
      expect(getComponentDef('x-box').pattern).toBe(getComponentDef('box').pattern);
    });
  });
});

describe('getComponentDef() with field groups', () => {
  it('keeps `_fieldGroups` on the resolved definition', () => {
    const fieldGroups = [{ name: 'a', label: 'a', hidden: false, readonly: false }];

    customComponentRegistry.set('grouped', {
      id: 'grouped',
      pattern: /x/,
      delimiters: { open: '<a>', close: '</a>' },
      fields: [],
      _fieldGroups: fieldGroups,
    });

    expect(getComponentDef('grouped')._fieldGroups).toBe(fieldGroups);
    customComponentRegistry.delete('grouped');
  });
});
