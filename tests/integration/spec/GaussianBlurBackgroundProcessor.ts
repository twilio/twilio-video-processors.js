import * as assert from 'assert';
import { GaussianBlurBackgroundProcessor, GaussianBlurBackgroundProcessorOptions } from '../../../lib';
import { compareImages, getImageFromCanvas, loadImage } from '../util';

describe('GaussianBlurBackgroundProcessor', function() {
  this.timeout(60000);

  it('should create instance', async () => {
    const options: GaussianBlurBackgroundProcessorOptions = {
      assetsPath: '',
      blurFilterRadius: 10,
      maskBlurRadius: 3,
      useWebWorker: false
    };
    const processor = new GaussianBlurBackgroundProcessor(options);
    assert.strictEqual(processor.blurFilterRadius, 10);
    assert.strictEqual(processor.maskBlurRadius, 3);
  });

  describe('bokeh', () => {
    const runWithBokeh = async (bokeh: boolean) => {
      const inputImage = await loadImage('/images/input/input_person.jpg');
      const inputCanvas = new OffscreenCanvas(inputImage.width, inputImage.height);
      inputCanvas.getContext('2d')!.drawImage(inputImage, 0, 0);
      const outputCanvas = document.createElement('canvas');
      outputCanvas.height = inputImage.height;
      outputCanvas.width = inputImage.width;

      const warnings: string[] = [];
      const originalWarn = console.warn;
      console.warn = (...args: any[]) => warnings.push(args.map(String).join(' '));
      try {
        const processor = new GaussianBlurBackgroundProcessor({
          assetsPath: '/assets',
          bokeh,
          useWebWorker: false
        });
        await processor.loadModel();
        // The first frame builds the pipelines; the second renders with them.
        await processor.processFrame(inputCanvas, outputCanvas);
        await processor.processFrame(inputCanvas, outputCanvas);
      } finally {
        console.warn = originalWarn;
      }
      const { data } = outputCanvas.getContext('2d')!.getImageData(0, 0, outputCanvas.width, outputCanvas.height);
      return { data, warnings };
    };

    it('should render without falling back to the uniform blur', async function() {
      if (!document.createElement('canvas').getContext('webgl2')) {
        this.skip();
      }
      const { data: withBokeh, warnings } = await runWithBokeh(true);
      assert.ok(
        !warnings.some((warning) => warning.includes('Bokeh is unavailable')),
        `bokeh fell back: ${warnings.join('; ')}`
      );
      const { data: withoutBokeh } = await runWithBokeh(false);

      let changed = 0;
      for (let i = 0; i < withBokeh.length; i += 4) {
        if (Math.abs(withBokeh[i] - withoutBokeh[i]) > 8) {
          changed++;
        }
      }
      assert.ok(changed > 0, 'bokeh output is identical to the uniform blur');
    });
  });

  describe('bokeh layout', () => {
    const makeGradient = (width: number, height: number) => {
      // Position-coded frame with no person: red grows with x, green with y.
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      const horizontal = ctx.createLinearGradient(0, 0, width, 0);
      horizontal.addColorStop(0, '#000000');
      horizontal.addColorStop(1, '#ff0000');
      ctx.fillStyle = horizontal;
      ctx.fillRect(0, 0, width, height);
      const vertical = ctx.createLinearGradient(0, 0, 0, height);
      vertical.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vertical.addColorStop(1, 'rgba(0, 255, 0, 1)');
      ctx.fillStyle = vertical;
      ctx.fillRect(0, 0, width, height);
      return { canvas, ctx };
    };

    const worstDrift = (out: Uint8ClampedArray, src: Uint8ClampedArray, width: number, height: number) => {
      let worst = 0;
      const margin = Math.round(width / 10);
      for (let y = margin; y < height - margin; y += 17) {
        for (let x = margin; x < width - margin; x += 17) {
          const i = (y * width + x) * 4;
          worst = Math.max(worst, Math.abs(out[i] - src[i]), Math.abs(out[i + 1] - src[i + 1]));
        }
      }
      return worst;
    };

    [
      [{ height: 720, width: 1280 }],
      [{ height: 480, width: 640 }],
      [{ height: 360, width: 640 }],
      [{ height: 720, width: 1280 }, { height: 480, width: 640 }],
      [{ height: 480, width: 640 }, { height: 720, width: 1280 }]
    ].forEach((sizes) => {
      const name = sizes.map(({ height, width }) => `${width}x${height}`).join(' then ');
      it(`should not zoom or crop frames of ${name}`, async function() {
        if (!document.createElement('canvas').getContext('webgl2')) {
          this.skip();
        }
        const processor = new GaussianBlurBackgroundProcessor({ assetsPath: '/assets', bokeh: true, useWebWorker: false });
        await processor.loadModel();
        const outputCanvas = document.createElement('canvas');
        for (const { height, width } of sizes) {
          const { canvas, ctx } = makeGradient(width, height);
          outputCanvas.height = height;
          outputCanvas.width = width;
          await processor.processFrame(canvas, outputCanvas);
          await processor.processFrame(canvas, outputCanvas);
          const out = outputCanvas.getContext('2d')!.getImageData(0, 0, width, height).data;
          const src = ctx.getImageData(0, 0, width, height).data;
          const worst = worstDrift(out, src, width, height);
          assert.ok(worst < 25, `${width}x${height} layout drifted: worst channel diff ${worst}`);
        }
      });
    });
  });

  describe('should render correct output', async () => {
    const runTest = async (options?: any) => {
      options = options || {};
      const inputCanvas = new OffscreenCanvas(1, 1);
      const outputCanvas = document.createElement('canvas');
      const inputImage = await loadImage('/images/input/input_person.jpg');

      inputCanvas.height = inputImage.height;
      inputCanvas.width = inputImage.width;
      outputCanvas.height = inputImage.height;
      outputCanvas.width = inputImage.width;
      inputCanvas.getContext('2d')!.drawImage(inputImage, 0, 0);

      const processor = new GaussianBlurBackgroundProcessor({
        // The expected images below are of the uniform gaussian blur.
        bokeh: false,
        ...options,
        assetsPath: '/assets',
        useWebWorker: false
      });

      await processor.loadModel();

      const processCount = options.processCount || 1;
      await new Promise(resolve => {
        let counter = 0;
        const render = () => {
          if (counter >= processCount) {
            return resolve(null);
          }
          processor.processFrame(inputCanvas, outputCanvas).then(() => {
            counter++;
            setTimeout(render, 0);
          });
        };
        render();
      });
      return getImageFromCanvas(outputCanvas);
    };

    [{
      name: 'using default configuration',
      expectedImageName: 'blur_default',
    },{
      name: 'using non default blurFilterRadius',
      expectedImageName: 'blur_filter_radius_30',
      options: { blurFilterRadius: 30 },
    },{
      name: 'using non default maskBlurRadius',
      expectedImageName: 'blur_mask_blur_100',
      options: { maskBlurRadius: 100 },
    }].forEach(({ name, options, expectedImageName }) => {
      it(`when ${name}`, async () => {
        const outputImageResult = await runTest(options);
        const expectedOutputImage = await loadImage(`/images/output/${expectedImageName}.png`);
        const Rembrandt = (window as any).Rembrandt;
        // WebGL renders pixels with slight variation per run. Let's put some thresholds
        // to account for those. See http://rembrandtjs.com for more information
        await compareImages(outputImageResult, expectedOutputImage, {
          thresholdType: Rembrandt.THRESHOLD_PERCENT,
          maxThreshold: 0.01,
          maxDelta: 20,
          maxOffset: 0,
        });
      });
    });
  });
});
