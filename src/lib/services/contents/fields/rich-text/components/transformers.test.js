// @ts-nocheck
/* eslint-disable max-classes-per-file, new-cap, no-extend-native */

import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  registerMarkdownShortcuts,
} from '@lexical/markdown';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  createEditor,
  DecoratorNode,
  KEY_ENTER_COMMAND,
} from 'lexical';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveJsxComponent } from './jsx.js';
import { createTransformer } from './transformers.js';
import { isInlineComponentDef, normalizeProps } from './utils.js';

// Mock dependencies
vi.mock('./utils.js', () => ({
  isInlineComponentDef: vi.fn(),
  normalizeProps: vi.fn((props) => props),
}));

describe('createTransformer', () => {
  let mockCustomNode;
  let mockComponentDef;

  beforeEach(() => {
    vi.clearAllMocks();

    /**
     * Mock custom node class.
     */
    mockCustomNode = class MockCustomNode {
      /**
       * Constructor for mock node.
       * @param {Record<string, any>} props Properties.
       */
      constructor(props) {
        this.__props = props;
      }

      /**
       * Get type method.
       * @returns {string} Type.
       */
      getType() {
        return 'test-component';
      }
    };

    mockComponentDef = {
      id: 'test-component',
      label: 'Test Component',
      pattern: /{% test (.+?) %}/,
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
      /**
       * Convert match to properties.
       * @param {RegExpMatchArray} match Match array.
       * @returns {Record<string, any>} Properties.
       */
      fromBlock: (match) => ({ title: match[1] }),
      /**
       * Convert properties to block.
       * @param {Record<string, any>} props Properties.
       * @returns {string} Block string.
       */
      toBlock: (props) => `{% test ${props.title || ''} %}`,
    };
  });

  describe('inline/singleline transformers', () => {
    beforeEach(() => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);
    });

    it('should create a text-match transformer for inline patterns', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      expect(transformer.type).toBe('text-match');
      expect(transformer.dependencies).toEqual([mockCustomNode]);
      expect(transformer.importRegExp).toEqual(expect.any(RegExp));
      expect(transformer.regExp).toEqual(expect.any(RegExp));
      expect(typeof transformer.replace).toBe('function');
      expect(typeof transformer.export).toBe('function');
    });

    it('should strip global flag from pattern regex', () => {
      const globalPattern = /{% test (.+?) %}/g;

      const componentDefWithGlobal = {
        ...mockComponentDef,
        pattern: globalPattern,
      };

      const transformer = createTransformer({
        componentDef: componentDefWithGlobal,
        CustomNode: mockCustomNode,
      });

      expect(transformer.regExp.global).toBe(false);
      expect(transformer.importRegExp.global).toBe(false);
    });

    it('should replace text node with custom node', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const mockTextNode = {
        /**
         * Mock replace method.
         * @param {any} node Node to replace with.
         */
        replace: vi.fn((node) => node),
      };

      const matchArray = ['{% test Hello %}', 'Hello'];

      matchArray.groups = {};

      transformer.replace(mockTextNode, matchArray);

      expect(mockTextNode.replace).toHaveBeenCalledWith(expect.any(mockCustomNode));
    });

    it('should leave the text as is if fromBlock throws', () => {
      const transformer = createTransformer({
        componentDef: {
          ...mockComponentDef,
          /**
           * Fail to convert the match, like `decodeURI()` on a malformed URL.
           * @throws {URIError} Always.
           */
          fromBlock: () => {
            throw new URIError('URI malformed');
          },
        },
        CustomNode: mockCustomNode,
      });

      const mockTextNode = { replace: vi.fn() };
      const matchArray = ['{% test %E0 %}', '%E0'];

      transformer.replace(mockTextNode, matchArray);

      expect(mockTextNode.replace).not.toHaveBeenCalled();
    });

    it('should strip the sticky flag from pattern regex', () => {
      const transformer = createTransformer({
        componentDef: { ...mockComponentDef, pattern: /{% test (.+?) %}/y },
        CustomNode: mockCustomNode,
      });

      expect(transformer.regExp.sticky).toBe(false);
    });

    it('should use fromBlock when available', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const mockTextNode = {
        /**
         * Mock replace method.
         * @param {any} node Node to replace with.
         */
        replace: vi.fn(),
      };

      const matchArray = ['{% test Hello %}', 'Hello'];

      matchArray.groups = {};

      transformer.replace(mockTextNode, matchArray);

      const [[replacementNode]] = mockTextNode.replace.mock.calls;

      expect(replacementNode.__props).toEqual({ title: 'Hello' });
    });

    it('should use match groups when fromBlock is not available', () => {
      const componentDefWithoutFromBlock = {
        ...mockComponentDef,
        fromBlock: undefined,
      };

      const transformer = createTransformer({
        componentDef: componentDefWithoutFromBlock,
        CustomNode: mockCustomNode,
      });

      const mockTextNode = {
        /**
         * Mock replace method.
         * @param {any} node Node to replace with.
         */
        replace: vi.fn(),
      };

      const matchArray = ['{% test Hello %}', 'Hello'];

      matchArray.groups = { title: 'World' };

      transformer.replace(mockTextNode, matchArray);

      const [[replacementNode]] = mockTextNode.replace.mock.calls;

      expect(replacementNode.__props).toEqual({ title: 'World' });
    });

    it('should export custom nodes to markdown', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const customNode = new mockCustomNode({ title: 'Test Title' });
      const result = transformer.export(customNode);

      expect(result).toBe('{% test Test Title %}');
      expect(normalizeProps).toHaveBeenCalledWith({ title: 'Test Title' });
    });

    it('should return null for non-custom nodes', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      /**
       * Mock other node type.
       */
      class OtherNode {
        /**
         * Get type method.
         * @returns {string} Type.
         */
        getType() {
          return 'other-type';
        }
      }

      const otherNode = new OtherNode();
      const result = transformer.export(otherNode);

      expect(result).toBeNull();
    });
  });

  describe('multiline/block transformers', () => {
    beforeEach(() => {
      vi.mocked(isInlineComponentDef).mockReturnValue(false);
    });

    it('should create a multiline-element transformer for multiline patterns', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      expect(transformer.type).toBe('multiline-element');
      expect(transformer.dependencies).toEqual([mockCustomNode]);
      expect(transformer.regExpStart).toEqual(/^./);
      expect(transformer.regExpEnd).toEqual({ optional: true, regExp: /.$/ });
      expect(typeof transformer.handleImportAfterStartMatch).toBe('function');
      expect(typeof transformer.replace).toBe('function');
      expect(typeof transformer.export).toBe('function');
    });

    it('should handle multiline import when pattern matches', () => {
      const multilinePattern = /^```test\n([\s\S]*?)\n```$/;

      const multilineComponentDef = {
        ...mockComponentDef,
        pattern: multilinePattern,
        /**
         * Convert match to properties.
         * @param {RegExpMatchArray} match Match array.
         * @returns {Record<string, any>} Properties.
         */
        fromBlock: (match) => ({ content: match[1] }),
      };

      const transformer = createTransformer({
        componentDef: multilineComponentDef,
        CustomNode: mockCustomNode,
      });

      // The lines need to match the pattern when joined with \n
      // Pattern: /^```test\n([\s\S]*?)\n```$/
      // So we need: "```test\nHello World\nSecond Line\n```"
      const lines = ['```test', 'Hello World', 'Second Line', '```'];

      const mockRootNode = {
        /**
         * Mock append method.
         * @param {any} node Node to append.
         */
        append: vi.fn(),
      };

      const result = transformer.handleImportAfterStartMatch({
        lines,
        rootNode: mockRootNode,
        startLineIndex: 0,
      });

      expect(result).toEqual([true, 3]); // [success, endLineIndex]
      expect(mockRootNode.append).toHaveBeenCalledWith(expect.any(mockCustomNode));
    });

    it('should return null when pattern does not match', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const lines = ['Normal text', 'More text'];

      const mockRootNode = {
        /**
         * Mock append method.
         * @param {any} node Node to append.
         */
        append: vi.fn(),
      };

      const result = transformer.handleImportAfterStartMatch({
        lines,
        rootNode: mockRootNode,
        startLineIndex: 0,
      });

      expect(result).toBeNull();
      expect(mockRootNode.append).not.toHaveBeenCalled();
    });

    it('should return false when match does not start at beginning', () => {
      const multilinePattern = /^```test\n([\s\S]*?)\n```$/;

      const multilineComponentDef = {
        ...mockComponentDef,
        pattern: multilinePattern,
      };

      const transformer = createTransformer({
        componentDef: multilineComponentDef,
        CustomNode: mockCustomNode,
      });

      const lines = ['prefix ```test', 'content', '```'];

      const mockRootNode = {
        /**
         * Mock append method.
         * @param {any} node Node to append.
         */
        append: vi.fn(),
      };

      const result = transformer.handleImportAfterStartMatch({
        lines,
        rootNode: mockRootNode,
        startLineIndex: 0,
      });

      expect(result).toBeNull();
    });

    it('should handle edge case when match array is null', () => {
      // This creates a scenario where fullString.match() returns something
      // but matchString.match() returns null
      const problematicPattern = /(?=.*test)^.*$/m;

      const problematicComponentDef = {
        ...mockComponentDef,
        pattern: problematicPattern,
      };

      const transformer = createTransformer({
        componentDef: problematicComponentDef,
        CustomNode: mockCustomNode,
      });

      const lines = ['test content'];

      const mockRootNode = {
        /**
         * Mock append method.
         * @param {any} node Node to append.
         */
        append: vi.fn(),
      };

      // Mock the specific scenario where the pattern matches but produces null
      const originalMatch = String.prototype.match;
      let callCount = 0;

      vi.spyOn(String.prototype, 'match').mockImplementation(() => {
        callCount += 1;

        // First call returns a match, second call returns null
        if (callCount === 1) {
          return ['test content'];
        }

        return null;
      });

      const result = transformer.handleImportAfterStartMatch({
        lines,
        rootNode: mockRootNode,
        startLineIndex: 0,
      });

      expect(result).toEqual([false, 0]);

      // Restore original method
      String.prototype.match = originalMatch;
    });

    it('should export multiline custom nodes to markdown', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const customNode = new mockCustomNode({ title: 'Test Title' });
      const result = transformer.export(customNode);

      expect(result).toBe('{% test Test Title %}');
    });

    it('should return false for replace method', () => {
      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const result = transformer.replace();

      expect(result).toBe(false);
    });

    describe('with the Lexical Markdown conversion', () => {
      /**
       * Minimal block decorator node standing in for the custom node class.
       */
      class AsideNode extends DecoratorNode {
        /**
         * Get the node type.
         * @returns {string} Type.
         */
        static getType() {
          return 'aside';
        }

        /**
         * Clone the node.
         * @param {AsideNode} node Node.
         * @returns {AsideNode} Clone.
         */
        static clone(node) {
          return new AsideNode(node.__props, node.__key);
        }

        /**
         * Constructor.
         * @param {Record<string, any>} [props] Properties.
         * @param {string} [key] Node key.
         */
        constructor(props = {}, key = undefined) {
          super(key);
          this.__props = props;
        }

        /**
         * Create the DOM, unused without a root element.
         * @returns {HTMLElement} Element.
         */
        createDOM() {
          return document.createElement('div');
        }

        /**
         * Update the DOM.
         * @returns {boolean} Whether to create the DOM again.
         */
        updateDOM() {
          return false;
        }

        /**
         * Whether the node is inline.
         * @returns {boolean} Result.
         */
        isInline() {
          return false;
        }

        /**
         * Decorate the node.
         * @returns {null} Nothing.
         */
        decorate() {
          return null;
        }
      }

      /**
       * Create an editor with a transformer for an `aside` component with the given pattern.
       * @param {RegExp} pattern Component pattern.
       * @returns {{ editor: any, transformer: any }} Editor and transformer.
       */
      const createAsideEditor = (pattern) => {
        const transformer = createTransformer({
          componentDef: {
            id: 'aside',
            label: 'Aside',
            fields: [{ name: 'text', widget: 'string' }],
            pattern,
            /**
             * Convert properties to block.
             * @param {Record<string, any>} props Properties.
             * @returns {string} Block string.
             */
            toBlock: ({ text }) => `<aside>${text}</aside>`,
          },
          CustomNode: AsideNode,
        });

        const editor = createEditor({
          nodes: [AsideNode],
          /**
           * Rethrow an error.
           * @param {Error} error Error.
           * @throws {Error} The error.
           */
          onError: (error) => {
            throw error;
          },
        });

        return { editor, transformer };
      };

      /**
       * Import the given Markdown into an editor with a transformer for the given pattern, then
       * export it again.
       * @param {RegExp} pattern Component pattern.
       * @param {string} markdown Markdown.
       * @returns {{ markdown: string, nodes: string[] }} Exported Markdown and the types of the
       * top-level nodes.
       */
      const roundTrip = (pattern, markdown) => {
        const { editor, transformer } = createAsideEditor(pattern);
        let result = { markdown: '', nodes: [] };

        editor.update(() => $convertFromMarkdownString(markdown, [transformer]), {
          discrete: true,
        });
        editor.read(() => {
          result = {
            markdown: $convertToMarkdownString([transformer]),
            nodes: $getRoot()
              .getChildren()
              .map((node) => node.getType()),
          };
        });

        return result;
      };

      it('should convert a match that spans whole lines', () => {
        expect(
          roundTrip(/^<aside>(?<text>[\s\S]*?)<\/aside>/, '<aside>Note</aside>\n\nNext'),
        ).toEqual({ markdown: '<aside>Note</aside>\n\nNext', nodes: ['aside', 'paragraph'] });
      });

      it('should convert every match of a sticky pattern', () => {
        expect(
          roundTrip(/^<aside>(?<text>[\s\S]*?)<\/aside>/y, '<aside>A</aside>\n\n<aside>B</aside>'),
        ).toEqual({
          markdown: '<aside>A</aside>\n\n<aside>B</aside>',
          nodes: ['aside', 'aside'],
        });
      });

      it('should leave the lines as text if fromBlock throws', () => {
        const { editor } = createAsideEditor(/^<aside>([\s\S]*?)<\/aside>/);

        const transformer = createTransformer({
          componentDef: {
            id: 'aside',
            label: 'Aside',
            fields: [{ name: 'text', widget: 'string' }],
            pattern: /^<aside>([\s\S]*?)<\/aside>/,
            /**
             * Fail to convert the match, like `decodeURI()` on a malformed URL.
             * @throws {URIError} Always.
             */
            fromBlock: () => {
              throw new URIError('URI malformed');
            },
            /**
             * Convert properties to block.
             * @param {Record<string, any>} props Properties.
             * @returns {string} Block string.
             */
            toBlock: ({ text }) => `<aside>${text}</aside>`,
          },
          CustomNode: AsideNode,
        });

        /** @type {string[]} */
        let nodes = [];

        editor.update(() => $convertFromMarkdownString('<aside>%E0</aside>', [transformer]), {
          discrete: true,
        });
        editor.read(() => {
          nodes = $getRoot()
            .getChildren()
            .map((node) => node.getType());
        });

        expect(nodes).toEqual(['paragraph']);
      });

      it('should leave a match followed by text on its last line as text', () => {
        const pattern = /^<aside>(?<text>[\s\S]*?)<\/aside>/;

        // Lexical escapes a `<` in text on export; the editor keeps raw HTML with a transformer
        expect(roundTrip(pattern, '<aside>Note</aside> trailing text\n\nNext')).toEqual({
          markdown: '&#60;aside>Note&#60;/aside> trailing text\n\nNext',
          nodes: ['paragraph', 'paragraph'],
        });
        expect(roundTrip(pattern, '<aside>\nNote\n</aside> trailing\n\nNext').markdown).toBe(
          '&#60;aside>\nNote\n&#60;/aside> trailing\n\nNext',
        );
        // Whitespace alone doesn’t count
        expect(roundTrip(pattern, '<aside>Note</aside>  \n\nNext').nodes).toEqual([
          'aside',
          'paragraph',
        ]);
      });

      describe('with the Markdown shortcuts', () => {
        /**
         * Type a character on a new line of an editor with the Markdown shortcuts enabled, then
         * type the given text or press Enter.
         * @param {string | null} text Text to type, or `null` to press Enter.
         * @returns {string} Text content of the editor.
         */
        const typeAfterCharacter = (text) => {
          const { editor, transformer } = createAsideEditor(/^<aside>(?<text>[\s\S]*?)<\/aside>/);
          const unregister = registerMarkdownShortcuts(editor, [transformer]);

          editor.update(
            () => {
              const textNode = $createTextNode('a');

              $getRoot().clear().append($createParagraphNode().append(textNode));
              textNode.select(1, 1);
            },
            { discrete: true },
          );

          if (text === null) {
            editor.update(() => editor.dispatchCommand(KEY_ENTER_COMMAND, null), {
              discrete: true,
            });
          } else {
            editor.update(() => $getSelection().insertText(text), { discrete: true });
          }

          unregister();

          return editor.read(() => $getRoot().getTextContent());
        };

        // https://github.com/sveltia/sveltia-cms/issues/1154
        it('should keep a single character followed by a space', () => {
          expect(typeAfterCharacter(' ')).toBe('a ');
        });

        it('should keep a single character followed by Enter', () => {
          expect(typeAfterCharacter(null)).toBe('a');
        });
      });

      it('should keep the line after a match that ends with a newline', () => {
        // Blocks are exported with a blank line between them
        expect(
          roundTrip(/^<aside>(?<text>[\s\S]*?)<\/aside>\n/, '<aside>Note</aside>\nNext'),
        ).toEqual({ markdown: '<aside>Note</aside>\n\nNext', nodes: ['aside', 'paragraph'] });
      });
    });
  });

  describe('divider', () => {
    /**
     * Import the line at the given index with the transformer of a divider.
     * @param {string[]} lines Lines.
     * @param {number} startLineIndex Index of the line.
     * @returns {any} Result and the function appending the node.
     */
    const importLine = (lines, startLineIndex) => {
      vi.mocked(isInlineComponentDef).mockReturnValue(false);

      const transformer = createTransformer({
        componentDef: {
          ...mockComponentDef,
          divider: true,
          pattern: /^<!--more-->$/m,
          // eslint-disable-next-line jsdoc/require-jsdoc
          fromBlock: () => ({}),
        },
        CustomNode: mockCustomNode,
      });

      const rootNode = { append: vi.fn() };

      const result = transformer.handleImportAfterStartMatch({
        lines,
        rootNode,
        startLineIndex,
      });

      return { result, append: rootNode.append };
    };

    it('should import a tag on a line of its own', () => {
      const { result, append } = importLine(['a', '', '<!--more-->'], 2);

      expect(result).toEqual([true, 2]);
      expect(append).toHaveBeenCalled();
    });

    it('should leave a tag within a literal block', () => {
      const { result, append } = importLine(['```', '<!--more-->', '```'], 1);

      expect(result).toBeNull();
      expect(append).not.toHaveBeenCalled();
    });
  });

  describe('pattern-based inline components', () => {
    /**
     * Inline node for the conversion tests.
     */
    class MentionNode extends DecoratorNode {
      /**
       * Get the node type.
       * @returns {string} Type.
       */
      static getType() {
        return 'x-mention';
      }

      /**
       * Clone the given node.
       * @param {MentionNode} node Node.
       * @returns {MentionNode} New node.
       */
      static clone(node) {
        return new MentionNode(node.__props, node.__key);
      }

      /**
       * Create a new node.
       * @param {Record<string, any>} [props] Properties.
       * @param {string} [key] Node key.
       */
      constructor(props = {}, key = undefined) {
        super(key);
        this.__props = props;
      }

      /**
       * Create the DOM, unused without a root element.
       * @returns {HTMLElement} Element.
       */
      createDOM() {
        return document.createElement('span');
      }

      /**
       * Update the DOM.
       * @returns {boolean} Whether to create the DOM again.
       */
      updateDOM() {
        return false;
      }

      /**
       * Whether the node is inline.
       * @returns {boolean} Result.
       */
      isInline() {
        return true;
      }

      /**
       * Decorate the node.
       * @returns {null} Nothing.
       */
      decorate() {
        return null;
      }
    }

    /**
     * Import the given Markdown with a mention component, then export it again.
     * @param {string} markdown Markdown.
     * @param {string} [trigger] Trigger text.
     * @param {(match: RegExpMatchArray) => Record<string, any>} [fromBlock] Function to convert a
     * match to properties.
     * @returns {{ markdown: string, nodes: string[][], props: Record<string, any>[] }} Exported
     * Markdown, the types of the nodes in each paragraph and the properties of the mentions.
     */
    const roundTrip = (markdown, trigger, fromBlock = undefined) => {
      const transformer = createTransformer({
        componentDef: {
          id: 'x-mention',
          label: 'Mention',
          fields: [],
          // Without the trigger, any word would be a mention
          pattern: /@?(?<user>[a-z]+)/,
          fromBlock,
          // eslint-disable-next-line jsdoc/require-jsdoc
          toBlock: ({ user = '' }) => `@${user}`,
          inlinePattern: { trigger },
        },
        CustomNode: MentionNode,
      });

      const editor = createEditor({
        nodes: [MentionNode],
        /**
         * Rethrow an error.
         * @param {Error} error Error.
         * @throws {Error} The error.
         */
        onError: (error) => {
          throw error;
        },
      });

      let result = { markdown: '', nodes: [], props: [] };

      editor.update(() => $convertFromMarkdownString(markdown, [transformer]), {
        discrete: true,
      });
      editor.read(() => {
        const paragraphs = $getRoot().getChildren();

        result = {
          markdown: $convertToMarkdownString([transformer]),
          nodes: paragraphs.map((paragraph) =>
            paragraph.getChildren().map((node) => node.getType()),
          ),
          props: paragraphs.flatMap((paragraph) =>
            paragraph
              .getChildren()
              .filter((node) => node.getType() === 'x-mention')
              .map((node) => node.__props),
          ),
        };
      });

      return result;
    };

    beforeEach(() => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);
    });

    it('should only import the instances starting with the trigger', () => {
      expect(roundTrip('hi @bob, meet @alice', '@')).toEqual({
        markdown: 'hi @bob, meet @alice',
        nodes: [['text', 'x-mention', 'text', 'x-mention']],
        props: [{ user: 'bob' }, { user: 'alice' }],
      });
    });

    it('should match the pattern across the text without a trigger', () => {
      expect(roundTrip('hi @bob', undefined).props).toEqual([{ user: 'hi' }, { user: 'bob' }]);
    });

    it('should keep an instance as text if fromBlock throws on it', () => {
      /**
       * Fail to convert one of the mentions.
       * @param {RegExpMatchArray} match Match.
       * @returns {Record<string, any>} Properties.
       * @throws {Error} For `bob`.
       */
      const fromBlock = ({ groups: { user } }) => {
        if (user === 'bob') {
          throw new Error('Unknown user');
        }

        return { user };
      };

      expect(roundTrip('hi @bob, meet @alice', '@', fromBlock)).toEqual({
        markdown: 'hi @bob, meet @alice',
        nodes: [['text', 'x-mention']],
        props: [{ user: 'alice' }],
      });
    });

    it('should keep the text around an instance', () => {
      expect(roundTrip('這是一個@bob，請點擊！\n\nImportant @x note', '@')).toEqual({
        markdown: '這是一個@bob，請點擊！\n\nImportant @x note',
        nodes: [
          ['text', 'x-mention', 'text'],
          ['text', 'x-mention', 'text'],
        ],
        props: [{ user: 'bob' }, { user: 'x' }],
      });
    });
  });

  describe('edge cases', () => {
    it('should handle custom nodes without props', () => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);

      const transformer = createTransformer({
        componentDef: mockComponentDef,
        CustomNode: mockCustomNode,
      });

      const customNode = new mockCustomNode();

      customNode.__props = undefined;

      const result = transformer.export(customNode);

      expect(normalizeProps).toHaveBeenCalledWith({});
      expect(result).toBe('{% test  %}');
    });

    it('should handle components without toBlock method', () => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);

      const componentDefWithoutToBlock = {
        ...mockComponentDef,
        toBlock: undefined,
      };

      expect(() => {
        createTransformer({
          componentDef: componentDefWithoutToBlock,
          CustomNode: mockCustomNode,
        });
      }).not.toThrow();
    });

    it('should handle empty match groups', () => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);

      const componentDefWithoutFromBlock = {
        ...mockComponentDef,
        fromBlock: undefined,
      };

      const transformer = createTransformer({
        componentDef: componentDefWithoutFromBlock,
        CustomNode: mockCustomNode,
      });

      const mockTextNode = {
        /**
         * Mock replace method.
         * @param {any} node Node to replace with.
         */
        replace: vi.fn(),
      };

      const matchArray = ['{% test %}'];

      matchArray.groups = undefined;

      transformer.replace(mockTextNode, matchArray);

      const [[replacementNode]] = mockTextNode.replace.mock.calls;

      expect(replacementNode.__props).toEqual({});
    });
  });

  describe('source of a JSX element', () => {
    const jsxDef = {
      id: 'test-component',
      jsx: { name: 'A' },
      fields: [],
      // Captures the whole element, as a JSX component does
      pattern: /(<A[^]*?\/>)/,
      /**
       * Get the values.
       * @param {string[]} match Match.
       * @returns {Record<string, any> | undefined} Values.
       */
      fromBlock: ([, source]) =>
        source.includes('broken') ? undefined : { id: source.match(/\d+/)?.[0] },
      /**
       * Write the element.
       * @param {Record<string, any>} props Values.
       * @returns {string} Source.
       */
      toBlock: ({ id }) => `<A id="${id}" />`,
    };

    /**
     * Import a match and export the node, optionally with other values.
     * @param {object} options Options.
     * @param {string} options.source Source.
     * @param {Record<string, any>} [options.props] New values.
     * @param {object} [options.def] Component definition.
     * @returns {string} Output.
     */
    const roundTrip = ({ source, props, def = jsxDef }) => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);

      const transformer = createTransformer({ componentDef: def, CustomNode: mockCustomNode });
      const textNode = { replace: vi.fn() };

      transformer.replace(textNode, Object.assign([source, source], { groups: undefined }));

      const [[node]] = textNode.replace.mock.calls;

      node.__props = props ?? node.__props;

      return transformer.export(node);
    };

    it('writes an unchanged element as it was, and a changed one anew', () => {
      expect(roundTrip({ source: "<A id='1' />" })).toBe("<A id='1' />");
      expect(roundTrip({ source: "<A id='1' />", props: { id: '2' } })).toBe('<A id="2" />');
    });

    it('writes an element anew if the source can’t be read, or isn’t that of a JSX element', () => {
      vi.mocked(isInlineComponentDef).mockReturnValue(true);

      const def = {
        ...jsxDef,
        /**
         * Fail to read the element.
         * @throws {Error} Always.
         */
        fromBlock: () => {
          throw new Error('Unreadable');
        },
      };

      const transformer = createTransformer({ componentDef: def, CustomNode: mockCustomNode });
      const node = Object.assign(new mockCustomNode({ id: '1' }), { __source: "<A id='1' />" });

      expect(transformer.export(node)).toBe('<A id="1" />');
      expect(roundTrip({ source: "<A id='1' />", def: { ...jsxDef, jsx: undefined } })).toBe(
        '<A id="1" />',
      );
    });

    it('ignores a source that isn’t an instance of the component as a whole', () => {
      const def = resolveJsxComponent({
        id: 'test-component',
        jsx: { name: 'A' },
        fields: [{ name: 'children', widget: 'richtext' }],
      });

      vi.mocked(isInlineComponentDef).mockReturnValue(false);

      const transformer = createTransformer({ componentDef: def, CustomNode: mockCustomNode });

      // As a node could be given by a paste
      [
        ['{evil()}', {}, '<A />'],
        ['<A />\n\n{evil()}', {}, '<A />'],
        ['<A>\n\nok\n\n</{evil()}', { children: 'ok' }, '<A>\n\nok\n\n</A>'],
      ].forEach(([source, props, output]) => {
        const node = Object.assign(new mockCustomNode(props), { __source: source });

        expect(transformer.export(node)).toBe(output);
      });
    });
  });
});
