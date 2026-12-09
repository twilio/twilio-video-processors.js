import { Dimensions } from '../../../../types';
import { WebGL2Pipeline } from '../../../pipelines';

/**
 * Texture unit holding the upscaled, premultiplied person (output of the
 * vertical bilateral pass) that the hole fill reads.
 * @private
 */
export const HOLE_FILL_PERSON_TEXTURE_UNIT = 3;

// The input frame, as uploaded by the pipeline's input stage.
const INPUT_FRAME_TEXTURE_UNIT = 0;

/**
 * Number of half-resolution levels in the push-pull pyramid. Level n covers
 * 2^(n + 1) output pixels per texel, so five levels let a trusted pixel fill
 * edge bands tens of pixels wide.
 */
const LEVELS = 5;

// Pyramid textures are RGBA8 holding (unpremultiplied colour, confidence).
// Keeping colour unpremultiplied preserves its precision where confidence is low.
const FIRST_PYRAMID_UNIT = HOLE_FILL_PERSON_TEXTURE_UNIT + 1;

const SHARED_GLSL = `
  // Confidence that a pixel of alpha a is known-good foreground colour.
  float trust(float a) {
    return smoothstep(0.9, 1.0, a);
  }

  // Bilinear sample of a (colour, confidence) texture, weighting each texel's
  // colour by its confidence so empty texels do not darken the result.
  vec4 sampleFill(sampler2D tex, vec2 uv) {
    ivec2 size = textureSize(tex, 0);
    vec2 f = uv * vec2(size) - 0.5;
    ivec2 base = ivec2(floor(f));
    vec2 t = f - vec2(base);
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    float conf = 0.0;
    for (int j = 0; j < 2; j++) {
      for (int i = 0; i < 2; i++) {
        ivec2 p = clamp(base + ivec2(i, j), ivec2(0), size - 1);
        vec4 s = texelFetch(tex, p, 0);
        float bw = (i == 0 ? 1.0 - t.x : t.x) * (j == 0 ? 1.0 - t.y : t.y);
        acc += bw * s.w * s.rgb;
        wsum += bw * s.w;
        conf += bw * s.w;
      }
    }
    return wsum > 1e-5 ? vec4(acc / wsum, conf) : vec4(0.0);
  }
`;

/**
 * Push: halves the resolution. The first level of each chain reads the
 * person and gives each pixel a confidence: 'foreground' chains trust solid
 * person pixels (colour from the person), 'background' chains trust pixels
 * with no person (colour from the input frame). Later levels read a previous
 * level. Each output texel is the confidence-weighted mean colour of a 2x2
 * block, with the block's mean confidence.
 * @private
 */
export class HoleFillDownStage extends WebGL2Pipeline.ProcessingStage {
  constructor(
    glOut: WebGL2RenderingContext,
    inputUnit: number,
    source: 'foreground' | 'background' | 'level',
    outputUnit: number,
    outputDimensions: Dimensions
  ) {
    const fetchTexel = {
      background: `
            float a = texelFetch(u_input, clamp(p, ivec2(0), size - 1), 0).a;
            vec3 c = texture(u_frame, (vec2(clamp(p, ivec2(0), size - 1)) + 0.5) / vec2(size)).rgb;
            return vec4(c, 1.0 - smoothstep(0.02, 0.15, a));`,
      foreground: `
            vec4 s = texelFetch(u_input, clamp(p, ivec2(0), size - 1), 0);
            return vec4(s.rgb / max(s.a, 1e-3), trust(s.a));`,
      level: `
            return texelFetch(u_input, clamp(p, ivec2(0), size - 1), 0);`
    }[source];

    super(
      { textureName: 'u_input', textureUnit: inputUnit },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_input;
          uniform sampler2D u_frame;

          out vec4 outColor;

          ${SHARED_GLSL}

          vec4 fetchTexel(ivec2 p, ivec2 size) {${fetchTexel}
          }

          void main() {
            ivec2 size = textureSize(u_input, 0);
            ivec2 base = ivec2(gl_FragCoord.xy) * 2;
            vec3 acc = vec3(0.0);
            float wsum = 0.0;
            for (int j = 0; j < 2; j++) {
              for (int i = 0; i < 2; i++) {
                vec4 s = fetchTexel(base + ivec2(i, j), size);
                acc += s.w * s.rgb;
                wsum += s.w;
              }
            }
            outColor = wsum > 1e-5
              ? vec4(acc / wsum, wsum / 4.0)
              : vec4(0.0);
          }
        `,
        glOut,
        height: outputDimensions.height,
        textureUnit: outputUnit,
        type: 'texture',
        uniformVars: [
          { name: 'u_frame', type: 'int', values: [INPUT_FRAME_TEXTURE_UNIT] }
        ],
        width: outputDimensions.width
      }
    );
  }
}

/**
 * Pull: fills the holes of a level from the (already filled) coarser level.
 * Where a texel's own confidence is c, the coarser estimate contributes
 * with weight 1 - c.
 * @private
 */
export class HoleFillUpStage extends WebGL2Pipeline.ProcessingStage {
  constructor(
    glOut: WebGL2RenderingContext,
    ownUnit: number,
    parentUnit: number,
    outputUnit: number,
    outputDimensions: Dimensions
  ) {
    super(
      { textureName: 'u_own', textureUnit: ownUnit },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_own;
          uniform sampler2D u_parent;

          in vec2 v_texCoord;

          out vec4 outColor;

          ${SHARED_GLSL}

          void main() {
            vec4 own = texelFetch(u_own, ivec2(gl_FragCoord.xy), 0);
            vec4 parent = sampleFill(u_parent, v_texCoord);
            float pw = (1.0 - own.w) * parent.w;
            float w = own.w + pw;
            vec3 color = w > 1e-5
              ? (own.w * own.rgb + pw * parent.rgb) / w
              : vec3(0.0);
            outColor = vec4(color, w);
          }
        `,
        glOut,
        height: outputDimensions.height,
        textureUnit: outputUnit,
        type: 'texture',
        uniformVars: [
          { name: 'u_parent', type: 'int', values: [parentUnit] }
        ],
        width: outputDimensions.width
      }
    );
  }
}

/**
 * Removes the old background's contribution from the person's soft edge.
 * The pixel's own colour C is kept; only what the estimated foreground F~
 * and background B~ colours say is contamination is corrected:
 *
 *   F = F~ + a * (C - a * F~ - (1 - a) * B~) / (a^2 + (1 - a)^2)
 *
 * so detail in C survives, instead of being replaced by a smooth average of
 * the surroundings. Alpha is never modified, and pixels that are solid, or
 * nearly transparent, are copied unchanged.
 * @private
 */
export class HoleFillCompositeStage extends WebGL2Pipeline.ProcessingStage {
  constructor(
    glOut: WebGL2RenderingContext,
    personUnit: number,
    foregroundFillUnit: number,
    backgroundFillUnit: number,
    height: number = glOut.canvas.height,
    width: number = glOut.canvas.width
  ) {
    super(
      { textureName: 'u_person', textureUnit: personUnit },
      {
        fragmentShaderSource: `#version 300 es
          precision highp float;

          uniform sampler2D u_person;
          uniform sampler2D u_frame;
          uniform sampler2D u_foregroundFill;
          uniform sampler2D u_backgroundFill;

          in vec2 v_texCoord;

          out vec4 outColor;

          ${SHARED_GLSL}

          void main() {
            vec4 person = texture(u_person, v_texCoord);
            float a = person.a;
            if (a <= 0.02 || trust(a) >= 1.0) {
              outColor = person;
              return;
            }
            vec3 c = texture(u_frame, v_texCoord).rgb;
            vec4 f = sampleFill(u_foregroundFill, v_texCoord);
            vec4 b = sampleFill(u_backgroundFill, v_texCoord);
            vec3 corrected = clamp(
              f.rgb + a * (c - a * f.rgb - (1.0 - a) * b.rgb)
                / (a * a + (1.0 - a) * (1.0 - a)),
              0.0,
              1.0
            );
            // Without trusted foreground and background nearby (e.g. a lone
            // strand), there is nothing to estimate from: keep the colour.
            float k = smoothstep(0.01, 0.08, f.w) * smoothstep(0.01, 0.08, b.w);
            outColor = vec4(mix(c, corrected, k) * a, a);
          }
        `,
        glOut,
        height,
        type: 'canvas',
        uniformVars: [
          { name: 'u_frame', type: 'int', values: [INPUT_FRAME_TEXTURE_UNIT] },
          { name: 'u_foregroundFill', type: 'int', values: [foregroundFillUnit] },
          { name: 'u_backgroundFill', type: 'int', values: [backgroundFillUnit] }
        ],
        width
      }
    );
  }
}

/**
 * Builds the push-pull stages, in render order: a foreground chain and a
 * background chain (LEVELS pushes and LEVELS - 1 pulls each), then the
 * composite that renders to the canvas. The chains share their intermediate
 * texture units, since the foreground chain is finished before the background
 * chain starts; only the two filled results get units of their own.
 * @private
 */
export function createHoleFillStages(
  glOut: WebGL2RenderingContext,
  outputDimensions: Dimensions,
  personUnit: number = HOLE_FILL_PERSON_TEXTURE_UNIT
): (HoleFillDownStage | HoleFillUpStage | HoleFillCompositeStage)[] {
  const levelDimensions: Dimensions[] = [];
  let { height, width } = outputDimensions;
  for (let i = 0; i < LEVELS; i++) {
    height = Math.max(1, Math.ceil(height / 2));
    width = Math.max(1, Math.ceil(width / 2));
    levelDimensions.push({ height, width });
  }

  const stages: (HoleFillDownStage | HoleFillUpStage | HoleFillCompositeStage)[] = [];

  const addChain = (source: 'foreground' | 'background', finalUnit: number): void => {
    // Push. Level i lives on unit FIRST_PYRAMID_UNIT + i.
    for (let i = 0; i < LEVELS; i++) {
      stages.push(new HoleFillDownStage(
        glOut,
        i === 0 ? personUnit : FIRST_PYRAMID_UNIT + i - 1,
        i === 0 ? source : 'level',
        FIRST_PYRAMID_UNIT + i,
        levelDimensions[i]
      ));
    }

    // Pull. Filled level i lives on unit FIRST_PYRAMID_UNIT + LEVELS + (LEVELS - 2 - i),
    // except level 0, which lives on finalUnit. The coarsest level is already complete.
    const filledUnit = (level: number): number => {
      if (level === 0) {
        return finalUnit;
      }
      return level === LEVELS - 1
        ? FIRST_PYRAMID_UNIT + level
        : FIRST_PYRAMID_UNIT + LEVELS + (LEVELS - 2 - level);
    };
    for (let i = LEVELS - 2; i >= 0; i--) {
      stages.push(new HoleFillUpStage(
        glOut,
        FIRST_PYRAMID_UNIT + i,
        filledUnit(i + 1),
        filledUnit(i),
        levelDimensions[i]
      ));
    }
  };

  const foregroundFillUnit = FIRST_PYRAMID_UNIT + 2 * LEVELS - 1;
  const backgroundFillUnit = foregroundFillUnit + 1;
  addChain('foreground', foregroundFillUnit);
  addChain('background', backgroundFillUnit);

  stages.push(new HoleFillCompositeStage(
    glOut,
    personUnit,
    foregroundFillUnit,
    backgroundFillUnit,
    outputDimensions.height,
    outputDimensions.width
  ));
  return stages;
}
