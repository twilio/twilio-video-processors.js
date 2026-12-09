import { Dimensions } from '../../../../types';
import { WebGL2Pipeline } from '../../../pipelines';
import { WebGL2PipelineProcessingStage } from '../../../pipelines/webgl2pipeline/WebGL2PipelineProcessingStage';

/**
 * Radius of the closing's structuring element, in output pixels. Holes up to
 * about twice this across are closed.
 */
const CLOSING_RADIUS = 12;

/**
 * The disc is sampled on a grid with this stride, which keeps it to about 110
 * taps per pass.
 */
const SAMPLE_STRIDE = 2;

/**
 * Grayscale dilation (max) or erosion (min) over a disc, at the output
 * resolution. A disc, unlike a square, does not thicken diagonal edges when
 * used for a closing.
 */
class AlphaMorphologyStage extends WebGL2Pipeline.ProcessingStage {
  constructor(
    glOut: WebGL2RenderingContext,
    operation: 'dilate' | 'erode',
    inputUnit: number,
    channel: 'a' | 'r',
    outputUnit: number,
    outputDimensions: Dimensions
  ) {
    const isDilate = operation === 'dilate';
    const steps = Math.floor(CLOSING_RADIUS / SAMPLE_STRIDE);
    super(
      { textureName: 'u_input', textureUnit: inputUnit },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_input;

          out vec4 outColor;

          void main() {
            ivec2 size = textureSize(u_input, 0);
            ivec2 p = ivec2(gl_FragCoord.xy);
            float v = ${isDilate ? '0.0' : '1.0'};
            for (int j = -${steps}; j <= ${steps}; j++) {
              for (int i = -${steps}; i <= ${steps}; i++) {
                if (i * i + j * j <= ${steps * steps}) {
                  ivec2 q = p + ivec2(i, j) * ${SAMPLE_STRIDE};
                  // Outside the frame counts as empty, so a strip between the
                  // person and the frame's edge is not closed.
                  float s = all(greaterThanEqual(q, ivec2(0))) && all(lessThan(q, size))
                    ? texelFetch(u_input, q, 0).${channel}
                    : 0.0;
                  v = ${isDilate ? 'max' : 'min'}(v, s);
                }
              }
            }
            outColor = vec4(v, 0.0, 0.0, 1.0);
          }
        `,
        glOut,
        height: outputDimensions.height,
        textureUnit: outputUnit,
        type: 'texture',
        width: outputDimensions.width
      }
    );
  }
}

/**
 * Raises the person's alpha to the closed alpha where that is higher. Raised
 * pixels take their colour from the input frame; every other pixel is copied
 * unchanged.
 */
class AlphaClosingApplyStage extends WebGL2Pipeline.ProcessingStage {
  constructor(
    glOut: WebGL2RenderingContext,
    personUnit: number,
    closedUnit: number,
    output: AlphaClosingOutput,
    outputDimensions: Dimensions
  ) {
    super(
      { textureName: 'u_person', textureUnit: personUnit },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_person;
          uniform sampler2D u_frame;
          uniform sampler2D u_closed;

          in vec2 v_texCoord;

          out vec4 outColor;

          void main() {
            vec4 person = texture(u_person, v_texCoord);
            float a = max(person.a, texture(u_closed, v_texCoord).r);
            // Within one 8-bit step: not a hole, keep the pixel as it is.
            if (a <= person.a + 1.0 / 255.0) {
              outColor = person;
              return;
            }
            outColor = vec4(texture(u_frame, v_texCoord).rgb * a, a);
          }
        `,
        glOut,
        height: outputDimensions.height,
        textureFilter: output.type === 'texture' ? output.filter : undefined,
        textureUnit: output.type === 'texture' ? output.unit : undefined,
        type: output.type,
        uniformVars: [
          { name: 'u_frame', type: 'int', values: [0] },
          { name: 'u_closed', type: 'int', values: [closedUnit] }
        ],
        width: outputDimensions.width
      }
    );
  }
}

/**
 * Where the closed person is rendered: to the canvas, or to a texture on a
 * given unit that later stages read.
 * @private
 */
export type AlphaClosingOutput =
  | { type: 'canvas' }
  | { filter?: 'linear' | 'nearest'; type: 'texture'; unit: number };

/**
 * The stages of alpha hole filling, plus the stage whose output is the
 * closed person.
 * @private
 */
export interface AlphaClosingStages {
  /**
   * The last stage; it renders the closed person to `output`.
   */
  apply: WebGL2PipelineProcessingStage;
  stages: WebGL2PipelineProcessingStage[];
}

/**
 * Builds the alpha hole filling of the person mask: a morphological closing
 * (dilate, then erode) of the person's alpha at the output resolution, after
 * the mask has been upscaled, then applied to the person. It uses texture
 * units personUnit + 2 and personUnit + 3 for its intermediate results, which
 * later stages may reuse.
 * @private
 */
export function createAlphaClosingStages(
  glOut: WebGL2RenderingContext,
  outputDimensions: Dimensions,
  personUnit: number,
  output: AlphaClosingOutput
): AlphaClosingStages {
  const dilatedUnit = personUnit + 2;
  const closedUnit = personUnit + 3;
  const apply = new AlphaClosingApplyStage(glOut, personUnit, closedUnit, output, outputDimensions);
  return {
    apply,
    stages: [
      new AlphaMorphologyStage(glOut, 'dilate', personUnit, 'a', dilatedUnit, outputDimensions),
      new AlphaMorphologyStage(glOut, 'erode', dilatedUnit, 'r', closedUnit, outputDimensions),
      apply
    ]
  };
}
