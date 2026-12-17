/**
 * Model lookup that survives a model being replaced by a newer version, e.g. `claude-haiku-5-5` by
 * `claude-haiku-6-5`, without a list of replacements to maintain.
 */

/**
 * @import { AiImageModel, AiModel } from '$lib/types/private';
 */

/**
 * Part of a model ID that tells its version rather than its family: a number, possibly with a
 * minor version or a `v` prefix, e.g. `5`, `3.5` or `v4`, a date, e.g. `20260512`, or `latest`.
 */
const VERSION_PART_REGEX = /^(?:v?\d+(?:\.\d+)*|latest)$/i;

/**
 * Split a model ID into its family and its version.
 * @param {string} id Model ID, e.g. `claude-haiku-5-5`, `gpt-6.2-sol` or `gemini-3.5-flash-lite`.
 * @returns {{ family: string, version: number[] }} Family, i.e. The ID without its version parts,
 * e.g. `claude-haiku`, `gpt-sol` or `gemini-flash-lite`, and the version numbers in order, e.g.
 * `[5, 5]`. `latest` counts as the highest version.
 */
export const parseModelId = (id) => {
  const parts = id.split('-');

  return {
    family: parts.filter((part) => !VERSION_PART_REGEX.test(part)).join('-'),
    version: parts
      .filter((part) => VERSION_PART_REGEX.test(part))
      .flatMap((part) =>
        /^latest$/i.test(part) ? [Infinity] : part.replace(/^v/i, '').split('.').map(Number),
      ),
  };
};

/**
 * Compare two versions, number by number.
 * @param {number[]} a Version.
 * @param {number[]} b Another version.
 * @returns {number} Positive if `a` is higher, negative if `b` is, `0` if they’re the same.
 */
const compareVersions = (a, b) => {
  const index = a.findIndex((number, i) => number !== (b[i] ?? -Infinity));

  if (index > -1) {
    return a[index] - (b[index] ?? -Infinity);
  }

  return a.length - b.length;
};

/**
 * Find a model by its ID. If it’s not available anymore, e.g. it has been replaced by a newer
 * version, the newest model of the same family is returned instead.
 * @template {AiModel | AiImageModel} T
 * @param {T[]} models Models.
 * @param {string | undefined} id Model ID.
 * @returns {T | undefined} Model, if any.
 */
export const findModel = (models, id) => {
  if (!id) {
    return undefined;
  }

  const model = models.find((m) => m.id === id);

  if (model) {
    return model;
  }

  const { family } = parseModelId(id);

  if (!family) {
    return undefined;
  }

  return models
    .map((m) => ({ model: m, ...parseModelId(m.id) }))
    .filter((m) => m.family === family)
    .sort((a, b) => compareVersions(b.version, a.version))[0]?.model;
};

/**
 * Find the saved model as {@link findModel} does, or else the default one, or else the first one.
 * @template {AiModel | AiImageModel} T
 * @param {T[]} models Models. At least one.
 * @param {string | undefined} id ID of the saved model, if any.
 * @param {string | undefined} defaultId ID of the default model, if any.
 * @returns {T} Model.
 */
export const pickModel = (models, id, defaultId) =>
  findModel(models, id) ?? models.find((model) => model.id === defaultId) ?? models[0];
