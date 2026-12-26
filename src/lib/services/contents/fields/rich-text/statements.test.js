// @vitest-environment happy-dom
/* eslint-disable max-classes-per-file */

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
  DecoratorNode,
  TextNode,
} from 'lexical';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setEntryDraftRoot } from '$lib/services/contents/draft/state.svelte';

import { updateStatements } from './statements.js';

/**
 * Stand-in for the node of Sveltia UI that holds a piece of syntax.
 */
class SyntaxNode extends TextNode {
  /**
   * Get the node type.
   * @returns {string} Type.
   */
  static getType() {
    return 'sui-syntax';
  }

  /**
   * Clone the given node.
   * @param {SyntaxNode} node Node.
   * @returns {SyntaxNode} New node.
   */
  static clone(node) {
    return new SyntaxNode(node.__text, node.__key);
  }

  /**
   * Import JSON.
   * @param {any} json JSON.
   * @returns {SyntaxNode} New node.
   */
  static importJSON(json) {
    return new SyntaxNode('').updateFromJSON(json);
  }

  /**
   * Check if the node is a block of `import` and `export` statements.
   * @returns {boolean} Result.
   */
  isStatement() {
    return /^(?:import|export)\b/.test(this.getTextContent());
  }
}

vi.mock('@sveltia/ui', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  /**
   * Create a stand-in node.
   * @param {string} source Source.
   * @returns {any} Node.
   */
  $createSyntaxNode: (source) => new SyntaxNode(source),
  /**
   * Check if the given node is a stand-in node.
   * @param {any} node Node.
   * @returns {boolean} Result.
   */
  $isSyntaxNode: (node) => node instanceof SyntaxNode,
}));

/**
 * Stand-in for the node of a block component, which has no children.
 * @augments {DecoratorNode<null>}
 */
class BlockNode extends DecoratorNode {
  /**
   * Get the node type.
   * @returns {string} Type.
   */
  static getType() {
    return 'block';
  }

  /**
   * Clone the given node.
   * @param {BlockNode} node Node.
   * @returns {BlockNode} New node.
   */
  static clone(node) {
    return new BlockNode(node.__key);
  }

  /**
   * Create the DOM element.
   * @returns {HTMLElement} Element.
   */
  createDOM() {
    return document.createElement('div');
  }

  /**
   * Update the DOM element.
   * @returns {boolean} Always `false`.
   */
  updateDOM() {
    return false;
  }

  /**
   * Decorate the element.
   * @returns {null} Nothing.
   */
  decorate() {
    return null;
  }
}

/**
 * Create an editor with the given paragraphs, each with a piece of text or syntax.
 * @param {string[]} paragraphs Paragraphs. One starting with `import`, `export` or `<` is syntax.
 * @returns {import('lexical').LexicalEditor} Editor.
 */
const openEditor = (paragraphs) => {
  const editor = createEditor({
    nodes: [SyntaxNode, BlockNode],
    /**
     * Throw an error.
     * @param {Error} error Error.
     * @throws {Error} Always.
     */
    onError: (error) => {
      throw error;
    },
  });

  editor.update(
    () => {
      paragraphs.forEach((text) => {
        $getRoot().append(
          $createParagraphNode().append(
            /^(?:import|export|<)/.test(text) ? new SyntaxNode(text) : $createTextNode(text),
          ),
        );
      });
    },
    { discrete: true },
  );

  return editor;
};

/**
 * Get the paragraphs of an editor.
 * @param {import('lexical').LexicalEditor} editor Editor.
 * @returns {string[]} Text of each.
 */
const getParagraphs = (editor) =>
  editor.read('latest', () =>
    $getRoot()
      .getChildren()
      .map((node) => node.getTextContent()),
  );

/**
 * Open the editor of a field in the page, as the draft of an entry has it.
 * @param {string[]} paragraphs Paragraphs.
 * @param {object} draft Draft.
 * @returns {import('lexical').LexicalEditor} Editor.
 */
const mount = (paragraphs, draft) => {
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div data-locale="en"><div data-key-path="body"><p></p></div></div>',
  );

  const root = /** @type {HTMLElement} */ (document.body.lastElementChild);
  const editor = openEditor(paragraphs);

  setEntryDraftRoot(root, /** @type {any} */ ({ current: draft }));
  editor.setRootElement(root.querySelector('p'));

  return editor;
};

/**
 * Create a syntax with a hook that appends `added` to the first block of statements, or makes one,
 * unless a block has `added` already.
 * @returns {any} Syntax.
 */
const createSyntax = () => ({
  onInsertComponent: vi.fn((/** @type {{ statements: string[] }} */ { statements }) =>
    statements.some((text) => text.includes('added'))
      ? undefined
      : statements.length
        ? [`${statements[0]}\nadded`, ...statements.slice(1)]
        : ['added'],
  ),
});

const draft = { id: 'a' };
const component = /** @type {any} */ ({ id: 'c', tag: { syntax: 's', name: 'C' } });

describe('updateStatements()', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['an empty editor', [], ['added']],
    ['text', ['a'], ['added', 'a']],
    ['other syntax', ['<a/>'], ['added', '<a/>']],
    ['other statements', ['import A from "a"', 'b'], ['import A from "a"\nadded', 'b']],
    [
      'two blocks of statements',
      ['import A from "a"', 'export const b = 1'],
      ['import A from "a"\nadded', 'export const b = 1'],
    ],
    [
      'statements with what the syntax adds',
      ['a', 'import { added } from "b"'],
      ['a', 'import { added } from "b"'],
    ],
  ])('puts what the syntax returns in the statements of %s', async (_label, paragraphs, result) => {
    const syntax = createSyntax();
    const editor = mount(paragraphs, draft);

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(syntax.onInsertComponent).toHaveBeenCalledOnce();
    });
    expect(getParagraphs(editor)).toEqual(result);
  });

  it('gives the hook the component and the source of each block of statements', async () => {
    const syntax = createSyntax();

    mount(['a', 'import A from "a"', 'export const b = 1'], draft);
    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(syntax.onInsertComponent).toHaveBeenCalledExactlyOnceWith({
        component,
        statements: ['import A from "a"', 'export const b = 1'],
      });
    });
  });

  it('skips a block component', async () => {
    const syntax = createSyntax();
    const editor = mount(['import A from "a"'], draft);

    editor.update(() => $getRoot().splice(0, 0, [new BlockNode()]), { discrete: true });
    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(getParagraphs(editor)).toEqual(['', 'import A from "a"\nadded']);
    });
  });

  it('leaves the editor as it is if the hook gives nothing new', async () => {
    const syntax = { onInsertComponent: vi.fn(({ statements }) => [...statements]) };
    const editor = mount(['import A from "a"', 'b'], draft);

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(syntax.onInsertComponent).toHaveBeenCalledOnce();
    });
    expect(getParagraphs(editor)).toEqual(['import A from "a"', 'b']);
  });

  it('leaves the editor as it is for a syntax without the hook', async () => {
    const editor = mount(['import A from "a"', 'b'], draft);
    const update = vi.fn();

    editor.registerUpdateListener(update);
    updateStatements({
      syntax: {},
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(getParagraphs(editor)).toEqual(['import A from "a"', 'b']);
  });

  it('adds to the editor of the root field in the same entry and locale', async () => {
    const syntax = createSyntax();
    const other = { id: 'b' };
    const editors = [mount(['c'], draft), mount(['c'], other)];

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (other),
      locale: 'en',
      keyPath: 'body:c1:text',
    });
    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'fr',
      keyPath: 'body',
    });
    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'other',
    });
    await vi.waitFor(() => {
      expect(getParagraphs(editors[1])).toEqual(['added', 'c']);
    });
    expect(getParagraphs(editors[0])).toEqual(['c']);
    expect(syntax.onInsertComponent).toHaveBeenCalledOnce();
  });

  it.each([
    ['adds blocks after the last one', ['import A from "a"', 'b'], ['x', 'y'], ['x', 'y', 'b']],
    ['removes the blocks left out', ['import A from "a"', 'export const b = 1', 'c'], [], ['c']],
    ['adds several blocks to the top', ['a'], ['x', 'y'], ['x', 'y', 'a']],
  ])('%s', async (_label, paragraphs, sources, result) => {
    const syntax = { onInsertComponent: vi.fn(() => sources) };
    const editor = mount(paragraphs, draft);

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(getParagraphs(editor)).toEqual(result);
    });
  });

  it('keeps the rest of a paragraph whose statements are removed', async () => {
    const syntax = { onInsertComponent: vi.fn(() => []) };
    const editor = mount(['import A from "a"'], draft);

    editor.update(
      () => {
        /** @type {any} */ ($getRoot().getFirstChild()).append($createTextNode('b'));
      },
      { discrete: true },
    );
    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(getParagraphs(editor)).toEqual(['b']);
    });
  });

  it('changes nothing if the hook of the syntax throws an error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const syntax = {
      onInsertComponent: vi.fn(() => {
        throw new Error('Broken');
      }),
    };

    const editor = mount(['Hello'], draft);

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledOnce();
    });
    expect(getParagraphs(editor)).toEqual(['Hello']);
    error.mockRestore();
  });

  it('ignores a result of the hook that isn’t all strings', async () => {
    const syntax = { onInsertComponent: vi.fn(() => /** @type {any} */ ([undefined, 'added'])) };
    const editor = mount(['Hello'], draft);

    updateStatements({
      syntax,
      component,
      draft: /** @type {any} */ (draft),
      locale: 'en',
      keyPath: 'body',
    });
    await vi.waitFor(() => {
      expect(syntax.onInsertComponent).toHaveBeenCalledOnce();
    });
    expect(getParagraphs(editor)).toEqual(['Hello']);
  });
});
