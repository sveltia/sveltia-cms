import { createImageFile } from '$lib/services/assets/image-creation/file';
import { aiServices } from '$lib/services/integrations/ai/chunk';
import { imageModelPreference } from '$lib/services/integrations/ai/image-models';
import { getApiKey } from '$lib/services/user/api-keys';

/**
 * @import { GeneratedImageFormat } from '$lib/services/assets/image-creation/format';
 * @import { AiImageErrorType } from '$lib/services/integrations/ai/image-api';
 */

/**
 * State of generating an image from a description with an AI model. Each image costs the user
 * money, so the last one is kept until another one has been generated.
 */
export class AiImageSession {
  /**
   * Image generated, which can be replaced with an edited one.
   * @type {File | undefined}
   */
  file = $state.raw();

  /**
   * Why the last image couldn’t be generated, with the message from the service, if any.
   * @type {{ type: AiImageErrorType, message?: string } | undefined}
   */
  error = $state.raw();

  /** Description of the image. */
  prompt = $state('');

  /**
   * Controller of the request in progress, if any.
   * @type {AbortController | undefined}
   */
  #controller = $state.raw();

  /**
   * Whether an image is being generated, which can take a couple of minutes.
   * @returns {boolean} Result.
   */
  get generating() {
    return !!this.#controller;
  }

  /**
   * Whether the user has to enter an API key for the selected service: there is none, or the
   * service has just rejected it.
   * @returns {boolean} Result.
   */
  get keyRequired() {
    return (
      this.error?.type === 'invalid_key' ||
      !getApiKey(imageModelPreference.getSelected().service.serviceId)
    );
  }

  /**
   * Generate an image with the selected model.
   * @param {GeneratedImageFormat} format Format asked of the service, which may return another one.
   */
  async generate(format) {
    const { service, model } = imageModelPreference.getSelected();
    const controller = new AbortController();
    const { signal } = controller;

    this.cancel();
    this.error = undefined;
    this.#controller = controller;

    try {
      const { generateImage } = await aiServices.load();

      const { blob, error, message } = await generateImage({
        serviceId: service.serviceId,
        modelId: model.id,
        apiKey: getApiKey(service.serviceId),
        prompt: this.prompt.trim(),
        format,
        signal,
      });

      // The request may have been canceled after it finished
      if (signal.aborted) {
        return;
      }

      if (blob) {
        this.file = createImageFile(blob, 'ai');
      } else {
        this.error = { type: /** @type {AiImageErrorType} */ (error), message };
      }
    } catch (ex) {
      // The chunk couldn’t be loaded
      if (!signal.aborted) {
        this.error = { type: 'failed' };
        // eslint-disable-next-line no-console
        console.error(ex);
      }
    } finally {
      if (this.#controller === controller) {
        this.#controller = undefined;
      }
    }
  }

  /**
   * Cancel the request in progress, if any. The service may still charge for it.
   */
  cancel() {
    this.#controller?.abort();
    this.#controller = undefined;
  }
}
