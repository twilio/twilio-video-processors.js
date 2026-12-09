import * as assert from 'assert';
import { BokehBlurFilterPipeline } from '../../../lib/processors/background/pipelines/bokehblurfilterpipeline';

const SIZE = 64;
const HALF = SIZE / 2;
const RADIUS = 8;
const FILL_RATIO = 0.25;

type Rgba = [number, number, number, number];

function createTexture(
  gl: WebGL2RenderingContext,
  pixel: (x: number, y: number) => Rgba,
  width: number = SIZE,
  height: number = SIZE
): WebGLTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return texture;
}

describe('BokehBlurFilterPipeline', function() {
  this.timeout(10000);

  let canvas: OffscreenCanvas;
  let gl: WebGL2RenderingContext | null;

  const render = (
    frame: (x: number, y: number) => Rgba,
    mask: (x: number, y: number) => Rgba
  ): Uint8Array => {
    const frameTexture = createTexture(gl!, frame);
    const maskTexture = createTexture(gl!, mask);
    const pipeline = new BokehBlurFilterPipeline(
      gl!,
      { height: SIZE, width: SIZE },
      maskTexture,
      frameTexture,
      RADIUS,
      FILL_RATIO
    );
    pipeline.render();
    const pixels = new Uint8Array(SIZE * SIZE * 4);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.readPixels(0, 0, SIZE, SIZE, gl!.RGBA, gl!.UNSIGNED_BYTE, pixels);
    pipeline.cleanUp();
    gl!.deleteTexture(frameTexture);
    gl!.deleteTexture(maskTexture);
    return pixels;
  };

  const at = (pixels: Uint8Array, x: number, y: number): Rgba => {
    const i = (y * SIZE + x) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
  };

  beforeEach(function() {
    canvas = new OffscreenCanvas(SIZE, SIZE);
    gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) {
      // The pipeline needs WebGL2; the processors fall back without it.
      this.skip();
    }
  });

  // Left half: red person (alpha 1). Right half: blue background (alpha 0).
  const redFrame = (x: number): Rgba => x < HALF ? [255, 0, 0, 255] : [0, 0, 255, 255];
  const personMask = (x: number): Rgba => x < HALF ? [255, 0, 0, 255] : [0, 0, 0, 0];

  it('should not bleed person colour into the background', () => {
    const pixels = render(redFrame, personMask);
    for (let y = 0; y < SIZE; y++) {
      for (let x = HALF; x < SIZE; x++) {
        const [r, , b] = at(pixels, x, y);
        // The mask and frame are sampled with linear filtering, so a few
        // taps within a pixel of the boundary land on sub-texel blends of
        // person and background. A uniform blur of this radius would leak
        // well over 70 here.
        const maxRed = x <= HALF + 1 ? 20 : 3;
        assert.ok(r <= maxRed, `red leaked at (${x}, ${y}): r=${r}`);
        assert.ok(b >= 235, `background lost its colour at (${x}, ${y}): b=${b}`);
      }
    }
  });

  it('should fill the strip just under the person with background colour', () => {
    const pixels = render(redFrame, personMask);
    // Within RADIUS * FILL_RATIO (2px) of the boundary, the hidden layer is
    // background-coloured so the soft edge of the person doesn't show red.
    for (let y = 0; y < SIZE; y++) {
      const [r, , b] = at(pixels, HALF - 1, y);
      assert.ok(b > r, `edge strip is not background-coloured at y=${y}: r=${r} b=${b}`);
    }
  });

  it('should return a uniform source unchanged', () => {
    const pixels = render(
      () => [200, 100, 50, 255],
      (x) => x < HALF ? [255, 0, 0, 255] : [0, 0, 0, 0]
    );
    for (let y = 0; y < SIZE; y += 7) {
      for (let x = 0; x < SIZE; x += 7) {
        const [r, g, b, a] = at(pixels, x, y);
        assert.ok(Math.abs(r - 200) <= 3, `r at (${x}, ${y}) = ${r}`);
        assert.ok(Math.abs(g - 100) <= 3, `g at (${x}, ${y}) = ${g}`);
        assert.ok(Math.abs(b - 50) <= 3, `b at (${x}, ${y}) = ${b}`);
        assert.strictEqual(a, 255);
      }
    }
  });

  it('should not throw when updating the config and rendering again', () => {
    const frameTexture = createTexture(gl!, redFrame);
    const maskTexture = createTexture(gl!, personMask);
    const pipeline = new BokehBlurFilterPipeline(
      gl!, { height: SIZE, width: SIZE }, maskTexture, frameTexture, RADIUS, FILL_RATIO
    );
    pipeline.render();
    pipeline.updateConfig(4, 0.5);
    pipeline.render();
    pipeline.cleanUp();
    assert.strictEqual(gl!.getError(), gl!.NO_ERROR);
  });

  [
    { height: 48, width: 64 },
    { height: 48, width: 96 },
    { height: 72, width: 128 }
  ].forEach(({ height, width }) => {
    it(`should keep the layout of a ${width}x${height} frame (no zoom or crop)`, () => {
      const nonSquareCanvas = new OffscreenCanvas(width, height);
      const nonSquareGl = nonSquareCanvas.getContext('webgl2') as WebGL2RenderingContext;
      // Position-coded frame: red grows with x, green with y. Blurring a
      // linear gradient with a symmetric disc leaves it unchanged away from
      // the borders, so any zoom, crop or axis mix-up shows up directly.
      const frameTexture = createTexture(nonSquareGl, (x, y) => [
        Math.round(255 * x / (width - 1)),
        Math.round(255 * y / (height - 1)),
        0,
        255
      ], width, height);
      const maskTexture = createTexture(nonSquareGl, () => [0, 0, 0, 0], width, height);
      const pipeline = new BokehBlurFilterPipeline(
        nonSquareGl,
        { height, width },
        maskTexture,
        frameTexture,
        4,
        FILL_RATIO
      );
      pipeline.render();
      const pixels = new Uint8Array(width * height * 4);
      nonSquareGl.bindFramebuffer(nonSquareGl.FRAMEBUFFER, null);
      nonSquareGl.readPixels(0, 0, width, height, nonSquareGl.RGBA, nonSquareGl.UNSIGNED_BYTE, pixels);
      pipeline.cleanUp();

      // readPixels rows are bottom-up: frame row y is read row height-1-y.
      const margin = 8;
      for (let y = margin; y < height - margin; y += 5) {
        for (let x = margin; x < width - margin; x += 5) {
          const i = ((height - 1 - y) * width + x) * 4;
          const expectedR = 255 * x / (width - 1);
          const expectedG = 255 * y / (height - 1);
          assert.ok(
            Math.abs(pixels[i] - expectedR) <= 14 && Math.abs(pixels[i + 1] - expectedG) <= 14,
            `layout drifted at (${x}, ${y}) of ${width}x${height}: got (${pixels[i]}, ${pixels[i + 1]}), expected (${Math.round(expectedR)}, ${Math.round(expectedG)})`
          );
        }
      }
    });
  });
});
