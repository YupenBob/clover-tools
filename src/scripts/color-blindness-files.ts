import { FORMATS, inputSizeError, inspectImage, withinImageLimits, type Dimensions } from '../lib/image-convert';
import { exportDimensions, planDimensions, PNG_GAP, solidBands, type ExportFormat, type ImagePixels, type ImageResult } from '../lib/color-blindness';
import { decodeImage } from './image-convert-codecs';

export type FileIssue = 'emptyFile' | 'inputLimit' | 'dimensionLimit' | 'unsupported' | 'animated' | 'damagedFile' | 'complexFile' | 'canvasUnavailable';
export type Source = { pixels: ImagePixels; original: Dimensions };

export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0;
}

function contextFor(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D unavailable');
  return context;
}

export function canvasAvailable() {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = canvas.height = 1;
    const context = contextFor(canvas);
    context.putImageData(context.createImageData(1, 1), 0, 0);
    context.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  } finally {
    releaseCanvas(canvas);
  }
}

const fileIssues = {
  empty: 'emptyFile', unsupported: 'unsupported', animated: 'animated',
  damaged: 'damagedFile', complex: 'complexFile', headerLimit: 'dimensionLimit',
} as const;

export async function readLocalImage(file: Blob, current: () => boolean): Promise<Source | FileIssue | null> {
  const sizeError = inputSizeError(file.size);
  if (sizeError) return sizeError === 'empty' ? 'emptyFile' : sizeError;

  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  let header: Dimensions;
  try {
    const buffer = await file.arrayBuffer();
    if (!current()) return null;
    const info = inspectImage(new Uint8Array(buffer));
    if (!info.ok) return fileIssues[info.code];
    if (info.value.format === 'avif') return 'unsupported';
    header = info.value;
    decoded = await decodeImage(file.slice(0, file.size, FORMATS[info.value.format].mime));
  } catch {
    return 'damagedFile';
  }

  try {
    if (!current()) return null;
    const original = { width: decoded.width, height: decoded.height };
    if (!withinImageLimits(original)) return 'dimensionLimit';
    const same = original.width === header.width && original.height === header.height;
    const rotated = original.width === header.height && original.height === header.width;
    if (!same && !rotated) return 'damagedFile';
    const size = planDimensions(original.width, original.height);
    if (!size) return 'dimensionLimit';

    const canvas = document.createElement('canvas');
    try {
      canvas.width = size.width;
      canvas.height = size.height;
      const context = contextFor(canvas);
      context.imageSmoothingQuality = 'high';
      context.drawImage(decoded.drawable, 0, 0, size.width, size.height);
      const { data } = context.getImageData(0, 0, size.width, size.height);
      return { original, pixels: { ...size, data } };
    } catch {
      return 'canvasUnavailable';
    } finally {
      releaseCanvas(canvas);
    }
  } finally {
    decoded.release();
  }
}

export function exampleSource(): Source {
  const pixels = solidBands([72, 72, 72, 72], 120, [
    [255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 0, 0, 128],
  ]);
  return { pixels, original: { width: pixels.width, height: pixels.height } };
}

export function paint(canvas: HTMLCanvasElement, size: Dimensions, pixels: Uint8ClampedArray) {
  canvas.width = size.width;
  canvas.height = size.height;
  const context = contextFor(canvas);
  putPixels(context, size, pixels, 0);
}

function putPixels(context: CanvasRenderingContext2D, size: Dimensions, pixels: Uint8ClampedArray, x: number) {
  const frame = context.createImageData(size.width, size.height);
  frame.data.set(pixels);
  context.putImageData(frame, x, 0);
}

export function encodePng(result: ImageResult, format: ExportFormat): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const { width, height } = exportDimensions(result, format);
  return new Promise<Blob>((resolve, reject) => {
    canvas.width = width;
    canvas.height = height;
    const context = contextFor(canvas);
    let offset = 0;
    if (format === 'comparison') {
      putPixels(context, result, result.original, 0);
      context.fillStyle = '#808080';
      context.fillRect(result.width, 0, PNG_GAP, height);
      offset = result.width + PNG_GAP;
    }
    putPixels(context, result, result.simulated, offset);
    canvas.toBlob(blob => {
      if (blob?.size && blob.type === 'image/png') resolve(blob);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  }).finally(() => releaseCanvas(canvas));
}
