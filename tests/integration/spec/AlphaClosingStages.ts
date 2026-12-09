import * as assert from 'assert';
import { createAlphaClosingStages } from '../../../lib/processors/background/pipelines/personmaskupscalepipeline/AlphaClosingStages';

const SIZE = 128;
const PERSON_UNIT = 3;
const SOLID = { x0: 10, x1: 118, y0: 10, y1: 118 };
// A thin stripe of low alpha inside the person: the kind of hole to close.
const STRIPE = { x0: 70, x1: 110, y0: 30, y1: 42 };
// A hole too large to be a model glitch: it must stay.
const BIG_HOLE = { x0: 14, x1: 64, y0: 60, y1: 110 };
const HOLE_ALPHA = 0.2;
const FRAME = [30, 120, 200];

const within = (r: { x0: number; x1: number; y0: number; y1: number }, x: number, y: number): boolean =>
  x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
const alphaAt = (x: number, y: number): number => {
  if (!within(SOLID, x, y)) {
    return 0;
  }
  return within(STRIPE, x, y) || within(BIG_HOLE, x, y) ? HOLE_ALPHA : 1;
};

describe('AlphaClosingStages', () => {
  const render = () => {
    const canvas = new OffscreenCanvas(SIZE, SIZE);
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) {
      return null;
    }

    const stages = createAlphaClosingStages(gl, { height: SIZE, width: SIZE }, PERSON_UNIT, { type: 'canvas' }).stages;

    // Create the inputs after the stages: stage constructors bind their own
    // textures on whichever unit is active.
    const upload = (unit: number, data: Uint8Array) => {
      const texture = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    };
    const person = new Uint8Array(SIZE * SIZE * 4);
    const frame = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const a = alphaAt(x, y);
        person.set([...FRAME.map((c) => Math.round(c * a)), Math.round(255 * a)], (y * SIZE + x) * 4);
        frame.set([...FRAME, 255], (y * SIZE + x) * 4);
      }
    }
    upload(PERSON_UNIT, person);
    upload(0, frame);

    stages.forEach((stage) => stage.render());

    const pixels = new Uint8Array(SIZE * SIZE * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    assert.strictEqual(gl.getError(), gl.NO_ERROR);
    stages.forEach((stage) => stage.cleanUp());

    // Rows are the same either side of the canvas flip only for symmetric
    // input, so read with the flip undone.
    const at = (x: number, y: number) => {
      const i = ((SIZE - 1 - y) * SIZE + x) * 4;
      return { a: pixels[i + 3] / 255, raw: [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]] };
    };
    return { at, person };
  };

  it('should fill a thin hole inside the person', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    [[80, 36], [90, 34], [100, 38]].forEach(([x, y]) => {
      assert.ok(result!.at(x, y).a > 0.95, `hole at (${x}, ${y}) not filled: ${result!.at(x, y).a}`);
    });
  });

  it('should take the colour of filled pixels from the input frame', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    const { raw } = result!.at(90, 36);
    FRAME.forEach((c, i) => {
      assert.ok(Math.abs(raw[i] - c * raw[3] / 255) <= 3, `channel ${i}: ${raw}`);
    });
  });

  it('should leave a hole that is too large', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    assert.ok(Math.abs(result!.at(39, 85).a - HOLE_ALPHA) < 0.02, `large hole changed: ${result!.at(39, 85).a}`);
  });

  it('should leave the silhouette and solid pixels bit-identical', function() {
    const result = render();
    if (!result) {
      this.skip();
    }
    [[2, 2], [5, 64], [124, 64], [9, 60], [118, 60], [30, 20], [40, 30], [100, 100]].forEach(([x, y]) => {
      const i = (y * SIZE + x) * 4;
      const expected = Array.from(result!.person.slice(i, i + 4));
      assert.deepStrictEqual(result!.at(x, y).raw, expected, `pixel (${x}, ${y}) changed`);
    });
  });
});
