const { bootstrap } = window;

const $backgrounds = document.querySelector('#backgrounds');
const $errorMessage = document.querySelector('div.modal-body');
const $errorModal = new bootstrap.Modal(document.querySelector('div#errorModal'));
const $stats = document.querySelector('#stats');
const $videoInput = document.querySelector('video#video-input');

const assetsPath = '';
const bkgImages = new Map();

const defaultParams = {
  alphaHoleFill: 'true',
  blurFilterRadius: '15',
  bokeh: 'true',
  bokehFillRatio: '0.25',
  bokehRadius: '',
  capFramerate: '30',
  capResolution: '1280x720',
  deferInputFrameDownscale: 'false',
  holeFill: 'true',
  maskBlurRadius: '8',
  hysteresis: 'true',
  hysteresisHigh: '180',
  hysteresisLow: '80',
  stats: 'show',
  useWebWorker: 'true',
};

const params = {
  ...defaultParams,
  ...Object.fromEntries(
    new URLSearchParams(location.search)
      .entries()
  )
};

const promisifyLoader = (
  $element,
  src,
) => new Promise((resolve, reject) => {
  $element.src = src;
  $element.onload = () => resolve($element);
  $element.onerror = reject;
});

const loadImage = async (name) => {
  const bkgImage = bkgImages.get(name) || await promisifyLoader(
    new Image(),
    `backgrounds/${name}.jpg`,
    false,
  );
  bkgImages.set(name, bkgImage);
  return bkgImage;
}

(async ({
  Video: { createLocalVideoTrack },
  VideoProcessors: {
    GaussianBlurBackgroundProcessor,
    VirtualBackgroundProcessor,
    isSupported,
    version,
  },
}) => {
  const {
    blurFilterRadius,
    bokeh,
    bokehFillRatio,
    bokehRadius,
    capFramerate,
    capResolution,
    alphaHoleFill,
    deferInputFrameDownscale,
    holeFill,
    hysteresis,
    hysteresisHigh,
    hysteresisLow,
    maskBlurRadius,
    stats,
    useWebWorker,
  } = params;

  const addProcessorOptions = {
    inputFrameBufferType: 'videoframe',
    outputFrameBufferContextType: 'bitmaprenderer',
  };

  const capDimensions = capResolution
    .split('x')
    .map(Number);

  const captureConfig = {
    frameRate: Number(capFramerate),
    height: capDimensions[1],
    width: capDimensions[0],
  };

  const hasCustomThresholds = hysteresisHigh !== defaultParams.hysteresisHigh
    || hysteresisLow !== defaultParams.hysteresisLow;
  const hysteresisOption = JSON.parse(hysteresis) === false
    ? false
    : hasCustomThresholds
      ? { high: Number(hysteresisHigh), low: Number(hysteresisLow) }
      : true;

  const processorOptions = {
    assetsPath,
    deferInputFrameDownscale: JSON.parse(deferInputFrameDownscale),
    hysteresis: hysteresisOption,
    maskBlurRadius: Number(maskBlurRadius),
    useWebWorker: JSON.parse(useWebWorker),
  };

  // An empty radius lets the library derive it (2x blurFilterRadius).
  const $bokeh = document.getElementById('bokeh-enabled');
  $bokeh.checked = JSON.parse(bokeh) !== false;
  const getBokehOption = () => {
    if (!$bokeh.checked) {
      return false;
    }
    const option = { fillRatio: Number(bokehFillRatio) };
    if (bokehRadius !== '') {
      option.radius = Number(bokehRadius);
    }
    return option;
  };

  const $alphaHoleFill = document.getElementById('alpha-hole-fill-enabled');
  const $holeFill = document.getElementById('hole-fill-enabled');
  $alphaHoleFill.checked = JSON.parse(alphaHoleFill) !== false;
  $holeFill.checked = JSON.parse(holeFill) !== false;

  // Alpha hole fill applies to both processors; hole fill to the virtual background only.
  $alphaHoleFill.addEventListener('input', () => {
    [gaussianBlurProcessor, virtualBackgroundProcessor].forEach((processor) => {
      if (processor) {
        processor.alphaHoleFill = $alphaHoleFill.checked;
      }
    });
  });
  $bokeh.addEventListener('input', () => {
    if (gaussianBlurProcessor) {
      gaussianBlurProcessor.bokeh = getBokehOption();
    }
  });
  $holeFill.addEventListener('input', () => {
    if (virtualBackgroundProcessor) {
      virtualBackgroundProcessor.holeFill = $holeFill.checked;
    }
  });

  let videoTrack = null;
  let gaussianBlurProcessor = null;
  let virtualBackgroundProcessor = null;

  if(!isSupported) {
    $errorMessage.textContent = 'This browser is not supported.';
    $errorModal.show();
  }

  videoTrack = await createLocalVideoTrack(captureConfig);
  videoTrack.attach($videoInput);

  $backgrounds.style.left = `${
    $videoInput.clientLeft
    + captureConfig.width
    - $backgrounds.clientWidth
    - 5
  }px`;

  const setProcessor = (track, processor) => {
    if (track.processor === processor) {
      return;
    }
    if (track.processor) {
      track.removeProcessor(track.processor);
    }
    if (processor) {
      track.addProcessor(processor, addProcessorOptions);
    }
  };

  const handleButtonClick = async (bg) => {
    if (bg === 'none') {
      setProcessor(videoTrack, null);
    } else if (bg === 'blur') {
      if (!gaussianBlurProcessor) {
        gaussianBlurProcessor = new GaussianBlurBackgroundProcessor({
          alphaHoleFill: $alphaHoleFill.checked,
          blurFilterRadius: Number(blurFilterRadius),
          bokeh: getBokehOption(),
          ...processorOptions,
        });
        await gaussianBlurProcessor.loadModel();
      }
      setProcessor(videoTrack, gaussianBlurProcessor);
    } else {
      if (!virtualBackgroundProcessor) {
        virtualBackgroundProcessor = new VirtualBackgroundProcessor({
          alphaHoleFill: $alphaHoleFill.checked,
          backgroundImage: await loadImage(bg),
          holeFill: $holeFill.checked,
          ...processorOptions,
        });
        await virtualBackgroundProcessor.loadModel();
      } else {
        virtualBackgroundProcessor.backgroundImage = await loadImage(bg);
      }
      setProcessor(videoTrack, virtualBackgroundProcessor);
    }
  };

  $backgrounds.querySelectorAll('.img-btn').forEach((btn) =>
    btn.onclick = () => handleButtonClick(btn.id));

  if (stats === 'advanced' || stats === 'show') {
    $stats.style.display = 'block';
    setInterval(async () => {
      if (!videoTrack) {
        return;
      }
      const { frameRate, height, width } = videoTrack.mediaStreamTrack.getSettings();
      $stats.innerText = `Sdk version: ${version}`;
      $stats.innerText += `\nCapture dimensions (in): ${width} x ${height}`;
      $stats.innerText += `\nFrame rate (in): ${frameRate.toFixed(2)} fps`;

      if (!videoTrack.processor) {
        return;
      }
      const { processor: { _benchmark: b } } = videoTrack;
      [
        ['Frame rate (out)', 'totalProcessingDelay', 'fps', 'getRate'],
        ...(stats === 'show' ? [] : [
          ['Capture delay', 'captureFrameDelay'],
          ['Resize delay', 'inputImageResizeDelay'],
          ['Segmentation delay ', 'segmentationDelay'],
          ['Composition delay', 'imageCompositionDelay'],
          ['Frame processing delay', 'processFrameDelay'],
          ['Total processing delay', 'totalProcessingDelay'],
        ])
      ].forEach(([name, stat, unit = 'ms', getStat = 'getAverageDelay']) => {
        try {
          $stats.innerText += `\n${name}: ${b[getStat](stat).toFixed(2)} ${unit}`;
        } catch {
          /* noop */
        }
      });
    }, 1000);
  }

  window.videoTrack = videoTrack;
})(Twilio);
