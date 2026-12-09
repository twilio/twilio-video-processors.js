import { WebGL2Pipeline } from '../../../pipelines';

/**
 * Copies the half-resolution gather result to the canvas at full resolution,
 * with linear filtering. @private
 */
export class BokehUpsampleStage extends WebGL2Pipeline.ProcessingStage {
  private readonly _gl: WebGL2RenderingContext;
  private readonly _getTexture: () => WebGLTexture;
  private readonly _inputUnit: number;

  constructor(
    glOut: WebGL2RenderingContext,
    inputUnit: number,
    getTexture: () => WebGLTexture
  ) {
    super(
      {
        textureName: 'u_input',
        textureUnit: inputUnit
      },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_input;

          in vec2 v_texCoord;

          out vec4 outColor;

          void main() {
            outColor = vec4(texture(u_input, v_texCoord).rgb, 1.0);
          }
        `,
        glOut,
        type: 'canvas'
      }
    );
    this._gl = glOut;
    this._getTexture = getTexture;
    this._inputUnit = inputUnit;
  }

  render(): void {
    const { _gl } = this;
    _gl.activeTexture(_gl.TEXTURE0 + this._inputUnit);
    _gl.bindTexture(_gl.TEXTURE_2D, this._getTexture());
    super.render();
  }
}
