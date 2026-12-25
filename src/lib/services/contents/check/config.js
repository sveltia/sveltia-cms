import { initDefaultAppLocale } from '$lib/services/app/i18n';
import { isCmsInitialized, runExclusively } from '$lib/services/app/init-state';
import { cmsConfig, collectors } from '$lib/services/config';
import { applyRawConfig } from '$lib/services/config/init';

/**
 * The configuration object applied last, if it was applied successfully, so it isn’t parsed again
 * for every one of the many entries a script checks.
 * @type {Record<string, any> | undefined}
 */
let appliedConfig = undefined;
/**
 * What the app’s state held once {@link appliedConfig} was applied, which tells it apart from the
 * configuration the CMS loads for itself.
 * @type {typeof cmsConfig.current}
 */
let appliedState = undefined;

/**
 * Apply a configuration, unless it’s the one applied last.
 * @param {Record<string, any>} config Raw configuration.
 * @throws {Error} If the configuration has errors, which are included in the message.
 */
const useConfig = async (config) => {
  if (config === appliedConfig) {
    return;
  }

  appliedConfig = undefined;

  try {
    await applyRawConfig(config);
  } catch (cause) {
    if (!collectors.errors.size) {
      throw cause;
    }

    throw new Error(`The configuration is invalid: ${[...collectors.errors].join('\n')}`, {
      cause,
    });
  }

  appliedConfig = config;
  appliedState = cmsConfig.current;
};

/**
 * Throw an error because a configuration has been given while the CMS has one of its own, which
 * mustn’t be replaced.
 * @throws {Error} Always.
 */
const rejectConfig = () => {
  throw new Error(
    'The `config` option for `CMS.validateContent()` can’t be used once `CMS.init()` has been ' +
      'called. The configuration of the running CMS is used instead.',
  );
};

/**
 * Run a task with a configuration in place: the one of the running CMS, or the given one. The
 * latter is global state, so the calls using it run one at a time.
 * @template T
 * @param {Record<string, any> | undefined} config Raw configuration. Given only when the CMS isn’t
 * initialized.
 * @param {() => Promise<T>} task Task.
 * @returns {Promise<T>} Result of the task.
 * @throws {Error} If `config` is given while the CMS is initialized, or not given while it isn’t,
 * or the configuration can’t be used.
 */
export const runWithConfig = async (config, task) => {
  if (isCmsInitialized()) {
    if (config !== undefined) {
      rejectConfig();
    }

    // The configuration given to an earlier call stays in place until the CMS has loaded its own
    if (!cmsConfig.current || cmsConfig.current === appliedState) {
      throw new Error('The configuration of the CMS hasn’t been loaded yet.');
    }

    return task();
  }

  if (config === undefined) {
    throw new Error(
      'The `config` option for `CMS.validateContent()` is required when `CMS.init()` hasn’t been ' +
        'called.',
    );
  }

  return runExclusively(async () => {
    // `CMS.init()` may have been called while the task was waiting
    if (isCmsInitialized()) {
      rejectConfig();
    }

    initDefaultAppLocale();
    await useConfig(config);

    return task();
  });
};
