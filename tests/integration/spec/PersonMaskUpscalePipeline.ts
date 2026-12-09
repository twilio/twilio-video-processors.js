import * as assert from 'assert';
import { PersonMaskUpscalePipeline } from '../../../lib/processors/background/pipelines/personmaskupscalepipeline';

const MASK = { height: 36, width: 64 };
const OUTPUT = { height: 144, width: 256 };
// A thin stripe of low alpha inside an otherwise solid person.
const STRIPE_Y = 18;
const FRAME = [60, 140, 220];

describe('PersonMaskUpscalePipeline hole fill options', function() {
  this.timeout(10000);

  const run = (exposeMask: boolean, holeFill: boolean, alphaHoleFill: boolean) => {
    const canvas = new OffscreenCanvas(OUTPUT.width, OUTPUT.height);
    const pipeline = new PersonMaskUpscalePipeline(MASK, canvas, 8, exposeMask, holeFill, alphaHoleFill);
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    if (!gl || pipeline.outputCanvas !== canvas) {
      pipeline.cleanUp();
      return null;
    }

    const mask = new ImageData(MASK.width, MASK.height);
    for (let y = 0; y < MASK.height; y++) {
      for (let x = 0; x < MASK.width; x++) {
        const inside = x >= 8 && x < 56 && y >= 4 && y < 32;
        const stripe = y === STRIPE_Y || y === STRIPE_Y + 1;
        mask.data.set([0, 0, 0, inside ? (stripe ? 40 : 255) : 0], (y * MASK.width + x) * 4);
      }
    }
    const frame = new OffscreenCanvas(OUTPUT.width, OUTPUT.height);
    const ctx = frame.getContext('2d')!;
    ctx.fillStyle = `rgb(${FRAME.join(',')})`;
    ctx.fillRect(0, 0, OUTPUT.width, OUTPUT.height);

    pipeline.render(frame, mask);

    const pixels = new Uint8Array(OUTPUT.width * OUTPUT.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, OUTPUT.width, OUTPUT.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const error = gl.getError();
    // Canvas rows are flipped relative to the mask's.
    const i = ((OUTPUT.height - 1 - STRIPE_Y * 4) * OUTPUT.width + OUTPUT.width / 2) * 4;
    const result = {
      error,
      exposed: !!pipeline.maskTexture && !!pipeline.frameTexture,
      stripeAlpha: pixels[i + 3] / 255
    };
    pipeline.cleanUp();
    return result;
  };

  [false, true].forEach((exposeMask) => {
    [false, true].forEach((holeFill) => {
      [false, true].forEach((alphaHoleFill) => {
        it(`should render without GL errors (exposeMask ${exposeMask}, holeFill ${holeFill}, alphaHoleFill ${alphaHoleFill})`, function() {
          const result = run(exposeMask, holeFill, alphaHoleFill);
          if (!result) {
            this.skip();
          }
          assert.strictEqual(result!.error, 0);
          assert.strictEqual(result!.exposed, exposeMask);
        });
      });
    });
  });

  [false, true].forEach((exposeMask) => {
    it(`should close a hole in the mask only with alphaHoleFill (exposeMask ${exposeMask})`, function() {
      const without = run(exposeMask, false, false);
      const withFill = run(exposeMask, false, true);
      if (!without || !withFill) {
        this.skip();
      }
      assert.ok(without!.stripeAlpha < 0.85, `test setup: stripe should be a hole, alpha ${without!.stripeAlpha}`);
      assert.ok(withFill!.stripeAlpha > 0.95, `hole not closed: ${withFill!.stripeAlpha}`);
    });
  });
});
