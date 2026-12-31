import { IMPORT_UPDATE_TAG } from '@sveltia/ui';
import {
  $hasUpdateTag,
  $createTextNode as createTextNode,
  DecoratorNode,
  getNearestEditorFromDOMNode,
  $getNodeByKey as getNodeByKey,
  HISTORY_MERGE_TAG,
  SKIP_DOM_SELECTION_TAG,
  UNDO_COMMAND,
} from 'lexical';
import { flushSync, mount, tick, unmount } from 'svelte';

import EditorComponent from '$lib/components/contents/details/fields/rich-text/editor-component.svelte';
import InlinePatternComponent from '$lib/components/contents/details/fields/rich-text/inline-pattern-component.svelte';
import MoreTagComponent from '$lib/components/contents/details/fields/rich-text/more-tag-component.svelte';
import { createPastedElementImporter } from '$lib/services/contents/fields/rich-text/components/dom-import';
import { isImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
import {
  restoreImageCaption,
  sanitizeImageCaption,
} from '$lib/services/contents/fields/rich-text/components/image-caption';
import { followNodeSelection } from '$lib/services/contents/fields/rich-text/components/node-selection';
import { getPropsFromElement } from '$lib/services/contents/fields/rich-text/components/props';
import {
  getSelectorTagNames,
  isInlineComponentDef,
  normalizeProps,
  supportsHTML,
} from '$lib/services/contents/fields/rich-text/components/utils';
import { getInitialComponentValues } from '$lib/services/contents/fields/rich-text/components/values';

/**
 * @import {
 * DOMConversion,
 * DOMConversionMap,
 * DOMConversionOutput,
 * DOMExportOutput,
 * EditorConfig,
 * LexicalEditor,
 * NodeKey,
 * SerializedLexicalNode,
 * } from 'lexical';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { EditorComponentInsertContext } from '$lib/types/public';
 */

/**
 * Mounted components, keyed by their element, so a node can hand the latest data to its component
 * in `updateDOM()`, which only receives the element.
 * @type {WeakMap<HTMLElement, {
 * setValues: (values: Record<string, any>, options?: { reported?: boolean }) => void
 * }>}
 */
const mountedComponents = new WeakMap();
/**
 * Tag of an update that gives a node the values its component has reported, so they can be told
 * from a change the component doesn’t know, e.g. an undo.
 */
const REPORTED_VALUES_TAG = 'sveltia-cms-reported-values';

/**
 * Dynamically create a custom {@link DecoratorNode} class.
 * @param {ResolvedEditorComponentDefinition} componentDef Component definition passed with the
 * `CMS.registerEditorComponent()` API.
 * @returns {any} Custom node class.
 */
export const createCustomNodeClass = (componentDef) => {
  const {
    id: componentName,
    label,
    collapsed,
    mode,
    summary,
    thumbnail,
    fields,
    _fieldGroups: fieldGroups,
    toBlock,
    toPreview,
    htmlSelector,
    toBlockHTML,
    onInsert: onInsertFields,
    inlinePattern,
    tag,
    divider,
  } = componentDef;

  const inline = isInlineComponentDef(componentDef);
  const htmlSupported = supportsHTML(componentDef);
  // A pattern-based inline component has no fields to fill in from a pasted element, and the name
  // of a tag can be that of an unrelated HTML element, like `Button`, so neither is ever
  // imported from one
  const guessElement = !htmlSupported && !inlinePattern && !tag;

  // The selector has been validated when the component was registered
  const htmlTagNames = htmlSupported
    ? /** @type {string[]} */ (getSelectorTagNames(/** @type {string} */ (htmlSelector)))
    : [];

  // Without the HTML syntax, guess the element from the preview to convert a pasted element
  const pastedElementImporter = guessElement
    ? createPastedElementImporter(componentDef)
    : undefined;

  /**
   * Generic custom node.
   * @augments {DecoratorNode<null>}
   * @see https://lexical.dev/docs/concepts/nodes#extending-decoratornode
   * @see https://github.com/facebook/lexical/blob/main/packages/lexical-playground/src/nodes/ImageNode.tsx
   */
  class CustomNode extends DecoratorNode {
    /**
     * Field properties.
     * @type {Record<string, any> | undefined}
     */
    __props;

    /**
     * Content that was selected when a component with the `onInsert` option was inserted from the
     * toolbar. A pattern-based inline component replaces it once `onInsert` has returned its
     * data. It’s only set on the node created for the insertion, and not copied to a clone, so
     * `onInsert` is called once.
     * @type {EditorComponentInsertContext | undefined}
     */
    __replacedContent;

    /**
     * Source a component written as a tag has been read from, so it can be written back as
     * it was; see `createTransformer()`.
     * @type {string | undefined}
     */
    __source;

    /**
     * Create a new {@link CustomNode} instance.
     * @param {Record<string, any>} [props] Field properties.
     * @param {NodeKey} [key] Node key.
     */
    constructor(props, key) {
      super(key);
      this.__props = props;
    }

    /**
     * Get the node type.
     * @returns {string} Type.
     */
    static getType() {
      return componentName;
    }

    /**
     * Whether the node is an inline node.
     * @returns {boolean} Result.
     */
    isInline() {
      return inline;
    }

    /**
     * Clone the given node.
     * @param {CustomNode} node Node.
     * @returns {CustomNode} New node.
     */
    static clone(node) {
      const clone = new CustomNode(node.__props, node.__key);

      clone.__source = node.__source;

      return clone;
    }

    /**
     * Import JSON, as exported by {@link exportJSON}, e.g. when a component is pasted or moved by
     * dragging. The base `updateFromJSON()` only restores Lexical’s own node state, so the field
     * properties are read here.
     * @param {SerializedLexicalNode & { props?: Record<string, any>, source?: string }}
     * serializedNode Input.
     * @returns {CustomNode} New node.
     */
    static importJSON(serializedNode) {
      const { source } = serializedNode;
      let { props } = serializedNode;

      // The caption of an image is HTML, which is written as is
      if (isImageComponentId(componentName) && props?.caption !== undefined) {
        props = { ...props, caption: sanitizeImageCaption(props.caption) };
      }

      const node = new CustomNode(props);

      // The data can come from anywhere through the clipboard, and only reading a tag
      // loses nothing, so no other component can have a source
      node.__source = tag && typeof source === 'string' ? source : undefined;

      return node.updateFromJSON(serializedNode);
    }

    /**
     * Export the node as JSON. The field properties are kept under a key of their own, so a field
     * named `type` or `version` doesn’t clash with Lexical’s keys.
     * @returns {SerializedLexicalNode & { props: Record<string, any>, source?: string }} Output.
     */
    exportJSON() {
      return {
        props: normalizeProps(this.__props ?? {}),
        source: this.__source,
        type: componentName,
        version: 1,
      };
    }

    /**
     * Create a DOM node.
     * @param {EditorConfig} [_config] Editor configuration.
     * @param {LexicalEditor} [lexicalEditor] Editor rendering the node. The reconciler passes it,
     * but {@link exportDOM} doesn’t.
     * @returns {HTMLElement} New element.
     */
    createDOM(_config, lexicalEditor) {
      // Only a node the user has just added, e.g. with the toolbar or a paste, takes the focus. A
      // node rendered when the editor loads a value, or when the editor is attached to its root
      // element and renders the existing content again, doesn’t, as the focus would move away from
      // where the user is and the editor would scroll to the component. The former update is
      // tagged as an import, the latter as a history merge. The update tags can only be read now,
      // while the reconciler is running
      const isAddedByUser =
        !!lexicalEditor && !$hasUpdateTag(IMPORT_UPDATE_TAG) && !$hasUpdateTag(HISTORY_MERGE_TAG);

      const { __replacedContent: replacedContent } = this;
      /** @type {HTMLElement} */
      let wrapper;
      /** @type {LexicalEditor | null} */
      let editor = null;
      /** @type {{ getElement: () => HTMLElement | undefined }} */
      let component;
      /** @type {(() => void) | undefined} */
      let stopFollowingSelection;
      let destroyed = false;

      /**
       * Unmount the component exactly once, regardless of how many times cleanup is triggered.
       */
      const cleanup = () => {
        /* v8 ignore next */
        if (destroyed) {
          return;
        }

        destroyed = true;
        stopFollowingSelection?.();
        unmount(component);
      };

      /**
       * Undo the insertion of a new component that has been cancelled in the dialog mode. Such a
       * component hasn’t changed the document since it was inserted. Unlike a removal, this brings
       * back the text the component has replaced, along with the selection and the paragraph it
       * split.
       * @returns {boolean} Whether the insertion has been undone. It hasn’t if there is no history
       * to undo, which leaves the component to be removed.
       */
      const cancelInsertion = () => {
        if (!editor) {
          return false;
        }

        const key = this.getKey();

        editor.dispatchCommand(UNDO_COMMAND, undefined);

        // `read()` commits the undone state first
        if (editor.read(() => getNodeByKey(key))) {
          return false;
        }

        cleanup();
        editor.focus();

        return true;
      };

      /**
       * Custom `Change` event handler. An `update` event gives the node new values, while a
       * `remove` event removes it, or undoes its insertion if the detail is `{ cancelled: true }`,
       * which brings back the text it has replaced. Only send that for a component that hasn’t
       * changed the document since it was inserted, as the last change in the history is undone.
       * @param {CustomEvent} event `Change` event.
       */
      const onChange = async ({ type, detail }) => {
        await tick();

        editor ??= getNearestEditorFromDOMNode(wrapper);

        if (type === 'remove' && detail?.cancelled && cancelInsertion()) {
          return;
        }

        // Save the currently focused element and selection to restore after the update, in case
        // the parent Lexical editor takes the focus while updating the node.
        const { activeElement } = document;
        const activeEl = /** @type {HTMLElement | null} */ (activeElement);

        const selection = activeEl?.matches('[contenteditable="true"]')
          ? window.getSelection()
          : null;

        const selectionRange =
          selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;

        editor?.update(
          () => {
            if (type === 'update') {
              try {
                this.getWritable().__props = detail;
              } catch {
                //
              }
            }

            if (type === 'remove') {
              cleanup();

              // A divider is removed like a line of text, leaving the caret where it was
              if (divider) {
                this.selectPrevious();
              }

              this.remove();
            }
          },
          {
            discrete: true,
            // Leave the DOM selection alone while the component is edited. The parent editor
            // would otherwise move it back to its own selection, if the user selected something in
            // the parent before, and scroll to it
            tag: type === 'update' ? [SKIP_DOM_SELECTION_TAG, REPORTED_VALUES_TAG] : undefined,
            /**
             * Restore focus and selection after the Lexical update completes.
             */
            onUpdate: () => {
              if (divider && type === 'remove') {
                editor?.focus();
              } else if (activeEl && document.body.contains(activeEl)) {
                // Don’t scroll to the element, e.g. a nested rich text editor taller than the
                // pane, whose top would be brought into view whenever the user pauses typing
                activeEl.focus({ preventScroll: true });

                if (selectionRange && selection) {
                  selection.removeAllRanges();
                  selection.addRange(selectionRange);
                }
              }
            },
          },
        );
      };

      /**
       * Get the data of a new pattern-based inline component with its `onInsert` function, then
       * fill in the component, or restore the text it has replaced if the insertion is cancelled.
       * The update is merged into the insertion in the history, so the whole insertion is undone at
       * once.
       * @param {EditorComponentInsertContext} context Content the component has replaced.
       */
      const insertInlineComponent = async (context) => {
        const { selectedText } = context;
        /** @type {unknown} */
        let data;

        try {
          // The content is only remembered for a component with the function
          const { onInsert } = /** @type {Required<NonNullable<typeof inlinePattern>>} */ (
            inlinePattern
          );

          data = await onInsert(context);
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error(error);
        }

        editor ??= getNearestEditorFromDOMNode(wrapper);

        editor?.update(
          () => {
            const node = /** @type {CustomNode | null} */ (getNodeByKey(this.getKey()));

            // A component removed while waiting takes its element out of the editor, which then
            // isn’t found above, so this is only a safeguard
            /* v8 ignore next 3 */
            if (!node) {
              return;
            }

            if (data && typeof data === 'object') {
              node.getWritable().__props = /** @type {Record<string, any>} */ (data);
              node.selectNext(0, 0);
            } else if (selectedText) {
              const textNode = createTextNode(selectedText);

              node.replace(textNode);
              textNode.select(0, selectedText.length);
            } else {
              node.selectPrevious();
              node.remove();
            }
          },
          { discrete: true, tag: HISTORY_MERGE_TAG },
        );

        // `onInsert` may have opened a dialog, which has taken the focus
        editor?.focus();
      };

      const target = document.createElement('div');
      // Every component takes these. `getComponentDef()` falls back to the registered name if the
      // label is omitted
      const commonProps = { componentName, label: /** @type {string} */ (label), onChange };

      if (divider) {
        component = mount(MoreTagComponent, { target, props: commonProps });
      } else if (inlinePattern) {
        component = mount(InlinePatternComponent, {
          target,
          props: {
            ...commonProps,
            toPreview,
            // The resolved definition holds the component’s `toInline` function as `toBlock`
            toInline: toBlock,
            onEdit: inlinePattern.onEdit,
            values: this.__props,
          },
        });
      } else {
        component = mount(EditorComponent, {
          target,
          props: {
            ...commonProps,
            collapsed,
            mode,
            inline,
            summary,
            thumbnail,
            fields,
            fieldGroups,
            values: this.__props,
            // A field-based component inserted from the toolbar with the `onInsert` option starts
            // with the values the function returns for the selected content it has replaced
            initialValues:
              isAddedByUser && replacedContent
                ? getInitialComponentValues(onInsertFields, replacedContent)
                : undefined,
          },
        });
      }

      // Wait for the component to be mounted
      // @see https://svelte.dev/docs/svelte/v5-migration-guide#Components-are-no-longer-classes
      flushSync();

      wrapper = /** @type {HTMLElement} */ (component.getElement());

      mountedComponents.set(wrapper, /** @type {any} */ (component));

      // A divider has nothing that shows a caret, so show when the node itself is selected
      if (divider && lexicalEditor) {
        stopFollowingSelection = followNodeSelection({
          editor: lexicalEditor,
          key: this.getKey(),
          element: wrapper,
        });
      }

      window.requestAnimationFrame(() => {
        // Lexical inserts the element as soon as it’s created, so one that’s still detached won’t
        // ever be rendered, e.g. an element exported to copy the node to the clipboard, or a node
        // removed right after it was created
        const root = wrapper.isConnected ? wrapper.closest('[data-lexical-editor]') : null;

        if (!root) {
          cleanup();

          return;
        }

        if (inlinePattern) {
          // A pattern-based inline component leaves the caret in the text after it, where Lexical
          // has put it. One inserted from the toolbar with the `onInsert` option gets its data now
          if (isAddedByUser && replacedContent) {
            insertInlineComponent(replacedContent);
          }
        } else if (isAddedByUser && wrapper.closest('[role="textbox"][aria-readonly="false"]')) {
          if (divider) {
            // There is nothing to edit in a divider, so leave the caret in the paragraph after it,
            // where it has been put by the insertion, and keep on typing there
            getNearestEditorFromDOMNode(wrapper)?.focus();
          } else {
            // Focus the wrapper of a new component if the parent field is editable. This is
            // necessary because `i18n: duplicate` field is rendered as a read-only textbox in
            // non-default locales, which may steal focus from the wrapper of the default locale
            wrapper.focus();
          }
        }

        // Clean up when the parent field is unmounted (e.g. navigating away).
        wrapper.closest('.field')?.addEventListener('Unmount', cleanup, { once: true });

        // Clean up when the Lexical node is removed directly (e.g. keyboard Delete, undo) without
        // going through onChange. Lexical has no destroyDOM() hook, so watch the DOM. The whole
        // editor is watched rather than the parent element: an inline component sits in a
        // paragraph, which can be removed along with it while its own children stay untouched.
        // A component left mounted would keep writing its field values to the draft, where they
        // would fail validation with no field to show the errors in
        const observer = new MutationObserver(() => {
          if (!wrapper.isConnected) {
            cleanup();
            observer.disconnect();
          }
        });

        observer.observe(root, { childList: true, subtree: true });
      });

      return wrapper;
    }

    /**
     * Export the node as a DOM node: the HTML written with the `toBlockHTML` option, which is saved
     * in a RichText field with the `html` format, and copied to the clipboard in any field. Without
     * the option, the component’s editor UI is exported instead.
     * @returns {DOMExportOutput} Output.
     */
    exportDOM() {
      if (!toBlockHTML) {
        return { element: this.createDOM() };
      }

      const output = /** @type {unknown} */ (toBlockHTML(normalizeProps(this.__props ?? {})));

      if (output && typeof output === 'object') {
        return { element: /** @type {HTMLElement} */ (output) };
      }

      const template = document.createElement('template');

      // Anything other than a string, e.g. `undefined` for an empty component, exports nothing
      template.innerHTML = typeof output === 'string' ? output : '';

      return { element: template.content };
    }

    /**
     * Import a DOM node. With the `htmlSelector` option, an element the selector matches is
     * converted to the component, e.g. when HTML is loaded in a RichText field with the `html`
     * format or pasted to the editor. Otherwise, a pasted element of the type the preview renders
     * is.
     * @returns {DOMConversionMap} Conversion map.
     */
    static importDOM() {
      /** @type {DOMConversionMap} */
      const conversionMap = {};

      /**
       * Create a conversion map item.
       * @param {(element: HTMLElement) => Record<string, any> | null | undefined} getProps Function
       * to get the component props from an element.
       * @param {0 | 1 | 2 | 3 | 4} priority Conversion priority.
       * @returns {(element: HTMLElement) => DOMConversion | null} Function returning the
       * conversion, or `null` if the element is not an instance of the component.
       */
      const createConverter = (getProps, priority) => (element) => {
        const props = getProps(element);

        if (!props) {
          return null;
        }

        return {
          /**
           * Conversion.
           * @returns {DOMConversionOutput} Output.
           */
          conversion: () => ({
            // HTML content being loaded is written back as elements, so the caption can be shown as
            // it is, unlike that of a pasted image
            node: new CustomNode(
              isImageComponentId(componentName) && props.caption && $hasUpdateTag(IMPORT_UPDATE_TAG)
                ? { ...props, caption: restoreImageCaption(props.caption) }
                : props,
            ),
            // The content of the element is part of the component
            // eslint-disable-next-line jsdoc/require-jsdoc
            after: () => [],
          }),
          priority,
        };
      };

      if (htmlSupported) {
        htmlTagNames.forEach((name) => {
          conversionMap[name] = createConverter(
            (element) => getPropsFromElement(componentDef, element),
            // Take priority over Lexical’s own conversions, e.g. a link
            4,
          );
        });

        return conversionMap;
      }

      if (pastedElementImporter) {
        const { tagName, getProps } = pastedElementImporter;

        conversionMap[tagName] = createConverter(getProps, 3);
      }

      return conversionMap;
    }

    /**
     * Update the DOM. A component shows the data of the latest node, which changes when a field is
     * edited, `onInsert` or `onEdit` returns data, or the change is undone or redone; the element
     * is kept, and the component is told about the data instead.
     * @param {CustomNode} prevNode Previous version of the node.
     * @param {HTMLElement} dom Element created with {@link createDOM}.
     * @returns {boolean} Whether to create the element again, which is never needed.
     */
    updateDOM(prevNode, dom) {
      if (prevNode.__props !== this.__props) {
        mountedComponents
          .get(dom)
          ?.setValues(this.__props ?? {}, { reported: $hasUpdateTag(REPORTED_VALUES_TAG) });
      }

      return false;
    }
  }

  return CustomNode;
};
