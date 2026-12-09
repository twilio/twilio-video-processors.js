# Virtual Background Demo

## Setup

Go to `${PROJECT_ROOT}/examples` and run `npm install`. It will install the dependencies and run the application server.

## Running the Demo

Open `http://localhost:3000` in a Chrome tab. The app captures your camera upon loading and plays it in a `<video>` element. You can choose to enable, disable or update the background settings using the controls on the page. Additionally, you can specify the following url parameters:

- `alphaHoleFill=true|false` - Toggle closing of low-alpha holes inside the person mask (up to about 24 pixels across), so the background no longer shows through them. Applies to both blur and virtual background (default: true)
- `blurFilterRadius` - Radius of the background blur filter (default: 15)
- `bokeh=true|false` - **(Blur background only, WebGL2)** Blur the background with a mask-driven circle-of-confusion bokeh so the person never bleeds into the background (default: true).
- `bokehRadius` - Maximum bokeh blur radius in pixels, 1 to 64 (default: 2x `blurFilterRadius`)
- `bokehFillRatio` - Fraction of the radius kept as blur right at the person's edge, 0.05 to 1 (default: 0.25)
- `capFramerate` - Choose video capture frame rate (default: 30)
- `capResolution=wxh` - Choose video capture resolution (default: 1280x720)
- `deferInputFrameDownscale=true|false` - **(Chrome only)** Whether to calculate the person mask without waiting for the input frame to be downscaled (default: false)
- `holeFill=true|false` - **(Virtual background only)** Toggle removal of the old background's colour from the person's soft edge, which removes the whitish haze around the person (default: true)
- `hysteresis=true|false` - Toggle temporal mask smoothing to reduce flickering (default: true)
- `hysteresisHigh` - Upper alpha threshold; pixels at or above are snapped to foreground (default: 180)
- `hysteresisLow` - Lower alpha threshold; pixels at or below are snapped to background (default: 80)
- `maskBlurRadius` - Radius of the mask blur filter (default: 8)
- `stats=advanced|hide|show` - Show performance benchmarks (default: show)
- `useWebWorker=true|false` - **(Chrome only)** Whether to use a web worker for background replacement (default: true)
