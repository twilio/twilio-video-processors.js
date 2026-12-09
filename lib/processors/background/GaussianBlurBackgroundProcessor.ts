import { BLUR_FILTER_RADIUS, BOKEH_FILL_RATIO, BOKEH_MAX_FILL_RATIO, BOKEH_MAX_RADIUS, BOKEH_MIN_FILL_RATIO, BOKEH_MIN_RADIUS, MASK_BLUR_RADIUS } from '../../constants';
import { BokehConfig } from '../../types';
import { BackgroundProcessor, BackgroundProcessorOptions } from './BackgroundProcessor';
import { GaussianBlurBackgroundProcessorPipeline, GaussianBlurBackgroundProcessorPipelineProxy } from './pipelines/backgroundprocessorpipeline';

/**
 * Options passed to [[GaussianBlurBackgroundProcessor]] constructor.
 */
export interface GaussianBlurBackgroundProcessorOptions extends BackgroundProcessorOptions {
  /**
   * The background blur filter radius to use in pixels.
   * @default
   * ```html
   * 15
   * ```
   */
  blurFilterRadius?: number;

  /**
   * Render the blurred background with a bokeh (circle of confusion) blur
   * driven by the person mask: the background gets the full blur radius,
   * which ramps down to zero toward the person, so the person never bleeds
   * into the background. Set to `true` for default settings, `false` to use
   * the uniform gaussian blur, or provide a {@link BokehConfig}. Requires
   * WebGL2; where it is unavailable the uniform gaussian blur is used.
   * @default
   * ```html
   * true
   * ```
   */
  bokeh?: boolean | BokehConfig;
}

/**
 * The GaussianBlurBackgroundProcessor, when added to a VideoTrack,
 * applies a gaussian blur filter on the background in each video frame
 * and leaves the foreground (person(s)) untouched. Each instance of
 * GaussianBlurBackgroundProcessor should be added to only one VideoTrack
 * at a time to prevent overlapping of image data from multiple VideoTracks.
 *
 * @example
 *
 * ```ts
 * import { createLocalVideoTrack } from 'twilio-video';
 * import { GaussianBlurBackgroundProcessor } from '@twilio/video-processors';
 *
 * let blurBackground: GaussianBlurBackgroundProcessor;
 *
 * (async() => {
 *   blurBackground = new GaussianBlurBackgroundProcessor({
 *     assetsPath: 'https://my-server-path/assets'
 *   });
 *   await blurBackground.loadModel();
 *
 *   const track = await createLocalVideoTrack({
 *     // Increasing the capture resolution decreases the output FPS
 *     // especially on browsers that do not support SIMD
 *     // such as desktop Safari and iOS browsers, or on Chrome
 *     // with capture resolutions above 640x480 for webgl2.
 *     width: 640,
 *     height: 480,
 *
 *     // Any frame rate above 24 fps on desktop browsers increase CPU
 *     // usage without noticeable increase in quality.
 *     frameRate: 24
 *   });
 *   track.addProcessor(virtualBackground, {
 *     inputFrameBufferType: 'videoframe',
 *     outputFrameBufferContextType: 'bitmaprenderer'
 *   });
 * })();
 * ```
 */
export class GaussianBlurBackgroundProcessor extends BackgroundProcessor<GaussianBlurBackgroundProcessorPipeline | GaussianBlurBackgroundProcessorPipelineProxy> {
  private _blurFilterRadius: number = BLUR_FILTER_RADIUS;
  private _bokeh: false | BokehConfig;
  // tslint:disable-next-line no-unused-variable
  private readonly _name: string = 'GaussianBlurBackgroundProcessor';

  /**
   * Construct a GaussianBlurBackgroundProcessor. Default values will be used for
   * any missing properties in [[GaussianBlurBackgroundProcessorOptions]], and
   * invalid properties will be ignored.
   */
  constructor(options: GaussianBlurBackgroundProcessorOptions) {
    const {
      blurFilterRadius = BLUR_FILTER_RADIUS,
      deferInputFrameDownscale = false,
      hysteresis = true,
      maskBlurRadius = MASK_BLUR_RADIUS,
      useWebWorker = true
    } = options;

    // Ensures assetsPath ends with a trailing slash ('/').
    const assetsPath = options
      .assetsPath
      .replace(/([^/])$/, '$1/');

    const BackgroundProcessorPipelineOrProxy = useWebWorker
      ? GaussianBlurBackgroundProcessorPipelineProxy
      : GaussianBlurBackgroundProcessorPipeline;

    const resolvedBokeh = GaussianBlurBackgroundProcessor._validateBokeh(
      options.bokeh === undefined ? true : options.bokeh
    );

    const backgroundProcessorPipeline = new BackgroundProcessorPipelineOrProxy({
      alphaHoleFill: options.alphaHoleFill !== false,
      assetsPath,
      blurFilterRadius,
      bokeh: resolvedBokeh,
      deferInputFrameDownscale,
      hysteresis,
      maskBlurRadius
    });

    super(
      backgroundProcessorPipeline,
      options
    );

    this._bokeh = resolvedBokeh;
    this.blurFilterRadius = options.blurFilterRadius!;
  }

  /**
   * The current bokeh configuration. Returns `false` when the uniform
   * gaussian blur is used, or a {@link BokehConfig} when bokeh is enabled.
   * `radius` is only present if it was set.
   */
  get bokeh(): false | BokehConfig {
    return this._bokeh === false ? false : { ...this._bokeh };
  }

  /**
   * Configure the bokeh background blur. Pass `true` for default settings,
   * `false` to use the uniform gaussian blur, or a {@link BokehConfig}.
   * Requires WebGL2; has no effect where it is unavailable.
   */
  set bokeh(value: boolean | BokehConfig) {
    const resolved = GaussianBlurBackgroundProcessor._validateBokeh(value);
    const prev = this._bokeh;
    const changed = prev === false
      ? resolved !== false
      : resolved === false || prev.radius !== resolved.radius || prev.fillRatio !== resolved.fillRatio;

    if (changed) {
      this._bokeh = resolved;
      this._backgroundProcessorPipeline.setBokeh(resolved).catch((error) => {
        console.warn('Failed to update bokeh on pipeline', error);
      });
    }
  }

  /**
   * @private
   * Resolves a user-provided bokeh value. Invalid parts fall back to
   * defaults with a warning (an omitted radius is derived by the pipeline
   * from blurFilterRadius).
   */
  private static _validateBokeh(
    value: boolean | BokehConfig
  ): false | BokehConfig {
    if (typeof value === 'boolean') {
      return value ? { fillRatio: BOKEH_FILL_RATIO } : false;
    }
    if (!value || typeof value !== 'object') {
      console.warn('Invalid bokeh value. Using defaults.');
      return { fillRatio: BOKEH_FILL_RATIO };
    }
    const resolved: BokehConfig = { fillRatio: BOKEH_FILL_RATIO };
    const { fillRatio, radius } = value;
    if (fillRatio !== undefined) {
      if (Number.isFinite(fillRatio)) {
        resolved.fillRatio = Math.min(BOKEH_MAX_FILL_RATIO, Math.max(BOKEH_MIN_FILL_RATIO, fillRatio));
      } else {
        console.warn('Invalid bokeh fillRatio. Using default.');
      }
    }
    if (radius !== undefined) {
      if (Number.isFinite(radius)) {
        resolved.radius = Math.min(BOKEH_MAX_RADIUS, Math.max(BOKEH_MIN_RADIUS, radius));
      } else {
        console.warn('Invalid bokeh radius. Using the radius derived from blurFilterRadius.');
      }
    }
    return resolved;
  }

  /**
   * The current background blur filter radius in pixels.
   */
  get blurFilterRadius(): number {
    return this._blurFilterRadius;
  }

  /**
   * Set a new background blur filter radius in pixels.
   */
  set blurFilterRadius(radius: number) {
    if (!radius) {
      console.warn(`Valid blur filter radius not found. Using ${BLUR_FILTER_RADIUS} as default.`);
      radius = BLUR_FILTER_RADIUS;
    }
    this._blurFilterRadius = radius;
    this._backgroundProcessorPipeline
      .setBlurFilterRadius(this._blurFilterRadius)
      .catch(() => {
        /* noop */
      });
  }
}
