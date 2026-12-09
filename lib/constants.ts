import { Dimensions } from './types';

export const BLUR_FILTER_RADIUS = 15;
export const BOKEH_DISC_RADIUS_RATIO = 2;
export const BOKEH_FILL_RATIO = 0.25;
export const BOKEH_MAX_FILL_RATIO = 1;
export const BOKEH_MAX_RADIUS = 64;
export const BOKEH_MIN_FILL_RATIO = 0.05;
export const BOKEH_MIN_RADIUS = 1;
export const BOKEH_SCALE = 0.5;
export const BOKEH_TAPS = 48;
export const HYSTERESIS_HIGH = 180;
export const HYSTERESIS_LOW = 80;
export const MASK_BLUR_RADIUS = 8;
export const MODEL_NAME = 'selfie_segmentation_landscape.tflite';
export const TFLITE_LOADER_NAME = 'tflite-1-0-0.js';
export const TFLITE_SIMD_LOADER_NAME = 'tflite-simd-1-0-0.js';
export const TWILIO_GAUSSIAN_BLUR_BACKGROUND_PROCESSOR_PIPELINE_WORKER = 'twilio-gaussian-blur-background-processor-pipeline-worker.js';
export const TWILIO_VIRTUAL_BACKGROUND_PROCESSOR_PIPELINE_WORKER = 'twilio-virtual-background-processor-pipeline-worker.js';


export const WASM_INFERENCE_DIMENSIONS: Dimensions = {
  width: 256,
  height: 144,
};
