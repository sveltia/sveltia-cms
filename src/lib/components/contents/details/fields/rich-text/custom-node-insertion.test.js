// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable jsdoc/require-jsdoc */

import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $insertNodes,
  createEditor,
  UNDO_COMMAND,
} from 'lexical';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLexicalNodeFeatures } from '$lib/components/contents/details/fields/rich-text/custom-node-features';

const { mounted, InlinePatternComponent } = vi.hoisted(() => ({
  /** @type {{ component: any, props: Record<string, any>, setValues: any }[]} */
  mounted: [],
  InlinePatternComponent: vi.fn(),
}));

vi.mock('svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  flushSync: vi.fn(),
  mount: vi.fn((component, { props }) => {
    const element = document.createElement('span');
    const setValues = vi.fn();

    mounted.push({ component, props, setValues });

    return { getElement: () => element, setValues };
  }),
  unmount: vi.fn(),
}));

vi.mock('$lib/components/contents/details/fields/rich-text/editor-component.svelte', () => ({
  default: vi.fn(),
}));

vi.mock(
  '$lib/components/contents/details/fields/rich-text/inline-pattern-component.svelte',
  () => ({ default: InlinePatternComponent }),
);

/**
 * Get the Markdown of the selected content, standing in for the function the editor gives. The text
 * is always bold.
 * @returns {string} Markdown.
 */
const getSelectedMarkdown = () => {
  const text = $getSelection()?.getTextContent();

  return text ? `**${text}**` : '';
};

/**
 * Create a resolved wikilink component definition.
 * @param {Record<string, any>} [inlinePattern] Inline options.
 * @returns {any} Definition.
 */
const createDef = (inlinePattern = {}) => ({
  id: `x-wikilink-${Math.random().toString(36).slice(2)}`,
  label: 'Wikilink',
  fields: [],
  pattern: /\[\[(?<page>[^\]]+)\]\]/,
  toBlock: ({ page = '' }) => `[[${page}]]`,
  toPreview: ({ page = '' }) => `<a>${page}</a>`,
  inlinePattern: { trigger: '[[', ...inlinePattern },
});

describe('component node inserted from the toolbar', () => {
  /** @type {HTMLElement} */
  let rootElement;

  beforeEach(() => {
    mounted.length = 0;
    rootElement = document.createElement('div');
    rootElement.contentEditable = 'true';
    document.body.append(rootElement);
  });

  afterEach(() => {
    rootElement.remove();
  });

  /**
   * Create an editor with a paragraph, select part of it, then insert a new component like the
   * toolbar does.
   * @param {any} componentDef Definition.
   * @param {[number, number]} range Selected range in `Hello world`.
   * @param {object} [options] Options.
   * @param {boolean} [options.history] Whether to undo the insertion with `UNDO_COMMAND`, like
   * the history of the editor does.
   * @returns {{ editor: any, features: any }} Editor and node features.
   */
  const insert = (componentDef, [start, end], { history = false } = {}) => {
    const features = createLexicalNodeFeatures(componentDef);

    const editor = createEditor({
      nodes: [features.node],
      onError: (error) => {
        throw error;
      },
    });

    editor.setRootElement(rootElement);
    editor.update(
      () => {
        const text = $createTextNode('Hello world');

        $getRoot().clear().append($createParagraphNode().append(text));
        text.select(start, end);
      },
      { discrete: true, tag: 'history-merge' },
    );

    if (history) {
      const stateBeforeInsertion = editor.getEditorState();

      editor.registerCommand(
        UNDO_COMMAND,
        () => {
          editor.setEditorState(stateBeforeInsertion, { tag: 'historic' });

          return true;
        },
        0,
      );
    }

    editor.update(
      () => {
        $insertNodes([features.createNode(undefined, { getSelectedMarkdown })]);
      },
      { discrete: true },
    );

    return { editor, features };
  };

  /**
   * Get the text and component data of the paragraph.
   * @param {any} editor Editor.
   * @returns {{ text: string, props: any[], selection: string }} Content.
   */
  const read = (editor) =>
    editor.getEditorState().read(() => {
      const paragraph = $getRoot().getFirstChild();

      return {
        text: paragraph.getTextContent(),
        props: paragraph
          .getChildren()
          .filter((node) => node.getType().startsWith('x-'))
          .map((node) => node.__props),
        selection: $getSelection()?.getTextContent() ?? '',
      };
    });

  describe('pattern-based inline component', () => {
    it('should mount the inline component with the preview and edit options', () => {
      const onEdit = vi.fn();

      insert(createDef({ onEdit }), [6, 6]);

      expect(mounted).toHaveLength(1);
      expect(mounted[0].component).toBe(InlinePatternComponent);
      expect(mounted[0].props).toMatchObject({ label: 'Wikilink', onEdit, values: undefined });
      expect(typeof mounted[0].props.toPreview).toBe('function');
      expect(typeof mounted[0].props.toInline).toBe('function');
    });

    it('should fill in the component with the data `onInsert` returns', async () => {
      const onInsert = vi.fn(async () => ({ page: 'World' }));
      const { editor } = insert(createDef({ onInsert }), [6, 11]);

      await vi.waitFor(() => {
        expect(read(editor).props).toEqual([{ page: 'World' }]);
      });

      expect(onInsert).toHaveBeenCalledExactlyOnceWith({
        selectedText: 'world',
        selectedMarkdown: '**world**',
      });
      expect(mounted[0].setValues).toHaveBeenCalledWith({ page: 'World' }, { reported: false });
    });

    it('should show the data of the latest node, e.g. once a change is undone', async () => {
      const { editor } = insert(createDef(), [6, 6]);

      editor.update(
        () => {
          const node = $getRoot()
            .getFirstChild()
            .getChildren()
            .find((child) => child.getType().startsWith('x-wikilink'));

          node.getWritable().__props = { page: 'Undone' };
        },
        { discrete: true },
      );

      expect(mounted[0].setValues).toHaveBeenCalledExactlyOnceWith(
        { page: 'Undone' },
        { reported: false },
      );
    });

    it('should show empty data once a change is undone back to a component without data', () => {
      const { editor } = insert(createDef(), [6, 6]);

      /**
       * Set the data of the component node.
       * @param {Record<string, any> | undefined} props Data.
       */
      const setProps = (props) => {
        editor.update(
          () => {
            const node = $getRoot()
              .getFirstChild()
              .getChildren()
              .find((child) => child.getType().startsWith('x-wikilink'));

            node.getWritable().__props = props;
          },
          { discrete: true },
        );
      };

      setProps({ page: 'Edited' });
      setProps(undefined);

      expect(mounted[0].setValues).toHaveBeenLastCalledWith({}, { reported: false });
    });

    it('should restore the selected text if `onInsert` cancels the insertion', async () => {
      const onInsert = vi.fn(async () => null);
      const { editor } = insert(createDef({ onInsert }), [6, 11]);

      await vi.waitFor(() => {
        expect(read(editor)).toEqual({ text: 'Hello world', props: [], selection: 'world' });
      });
    });

    it('should restore the selected text if `onInsert` throws', async () => {
      const error = new Error('Failed');
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { editor } = insert(createDef({ onInsert: () => Promise.reject(error) }), [0, 5]);

      await vi.waitFor(() => {
        expect(read(editor)).toMatchObject({ text: 'Hello world', props: [] });
      });

      expect(consoleError).toHaveBeenCalledWith(error);
      consoleError.mockRestore();
    });

    it('should remove the component if the insertion is cancelled without a selection', async () => {
      const onInsert = vi.fn(async () => undefined);
      const { editor } = insert(createDef({ onInsert }), [6, 6]);

      await vi.waitFor(() => {
        expect(onInsert).toHaveBeenCalledWith({ selectedText: '', selectedMarkdown: '' });
      });
      await vi.waitFor(() => {
        expect(read(editor)).toMatchObject({ text: 'Hello world', props: [] });
      });
    });

    it('should leave a component removed while `onInsert` is pending alone', async () => {
      /** @type {any} */
      let resolve;

      const onInsert = vi.fn(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      );

      const { editor } = insert(createDef({ onInsert }), [6, 11]);

      await vi.waitFor(() => {
        expect(onInsert).toHaveBeenCalled();
      });

      editor.update(
        () => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append($createTextNode('Other')));
        },
        { discrete: true },
      );
      resolve({ page: 'World' });
      await new Promise((r) => {
        setTimeout(r, 10);
      });

      expect(read(editor)).toMatchObject({ text: 'Other', props: [] });
      expect(mounted[0].setValues).not.toHaveBeenCalled();
    });

    it('should insert the component with empty data without `onInsert`', async () => {
      const { editor } = insert(createDef(), [6, 11]);

      await new Promise((r) => {
        setTimeout(r, 10);
      });

      // The selected text is replaced, like any other insertion
      expect(read(editor)).toMatchObject({ text: 'Hello ', props: [undefined] });
    });

    it('should not call `onInsert` for a component created with data', async () => {
      const onInsert = vi.fn();
      const features = createLexicalNodeFeatures(createDef({ onInsert }));

      const editor = createEditor({
        nodes: [features.node],
        onError: (error) => {
          throw error;
        },
      });

      editor.setRootElement(rootElement);
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append(features.createNode({ page: 'A' })));
        },
        { discrete: true },
      );
      await new Promise((r) => {
        setTimeout(r, 10);
      });

      expect(onInsert).not.toHaveBeenCalled();
      expect(read(editor).props).toEqual([{ page: 'A' }]);
    });

    it('should remember an empty text for a component created without a selection', () => {
      const features = createLexicalNodeFeatures(createDef({ onInsert: vi.fn() }));
      const editor = createEditor({ nodes: [features.node] });
      let node;

      // E.g. the node created to get the Markdown inserted in the plain text mode
      editor.update(
        () => {
          node = features.createNode();
        },
        { discrete: true },
      );

      expect(node.__replacedContent).toEqual({ selectedText: '', selectedMarkdown: '' });
    });
  });

  describe('field-based component', () => {
    /**
     * Create a resolved field-based component definition.
     * @param {Record<string, any>} [options] Extra options.
     * @returns {any} Definition.
     */
    const createFieldDef = (options = {}) => ({
      id: `x-link-${Math.random().toString(36).slice(2)}`,
      label: 'Link',
      mode: 'dialog',
      fields: [{ name: 'text', widget: 'string' }],
      pattern: /\[(?<text>[^\]]*)\]/,
      toBlock: ({ text = '' }) => `[${text}]`,
      ...options,
    });

    it('should start with the values `onInsert` returns for the selected text', () => {
      const onInsert = vi.fn(({ selectedMarkdown }) => ({ text: selectedMarkdown }));
      const { editor } = insert(createFieldDef({ onInsert }), [6, 11]);

      expect(onInsert).toHaveBeenCalledExactlyOnceWith({
        selectedText: 'world',
        selectedMarkdown: '**world**',
      });
      expect(mounted).toHaveLength(1);
      expect(mounted[0].props).toMatchObject({
        values: undefined,
        initialValues: { text: '**world**' },
      });
      // The component replaces the selected text, and gets its values from the component UI
      expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe('Hello ');
    });

    it('should bring back the replaced text when the insertion is cancelled', async () => {
      const { editor } = insert(createFieldDef(), [6, 11], { history: true });

      expect(read(editor).text).toBe('Hello ');
      await mounted[0].props.onChange({ type: 'remove', detail: { cancelled: true } });
      expect(read(editor)).toEqual({ text: 'Hello world', props: [], selection: 'world' });
    });

    it('should remove the component when there is no insertion to undo', async () => {
      const { editor } = insert(createFieldDef(), [6, 11]);

      await mounted[0].props.onChange({ type: 'remove', detail: { cancelled: true } });
      expect(read(editor).text).toBe('Hello ');
      expect(editor.getEditorState().read(() => $getRoot().getChildrenSize())).toBe(1);
    });

    it('should start without initial values without `onInsert`', () => {
      insert(createFieldDef(), [6, 11]);

      expect(mounted[0].props).toMatchObject({ values: undefined, initialValues: undefined });
    });

    it('should not call `onInsert` for a component created with data', () => {
      const onInsert = vi.fn();
      const features = createLexicalNodeFeatures(createFieldDef({ onInsert }));
      const editor = createEditor({ nodes: [features.node] });

      editor.setRootElement(rootElement);
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append($createParagraphNode().append(features.createNode({ text: 'A' })));
        },
        { discrete: true },
      );

      expect(onInsert).not.toHaveBeenCalled();
      expect(mounted[0].props).toMatchObject({ values: { text: 'A' }, initialValues: undefined });
    });

    it('should not call `onInsert` for a node that isn’t rendered', () => {
      const onInsert = vi.fn();
      const features = createLexicalNodeFeatures(createFieldDef({ onInsert }));
      const editor = createEditor({ nodes: [features.node] });
      let node;

      // E.g. the node created to get the Markdown inserted in the plain text mode
      editor.update(
        () => {
          node = features.createNode();
        },
        { discrete: true },
      );

      expect(node.__replacedContent).toEqual({ selectedText: '', selectedMarkdown: '' });
      expect(onInsert).not.toHaveBeenCalled();
    });
  });
});
