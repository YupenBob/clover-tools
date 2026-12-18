export const CHARSETS = {
  classic: '@%#*+=-:. ',
  dense: '@MWNQBRD0O8$gHkqdpwUACmXxrtvnozcsu+~-:,. ',
} as const;

export const DEFAULT_OPTIONS = {
  width: 80, cellAspect: 0.5, charset: 'classic', customCharset: CHARSETS.classic as string,
  brightness: 0, contrast: 100, invert: false, dither: false, background: 'white', ansiColor: false,
} as const;

export const NUMBER_FIELDS = {
  width: { min: 8, max: 200, step: 1 },
  cellAspect: { min: 0.3, max: 0.8, step: 0.05 },
  brightness: { min: -100, max: 100, step: 5 },
  contrast: { min: 0, max: 200, step: 5 },
} as const;
export type NumberField = keyof typeof NUMBER_FIELDS;
export interface AsciiOptions {
  width: number;
  cellAspect: number;
  charset: 'classic' | 'dense' | 'custom';
  customCharset: string;
  brightness: number;
  contrast: number;
  invert: boolean;
  dither: boolean;
  background: 'white' | 'black';
  ansiColor: boolean;
}
export type RGB = [number, number, number];
export interface AsciiDimensions { columns: number; rows: number; reduced: boolean }
export interface AsciiResult extends AsciiDimensions { characters: string[][]; colors: RGB[][] }
export interface SamplePixels { width: number; height: number; data: Uint8ClampedArray }

export function validateCharset(value: string) {
  return typeof value === 'string' && value.length >= 2 && value.length <= 95 && !/[^\x20-\x7e]/.test(value)
    && new Set(value).size === value.length ? value : null;
}

export function validateOptions(options: AsciiOptions) {
  const errors: (keyof AsciiOptions)[] = [];
  for (const field of Object.keys(NUMBER_FIELDS) as NumberField[]) {
    const { min, max, step } = NUMBER_FIELDS[field];
    const value = options[field];
    const units = (value - min) / step;
    if (!Number.isFinite(value) || value < min || value > max || Math.abs(units - Math.round(units)) > 1e-8) errors.push(field);
  }
  if (!['classic', 'dense', 'custom'].includes(options.charset)) errors.push('charset');
  if (options.charset === 'custom' && !validateCharset(options.customCharset)) errors.push('customCharset');
  if (!['white', 'black'].includes(options.background)) errors.push('background');
  for (const field of ['invert', 'dither', 'ansiColor'] as const) {
    if (typeof options[field] !== 'boolean') errors.push(field);
  }
  return errors.length ? { ok: false as const, errors } : {
    ok: true as const,
    value: { ...options, density: options.charset === 'custom' ? options.customCharset : CHARSETS[options.charset] },
  };
}

export function planAsciiDimensions(width: number, height: number, columns: number, aspect: number): AsciiDimensions | null {
  if (![width, height, columns].every(Number.isSafeInteger) || width < 1 || height < 1
    || columns < 8 || columns > 200 || !Number.isFinite(aspect) || aspect < 0.3 || aspect > 0.8) return null;
  const rows = Math.max(1, Math.round(columns * height / width * aspect));
  if (rows <= 160) return { columns, rows, reduced: false };
  return { columns: Math.max(1, Math.floor(columns * 160 / rows)), rows: 160, reduced: true };
}

export function compositePixel(r: number, g: number, b: number, alpha: number, background: AsciiOptions['background']): RGB {
  const base = background === 'white' ? 255 : 0;
  return [r, g, b].map(value => Math.round((value * alpha + base * (255 - alpha)) / 255)) as RGB;
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
export function adjustLuminance(value: number, brightness: number, contrast: number) {
  return clamp((value - 127.5) * contrast / 100 + 127.5 + brightness * 255 / 100, 255);
}

const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

export function convertPixelsToAscii(pixels: SamplePixels, dimensions: AsciiDimensions, options: AsciiOptions): AsciiResult | null {
  const { columns, rows } = dimensions;
  const validated = validateOptions(options);
  if (!validated.ok || !Number.isInteger(columns) || !Number.isInteger(rows)
    || columns < 1 || rows < 1 || columns > 200 || rows > 160
    || pixels.width !== columns * 2 || pixels.height !== rows * 2
    || pixels.data.length !== pixels.width * pixels.height * 4) return null;
  const { density } = validated.value;
  const characters: string[][] = [];
  const colors: RGB[][] = [];
  for (let row = 0; row < rows; row++) {
    const line: string[] = [];
    const colorLine: RGB[] = [];
    for (let column = 0; column < columns; column++) {
      const average: RGB = [0, 0, 0];
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const offset = ((row * 2 + dy) * pixels.width + column * 2 + dx) * 4;
          const [r, g, b, a] = pixels.data.subarray(offset, offset + 4);
          const rgb = compositePixel(r, g, b, a, options.background);
          for (let channel = 0; channel < 3; channel++) average[channel] += rgb[channel] / 4;
        }
      }
      const [r, g, b] = average;
      let luminance = adjustLuminance(0.299 * r + 0.587 * g + 0.114 * b, options.brightness, options.contrast);
      if (options.invert) luminance = 255 - luminance;
      const position = luminance * (density.length - 1) / 255;
      const index = options.dither
        ? Math.floor(position + (BAYER[row % 4][column % 4] + 0.5) / 16)
        : Math.round(position);
      line.push(density[clamp(index, density.length - 1)]);
      colorLine.push(average.map(Math.round) as RGB);
    }
    characters.push(line);
    colors.push(colorLine);
  }
  return { ...dimensions, characters, colors };
}

export function serializePlain(characters: string[][]): string {
  return characters.map(line => line.join('')).join('\n');
}

/** Contiguous cells with equal quantized RGB share a color sequence. */
export function colorRuns(line: string[], colors: RGB[]) {
  const runs: { color: string; text: string }[] = [];
  for (let i = 0; i < line.length; i++) {
    const color = colors[i].join(';');
    const previous = runs.at(-1);
    if (previous?.color === color) previous.text += line[i];
    else runs.push({ color, text: line[i] });
  }
  return runs;
}

export function serializeAnsi(characters: string[][], colors: RGB[][]): string {
  return characters.map((line, row) =>
    colorRuns(line, colors[row]).map(run => '\x1b[38;2;' + run.color + 'm' + run.text).join('') + '\x1b[0m'
  ).join('\n');
}
