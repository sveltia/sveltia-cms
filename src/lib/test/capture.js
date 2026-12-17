import { vi } from 'vitest';

/**
 * Create a video stream that can be played in a test, without a camera or permission.
 * @param {object} [options] Options.
 * @param {MediaTrackSettings} [options.settings] Settings of the video track.
 * @param {string} [options.color] Color of the left half of the video. The right half is white.
 * @returns {{ stream: MediaStream, track: MediaStreamTrack }} Stream and its video track.
 */
export const createMockVideoStream = ({ settings = {}, color = '#f00' } = {}) => {
  const canvas = document.createElement('canvas');
  const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));

  canvas.width = 320;
  canvas.height = 240;

  const stream = canvas.captureStream();
  const [track] = stream.getVideoTracks();

  // The stream only has a frame once something has been drawn
  const timer = window.setInterval(() => {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 320, 240);
    context.fillStyle = color;
    context.fillRect(0, 0, 160, 240);

    if (track.readyState === 'ended') {
      window.clearInterval(timer);
    }
  }, 50);

  vi.spyOn(track, 'getSettings').mockReturnValue(settings);

  return { stream, track };
};
