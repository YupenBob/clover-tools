import { FORMATS, inputSizeError, inspectImage, withinImageLimits, type Dimensions } from '../lib/image-convert';
import { planDimensions } from '../lib/color-blindness';
import { decodeImage } from './image-convert-codecs';
import { canvasAvailable, releaseCanvas } from './color-blindness-files';
import type { AsciiDimensions, SamplePixels } from '../lib/image-to-ascii';

export { canvasAvailable, releaseCanvas };
export type FileIssue = 'emptyFile' | 'inputLimit' | 'dimensionLimit' | 'unsupported' | 'animated' | 'damagedFile' | 'complexFile' | 'errorCanvas';
export interface Source {
  original: Dimensions;
  format: 'JPG' | 'PNG' | 'WebP';
  name: string;
  bytes: number;
  canvas: HTMLCanvasElement;
}
const fileIssues = {
  empty: 'emptyFile', unsupported: 'unsupported', animated: 'animated',
  damaged: 'damagedFile', complex: 'complexFile', headerLimit: 'dimensionLimit',
} as const;

function contextFor(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D unavailable');
  context.imageSmoothingQuality = 'high';
  return context;
}

export async function readLocalImage(file: File, current: () => boolean): Promise<Source | FileIssue | null> {
  const sizeError = inputSizeError(file.size);
  if (sizeError) return sizeError === 'empty' ? 'emptyFile' : sizeError;
  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  let header: Dimensions;
  let format: Source['format'];
  try {
    const buffer = await file.arrayBuffer();
    if (!current()) return null;
    const info = inspectImage(new Uint8Array(buffer));
    if (!info.ok) return fileIssues[info.code];
    if (info.value.format === 'avif') return 'unsupported';
    header = info.value;
    format = FORMATS[info.value.format].label;
    decoded = await decodeImage(file.slice(0, file.size, FORMATS[info.value.format].mime));
  } catch {
    return 'damagedFile';
  }
  try {
    if (!current()) return null;
    const original = { width: decoded.width, height: decoded.height };
    if (!withinImageLimits(original)) return 'dimensionLimit';
    if (!(original.width === header.width && original.height === header.height)
      && !(original.width === header.height && original.height === header.width)) return 'damagedFile';
    const size = planDimensions(original.width, original.height);
    if (!size) return 'dimensionLimit';
    const canvas = document.createElement('canvas');
    try {
      canvas.width = size.width;
      canvas.height = size.height;
      contextFor(canvas).drawImage(decoded.drawable, 0, 0, size.width, size.height);
      return { original, format, name: file.name, bytes: file.size, canvas };
    } catch {
      releaseCanvas(canvas);
      return 'errorCanvas';
    }
  } finally {
    decoded.release();
  }
}

export function sampleImage(source: Source, dimensions: AsciiDimensions): SamplePixels {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = dimensions.columns * 2;
    canvas.height = dimensions.rows * 2;
    const context = contextFor(canvas);
    context.drawImage(source.canvas, 0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
  } finally {
    releaseCanvas(canvas);
  }
}

export async function exampleFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  try {
    const context = contextFor(canvas);
    const gradient = context.createLinearGradient(0, 0, 128, 64);
    gradient.addColorStop(0, '#101827');
    gradient.addColorStop(1, '#f6e9bc');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 64);
    context.fillStyle = '#ffb745';
    context.beginPath();
    context.arc(35, 30, 21, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#185f83';
    context.beginPath();
    context.moveTo(54, 57);
    context.lineTo(89, 6);
    context.lineTo(124, 57);
    context.fill();
    context.clearRect(83, 30, 30, 22);
    context.fillStyle = 'rgba(241,75,84,0.5)';
    context.fillRect(83, 30, 30, 22);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG unavailable')), 'image/png'));
    return new File([blob], 'sample.png', { type: 'image/png' });
  } finally {
    releaseCanvas(canvas);
  }
}
