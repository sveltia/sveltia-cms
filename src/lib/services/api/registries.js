import { SvelteMap } from 'svelte/reactivity';

/**
 * @import { CustomFileFormat, CustomPage } from '$lib/types/private';
 * @import {
 * AppEventListener,
 * CustomFieldControl,
 * CustomFieldDefault,
 * CustomFieldPreview,
 * CustomFieldSchema,
 * CustomFieldSummary,
 * CustomPreviewTemplate,
 * CustomEditorComponentDefinition,
 * EditorSyntax,
 * StringTransformer,
 * CustomValidator,
 * CustomDefaultValueProvider,
 * CustomEntrySummary,
 * } from '$lib/types/public';
 */

/**
 * Custom components registered using the `CMS.registerEditorComponent` API.
 * @type {Map<string, CustomEditorComponentDefinition>}
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 */
export const customComponentRegistry = new Map();

/**
 * Custom pages registered with the `CMS.registerCustomPage` API. Unlike the other registries, it’s
 * reactive, as the global toolbar lists the pages, and a page can be registered after the app has
 * been mounted.
 * @type {SvelteMap<string, CustomPage>}
 * @see https://sveltiacms.app/docs/api/custom-pages
 */
export const customPageRegistry = new SvelteMap();

/**
 * Custom entry summary components registered with the `CMS.registerEntrySummary` API, keyed by the
 * collection name. It’s reactive, as a component can be registered after the entry list has been
 * rendered.
 * @type {SvelteMap<string, CustomEntrySummary>}
 * @see https://sveltiacms.app/docs/api/entry-summaries
 */
export const customEntrySummaryRegistry = new SvelteMap();

/**
 * Custom field types registered using the `CMS.registerField` API.
 * @type {Map<string, { control: CustomFieldControl | string, preview?: CustomFieldPreview,
 * summary?: CustomFieldSummary, schema?: CustomFieldSchema, default?: CustomFieldDefault }>}
 * @see https://decapcms.org/docs/custom-widgets/#registerwidget
 * @see https://sveltiacms.app/docs/api/field-types
 */
export const customFieldTypeRegistry = new Map();

/**
 * Custom file formats registered using the `CMS.registerFileFormat` API.
 * @type {Map<string, CustomFileFormat>}
 * @see https://decapcms.org/docs/custom-formatters/
 * @see https://sveltiacms.app/docs/api/file-formats
 */
export const customFileFormatRegistry = new Map();

/**
 * Syntaxes registered using the `CMS.registerEditorSyntax` API, which the rich text editor keeps
 * intact. The name is the one given to the `format` option of a RichText field.
 * @type {Map<string, EditorSyntax & { name: string }>}
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */
export const customEditorSyntaxRegistry = new Map();

/**
 * Custom entry preview stylesheets registered with the `CMS.registerPreviewStyle` API, each with
 * the collection and file it’s limited to, if any.
 * @type {Set<{ url: string, collection?: string, file?: string }>}
 * @see https://decapcms.org/docs/customization/#registerpreviewstyle
 * @see https://sveltiacms.app/docs/api/preview-styles
 */
export const customPreviewStyleRegistry = new Set();

/**
 * Custom entry preview templates registered with the `CMS.registerPreviewTemplate` API.
 * @type {Map<string, CustomPreviewTemplate>}
 * @see https://decapcms.org/docs/customization/#registerpreviewtemplate
 * @see https://sveltiacms.app/docs/api/preview-templates
 */
export const customPreviewTemplateRegistry = new Map();

/**
 * Custom string transformations registered with the `CMS.registerStringTransformation` API.
 * @type {Map<string, StringTransformer>}
 * @see https://sveltiacms.app/docs/api/string-transformations
 */
export const customStringTransformationRegistry = new Map();

/**
 * Custom event listeners registered with the `CMS.registerEventListener` API.
 * @type {Set<AppEventListener>}
 * @see https://decapcms.org/docs/registering-events/
 * @see https://sveltiacms.app/docs/api/events
 */
export const eventHookRegistry = new Set();

/**
 * Validators registered with the `CMS.registerValidator` API, in the order of registration.
 * @type {Set<CustomValidator>}
 * @see https://sveltiacms.app/docs/api/validators
 */
export const validatorRegistry = new Set();

/**
 * Default value providers registered with the `CMS.registerDefaultValueProvider` API, in the order
 * of registration.
 * @type {Set<CustomDefaultValueProvider>}
 * @see https://sveltiacms.app/docs/api/default-values
 */
export const defaultValueProviderRegistry = new Set();
