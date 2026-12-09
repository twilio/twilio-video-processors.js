import * as assert from 'assert';
import {
  createHoleFillStages,
  HOLE_FILL_PERSON_TEXTURE_UNIT
} from '../../../lib/processors/background/pipelines/personmaskupscalepipeline/HoleFillStages';

const WIDTH = 128;
const HEIGHT = 32;
const ROW = HEIGHT >> 1;
const PERSON = [200, 40, 40];
const WHITE = [255, 255, 255];
const ISOLATED_X = 118;
const RAMP_START = 40;
const RAMP_WIDTH = 24; // wider than the gather radius the previous approach needed

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const alphaAt = (x: number): number => x === ISOLATED_X
  ? 0.5 // a lone partial pixel with no solid foreground nearby
  : clamp01((RAMP_START + RAMP_WIDTH - (x + 0.5)) / RAMP_WIDTH);
// Unpremultiplied colour: the edge is contaminated with the (white) room.
const colourAt = (x: number, personGreen: (x: number) => number = () => PERSON[1]): number[] => {
  if (x === ISOLATED_X) {
    return WHITE;
  }
  const t = clamp01((x - RAMP_START) / RAMP_WIDTH);
  const person = [PERSON[0], personGreen(x), PERSON[2]];
  return person.map((c, i) => c * (1 - t) + WHITE[i] * t);
};

describe('HoleFillStages', () => {
  const render = (personGreen?: (x: number) => number) => {
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) {
      return null;
    }

    const stages = createHoleFillStages(gl, { height: HEIGHT, width: WIDTH });

    // Create the input after the stages: stage constructors bind their own
    // textures on whichever unit is active.
    const data = new Uint8Array(WIDTH * HEIGHT * 4);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const a = alphaAt(x);
        const [r, g, b] = colourAt(x, personGreen).map((c) => c * a);
        data.set([r, g, b, 255 * a].map(Math.round), (y * WIDTH + x) * 4);
      }
    }
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + HOLE_FILL_PERSON_TEXTURE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, WIDTH, HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);

    // The input frame (unit 0): the person over a white room, so the edge
    // carries a mix of both.
    const frame = new Uint8Array(WIDTH * HEIGHT * 4);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        frame.set([...colourAt(x, personGreen).map(Math.round), 255], (y * WIDTH + x) * 4);
      }
    }
    const frameTexture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frameTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, WIDTH, HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame);

    stages.forEach((stage) => stage.render());

    const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    assert.strictEqual(gl.getError(), gl.NO_ERROR);
    stages.forEach((stage) => stage.cleanUp());

    const at = (x: number) => {
      const i = (ROW * WIDTH + x) * 4;
      const a = pixels[i + 3] / 255;
      return {
        a,
        g: a > 0 ? pixels[i + 1] / a : 0,
        raw: [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]]
      };
    };
    return { at, input: data };
  };

  it('should replace the contaminated colour of a wide edge with the person colour', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    for (let x = 46; x <= 60; x++) {
      const input = colourAt(x)[1];
      const output = result!.at(x).g;
      assert.ok(input > 90, `test setup: x=${x} should be contaminated`);
      // Closer to the person (40) than to white (255), and well below the input.
      assert.ok(output < 65, `fringe x=${x} not cleaned: ${input.toFixed(0)} -> ${output.toFixed(0)}`);
    }
  });

  it('should leave alpha untouched', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    for (let x = 0; x < WIDTH; x++) {
      assert.ok(Math.abs(result!.at(x).a - alphaAt(x)) < 0.01, `alpha changed at x=${x}`);
    }
  });

  it('should leave solid and empty pixels bit-identical', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    [2, 10, 20, 35, 90, 100, 126].forEach((x) => {
      const i = (ROW * WIDTH + x) * 4;
      const expected = Array.from(result!.input.slice(i, i + 4));
      assert.deepStrictEqual(result!.at(x).raw, expected, `pixel x=${x} changed`);
    });
  });

  it('should keep the colour where there is no solid foreground in range', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    const i = (ROW * WIDTH + ISOLATED_X) * 4;
    const expected = Array.from(result!.input.slice(i, i + 4));
    result!.at(ISOLATED_X).raw.forEach((value, c) => {
      assert.ok(Math.abs(value - expected[c]) <= 2, `isolated pixel changed: ${result!.at(ISOLATED_X).raw} vs ${expected}`);
    });
  });

  it('should keep detail in the original colour instead of a smooth average of the surroundings', function() {
    // The person's green rises across the edge. A smooth fill would flatten
    // it to the solid interior's value; correcting only the room's
    // contribution keeps the rise.
    const personGreen = (x: number) => 80 + x;
    const result = render(personGreen);
    if (!result) {
      this.skip();
    }
    const xs = [44, 46, 48];
    const outputs = xs.map((x) => result!.at(x).g);
    outputs.forEach((output, i) => {
      const x = xs[i];
      assert.ok(Math.abs(output - personGreen(x)) < 8, `x=${x} ${output.toFixed(0)} too far from ${personGreen(x)}`);
    });
    // The rise survives, instead of a flat fill.
    assert.ok(outputs[2] > outputs[0], `rise lost: ${outputs.map((o) => o.toFixed(0)).join(', ')}`);
  });
});
