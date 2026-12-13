import {
  FORMATS, inputSizeError, inspectImage, verifyOutput,
  type ContainerError, type Dimensions,
} from './image-convert.ts';

export const ICONS = [
  { size: 16, name: 'favicon-16x16.png', rel: 'icon' },
  { size: 32, name: 'favicon-32x32.png', rel: 'icon' },
  { size: 48, name: 'favicon-48x48.png', rel: 'icon' },
  { size: 180, name: 'apple-touch-icon.png', rel: 'apple-touch-icon' },
  { size: 192, name: 'icon-192x192.png', rel: 'icon' },
  { size: 512, name: 'icon-512x512.png', rel: 'icon' },
] as const;

export const LINK_MARKUP = ICONS.map(({ size, name, rel }) =>
  `<link rel="${rel}"${rel === 'icon' ? ' type="image/png"' : ''} sizes="${size}x${size}" href="/${name}">`,
).join('\n');

export type BitmapError = ContainerError | 'inputLimit';

export function inspectBitmap(bytes: Uint8Array):
  { ok: true; value: Dimensions & { label: 'PNG' | 'JPG' | 'WebP'; mime: string } }
  | { ok: false; code: BitmapError } {
  const limit = inputSizeError(bytes.byteLength);
  if (limit) return { ok: false, code: limit };

  const result = inspectImage(bytes);
  if (!result.ok) return result;

  const { format, width, height } = result.value;
  if (format === 'avif') return { ok: false, code: 'unsupported' };
  const { label, mime } = FORMATS[format];
  return { ok: true, value: { label, mime, width, height } };
}

export const SVG_BYTE_LIMIT = 256 * 1024;

export function looksLikeXml(bytes: Uint8Array): boolean {
  let start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (start < bytes.length && [9, 10, 13, 32].includes(bytes[start])) start++;
  return bytes[start] === 60;
}

export interface IconOptions {
  background: 'transparent' | 'solid';
  color: string;
  radius: number;
  padding: number;
}

export type RawOptions = {
  background: string;
  color: string;
  radius: string | number;
  padding: string | number;
};

export const DEFAULT_OPTIONS: Readonly<IconOptions> = {
  background: 'transparent',
  color: '#FFFFFF',
  radius: 0,
  padding: 10,
};

function percent(raw: string | number, max: number): number {
  if (typeof raw === 'string' && !/^\d+$/.test(raw.trim())) return NaN;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= max ? value : NaN;
}

export function validateOptions(raw: RawOptions):
  { ok: true; value: IconOptions } | { ok: false; fields: (keyof RawOptions)[] } {
  const { background } = raw;
  const color = background === 'solid' ? raw.color.trim().toUpperCase() : DEFAULT_OPTIONS.color;
  const radius = percent(raw.radius, 50);
  const padding = percent(raw.padding, 25);
  if (background !== 'transparent' && background !== 'solid') return { ok: false, fields: ['background'] };
  const fields: (keyof RawOptions)[] = [];
  if (!/^#[0-9A-F]{6}$/.test(color)) fields.push('color');
  if (Number.isNaN(radius)) fields.push('radius');
  if (Number.isNaN(padding)) fields.push('padding');
  return fields.length ? { ok: false, fields } : { ok: true, value: { background, color, radius, padding } };
}

export function composeIcon(source: Dimensions, size: number, options: IconOptions, vector = false) {
  const inset = Math.ceil(size * options.padding / 100);
  const available = size - 2 * inset;
  const longSide = Math.max(source.width, source.height);
  const scale = available / longSide;
  // Multiply before dividing so the long edge occupies the full safe area.
  const width = Math.max(1, Math.floor(source.width * available / longSide));
  const height = Math.max(1, Math.floor(source.height * available / longSide));
  return {
    width, height,
    x: Math.floor((size - width) / 2),
    y: Math.floor((size - height) / 2),
    radius: size * options.radius / 100,
    upscale: !vector && scale > 1,
  };
}

export function validateIconPng(mime: string, bytes: Uint8Array, size: number) {
  const output = verifyOutput('png', mime, bytes);
  if (!output.ok) return output;
  return output.value.width === size && output.value.height === size
    ? output
    : { ok: false, code: 'outputDimensions' } as const;
}
