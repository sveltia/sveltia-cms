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

import { addImportStatement, importComponent } from './jsx-import.js';

/**
 * Stand-in for the node of Sveltia UI that holds a piece of MDX syntax.
 */
class MdxNode extends TextNode {
  /**
   * Get the node type.
   * @returns {string} Type.
   */
  static getType() {
    return 'sui-mdx';
  }

  /**
   * Clone the given node.
   * @param {MdxNode} node Node.
   * @returns {MdxNode} New node.
   */
  static clone(node) {
    return new MdxNode(node.__text, node.__key);
  }

  /**
   * Import JSON.
   * @param {any} json JSON.
   * @returns {MdxNode} New node.
   */
  static importJSON(json) {
    return new MdxNode('').updateFromJSON(json);
  }

  /**
   * Check if the node is a block of `import` and `export` statements.
   * @returns {boolean} Result.
   */
  isEsm() {
    return /^(?:import|export)\b/.test(this.getTextContent());
  }
}

vi.mock(import('@sveltia/ui'), async (importOriginal) => ({
  ...(await importOriginal()),
  /**
   * Create a stand-in node.
   * @param {string} source Source.
   * @returns {any} Node.
   */
  $createMdxNode: (source) => new MdxNode(source),
  /**
   * Check if the given node is a stand-in node.
   * @param {any} node Node.
   * @returns {boolean} Result.
   */
  $isMdxNode: (node) => node instanceof MdxNode,
}));

/**
 * Stand-in for the node of a block component, which has no children.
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
}

const STATEMENT = "import Callout from './callout'";

/**
 * Create an editor with the given paragraphs, each with a piece of text or MDX syntax.
 * @param {string[]} paragraphs Paragraphs. One starting with `import`, `export` or `<` is syntax.
 * @returns {import('lexical').LexicalEditor} Editor.
 */
const openEditor = (paragraphs) => {
  const editor = createEditor({
    nodes: [MdxNode, BlockNode],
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
            /^(?:import|export|<)/.test(text) ? new MdxNode(text) : $createTextNode(text),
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

describe('addImportStatement()', () => {
  it.each([
    ['an empty editor', [], [STATEMENT]],
    ['text', ['a'], [STATEMENT, 'a']],
    ['other syntax', ['<a/>'], [STATEMENT, '<a/>']],
    ['other statements', ['import A from "a"', 'b'], [`import A from "a"\n${STATEMENT}`, 'b']],
    ['a similar name', ['import Callouts from "a"'], [`import Callouts from "a"\n${STATEMENT}`]],
    [
      'the name in strings and comments',
      ['import A from "./Callout" // Callout', "export const b = { c: 'Callout' }"],
      [`import A from "./Callout" // Callout\n${STATEMENT}`, "export const b = { c: 'Callout' }"],
    ],
    [
      'the name imported under another one',
      ['import { Callout as Box } from "a"'],
      [`import { Callout as Box } from "a"\n${STATEMENT}`],
    ],
    [
      'the name used for another one',
      ['import * as Callout from "a"'],
      ['import * as Callout from "a"'],
    ],
    ['the name', ['a', 'import { Callout } from "b"'], ['a', 'import { Callout } from "b"']],
  ])('handles %s', (_label, paragraphs, result) => {
    const editor = openEditor(paragraphs);

    editor.update(() => addImportStatement({ name: 'Callout', import: ` ${STATEMENT}\n` }), {
      discrete: true,
    });
    expect(getParagraphs(editor)).toEqual(result);
  });

  it('skips a block component', () => {
    const editor = openEditor(['import A from "a"']);

    editor.update(
      () => {
        $getRoot().splice(0, 0, [new BlockNode()]);
        addImportStatement({ name: 'Callout', import: STATEMENT });
      },
      { discrete: true },
    );
    expect(getParagraphs(editor)).toEqual(['', `import A from "a"\n${STATEMENT}`]);
  });

  it('doesn’t add the same statement twice, even if it doesn’t have the name', () => {
    const editor = openEditor([]);

    editor.update(
      () => {
        addImportStatement({ name: 'my-element', import: "import './my-element.js'" });
        addImportStatement({ name: 'my-element', import: "import './my-element.js'" });
      },
      { discrete: true },
    );
    expect(getParagraphs(editor)).toEqual(["import './my-element.js'"]);
  });

  it('looks for the object of a member, and does nothing without a statement', () => {
    const editor = openEditor(['import { Tabs } from "a"']);

    editor.update(
      () => {
        addImportStatement({ name: 'Tabs.Item', import: 'import { Tabs } from "b"' });
        addImportStatement({ name: 'Other' });
      },
      { discrete: true },
    );
    expect(getParagraphs(editor)).toEqual(['import { Tabs } from "a"']);
  });
});

describe('importComponent()', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('adds the statement to the editor of the root field in the same entry and locale', async () => {
    document.body.innerHTML = ['a', 'b']
      .map((id) => `<div id="${id}" data-locale="en"><div data-key-path="body"><p></p></div></div>`)
      .join('');

    const drafts = ['a', 'b'].map((id) => ({ id }));

    const editors = drafts.map((draft) => {
      const root = /** @type {HTMLElement} */ (document.getElementById(draft.id));
      const editor = openEditor(['c']);

      setEntryDraftRoot(root, /** @type {any} */ ({ current: draft }));
      editor.setRootElement(root.querySelector('p'));

      return editor;
    });

    const args = { jsx: { name: 'Callout', import: STATEMENT }, locale: 'en' };

    importComponent({ ...args, draft: /** @type {any} */ (drafts[1]), keyPath: 'body:c1:text' });
    importComponent({ ...args, draft: /** @type {any} */ (drafts[0]), keyPath: 'other' });
    await vi.waitFor(() => {
      expect(getParagraphs(editors[1])).toEqual([STATEMENT, 'c']);
    });
    expect(getParagraphs(editors[0])).toEqual(['c']);
  });
});
