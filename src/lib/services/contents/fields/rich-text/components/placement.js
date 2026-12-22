/**
 * Put the new texts of editor components in place, other than those that would change how anything
 * else in the Markdown is read.
 */

import { joinsAdjacentText } from '$lib/services/contents/fields/rich-text/components/surroundings';

/**
 * @import { Instance } from '$lib/services/contents/fields/rich-text/components/instances';
 */

/**
 * @typedef {object} ValueState
 * @property {string} text Text.
 * @property {Instance[]} instances Instances found in the text.
 */

/**
 * New text of an instance, along with the index of the instance in the list.
 * @typedef {[instanceIndex: number, core: string]} Rewrite
 */

/**
 * @typedef {object} PlacementOptions
 * @property {(text: string) => Instance[]} find Function to find the instances in a text.
 * @property {boolean} hasHTMLBlocks Whether the syntax has HTML blocks, which MDX hasn’t.
 * @property {(instanceIndex: number) => void} onSkip Function called with the index of an instance
 * that’s left as it is.
 */

/**
 * Put the new texts of the instances in place.
 * @param {ValueState} state Current state.
 * @param {Rewrite[]} rewrites New texts.
 * @returns {ValueState} New text, along with the instances where they should be found in it.
 */
const placeRewrites = ({ text, instances }, rewrites) => {
  const cores = new Map(rewrites);
  let newText = '';
  let cursor = 0;

  const newInstances = instances.map((instance, instanceIndex) => {
    newText += text.slice(cursor, instance.index);
    cursor = instance.end;

    const index = newText.length;

    newText += cores.get(instanceIndex) ?? text.slice(instance.index, instance.end);

    return { ...instance, index, end: newText.length };
  });

  return { text: newText + text.slice(cursor), instances: newInstances };
};

/**
 * Create a function to check if the text around an instance has become part of it.
 * @param {ValueState} state Current state.
 * @param {ValueState} newState New state.
 * @param {boolean} hasHTMLBlocks Whether the syntax has HTML blocks, which MDX hasn’t.
 * @returns {(instanceIndex: number) => boolean} Function taking the index of the instance.
 */
const createJoinChecker = (state, newState, hasHTMLBlocks) => (instanceIndex) =>
  joinsAdjacentText(newState.text, newState.instances, instanceIndex, { hasHTMLBlocks }) &&
  !joinsAdjacentText(state.text, state.instances, instanceIndex, { hasHTMLBlocks });

/**
 * Put the new texts of the instances in place, unless that changes how anything is read, e.g. a
 * shorthand followed by a letter, two instances next to each other taken for one, or a paragraph
 * that becomes part of an instance.
 * @param {ValueState} state Current state.
 * @param {Rewrite[]} rewrites New texts.
 * @param {Pick<PlacementOptions, 'find' | 'hasHTMLBlocks'>} options Options.
 * @returns {ValueState | undefined} New state, or `undefined` if the text would be read in another
 * way.
 */
const putRewrites = (state, rewrites, { find, hasHTMLBlocks }) => {
  const expected = placeRewrites(state, rewrites);
  const { text } = expected;
  const instances = find(text);
  const isJoined = createJoinChecker(state, expected, hasHTMLBlocks);

  const isSame =
    instances.length === expected.instances.length &&
    instances.every(({ def, index, end }, instanceIndex) => {
      const instance = expected.instances[instanceIndex];

      return (
        def.id === instance.def.id &&
        index === instance.index &&
        end === instance.end &&
        !isJoined(instanceIndex)
      );
    });

  return isSame ? { text, instances } : undefined;
};

/**
 * Put as many of the new texts of the instances in place as possible. They’re all tried at once, as
 * searching the text again for each of them would take long with many instances. If that doesn’t
 * work, each half is tried on its own, starting from the end, down to the instances that have to be
 * left as they are.
 * @param {ValueState} state Current state.
 * @param {Rewrite[]} rewrites New texts.
 * @param {PlacementOptions} options Options.
 * @returns {ValueState} New state.
 */
const bisectRewrites = (state, rewrites, options) => {
  const { onSkip } = options;

  if (!rewrites.length) {
    return state;
  }

  const newState = putRewrites(state, rewrites, options);

  if (newState) {
    return newState;
  }

  if (rewrites.length === 1) {
    onSkip(rewrites[0][0]);

    return state;
  }

  const middle = Math.floor(rewrites.length / 2);

  return [rewrites.slice(middle), rewrites.slice(0, middle)].reduce(
    (currentState, half) => bisectRewrites(currentState, half, options),
    state,
  );
};

/**
 * Put as many of the new texts of the instances in place as possible. Those that would change how
 * anything else is read are left out.
 * @param {ValueState} state Current state.
 * @param {Rewrite[]} rewrites New texts.
 * @param {PlacementOptions} options Options.
 * @returns {ValueState} New state.
 */
export const applyRewrites = (state, rewrites, options) => {
  const { hasHTMLBlocks, onSkip } = options;
  const isJoined = createJoinChecker(state, placeRewrites(state, rewrites), hasHTMLBlocks);

  // Leave these out first, as looking for them by trying each half takes long if there are many
  const [joined, applicable] = [true, false].map((result) =>
    rewrites.filter(([index]) => isJoined(index) === result),
  );

  joined.forEach(([index]) => {
    onSkip(index);
  });

  return bisectRewrites(state, applicable, options);
};
