/**
 * Collect the new names proposed for the options of the configuration that refer to fields, and
 * write the ones that all the places an option applies to agree on.
 */

import { hasTemplateTags } from '$lib/services/common/template/tags';
import { getAgreed } from '$lib/services/config/editor/migration/key-paths';
import { rewriteKeyPath, rewriteTemplate } from '$lib/services/config/editor/migration/templates';

/**
 * @import { NameScope } from '$lib/services/config/editor/migration/reference-scopes';
 * @import { Slot } from '$lib/services/config/editor/migration/slots';
 * @import { ConfigReferenceChange } from '$lib/types/private';
 */

/**
 * What has been found about the value of a slot.
 * @typedef {object} Proposal
 * @property {string} label Where the option is.
 * @property {Slot} slot Slot.
 * @property {Map<string, (string | undefined)[]>} results New names proposed for each name, one for
 * each place the option applies to.
 */

/**
 * Rewrite the names in the value of a slot.
 * @param {Proposal} proposal Proposal.
 * @param {string} value Value.
 * @param {(name: string) => string} map Function giving the new name.
 * @returns {string} New value.
 */
const rewriteValue = ({ slot }, value, map) => {
  const { kind, specials, templateSpecials, prefixedOnly } = slot;

  return kind === 'template' || (kind === 'auto' && hasTemplateTags(value))
    ? rewriteTemplate(value, map, { specials: templateSpecials, prefixedOnly })
    : rewriteKeyPath(value, map, { specials });
};

/**
 * Create a collector of the new names proposed for the slots, which applies the ones that all
 * places agree on.
 * @returns {{ register: (slot: Slot, label: string, scope: NameScope, originals: Set<unknown>) =>
 * void, apply: () => ConfigReferenceChange[] }} Collector.
 */
export const createCollector = () => {
  /** @type {Map<object, Map<string | number, Proposal>>} */
  const proposals = new Map();

  return {
    /**
     * Note the new names for a slot.
     * @param {Slot} slot Slot.
     * @param {string} label Where the option is.
     * @param {NameScope} scope Fields the slot is relative to.
     * @param {Set<unknown>} originals Values of the option in the original configuration.
     */
    register: (slot, label, scope, originals) => {
      const { target, key } = slot;
      const value = /** @type {any} */ (target)[key];

      if (typeof value !== 'string' || !value) {
        return;
      }

      const slots = proposals.get(target) ?? new Map();

      proposals.set(target, slots);

      /** @type {Proposal} */
      const proposal = slots.get(key) ?? {
        label: `${label}.${slot.option}`,
        slot,
        results: new Map(),
      };

      slots.set(key, proposal);

      // An unchanged option is read against the original fields, so a swap of names is followed.
      // A changed one is only updated if it no longer refers to anything
      const unchanged = originals.has(value);

      rewriteValue(proposal, value, (name) => {
        const result = !unchanged && scope.resolves(name) ? name : scope.translate(name);

        proposal.results.set(name, [...(proposal.results.get(name) ?? []), result]);

        return name;
      });
    },

    /**
     * Write the new values.
     * @returns {ConfigReferenceChange[]} What has changed.
     */
    apply: () => {
      /** @type {ConfigReferenceChange[]} */
      const references = [];

      proposals.forEach((slots, target) => {
        slots.forEach((proposal, key) => {
          const { label, results } = proposal;
          const value = /** @type {any} */ (target)[key];

          const newValue = rewriteValue(
            proposal,
            value,
            // Every name of the value has been noted by `register()`
            (name) => getAgreed(/** @type {string[]} */ (results.get(name))) ?? name,
          );

          if (newValue !== value) {
            /** @type {any} */ (target)[key] = newValue;
            references.push({ option: label, from: value, to: newValue });
          }
        });
      });

      return references;
    },
  };
};

/**
 * Get the values the slots of an object in the original configuration have, by option name.
 * @param {Slot[]} slots Slots.
 * @returns {Map<string, Set<unknown>>} Values.
 */
export const getValues = (slots) => {
  /** @type {Map<string, Set<unknown>>} */
  const values = new Map();

  slots.forEach(({ option, target, key }) => {
    values.set(option, (values.get(option) ?? new Set()).add(/** @type {any} */ (target)[key]));
  });

  return values;
};
