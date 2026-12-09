import * as assert from 'assert';
import * as sinon from 'sinon';
import { GaussianBlurBackgroundProcessor } from '../../../../../lib';
import { BLUR_FILTER_RADIUS } from '../../../../../lib/constants';

describe('GaussianBlurBackgroundProcessor', () => {
  let consoleWarnStub: any;
  before(() => {
    consoleWarnStub = sinon.stub(console, 'warn');
  });

  after(() => {
    consoleWarnStub.restore();
  });

  [
    null,
    undefined,
    {},
    { blurFilterRadius: null },
    { blurFilterRadius: undefined },
    { blurFilterRadius: 0 },
    { blurFilterRadius: 1 },
    { blurFilterRadius: 2 }
  ].forEach((option: any) => {
    const useDefault = !option || !option.blurFilterRadius || option.blurFilterRadius < 1;
    const param = option ? JSON.stringify(option) : option;
    it(`should set blurFilterRadius to ${useDefault ? 'default' : option.blurFilterRadius} if option is ${param}`, () => {
      const processor = new GaussianBlurBackgroundProcessor({ ...option, assetsPath: 'foo' });
      const expected = useDefault ? BLUR_FILTER_RADIUS : option.blurFilterRadius;
      assert.strictEqual(processor.blurFilterRadius, expected);
    });

    if (option) {
      it(`should set blurFilterRadius to ${useDefault ? 'default' : option.blurFilterRadius} if blurFilterRadius being set is ${option.blurFilterRadius}`, () => {
        const processor = new GaussianBlurBackgroundProcessor({ assetsPath: 'foo' });
        processor.blurFilterRadius = option.blurFilterRadius;
        const expected = useDefault ? BLUR_FILTER_RADIUS : option.blurFilterRadius;
        assert.strictEqual(processor.blurFilterRadius, expected);
      });
    }
  });

  describe('alphaHoleFill', () => {
    const options = { assetsPath: 'foo', useWebWorker: false } as any;

    it('should default to true', () => {
      assert.strictEqual(new GaussianBlurBackgroundProcessor(options).alphaHoleFill, true);
    });

    [false, true].forEach((value) => {
      it(`should be ${value} if alphaHoleFill in the constructor is ${value}`, () => {
        assert.strictEqual(new GaussianBlurBackgroundProcessor({ ...options, alphaHoleFill: value }).alphaHoleFill, value);
      });
    });

    it('should update the pipeline only when the value changes', () => {
      const processor = new GaussianBlurBackgroundProcessor(options);
      const calls: boolean[] = [];
      (processor as any)._backgroundProcessorPipeline.setAlphaHoleFill = (enabled: boolean) => {
        calls.push(enabled);
        return Promise.resolve();
      };
      processor.alphaHoleFill = true;
      processor.alphaHoleFill = false;
      processor.alphaHoleFill = false;
      processor.alphaHoleFill = true;
      assert.deepStrictEqual(calls, [false, true]);
      assert.strictEqual(processor.alphaHoleFill, true);
    });
  });

  describe('bokeh', () => {
    const options = { assetsPath: 'foo' };
    const defaults = { fillRatio: 0.25 };

    [
      { input: undefined, expected: defaults },
      { input: true, expected: defaults },
      { input: false, expected: false },
      { input: {}, expected: defaults },
      { input: { radius: 20, fillRatio: 0.5 }, expected: { radius: 20, fillRatio: 0.5 } },
      { input: { radius: 1000 }, expected: { radius: 64, fillRatio: 0.25 } },
      { input: { radius: 0 }, expected: { radius: 1, fillRatio: 0.25 } },
      { input: { fillRatio: 5 }, expected: { fillRatio: 1 } },
      { input: { fillRatio: 0 }, expected: { fillRatio: 0.05 } },
      { input: { radius: NaN, fillRatio: NaN }, expected: defaults },
      { input: null, expected: defaults },
      { input: 'foo', expected: defaults }
    ].forEach(({ input, expected }) => {
      it(`should resolve ${JSON.stringify(input)} to ${JSON.stringify(expected)} in the constructor`, () => {
        const processor = new GaussianBlurBackgroundProcessor({ ...options, bokeh: input as any });
        assert.deepStrictEqual(processor.bokeh, expected);
      });

      if (input !== undefined) {
        it(`should resolve ${JSON.stringify(input)} to ${JSON.stringify(expected)} in the setter`, () => {
          const processor = new GaussianBlurBackgroundProcessor({ ...options, bokeh: !expected });
          processor.bokeh = input as any;
          assert.deepStrictEqual(processor.bokeh, expected);
        });
      }
    });

    it('should return a copy so callers cannot mutate the stored config', () => {
      const processor = new GaussianBlurBackgroundProcessor(options);
      (processor.bokeh as any).fillRatio = 0.99;
      assert.deepStrictEqual(processor.bokeh, defaults);
    });

    it('should only call the pipeline when the config changes', () => {
      const processor = new GaussianBlurBackgroundProcessor(options);
      const setBokeh = sinon.stub().resolves();
      (processor as any)._backgroundProcessorPipeline.setBokeh = setBokeh;
      processor.bokeh = true;
      processor.bokeh = { fillRatio: 0.25 };
      assert.strictEqual(setBokeh.callCount, 0);
      processor.bokeh = { radius: 8 };
      assert.deepStrictEqual(setBokeh.lastCall.args, [{ radius: 8, fillRatio: 0.25 }]);
      processor.bokeh = false;
      assert.deepStrictEqual(setBokeh.lastCall.args, [false]);
      processor.bokeh = false;
      assert.strictEqual(setBokeh.callCount, 2);
      processor.bokeh = true;
      assert.deepStrictEqual(setBokeh.lastCall.args, [defaults]);
      assert.strictEqual(setBokeh.callCount, 3);
    });
  });
});
