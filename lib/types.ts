/**
 * @private
 */
 declare global {
  interface Window {
    chrome: any;
    createTwilioTFLiteModule: () => Promise<any>;
    createTwilioTFLiteSIMDModule: () => Promise<any>;
    OffscreenCanvas: typeof OffscreenCanvas;
    Twilio: object & { VideoProcessors?: any };
  }
}

/**
 * @private
 */
export interface Timing {
  delay?: number;
  end?: number;
  start?: number;
}

/**
 * @private
 */
export interface Dimensions {
  height: number;
  width: number;
}

/**
 * @private
 */
export type BilateralFilterConfig = {
  sigmaSpace?: number
};

/**
 * @private
 */
export type InputFrame = OffscreenCanvas | HTMLCanvasElement | VideoFrame | ImageBitmap;

/**
 * Configuration for hysteresis thresholding used to reduce mask flickering
 * between frames.
 */
export interface HysteresisConfig {
  /**
   * The upper alpha threshold. Pixels with alpha at or above this value
   * are snapped to 255 (fully foreground).
   */
  high: number;

  /**
   * The lower alpha threshold. Pixels with alpha at or below this value
   * are snapped to 0 (fully background).
   */
  low: number;
}

/**
 * Configuration for the bokeh background blur of the
 * [[GaussianBlurBackgroundProcessor]]. Each pixel's blur radius (its circle
 * of confusion) follows the person mask: the background gets the full
 * radius, and the blur ramps down to zero toward the person, so the person
 * never bleeds into the background. Requires WebGL2.
 */
export interface BokehConfig {
  /**
   * Maximum blur disc radius in output pixels, from 1 to 64. When omitted,
   * it is derived from the processor's `blurFilterRadius`.
   */
  radius?: number;

  /**
   * Share of the radius kept for pixels under the person, from 0.05 to 1.
   * Those pixels are hidden by the person, but this fills the soft edge
   * of the person with background colour.
   * @default 0.25
   */
  fillRatio?: number;
}

/**
 * ImageFit specifies the positioning of an image inside a viewport.
 */
export enum ImageFit {
  /**
   * Scale the image up or down to fill the viewport while preserving the aspect ratio.
   * The image will be fully visible but will add empty space in the viewport if
   * aspect ratios do not match.
   */
  Contain = 'Contain',

  /**
   * Scale the image to fill both height and width of the viewport while preserving
   * the aspect ratio, but will crop the image if aspect ratios do not match.
   */
  Cover = 'Cover',

  /**
   * Stretches the image to fill the viewport regardless of aspect ratio.
   */
  Fill = 'Fill',

  /**
   * Ignore height and width and use the original size.
   */
  None = 'None'
}
