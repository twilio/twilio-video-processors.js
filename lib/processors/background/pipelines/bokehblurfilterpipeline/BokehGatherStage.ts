import { BOKEH_SCALE, BOKEH_TAPS } from '../../../../constants';
import { Dimensions } from '../../../../types';
import { WebGL2Pipeline } from '../../../pipelines';

/**
 * @private
 */
export interface BokehTextureBinding {
  texture: WebGLTexture;
  unit: number;
}

/**
 * @private
 */
export interface BokehGatherStageOptions {
  /** Textures to bind (camera frame and mask) before every render. */
  bindings: () => BokehTextureBinding[];
  fillRatio: number;
  glOut: WebGL2RenderingContext;
  maskUnit: number;
  maxRadius: number;
  outputDimensions: Dimensions;
  outputUnit: number;
  sourceUnit: number;
}

/**
 * Disc-gather blur of the camera frame driven by a circle of confusion (CoC).
 *
 * CoC(a) = R * max(rho, 1 - a), where a is the person alpha: the background
 * gets the full radius R and the blur ramps down to rho * R at the person.
 * Each output pixel gathers TAPS samples from a disc of radius CoC(a_p). A
 * sample q only counts if its own disc reaches p (CoC(a_q) >= d), and is
 * weighted by (1 - a_q)^2 so person colour never enters the background.
 * Renders at BOKEH_SCALE of the output size.
 * @private
 */
export class BokehGatherStage extends WebGL2Pipeline.ProcessingStage {
  private readonly _bindings: () => BokehTextureBinding[];
  private readonly _gl: WebGL2RenderingContext;

  constructor(options: BokehGatherStageOptions) {
    const {
      bindings,
      fillRatio,
      glOut,
      maskUnit,
      maxRadius,
      outputDimensions: { height, width },
      outputUnit,
      sourceUnit
    } = options;

    super(
      {
        textureName: 'u_source',
        textureUnit: sourceUnit
      },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_source;
          uniform sampler2D u_mask;
          uniform vec2 u_texel;
          uniform float u_maxRadius;
          uniform float u_fillRatio;

          in vec2 v_texCoord;

          out vec4 outColor;

          const int TAPS = ${BOKEH_TAPS};
          const float GOLDEN = 2.39996323;

          float coc(float a) {
            return u_maxRadius * max(u_fillRatio, 1.0 - a);
          }

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
          }

          void main() {
            float rp = coc(texture(u_mask, v_texCoord).a);
            float rot = hash(gl_FragCoord.xy) * 6.2831853;

            vec3 acc = vec3(0.0);
            float wsum = 0.0;
            for (int i = 0; i < TAPS; i++) {
              float r = sqrt((float(i) + 0.5) / float(TAPS)) * rp;
              float t = float(i) * GOLDEN + rot;
              vec2 offset = vec2(cos(t), sin(t)) * r;
              vec2 uv = v_texCoord + offset * u_texel;

              float aq = texture(u_mask, uv).a;
              float rq = coc(aq);
              float cover = smoothstep(r - 1.0, r + 1.0, rq);
              // Squared, so partly-person samples (an interpolated edge) are
              // suppressed much harder than a linear (1 - aq) would.
              float fg = 1.0 - aq;
              float w = cover * fg * fg;
              acc += w * texture(u_source, uv).rgb;
              wsum += w;
            }

            vec3 center = texture(u_source, v_texCoord).rgb;
            outColor = vec4(wsum > 1e-4 ? acc / wsum : center, 1.0);
          }
        `,
        glOut,
        height: Math.max(1, Math.round(height * BOKEH_SCALE)),
        textureFilter: 'linear',
        textureUnit: outputUnit,
        type: 'texture',
        width: Math.max(1, Math.round(width * BOKEH_SCALE)),
        uniformVars: [
          { name: 'u_mask', type: 'int', values: [maskUnit] },
          { name: 'u_texel', type: 'float', values: [1 / width, 1 / height] }
        ]
      }
    );

    this._bindings = bindings;
    this._gl = glOut;
    this.updateConfig(maxRadius, fillRatio);
  }

  render(): void {
    const { _gl } = this;
    this._bindings().forEach(({ texture, unit }) => {
      _gl.activeTexture(_gl.TEXTURE0 + unit);
      _gl.bindTexture(_gl.TEXTURE_2D, texture);
    });
    super.render();
  }

  updateConfig(maxRadius: number, fillRatio: number): void {
    this._setUniformVars([
      { name: 'u_maxRadius', type: 'float', values: [maxRadius] },
      { name: 'u_fillRatio', type: 'float', values: [fillRatio] }
    ]);
  }
}
