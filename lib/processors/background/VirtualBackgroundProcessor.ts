import { ImageFit } from '../../types';
import { MASK_BLUR_RADIUS } from '../../constants';
import { BackgroundProcessor, BackgroundProcessorOptions } from './BackgroundProcessor';
import { VirtualBackgroundProcessorPipeline, VirtualBackgroundProcessorPipelineProxy } from './pipelines/backgroundprocessorpipeline';

/**
 * Options passed to [[VirtualBackgroundProcessor]] constructor.
 */
export interface VirtualBackgroundProcessorOptions extends BackgroundProcessorOptions {
  /**
   * The HTMLImageElement to use for background replacement.
   * An error will be raised if the image hasn't been fully loaded yet. Additionally, the image must follow
   * [security guidelines](https://developer.mozilla.org/en-US/docs/Web/HTML/CORS_enabled_image)
   * when loading the image from a different origin. Failing to do so will result to an empty output frame.
   */
  backgroundImage: HTMLImageElement;

  /**
   * The [[ImageFit]] to use for positioning of the background image in the viewport. Only the Canvas2D [[Pipeline]]
   * supports this option. WebGL2 ignores this option and falls back to Cover.
   * @default
   * ```html
   * 'Fill'
   * ```
   */
  fitType?: ImageFit;

  /**
   * Whether to remove the old background's colour from the soft edge of the person, which
   * removes the whitish outline/haze around the person. Only the WebGL2 [[Pipeline]] supports
   * this option.
   * @default
   * ```html
   * true
   * ```
   */
  holeFill?: boolean;
}

/**
 * The VirtualBackgroundProcessor, when added to a VideoTrack,
 * replaces the background in each video frame with a given image,
 * and leaves the foreground (person(s)) untouched. Each instance of
 * VirtualBackgroundProcessor should be added to only one VideoTrack
 * at a time to prevent overlapping of image data from multiple VideoTracks.
 *
 * @example
 *
 * ```ts
 * import { createLocalVideoTrack } from 'twilio-video';
 * import { VirtualBackgroundProcessor } from '@twilio/video-processors';
 *
 * let virtualBackground: VirtualBackgroundProcessor;
 * const img = new Image();
 *
 * img.onload = async () => {
 *   virtualBackground = new VirtualBackgroundProcessor({
 *     assetsPath: 'https://my-server-path/assets',
 *     backgroundImage: img
 *   });
 *   await virtualBackground.loadModel();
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
 * };
 *
 * img.src = '/background.jpg';
 * ```
 */
export class VirtualBackgroundProcessor extends BackgroundProcessor<VirtualBackgroundProcessorPipeline | VirtualBackgroundProcessorPipelineProxy> {
  private _backgroundImage!: HTMLImageElement;
  private _fitType!: ImageFit;
  private _holeFill!: boolean;
  // tslint:disable-next-line no-unused-variable
  private readonly _name: string = 'VirtualBackgroundProcessor';

  /**
   * Construct a VirtualBackgroundProcessor. Default values will be used for
   * any missing optional properties in [[VirtualBackgroundProcessorOptions]],
   * and invalid properties will be ignored.
   */
  constructor(options: VirtualBackgroundProcessorOptions) {
    const {
      backgroundImage,
      deferInputFrameDownscale = false,
      fitType = ImageFit.Fill,
      holeFill = true,
      hysteresis = true,
      maskBlurRadius = MASK_BLUR_RADIUS,
      useWebWorker = true
    } = options;

    // Ensures assetsPath ends with a trailing slash ('/').
    const assetsPath = options
      .assetsPath
      .replace(/([^/])$/, '$1/');

    const VirtualBackgroundProcessorPipelineOrProxy = useWebWorker
      ? VirtualBackgroundProcessorPipelineProxy
      : VirtualBackgroundProcessorPipeline;

    const backgroundProcessorPipeline = new VirtualBackgroundProcessorPipelineOrProxy({
      alphaHoleFill: options.alphaHoleFill !== false,
      assetsPath,
      deferInputFrameDownscale,
      fitType,
      holeFill: holeFill !== false,
      hysteresis,
      maskBlurRadius
    });

    super(
      backgroundProcessorPipeline,
      options
    );

    this.backgroundImage = backgroundImage;
    this.fitType = fitType;
    this._holeFill = holeFill !== false;
  }

  /**
   * The HTMLImageElement representing the current background image.
   */
  get backgroundImage(): HTMLImageElement {
    return this._backgroundImage;
  }

  /**
   * Set an HTMLImageElement as the new background image.
   * An error will be raised if the image hasn't been fully loaded yet. Additionally, the image must follow
   * [security guidelines](https://developer.mozilla.org/en-US/docs/Web/HTML/CORS_enabled_image)
   * when loading the image from a different origin. Failing to do so will result to an empty output frame.
   */
  set backgroundImage(image: HTMLImageElement) {
    if (!image || !image.complete || !image.naturalHeight) {
      throw new Error('Invalid image. Make sure that the image is an HTMLImageElement and has been successfully loaded');
    }
    this._backgroundImage = image;
    createImageBitmap(this._backgroundImage).then(
      (imageBitmap) => this._backgroundProcessorPipeline
        .setBackgroundImage(imageBitmap)
    ).catch(() => {
      /* noop */
    });
  }

  /**
   * Whether hole filling of the person's soft edge is enabled.
   */
  get holeFill(): boolean {
    return this._holeFill;
  }

  /**
   * Enable or disable hole filling of the person's soft edge.
   */
  set holeFill(enabled: boolean) {
    enabled = enabled !== false;
    if (enabled === this._holeFill) {
      return;
    }
    this._holeFill = enabled;
    this._backgroundProcessorPipeline
      .setHoleFill(enabled)
      .catch(() => {
        /* noop */
      });
  }

  /**
   * The current [[ImageFit]] for positioning of the background image in the viewport.
   */
  get fitType(): ImageFit {
    return this._fitType;
  }

  /**
   * Set a new [[ImageFit]] to be used for positioning the background image in the viewport.
   */
  set fitType(fitType: ImageFit) {
    const validTypes = Object.keys(ImageFit);
    if (!validTypes.includes(fitType as string)) {
      console.warn(`Valid fitType not found. Using '${ImageFit.Fill}' as default.`);
      fitType = ImageFit.Fill;
    }
    this._fitType = fitType;
    this._backgroundProcessorPipeline
      .setFitType(this._fitType)
      .catch(() => {
        /* noop */
      });
  }
}
