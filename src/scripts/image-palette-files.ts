import { FORMATS, inputSizeError, inspectImage, withinImageLimits } from '../lib/image-convert';
import {
  EXAMPLE_BANDS, EXAMPLE_HEIGHT, paletteExport, readSamples, sampleDimensions, type PaletteResult,
} from '../lib/image-palette';
import { decodeImage } from './image-convert-codecs';

export type InputIssue = 'emptyFile' | 'inputLimit' | 'dimensionLimit' | 'unsupported' | 'animated' | 'errorInput' | 'errorCanvas';
export type ExportFormat = 'png' | 'svg' | 'json';

const EXPORT_WIDTH = 128;
const EXPORT_HEIGHT = 128;
const SWATCH_HEIGHT = 96;

function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

function contextFor(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D unavailable');
  return context;
}

export function canSample(): boolean {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = canvas.height = 1;
    contextFor(canvas).getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  } finally {
    release(canvas);
  }
}

export async function openImage(file: Blob, current: () => boolean) {
  const sizeError = inputSizeError(file.size);
  if (sizeError) return { error: sizeError === 'empty' ? 'emptyFile' : sizeError } as const;
  try {
    const info = inspectImage(new Uint8Array(await file.arrayBuffer()));
    if (!current()) return null;
    if (!info.ok) {
      const { code } = info;
      const error: InputIssue = code === 'headerLimit' ? 'dimensionLimit'
        : code === 'unsupported' || code === 'animated' ? code : 'errorInput';
      return { error };
    }
    if (info.value.format === 'avif') return { error: 'unsupported' } as const;
    const format = FORMATS[info.value.format];
    const blob = file.slice(0, file.size, format.mime);
    const decoded = await decodeImage(blob);
    if (!current()) {
      decoded.release();
      return null;
    }
    if (!withinImageLimits(decoded)) {
      decoded.release();
      return { error: 'dimensionLimit' } as const;
    }
    return { blob, label: format.label, decoded };
  } catch {
    return { error: 'errorInput' } as const;
  }
}

export function sampleImage(image: Awaited<ReturnType<typeof decodeImage>>) {
  const { width, height } = sampleDimensions(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = contextFor(canvas);
    context.imageSmoothingEnabled = true;
    context.drawImage(image.drawable, 0, 0, width, height);
    const samples = readSamples(context.getImageData(0, 0, width, height).data, width, height);
    if (!samples) throw new Error('Invalid Canvas samples');
    return samples;
  } finally {
    release(canvas);
  }
}

function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.type === 'image/png' && blob.size > 0) resolve(blob);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });
}

export async function exampleImage(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = EXAMPLE_BANDS.reduce((sum, band) => sum + band.width, 0);
  canvas.height = EXAMPLE_HEIGHT;
  try {
    const context = contextFor(canvas);
    let x = 0;
    for (const { hex, width } of EXAMPLE_BANDS) {
      context.fillStyle = hex;
      context.fillRect(x, 0, width, EXAMPLE_HEIGHT);
      x += width;
    }
    return await png(canvas);
  } finally {
    release(canvas);
  }
}

export async function encodePalette(result: PaletteResult, format: ExportFormat): Promise<Blob> {
  if (format === 'json') {
    return new Blob([JSON.stringify(paletteExport(result), null, 2) + '\n'], { type: 'application/json' });
  }
  const width = EXPORT_WIDTH * result.colors.length;
  const labelY = (SWATCH_HEIGHT + EXPORT_HEIGHT) / 2;
  if (format === 'svg') {
    const swatches = result.colors.map(({ hex }, index) => {
      const x = index * EXPORT_WIDTH;
      return `<rect x="${x}" y="0" width="${EXPORT_WIDTH}" height="${SWATCH_HEIGHT}" fill="${hex}"/>`
        + `<text x="${x + EXPORT_WIDTH / 2}" y="${labelY}">${hex}</text>`;
    }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${EXPORT_HEIGHT}" viewBox="0 0 ${width} ${EXPORT_HEIGHT}">`
      + `<rect width="${width}" height="${EXPORT_HEIGHT}" fill="#FFFFFF"/>`
      + `<g fill="#000000" font-family="monospace" font-size="16" text-anchor="middle" dominant-baseline="central">${swatches}</g></svg>`;
    return new Blob([svg], { type: 'image/svg+xml' });
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = EXPORT_HEIGHT;
  try {
    const context = contextFor(canvas);
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, width, EXPORT_HEIGHT);
    context.font = '16px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    result.colors.forEach(({ hex }, index) => {
      const x = index * EXPORT_WIDTH;
      context.fillStyle = hex;
      context.fillRect(x, 0, EXPORT_WIDTH, SWATCH_HEIGHT);
      context.fillStyle = '#000000';
      context.fillText(hex, x + EXPORT_WIDTH / 2, labelY);
    });
    return await png(canvas);
  } finally {
    release(canvas);
  }
}
