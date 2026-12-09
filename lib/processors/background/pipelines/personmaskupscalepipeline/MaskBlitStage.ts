import { WebGL2Pipeline } from '../../../pipelines';

/**
 * Texture unit holding the upscaled, premultiplied person (output of the
 * vertical bilateral pass) when the pipeline exposes its mask texture.
 * @private
 */
export const MASK_TEXTURE_UNIT = 3;

/**
 * Copies the upscaled person from the mask texture to the canvas, unchanged.
 * Used as the terminal stage when the vertical bilateral pass renders to a
 * texture (so later pipelines can read the mask) but light wrap is off.
 * @private
 */
export class MaskBlitStage extends WebGL2Pipeline.ProcessingStage {
  constructor(glOut: WebGL2RenderingContext, personUnit: number = MASK_TEXTURE_UNIT) {
    super(
      {
        textureName: 'u_person',
        textureUnit: personUnit
      },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_person;

          in vec2 v_texCoord;

          out vec4 outColor;

          void main() {
            outColor = texture(u_person, v_texCoord);
          }
        `,
        glOut,
        type: 'canvas'
      }
    );
  }
}
