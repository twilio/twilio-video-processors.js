import { HYSTERESIS_HIGH, HYSTERESIS_LOW } from '../../../../constants';
import { Dimensions, HysteresisConfig, InputFrame } from '../../../../types';
import { Pipeline } from '../../../pipelines';
import { PersonMaskUpscalePipeline } from '../personmaskupscalepipeline';

/**
 * @private
 */
export class PostProcessingStage implements Pipeline.Stage {
  private _alphaHoleFill: boolean;
  private _exposeMask: boolean = false;
  private _holeFill: boolean;
  private _hysteresisEnabled: boolean;
  private _hysteresisHigh: number;
  private _hysteresisLow: number;
  private readonly _inputDimensions: Dimensions;
  private _maskBlurRadius: number;
  private readonly _outputContext: OffscreenCanvasRenderingContext2D;
  private _personMaskUpscalePipeline: PersonMaskUpscalePipeline | null = null;
  private _prevMaskData: Uint8ClampedArray | null = null;
  private readonly _setBackground: (inputFrame?: InputFrame) => void;
  private readonly _webgl2Canvas: OffscreenCanvas;

  constructor(
    inputDimensions: Dimensions,
    webgl2Canvas: OffscreenCanvas,
    outputCanvas: OffscreenCanvas,
    maskBlurRadius: number,
    setBackground: (inputFrame?: InputFrame) => void,
    hysteresis: false | HysteresisConfig = { high: HYSTERESIS_HIGH, low: HYSTERESIS_LOW },
    holeFill: boolean = false,
    alphaHoleFill: boolean = false
  ) {
    this._alphaHoleFill = alphaHoleFill;
    this._holeFill = holeFill;
    this._hysteresisEnabled = hysteresis !== false;
    this._hysteresisHigh = hysteresis ? hysteresis.high : HYSTERESIS_HIGH;
    this._hysteresisLow = hysteresis ? hysteresis.low : HYSTERESIS_LOW;
    this._inputDimensions = inputDimensions;
    this._maskBlurRadius = maskBlurRadius;
    this._outputContext = outputCanvas.getContext('2d')!;
    this._webgl2Canvas = webgl2Canvas;
    this._setBackground = setBackground;
  }

  render(
    inputFrame: InputFrame,
    personMask: ImageData
  ): void {
    const {
      _outputContext,
      _setBackground
    } = this;
    if (this._hysteresisEnabled) {
      this._applyHysteresis(personMask);
    }
    if (!this._personMaskUpscalePipeline) {
      this.resetPersonMaskUpscalePipeline();
    }
    this._personMaskUpscalePipeline!.render(
      inputFrame,
      personMask
    );
    _outputContext.save();
    _outputContext.globalCompositeOperation = 'copy';
    _outputContext.drawImage(
      this._personMaskUpscalePipeline!.outputCanvas,
      0,
      0
    );
    _outputContext.globalCompositeOperation = 'destination-over';
    _setBackground(inputFrame);
    _outputContext.restore();
  }

  resetPersonMaskUpscalePipeline(): void {
    const {
      _alphaHoleFill,
      _exposeMask,
      _holeFill,
      _inputDimensions,
      _maskBlurRadius,
      _webgl2Canvas
    } = this;
    this._personMaskUpscalePipeline?.cleanUp();
    this._personMaskUpscalePipeline = new PersonMaskUpscalePipeline(
      _inputDimensions,
      _webgl2Canvas,
      _maskBlurRadius,
      _exposeMask,
      _holeFill,
      _alphaHoleFill
    );
    this._personMaskUpscalePipeline.updateBilateralFilterConfig({
      sigmaSpace: _maskBlurRadius
    });
  }

  /**
   * The current person mask upscale pipeline, or null before the first
   * frame. It is replaced (and the old one cleaned up) on resize and reset,
   * so hold on to it by identity to detect that.
   */
  get personMaskUpscalePipeline(): PersonMaskUpscalePipeline | null {
    return this._personMaskUpscalePipeline;
  }

  /**
   * Make the upscale pipeline expose its mask and frame textures to later
   * pipelines (bokeh). Rebuilds the pipeline when this changes.
   */
  setExposeMask(expose: boolean): void {
    if (this._exposeMask === expose) {
      return;
    }
    this._exposeMask = expose;
    if (this._personMaskUpscalePipeline) {
      this.resetPersonMaskUpscalePipeline();
    }
  }

  /**
   * Enable or disable alpha hole fill (closing holes in the person mask).
   * The upscale pipeline's stages differ, so a change rebuilds it.
   */
  updateAlphaHoleFill(enabled: boolean): void {
    if (enabled === this._alphaHoleFill) {
      return;
    }
    this._alphaHoleFill = enabled;
    if (this._personMaskUpscalePipeline) {
      this.resetPersonMaskUpscalePipeline();
    }
  }

  /**
   * Enable or disable hole fill (removing the old background's colour from
   * the person's soft edge). A change rebuilds the upscale pipeline.
   */
  updateHoleFill(enabled: boolean): void {
    if (enabled === this._holeFill) {
      return;
    }
    this._holeFill = enabled;
    if (this._personMaskUpscalePipeline) {
      this.resetPersonMaskUpscalePipeline();
    }
  }

  updateHysteresis(config: false | HysteresisConfig): void {
    if (config === false) {
      this._hysteresisEnabled = false;
      this._prevMaskData = null;
    } else {
      const thresholdsChanged = this._hysteresisHigh !== config.high
        || this._hysteresisLow !== config.low;
      this._hysteresisEnabled = true;
      this._hysteresisHigh = config.high;
      this._hysteresisLow = config.low;
      if (thresholdsChanged) {
        this._prevMaskData = null;
      }
    }
  }

  updateMaskBlurRadius(radius: number): void {
    if (this._maskBlurRadius !== radius) {
      this._maskBlurRadius = radius;
      this._personMaskUpscalePipeline
        ?.updateBilateralFilterConfig({
          sigmaSpace: radius
        });
    }
  }

  private _applyHysteresis(personMask: ImageData): void {
    const { data } = personMask;
    const { _hysteresisHigh, _hysteresisLow } = this;
    const pixelCount = data.length / 4;
    const hasPrev = this._prevMaskData?.length === pixelCount;
    if (!hasPrev) {
      this._prevMaskData = new Uint8ClampedArray(pixelCount);
    }
    const prevMask = this._prevMaskData!;
    for (let i = 3, j = 0; i < data.length; i += 4, j++) {
      if (data[i] >= _hysteresisHigh) {
        data[i] = 255;
      } else if (data[i] <= _hysteresisLow) {
        data[i] = 0;
      } else if (hasPrev) {
        data[i] = prevMask[j];
      }
      prevMask[j] = data[i];
    }
  }
}
