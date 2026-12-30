/**
 * AI Assistant chats: the conversation the user has with an AI model about an entry.
 */

import { parseAnswer, parsePartialAnswer } from '$lib/services/contents/editor/assistant/answer';
import {
  AttachmentBudget,
  createAttachment,
  getAttachmentContent,
  MAX_ATTACHMENTS,
} from '$lib/services/contents/editor/assistant/attachments';
import { createContext } from '$lib/services/contents/editor/assistant/context';
import {
  applyEdit,
  createEdits,
  getEditState,
  undoEdit,
} from '$lib/services/contents/editor/assistant/edits';
import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
import { getValueLimits } from '$lib/services/contents/editor/assistant/model-limits';
import { getSources } from '$lib/services/contents/editor/assistant/sources';
import {
  getChatStore,
  getOpenChatId,
  openChats,
  readChat,
  writeChat,
} from '$lib/services/contents/editor/assistant/storage';
import {
  isWebSearchOn,
  isWebSearchUnsupported,
  requestWebSearchKey,
} from '$lib/services/contents/editor/assistant/web-search';
import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';
import { complete } from '$lib/services/integrations/ai/client';
import { createWebSearchTool } from '$lib/services/integrations/web-search/tool';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import {
 * Attachment,
 * AttachmentProblem,
 * } from '$lib/services/contents/editor/assistant/attachments';
 * @import { AssistantEdit } from '$lib/services/contents/editor/assistant/edits';
 * @import {
 * AssistantChatKey,
 * AssistantMessage,
 * } from '$lib/services/contents/editor/assistant/storage';
 * @import { UserStore } from '$lib/services/user/user-store';
 * @import {
 * AiMessage,
 * AiModel,
 * AiService,
 * EntryDraft,
 * InternalLocaleCode,
 * WebSearchResult,
 * } from '$lib/types/private';
 */

/**
 * Maximum number of the latest messages sent to the model, so a long chat doesn’t make every
 * request bigger and bigger. The entry itself is always sent in full.
 */
export const MAX_SENT_MESSAGES = 30;

/**
 * Number of the latest messages sent whatever their length: the question, and the exchange before
 * it, which the question is often about.
 */
const MIN_SENT_MESSAGES = 3;
/**
 * Interval between the updates of an answer being received, in milliseconds.
 */
const PARTIAL_ANSWER_INTERVAL = 100;

/**
 * Leave out the oldest messages, so that the others are no longer than a limit in total. An answer
 * holds the whole new value of each field it changes, so a few of them can be very long.
 * @param {AssistantMessage[]} messages Messages.
 * @param {number} maxLength Maximum length of the text of all the messages.
 * @returns {AssistantMessage[]} Latest messages, at least {@link MIN_SENT_MESSAGES} if there are.
 */
const limitLength = (messages, maxLength) => {
  let length = 0;

  const lastLeftOut = messages.findLastIndex(({ text }, index) => {
    length += text.length;

    return length > maxLength && index < messages.length - MIN_SENT_MESSAGES;
  });

  return messages.slice(lastLeftOut + 1);
};

/**
 * Get the messages to send to the model: the latest ones, without the errors and any empty one,
 * which an API can refuse, starting with one of the user’s. Consecutive messages of the same role,
 * e.g. a question whose answer was stopped and the next one, are joined, as some APIs expect the
 * roles to take turns. The attached files are sent along, as far as there’s room for them, from the
 * latest ones.
 * @param {AssistantMessage[]} messages Messages of the chat.
 * @param {object} [options] Options.
 * @param {boolean} [options.vision] Whether the model accepts images.
 * @param {number} [options.maxLength] Maximum length of the text of all the messages, without the
 * attached files. The latest exchange is sent even if it’s longer. Default: no limit.
 * @returns {AiMessage[]} Messages to send.
 */
export const getRequestMessages = (messages, { vision = false, maxLength = Infinity } = {}) => {
  const budget = new AttachmentBudget({ vision });

  const latest = messages
    .filter(({ role, text }) => role !== 'error' && !!text.trim())
    .slice(-MAX_SENT_MESSAGES);

  const sent = limitLength(latest, maxLength)
    .reverse()
    .map(({ role, text, attachments = [] }) => {
      const { images, text: attachedText } = getAttachmentContent(attachments, budget);

      return {
        role: /** @type {AiMessage['role']} */ (role),
        text: attachedText ? `${attachedText}\n\n${text}` : text,
        ...(images.length ? { images } : {}),
      };
    })
    .reverse();

  const start = sent.findIndex(({ role }) => role === 'user');

  return sent.slice(start < 0 ? sent.length : start).reduce((list, message) => {
    const last = list.at(-1);

    if (last?.role === message.role) {
      last.text = `${last.text}\n\n${message.text}`;

      if (message.images) {
        last.images = [...(last.images ?? []), ...message.images];
      }
    } else {
      list.push({ ...message });
    }

    return list;
  }, /** @type {AiMessage[]} */ ([]));
};

/**
 * Chat about an entry. It outlives the editor, so an answer that comes after the entry is closed
 * isn’t lost.
 */
export class AssistantChat {
  /**
   * Key the chat is stored under.
   * @type {AssistantChatKey}
   */
  key;

  /**
   * Messages, from the oldest to the newest.
   * @type {AssistantMessage[]}
   */
  messages = $state([]);

  /**
   * Whether the stored messages have been read.
   */
  loaded = $state(false);

  /**
   * Whether an answer is being waited for.
   */
  pending = $state(false);

  /**
   * Answer being received. It’s updated every now and then rather than each time more of it comes,
   * as rendering a long one takes a while. Empty if there’s none.
   */
  partialAnswer = $state('');

  /**
   * What the model is searching the web for. Empty if it’s not searching.
   * @type {string}
   */
  searchQuery = $state('');

  /**
   * Text the user is writing, kept while the panel is closed.
   */
  input = $state('');

  /**
   * Files attached to the message the user is writing.
   * @type {Attachment[]}
   */
  attachments = $state([]);

  /**
   * Number of files being read.
   */
  reading = $state(0);

  /**
   * File that couldn’t be attached last, and the reason.
   * @type {{ name: string, problem: AttachmentProblem } | undefined}
   */
  attachmentError = $state();

  /**
   * Whether to send the entry along with the messages.
   */
  includeEntry = $state(true);

  /**
   * Store the chat is kept in, which is the one of the user who opened it.
   * @type {UserStore | undefined}
   */
  #store = getChatStore();

  /**
   * Controller of the request in flight, if any.
   * @type {AbortController | undefined}
   */
  #controller;

  /**
   * Initialize a new instance and read its stored messages.
   * @param {AssistantChatKey} key Key the chat is stored under.
   */
  constructor(key) {
    this.key = key;
    this.#load();
  }

  // The following are getters rather than `$derived` fields, which would belong to the component
  // that opens the chat, and wouldn’t be updated anymore once it’s destroyed, while the chat lives
  // on

  /**
   * Whether the attached images can’t be sent, as the selected model doesn’t accept any.
   * @returns {boolean} Result.
   */
  get visionNeeded() {
    return (
      this.attachments.some(({ image }) => !!image) &&
      !assistantModelPreference.getSelected().model.vision
    );
  }

  /**
   * Whether the message can be sent.
   * @returns {boolean} Result.
   */
  get canSend() {
    return (
      this.loaded && !this.pending && !this.reading && !this.visionNeeded && !!this.input.trim()
    );
  }

  /**
   * Read the stored messages.
   */
  async #load() {
    const messages = await readChat(this.key);

    // A message sent in the meantime comes after the stored ones
    this.messages = [...messages, ...this.messages];
    this.loaded = true;
  }

  /**
   * Save the messages.
   */
  async #save() {
    await writeChat(this.key, getSnapshot(this.messages), this.#store);
  }

  /**
   * Add a message.
   * @param {Omit<AssistantMessage, 'id' | 'createdAt'>} message Message.
   */
  #add(message) {
    this.messages.push({ id: crypto.randomUUID(), createdAt: Date.now(), ...message });
  }

  /**
   * Ask the model to answer the conversation.
   * @param {object} args Arguments.
   * @param {EntryDraft} args.draft Entry draft the chat is about.
   * @param {InternalLocaleCode} args.locale Locale being edited.
   * @param {AiService} args.service Service to ask.
   * @param {AiModel} args.model Model to ask.
   * @param {string} args.apiKey API key, which can be empty for a service that takes none.
   * @param {string} [args.searchApiKey] API key of the web search service, given if the model can
   * search the web.
   */
  async #request({ draft, locale, service, model, apiKey, searchApiKey }) {
    const controller = new AbortController();
    /** Answer received so far, which is ahead of the one shown. */
    let answer = '';
    /** @type {ReturnType<typeof globalThis.setTimeout> | undefined} */
    let timer;
    /** @type {WebSearchResult[]} */
    const found = [];

    /**
     * Get the sources to keep with an answer.
     * @param {string} text Answer.
     * @returns {Pick<AssistantMessage, 'sources'>} Property to add to the message, if any.
     */
    const getSourcesProp = (text) => {
      const sources = getSources(found, text);

      return sources.length ? { sources } : {};
    };

    const tools = searchApiKey
      ? [
          createWebSearchTool({
            apiKey: searchApiKey,
            /**
             * Show what is being searched for.
             * @param {string} query Query.
             */
            onSearch: (query) => {
              if (!controller.signal.aborted) {
                this.searchQuery = query;
              }
            },
            /**
             * Keep the results of a search.
             * @param {WebSearchResult[]} results Results.
             */
            onResults: (results) => {
              found.push(...results);

              if (!controller.signal.aborted) {
                this.searchQuery = '';
              }
            },
          }),
        ]
      : undefined;

    this.#controller = controller;
    this.pending = true;
    // Keep the question in case the page is closed before the answer comes
    this.#save();

    try {
      // Let what was just typed reach the draft, which the model is told about
      await awaitPendingFieldUpdates();

      // The entry as it is now, before the user changes it again while waiting
      const baseValues = getSnapshot(draft.currentValues);

      const { systemPrompt, truncatedKeyPaths, canEdit, maxTokens } = createContext({
        draft,
        locale,
        model,
        includeEntry: this.includeEntry,
        webSearch: !!tools,
      });

      const text = await complete({
        service,
        model,
        apiKey,
        systemPrompt,
        messages: getRequestMessages(this.messages, {
          vision: model.vision,
          // As much room as the values of the entry have
          maxLength: getValueLimits(model).maxValuesLength,
        }),
        signal: controller.signal,
        ...(tools ? { tools } : {}),
        ...(maxTokens ? { maxTokens } : {}),
        /**
         * Show the answer received so far.
         * @param {string} receivedText Text.
         */
        onText: (receivedText) => {
          answer = receivedText;

          timer ??= globalThis.setTimeout(() => {
            timer = undefined;
            this.partialAnswer = answer;
          }, PARTIAL_ANSWER_INTERVAL);
        },
      });

      if (!text.trim()) {
        throw new Error('The answer is empty.');
      }

      // The changes stay in the text as well, so the model sees what it has proposed
      const edits = canEdit
        ? createEdits({
            draft,
            locale,
            proposals: parseAnswer(text).proposals,
            baseValues,
            truncatedKeyPaths,
          })
        : [];

      this.#add({
        role: 'assistant',
        text,
        modelName: model.name,
        ...(edits.length ? { edits } : {}),
        ...getSourcesProp(text),
      });
    } catch (ex) {
      // What has been received is kept if the user has stopped the answer, short of the changes,
      // which may not be complete
      const { text } = parsePartialAnswer(answer);

      if (!controller.signal.aborted) {
        this.#add({ role: 'error', text: /** @type {Error} */ (ex).message });
      } else if (text) {
        this.#add({ role: 'assistant', text, modelName: model.name, ...getSourcesProp(text) });
      }
    } finally {
      globalThis.clearTimeout(timer);
      this.partialAnswer = '';
      this.searchQuery = '';
      this.#controller = undefined;
      this.pending = false;
    }

    await this.#save();
  }

  /**
   * Get what a request takes: the model, its API key and, if web search is on, the one of the
   * search service. The user is asked for the keys there are none of.
   * @param {EntryDraft} draft Entry draft the chat is about.
   * @returns {Promise<{ service: AiService, model: AiModel, apiKey: string,
   * searchApiKey?: string } | undefined>} Selection, or `undefined` if the user has cancelled, or
   * the selected model can’t search the web while it’s on.
   */
  async #getSelection(draft) {
    if (isWebSearchUnsupported(draft)) {
      return undefined;
    }

    const selection = await assistantModelPreference.request();

    // The user may have selected another model along with the key
    if (!selection || isWebSearchUnsupported(draft)) {
      return undefined;
    }

    if (!isWebSearchOn(draft)) {
      return selection;
    }

    const searchApiKey = await requestWebSearchKey();

    return searchApiKey ? { ...selection, searchApiKey } : undefined;
  }

  /**
   * Send the text the user has written. The user is asked for an API key first if there’s none.
   * @param {object} args Arguments.
   * @param {EntryDraft} args.draft Entry draft the chat is about.
   * @param {InternalLocaleCode} args.locale Locale being edited.
   */
  async send({ draft, locale }) {
    const text = this.input.trim();

    if (!this.canSend) {
      return;
    }

    const selection = await this.#getSelection(draft);

    // The user may have sent it in the meantime, e.g. with a double click, or selected a model that
    // doesn’t accept the attached images along with the key
    if (!selection || !this.canSend || this.input.trim() !== text) {
      return;
    }

    const attachments = getSnapshot(this.attachments);

    this.input = '';
    this.attachments = [];
    this.attachmentError = undefined;
    this.#add({ role: 'user', text, ...(attachments.length ? { attachments } : {}) });
    await this.#request({ draft, locale, ...selection });
  }

  /**
   * Attach files to the message the user is writing.
   * @param {File[]} files Files.
   */
  async attachFiles(files) {
    this.attachmentError = undefined;

    const room = Math.max(MAX_ATTACHMENTS - this.attachments.length - this.reading, 0);
    const acceptedFiles = files.slice(0, room);

    this.reading += acceptedFiles.length;

    const results = await Promise.all(acceptedFiles.map(createAttachment));

    this.reading -= acceptedFiles.length;

    results.forEach((result, index) => {
      if ('attachment' in result) {
        this.attachments.push(result.attachment);
      } else {
        this.attachmentError = { name: acceptedFiles[index].name, problem: result.problem };
      }
    });

    if (files.length > room) {
      this.attachmentError = { name: files[room].name, problem: 'too_many' };
    }
  }

  /**
   * Take an attached file away from the message the user is writing.
   * @param {string} id Attachment ID.
   */
  removeAttachment(id) {
    this.attachments = this.attachments.filter((attachment) => attachment.id !== id);
    this.attachmentError = undefined;
  }

  /**
   * Ask again after the last request has failed: the error is dropped.
   * @param {object} args Arguments.
   * @param {EntryDraft} args.draft Entry draft the chat is about.
   * @param {InternalLocaleCode} args.locale Locale being edited.
   */
  async retry({ draft, locale }) {
    if (this.pending || this.messages.at(-1)?.role !== 'error') {
      return;
    }

    const selection = await this.#getSelection(draft);

    if (!selection || this.pending) {
      return;
    }

    this.messages = this.messages.slice(0, -1);
    await this.#request({ draft, locale, ...selection });
  }

  /**
   * Apply changes the model has proposed to the entry draft.
   * @param {EntryDraft} draft Entry draft the chat is about.
   * @param {AssistantEdit[]} edits Changes. One that can’t be applied is left as is, and so is one
   * whose field turns out to have just been changed, for the user to decide again.
   */
  async applyEdits(draft, edits) {
    const unchangedEdits = edits.filter((edit) => !getEditState(draft, edit).changed);

    // Let what was just typed reach the draft first, or it would replace the new value later
    await awaitPendingFieldUpdates();

    edits.forEach((edit) => {
      // The user hasn’t been told yet that the field has changed
      if (!unchangedEdits.includes(edit) || !getEditState(draft, edit).changed) {
        applyEdit(draft, edit);
      }
    });
    this.#save();
  }

  /**
   * Undo a change that has been applied.
   * @param {EntryDraft} draft Entry draft the chat is about.
   * @param {AssistantEdit} edit Change.
   */
  async undoEdit(draft, edit) {
    await awaitPendingFieldUpdates();
    undoEdit(draft, edit);
    this.#save();
  }

  /**
   * Turn down a change.
   * @param {AssistantEdit} edit Change.
   */
  discardEdit(edit) {
    edit.status = 'discarded';
    this.#save();
  }

  /**
   * Stop the answer. What has been received of it is kept. If there’s nothing yet, the question is
   * sent again with the next one.
   */
  stop() {
    this.#controller?.abort();
  }
}

/**
 * Get the chat about an entry, reading its stored messages the first time. The chat about an entry
 * saved under another path since, including a new one, is given its new key by `moveChat()`.
 * @param {AssistantChatKey} key Key the chat is stored under.
 * @returns {AssistantChat} Chat.
 */
export const getAssistantChat = (key) => {
  const id = getOpenChatId(key);
  let chat = /** @type {AssistantChat | undefined} */ (openChats.get(id));

  if (!chat) {
    chat = new AssistantChat(key);
    openChats.set(id, chat);
  }

  return chat;
};
