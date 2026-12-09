import { Dimensions } from '../../../../types';
import { WebGL2Pipeline } from '../../../pipelines';
import { MASK_TEXTURE_UNIT } from '../personmaskupscalepipeline/MaskBlitStage';
import { BokehGatherStage } from './BokehGatherStage';
import { BokehUpsampleStage } from './BokehUpsampleStage';

const FRAME_UNIT = 0;
const GATHER_OUTPUT_UNIT = 6;

/**
 * Renders the blurred background layer of the Gaussian blur processor with a
 * bokeh (circle-of-confusion) blur of the camera frame driven by the person
 * mask, into the canvas of the GL context it is built on. It shares that
 * context with the PersonMaskUpscalePipeline whose mask and frame textures it
 * reads, so it must be rebuilt whenever that pipeline is.
 * @private
 */
export class BokehBlurFilterPipeline extends WebGL2Pipeline {
  private readonly _gatherStage: BokehGatherStage;
  private readonly _upsampleStage: BokehUpsampleStage;

  constructor(
    glOut: WebGL2RenderingContext,
    outputDimensions: Dimensions,
    maskTexture: WebGLTexture,
    frameTexture: WebGLTexture,
    maxRadius: number,
    fillRatio: number
  ) {
    super();

    const gatherStage = new BokehGatherStage({
      bindings: () => [
        { texture: frameTexture, unit: FRAME_UNIT },
        { texture: maskTexture, unit: MASK_TEXTURE_UNIT }
      ],
      fillRatio,
      glOut,
      maskUnit: MASK_TEXTURE_UNIT,
      maxRadius,
      outputDimensions,
      outputUnit: GATHER_OUTPUT_UNIT,
      sourceUnit: FRAME_UNIT
    });
    this._gatherStage = gatherStage;
    this._upsampleStage = new BokehUpsampleStage(
      glOut,
      GATHER_OUTPUT_UNIT,
      () => gatherStage.outputTexture!
    );

    // Constructing a texture-output stage leaves its framebuffer bound.
    // Later pipelines expect the default framebuffer (the canvas).
    glOut.bindFramebuffer(glOut.FRAMEBUFFER, null);
  }

  cleanUp(): void {
    this._gatherStage.cleanUp();
    this._upsampleStage.cleanUp();
  }

  /**
   * Draw the blurred background layer into the canvas.
   */
  render(): void {
    this._gatherStage.render();
    this._upsampleStage.render();
  }

  updateConfig(maxRadius: number, fillRatio: number): void {
    this._gatherStage.updateConfig(maxRadius, fillRatio);
  }
}
