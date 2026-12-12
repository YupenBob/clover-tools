import { parseHex, rgbToHex, type RGB } from './color-values.ts';
import { withinImageLimits, type Dimensions } from './image-convert.ts';
import { contrastRatio, relativeLuminance } from './wcag-contrast.ts';

export const MODES = ['protan', 'deutan', 'tritan'] as const;
export type Mode = typeof MODES[number];
export type Backdrop = 'white' | 'black';
export type ExportFormat = 'simulation' | 'comparison';
export type Point = { x: number; y: number };
export type ImagePixels = Dimensions & { data: Uint8ClampedArray };
export type ImageResult = Dimensions & { original: Uint8ClampedArray; simulated: Uint8ClampedArray };
export type ColorPair = { original: RGB; simulated: RGB };
export const DEFAULT_MODE: Mode = 'deutan';
export const DEFAULT_BACKDROP: Backdrop = 'white';
export const HEX_LIMIT = 64;
export const PROCESS_SIDE_LIMIT = 2048;
export const PROCESS_PIXEL_LIMIT = 2_000_000;
export const PNG_GAP = 8;
export const SWATCH_SIZE = { width: 256, height: 128 } as const;

export const hexOf = (rgb: RGB) => rgbToHex(rgb).toUpperCase();

export function normalizeHex(raw: string) {
  if (raw.length > HEX_LIMIT) return { ok: false, error: 'hexLength' } as const;
  if (!raw.trim()) return { ok: false, error: 'hexEmpty' } as const;
  const rgb = parseHex(raw);
  return rgb ? { ok: true, rgb, hex: hexOf(rgb) } as const : { ok: false, error: 'hexInvalid' } as const;
}

// Machado et al. (2009), severity 1.0. Keep aligned with wcag-contrast's simulation.
const matrices = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
} as const;

const linear = Float64Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

function encodeChannel(value: number) {
  const clamped = Math.min(1, Math.max(0, value));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

function writeSimulation(r: number, g: number, b: number, matrix: typeof matrices[Mode],
  output: RGB | Uint8ClampedArray, offset: number) {
  const red = linear[r];
  const green = linear[g];
  const blue = linear[b];
  for (let channel = 0; channel < 3; channel++) {
    const [x, y, z] = matrix[channel];
    output[offset + channel] = encodeChannel(x * red + y * green + z * blue);
  }
}

export function simulateRgb([r, g, b]: RGB, mode: Mode): RGB {
  const output: RGB = [0, 0, 0];
  writeSimulation(r, g, b, matrices[mode], output, 0);
  return output;
}

function validProcessedSize({ width, height }: Dimensions) {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    && Math.max(width, height) <= PROCESS_SIDE_LIMIT && width * height <= PROCESS_PIXEL_LIMIT;
}

export function planDimensions(width: number, height: number): Dimensions | null {
  if (!withinImageLimits({ width, height })) return null;
  const scale = Math.min(1, PROCESS_SIDE_LIMIT / Math.max(width, height), Math.sqrt(PROCESS_PIXEL_LIMIT / (width * height)));
  const size = { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  return validProcessedSize(size) ? size : null;
}

/** Owns its output buffers. Each step processes at most the requested number of pixels. */
export function createSimulation({ width, height, data }: ImagePixels, mode: Mode, backdrop: Backdrop) {
  if (!validProcessedSize({ width, height }) || data.length !== width * height * 4) return null;
  const original = new Uint8ClampedArray(data.length);
  const simulated = new Uint8ClampedArray(data.length);
  const base = backdrop === 'white' ? 255 : 0;
  const matrix = matrices[mode];
  let offset = 0;
  return {
    result: { width, height, original, simulated },
    step(maxPixels: number) {
      const end = Math.min(data.length, offset + maxPixels * 4);
      for (; offset < end; offset += 4) {
        const alpha = data[offset + 3];
        const background = base * (255 - alpha);
        const r = Math.round((data[offset] * alpha + background) / 255);
        const g = Math.round((data[offset + 1] * alpha + background) / 255);
        const b = Math.round((data[offset + 2] * alpha + background) / 255);
        original[offset] = r;
        original[offset + 1] = g;
        original[offset + 2] = b;
        original[offset + 3] = 255;
        writeSimulation(r, g, b, matrix, simulated, offset);
        simulated[offset + 3] = 255;
      }
      return offset === data.length;
    },
  };
}

export function simulateImage(input: ImagePixels, mode: Mode, backdrop: Backdrop): ImageResult | null {
  const job = createSimulation(input, mode, backdrop);
  if (!job) return null;
  job.step(input.width * input.height);
  return job.result;
}

export function parseCoordinate(value: string, limit: number) {
  const text = value.trim();
  const position = /^\d+$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(position) && position >= 0 && position < limit ? position : null;
}

type PixelRect = { left: number; top: number; width: number; height: number };
export function clientPoint(x: number, y: number, rect: PixelRect, size: Dimensions): Point | null {
  const point = (value: number, start: number, length: number, pixels: number) => {
    const delta = value - start;
    if (!Number.isFinite(delta) || !Number.isFinite(length) || length <= 0 || delta < 0 || delta > length) return null;
    return Math.min(pixels - 1, Math.floor(delta / length * pixels));
  };
  if (!validProcessedSize(size)) return null;
  const px = point(x, rect.left, rect.width, size.width);
  const py = point(y, rect.top, rect.height, size.height);
  return px === null || py === null ? null : { x: px, y: py };
}

export function samplePoint(result: ImageResult, { x, y }: Point): ColorPair | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= result.width || y >= result.height) return null;
  const offset = (y * result.width + x) * 4;
  const read = (bytes: Uint8ClampedArray): RGB => [bytes[offset], bytes[offset + 1], bytes[offset + 2]];
  return { original: read(result.original), simulated: read(result.simulated) };
}

export function luminanceRatio(a: RGB, b: RGB) {
  const light = ([r, g, blue]: RGB) => relativeLuminance([r / 255, g / 255, blue / 255]);
  return contrastRatio(light(a), light(b));
}

export function describeRatio(value: number) {
  const band = value < 3 ? 'contrastLow' : value < 4.5 ? 'contrastMedium' : 'contrastHigh';
  const rounded = value.toFixed(2);
  const threshold = band === 'contrastLow' ? 3 : 4.5;
  const prefix = value < threshold && Number(rounded) === threshold ? '<' : '';
  return { band, text: prefix + rounded + ':1' } as const;
}

export function exportDimensions({ width, height }: Dimensions, format: ExportFormat): Dimensions {
  return { width: format === 'comparison' ? 2 * width + PNG_GAP : width, height };
}

export function solidBands(widths: number[], height: number, colors: readonly (readonly [number, number, number, number])[]): ImagePixels {
  const width = widths.reduce((sum, band) => sum + band, 0);
  const data = new Uint8ClampedArray(width * height * 4);
  let offset = 0;
  widths.forEach((band, index) => {
    for (let x = 0; x < band; x++, offset += 4) data.set(colors[index], offset);
  });
  for (let row = 1; row < height; row++) data.copyWithin(row * width * 4, 0, width * 4);
  return { width, height, data };
}
