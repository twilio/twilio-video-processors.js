import { BOKEH_DISC_RADIUS_RATIO, BOKEH_FILL_RATIO, BOKEH_MAX_RADIUS, BOKEH_MIN_RADIUS } from '../../../../constants';
import { BokehConfig, InputFrame } from '../../../../types';
import { isCanvasBlurSupported } from '../../../../utils/support';
import { BokehBlurFilterPipeline } from '../bokehblurfilterpipeline';
import { PersonMaskUpscalePipeline } from '../personmaskupscalepipeline';
import { GaussianBlurFilterPipeline } from '../gaussianblurfilterpipeline';
import { BackgroundProcessorPipeline, BackgroundProcessorPipelineOptions } from './BackgroundProcessorPipeline';
import { PostProcessingStage } from './PostProcessingStage';

/**
 * @private
 */
export interface GaussianBlurBackgroundProcessorPipelineOptions extends BackgroundProcessorPipelineOptions {
  blurFilterRadius: number;
  bokeh?: false | BokehConfig;
}

/**
 * @private
 */
export class GaussianBlurBackgroundProcessorPipeline extends BackgroundProcessorPipeline {
  private _blurFilterRadius: number;
  private _bokeh: false | BokehConfig;
  private _bokehFailed = false;
  private _bokehOwner: PersonMaskUpscalePipeline | null = null;
  private _bokehPipeline: BokehBlurFilterPipeline | null = null;
  private _gaussianBlurFilterPipeline: GaussianBlurFilterPipeline | null = null;

  constructor(options: GaussianBlurBackgroundProcessorPipelineOptions) {
    super(
      options,
      () => this._resetGaussianBlurFilterPipeline()
    );

    const {
      blurFilterRadius,
      bokeh = false
    } = options;

    this._blurFilterRadius = blurFilterRadius;
    this._bokeh = bokeh;
    (this._stages[1] as PostProcessingStage)
      .setExposeMask(bokeh !== false);
  }

  // Async for interface compatibility with GaussianBlurBackgroundProcessorPipelineProxy
  async setBokeh(config: false | BokehConfig): Promise<void> {
    this._bokeh = config;
    this._bokehFailed = false;
    (this._stages[1] as PostProcessingStage)
      .setExposeMask(config !== false);
    if (config === false) {
      this._cleanUpBokehPipeline();
    } else {
      this._updateBokehConfig();
    }
  }

  async setBlurFilterRadius(radius: number): Promise<void> {
    this._blurFilterRadius = radius;
    this._updateBokehConfig();
    return this._gaussianBlurFilterPipeline?.updateRadius(
      this._blurFilterRadius
    );
  }

  protected _setBackground(inputFrame: InputFrame): void {
    if (this._bokeh !== false && this._drawBokehBackground()) {
      return;
    }

    const {
      _blurFilterRadius,
      _outputCanvas,
      _webgl2Canvas
    } = this;

    const ctx = _outputCanvas.getContext('2d')!;
    if (isCanvasBlurSupported) {
      ctx.filter = `blur(${_blurFilterRadius}px)`;
      ctx.drawImage(
        inputFrame,
        0,
        0
      );
      ctx.filter = 'none';
      return;
    }
    if (!this._gaussianBlurFilterPipeline) {
      this._resetGaussianBlurFilterPipeline();
    }
    this._gaussianBlurFilterPipeline!.render();
    ctx.drawImage(
      _webgl2Canvas,
      0,
      0
    );
  }

  private _cleanUpBokehPipeline(): void {
    this._bokehPipeline?.cleanUp();
    this._bokehPipeline = null;
    this._bokehOwner = null;
  }

  /**
   * Draw the bokeh background layer behind the person. Returns false,
   * drawing nothing, when bokeh can't run so the caller falls back to the
   * regular blur. The bokeh pipeline reads textures owned by the current
   * person mask upscale pipeline and is rebuilt whenever that pipeline is
   * replaced (resize, reset, ...). It runs after the person has been
   * copied out of the shared WebGL2 canvas.
   */
  private _drawBokehBackground(): boolean {
    const {
      _outputCanvas,
      _webgl2Canvas
    } = this;

    if (this._bokehFailed) {
      return false;
    }

    const upscalePipeline = (this._stages[1] as PostProcessingStage)
      .personMaskUpscalePipeline;
    const frameTexture = upscalePipeline?.frameTexture;
    const maskTexture = upscalePipeline?.maskTexture;
    if (!upscalePipeline || !frameTexture || !maskTexture) {
      return false;
    }

    if (this._bokehPipeline && this._bokehOwner !== upscalePipeline) {
      this._cleanUpBokehPipeline();
    }

    if (!this._bokehPipeline) {
      const glOut = _webgl2Canvas.getContext('webgl2') as WebGL2RenderingContext | null;
      if (!glOut) {
        return false;
      }
      const { fillRatio, radius } = this._resolveBokehConfig();
      try {
        this._bokehPipeline = new BokehBlurFilterPipeline(
          glOut,
          { height: _webgl2Canvas.height, width: _webgl2Canvas.width },
          maskTexture,
          frameTexture,
          radius,
          fillRatio
        );
      } catch (error) {
        this._bokehFailed = true;
        console.warn('Bokeh is unavailable due to a WebGL2 pipeline failure. Using the regular blur.', error);
        return false;
      }
      this._bokehOwner = upscalePipeline;
    }

    this._bokehPipeline.render();
    _outputCanvas.getContext('2d')!.drawImage(_webgl2Canvas, 0, 0);
    return true;
  }

  private _resolveBokehConfig(): { fillRatio: number, radius: number } {
    const { fillRatio = BOKEH_FILL_RATIO, radius } = this._bokeh || {};
    return {
      fillRatio,
      radius: Math.min(
        BOKEH_MAX_RADIUS,
        Math.max(BOKEH_MIN_RADIUS, radius ?? this._blurFilterRadius * BOKEH_DISC_RADIUS_RATIO)
      )
    };
  }

  private _updateBokehConfig(): void {
    const { fillRatio, radius } = this._resolveBokehConfig();
    this._bokehPipeline?.updateConfig(radius, fillRatio);
  }

  private _resetGaussianBlurFilterPipeline(): void {
    const {
      _blurFilterRadius,
      _webgl2Canvas
    } = this;
    this._gaussianBlurFilterPipeline?.cleanUp();
    this._gaussianBlurFilterPipeline = new GaussianBlurFilterPipeline(
      _webgl2Canvas,
      _blurFilterRadius
    );
    this._gaussianBlurFilterPipeline!.updateRadius(
      _blurFilterRadius
    );
  }
}
