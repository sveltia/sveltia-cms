/*
 * The records the CMS keeps in the reviews and comments on a pull request. Each is an HTML comment,
 * which the Git services don’t show, holding JSON, followed by text that reads well there. A record
 * is read back defensively: anything unknown, malformed or oddly typed is ignored, as anyone who
 * can comment on the pull request can write it. Whether a record is taken into account at all
 * depends on who wrote it, which is up to the caller: see `trust.js`.
 */

/**
 * @import { ReviewVerdict } from '$lib/types/private';
 */

/**
 * Who reviewed, for a review posted through the shared bot account of Sveltia CMS Additions.
 * @typedef {object} ReviewSignature
 * @property {string} name Display name.
 * @property {string} login Username.
 */

/**
 * Comment on a field, or on a whole entry or file.
 * @typedef {object} FieldComment
 * @property {string} id ID, unique among the comments of the pull request.
 * @property {string} path CMS path of the entry’s file for the locale, or of an asset.
 * @property {string} [locale] Locale. Left out for a comment on a whole entry or file.
 * @property {string} [field] Key path of the field. Left out like `locale`.
 * @property {string} label Label shown for what is commented on.
 * @property {string} body Markdown text.
 */

/**
 * Data of a review record.
 * @typedef {object} ReviewRecord
 * @property {ReviewVerdict} verdict Outcome of the review.
 * @property {string} [commit] Head commit reviewed.
 * @property {ReviewSignature} [by] Who reviewed, if posted through the bot account.
 */

/**
 * Everything read from the body of a review or comment.
 * @typedef {object} ParsedBody
 * @property {ReviewRecord} [review] Review record.
 * @property {string} text Text that doesn’t belong to a field comment.
 * @property {FieldComment[]} comments Field comments.
 * @property {{ to: string }} [reply] Record of a reply to a field comment.
 * @property {{ to: string, resolved: boolean }} [resolve] Record of resolving or reopening a field
 * comment.
 */

/**
 * Sentences shown for a review that has no summary and no comments, which would otherwise look
 * empty on the Git service. They’re in English, like the other text the CMS writes there.
 * @type {Record<ReviewVerdict, string>}
 */
const DEFAULT_SENTENCES = {
  approved: 'Approved.',
  changes_requested: 'Changes requested.',
  commented: 'Commented.',
};

/**
 * Pattern of a record. The JSON can’t contain `<` or `>`, so the first `-->` after it ends it. The
 * spaces around the JSON are matched along with it: quantifiers of their own would make the pattern
 * take forever on a long run of spaces, which anyone could post.
 */
const RECORD_REGEX = /<!--\s*sveltia-cms:([a-z]+)\s([^<>]*)-->/g;
/**
 * Pattern of a comment ID.
 */
const ID_REGEX = /^[\w-]{1,64}$/;

/**
 * Create a short ID for a field comment.
 * @returns {string} Eight hexadecimal characters.
 */
export const createCommentId = () => crypto.randomUUID().slice(0, 8);

/**
 * Keep text written by a user from forging a record, or from hiding what follows it on the Git
 * service, by escaping the start of an HTML comment.
 * @param {string} text Text.
 * @returns {string} Text.
 */
export const escapeUserText = (text) => text.replaceAll('<!--', '&lt;!--');

/**
 * Escape a label or name so Markdown shows it as it is, on one line. A zero-width space keeps an
 * `@` from mentioning, and so notifying, whoever has the username after it.
 * @param {string} text Text.
 * @returns {string} Text.
 */
const escapeMarkdown = (text) =>
  text
    .replace(/\s+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]#~|]/g, '\\$&')
    .replaceAll('@', '@\u200B')
    .trim();

/**
 * Create a record. The JSON is escaped so it can’t end the HTML comment early, or contain what HTML
 * comments must not.
 * @param {string} type Record type.
 * @param {Record<string, any>} data Data.
 * @returns {string} HTML comment.
 */
const createRecord = (type, data) => {
  const json = JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replace(/-(?=-)/g, '\\u002d');

  return `<!-- sveltia-cms:${type} ${json} -->`;
};

/**
 * Create the visible line saying who reviewed through the bot account. The login isn’t written as a
 * mention, as it’s not necessarily one of the Git service.
 * @param {ReviewSignature} by Reviewer.
 * @returns {string} Markdown.
 */
const createSignatureLine = ({ name, login }) =>
  `_Reviewed by ${escapeMarkdown(name)}${name === login ? '' : ` (${escapeMarkdown(login)})`}_`;

/**
 * Build the body of a review.
 * @param {object} args Arguments.
 * @param {ReviewVerdict} args.verdict Outcome.
 * @param {string} [args.commit] Head commit reviewed.
 * @param {string} [args.summary] Summary.
 * @param {FieldComment[]} [args.comments] Field comments.
 * @param {ReviewSignature} [args.by] Who reviewed, if posted through the bot account.
 * @returns {string} Body. Never empty.
 */
export const buildReviewBody = ({ verdict, commit, summary = '', comments = [], by }) => {
  const record = createRecord('review', {
    v: 1,
    verdict,
    ...(commit ? { commit } : {}),
    ...(by ? { by: { name: by.name, login: by.login } } : {}),
  });

  const text =
    escapeUserText(summary.trim()) || (comments.length ? '' : DEFAULT_SENTENCES[verdict]);

  const head = [by ? createSignatureLine(by) : '', text].filter(Boolean).join('\n\n');

  const blocks = comments.map(({ id, path, locale, field, label, body }) => {
    const data = {
      id,
      path,
      ...(locale ? { locale } : {}),
      ...(field ? { field } : {}),
      label,
    };

    return [
      `${createRecord('comment', data)}\n**${escapeMarkdown(label)}**`,
      escapeUserText(body.trim()),
    ].join('\n\n');
  });

  return [head ? `${record}\n${head}` : record, ...blocks].join('\n\n');
};

/**
 * Build the body of a reply to a field comment.
 * @param {string} to ID of the field comment.
 * @param {string} text Reply.
 * @returns {string} Body.
 */
export const buildReplyBody = (to, text) =>
  `${createRecord('reply', { to })}\n${escapeUserText(text.trim())}`;

/**
 * Build the body of a comment that resolves or reopens a field comment.
 * @param {string} to ID of the field comment.
 * @param {string} label Label of the field comment.
 * @param {boolean} resolved Whether it’s resolved.
 * @returns {string} Body.
 */
export const buildResolveBody = (to, label, resolved) =>
  `${createRecord('resolve', { to, resolved })}\n${
    resolved ? 'Resolved' : 'Reopened'
  }: ${escapeMarkdown(label)}`;

/**
 * Check whether the value is a non-empty string.
 * @param {unknown} value Value.
 * @returns {value is string} Result.
 */
const isText = (value) => typeof value === 'string' && value !== '';
/**
 * Check whether the value is a string or left out.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
const isOptionalText = (value) => value === undefined || typeof value === 'string';

/**
 * Read the data of a record, if it’s of the expected shape.
 * @param {string} type Record type.
 * @param {any} data Parsed JSON.
 * @returns {any} Data with the known properties only, or `undefined`.
 */
const readRecord = (type, data) => {
  if (!data || typeof data !== 'object') {
    return undefined;
  }

  if (type === 'review') {
    const { v, verdict, commit, by } = data;

    if (
      v !== 1 ||
      typeof verdict !== 'string' ||
      !Object.hasOwn(DEFAULT_SENTENCES, verdict) ||
      !isOptionalText(commit) ||
      (by !== undefined && !(isText(by?.name) && isText(by?.login)))
    ) {
      return undefined;
    }

    return {
      verdict,
      ...(commit ? { commit } : {}),
      ...(by ? { by: { name: by.name, login: by.login } } : {}),
    };
  }

  if (type === 'comment') {
    const { id, path, locale, field, label } = data;

    if (
      typeof id !== 'string' ||
      !ID_REGEX.test(id) ||
      !isText(path) ||
      !isText(label) ||
      !isOptionalText(locale) ||
      !isOptionalText(field)
    ) {
      return undefined;
    }

    return { id, path, ...(locale ? { locale } : {}), ...(field ? { field } : {}), label };
  }

  const { to, resolved } = data;

  if (typeof to !== 'string' || !ID_REGEX.test(to)) {
    return undefined;
  }

  if (type === 'reply') {
    return { to };
  }

  return type === 'resolve' && typeof resolved === 'boolean' ? { to, resolved } : undefined;
};

/**
 * Parse JSON, ignoring anything malformed.
 * @param {string} json JSON.
 * @returns {unknown} Value, or `undefined`.
 */
const parseJSON = (json) => {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
};

/**
 * Get the text of a field comment, leaving out the line that shows its label on the Git service.
 * @param {string} segment Text after the record.
 * @returns {string} Text.
 */
const getCommentText = (segment) =>
  segment
    .trim()
    .replace(/^\*\*.*\*\*(\n|$)/, '')
    .trim();

/**
 * Remove the records from a body, keeping the visible text.
 * @param {string} body Body.
 * @returns {string} Text.
 */
export const stripRecords = (body) => body.replace(RECORD_REGEX, '').trim();

/**
 * Read the records and text from the body of a review or comment.
 * @param {string} body Body.
 * @returns {ParsedBody} Contents. Only the first record of a kind counts, apart from comments.
 */
export const parseBody = (body) => {
  const source = body.replaceAll('\r\n', '\n');
  const matches = [...source.matchAll(RECORD_REGEX)];
  const texts = [source.slice(0, matches[0]?.index)];
  /** @type {FieldComment[]} */
  const comments = [];
  /** @type {Record<string, any>} */
  const records = {};

  matches.forEach((match, index) => {
    const [whole, type, json] = match;
    const segment = source.slice(match.index + whole.length, matches[index + 1]?.index);
    const data = readRecord(type, parseJSON(json));

    if (data && type === 'comment') {
      comments.push({ ...data, body: getCommentText(segment) });

      return;
    }

    if (data) {
      records[type] ??= data;
    }

    texts.push(segment);
  });

  let text = texts
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n\n');

  const { review } = records;

  if (review) {
    if (review.by) {
      const line = createSignatureLine(review.by);

      if (text.startsWith(line)) {
        text = text.slice(line.length).trim();
      }
    }

    const sentence = DEFAULT_SENTENCES[/** @type {ReviewVerdict} */ (review.verdict)];

    if (!comments.length && text === sentence) {
      text = '';
    }
  }

  return { ...records, text, comments };
};
