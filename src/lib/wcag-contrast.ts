import { rgbToHex, rgbToHsl, type HSL, type RGB } from './color-values.ts';

/** Encoded sRGB with channels in [0, 1]. */
export type Srgb = readonly [number, number, number];
export type Color = {
  rgb: Srgb;
  alpha: number;
  original: string;
  hsl?: HSL;
  alphaToken?: string;
};

export const maxColorLength = 128;
export type ColorError = 'empty' | 'tooLong' | 'syntax' | 'range' | 'unsupportedSpace';
export type ParsedColor = { ok: true; value: Color } | { ok: false; error: ColorError };

const decimal = /^[+-]?(?:\d+|\d*\.\d+)$/;
const cssSpace = /[\t\n\f\r ]+/;
const cssTrim = (value: string) => value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');

function numberToken(token: string, suffix = '') {
  const number = suffix ? token.slice(0, -suffix.length) : token;
  return decimal.test(number) ? Number(number) : NaN;
}

function hslToSrgb([hue, saturation, lightness]: HSL): Srgb {
  const l = lightness / 100;
  const a = (saturation / 100) * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

export function parseColor(raw: string): ParsedColor {
  if (raw.length > maxColorLength) return { ok: false, error: 'tooLong' };
  const original = raw.trim();
  if (!original) return { ok: false, error: 'empty' };
  if (original.toLowerCase() === 'transparent') {
    return { ok: true, value: { rgb: [0, 0, 0], alpha: 0, original } };
  }

  if (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(original)) {
    const hex = original.length <= 5 ? original.slice(1).replace(/./g, '$&$&') : original.slice(1);
    const get = (index: number) => parseInt(hex.slice(index, index + 2), 16) / 255;
    return { ok: true, value: { rgb: [get(0), get(2), get(4)], alpha: hex.length === 8 ? get(6) : 1, original } };
  }
  if (/^(?:color|color-mix|device-cmyk|lab|lch|oklab|oklch|hwb|device-rgb|device-gray)\(/i.test(original)) {
    return { ok: false, error: 'unsupportedSpace' };
  }

  const match = /^(rgb|rgba|hsl|hsla)\(([\s\S]*)\)$/i.exec(original);
  if (!match) return { ok: false, error: 'syntax' };
  const [, name, body] = match;
  let channels: string[];
  let alphaToken: string | undefined;
  if (body.includes(',')) {
    const parts = body.split(',').map(cssTrim);
    if (parts.length < 3 || parts.length > 4) return { ok: false, error: 'syntax' };
    [alphaToken] = parts.slice(3);
    channels = parts.slice(0, 3);
  } else {
    const parts = body.split('/').map(cssTrim);
    if (parts.length > 2) return { ok: false, error: 'syntax' };
    [alphaToken] = parts.slice(1);
    channels = parts[0].split(cssSpace);
  }
  if (channels.length !== 3) return { ok: false, error: 'syntax' };

  const isHsl = name.toLowerCase().startsWith('hsl');
  const [x, y, z] = channels;
  const percent = x.endsWith('%');
  if (isHsl ? !y.endsWith('%') || !z.endsWith('%') : channels.some((token) => token.endsWith('%') !== percent)) {
    return { ok: false, error: 'syntax' };
  }
  const suffix = percent || isHsl ? '%' : '';
  const first = numberToken(x, isHsl ? (x.toLowerCase().endsWith('deg') ? 'deg' : '') : suffix);
  const second = numberToken(y, suffix);
  const third = numberToken(z, suffix);
  const alphaPercent = alphaToken?.endsWith('%') ?? false;
  const alphaMax = alphaPercent ? 100 : 1;
  const alpha = alphaToken === undefined ? 1 : numberToken(alphaToken, alphaPercent ? '%' : '');
  if ([first, second, third, alpha].some(Number.isNaN)) return { ok: false, error: 'syntax' };
  const max = percent || isHsl ? 100 : 255;
  if (
    !Number.isFinite(first) || (!isHsl && (first < 0 || first > max))
    || second < 0 || second > max || third < 0 || third > max || alpha < 0 || alpha > alphaMax
  ) return { ok: false, error: 'range' };

  const opacity = { alpha: alpha / alphaMax, alphaToken, original };
  if (isHsl) {
    const wrapped = first % 360;
    const hsl: HSL = [wrapped < 0 ? wrapped + 360 : wrapped, second, third];
    return { ok: true, value: { ...opacity, hsl, rgb: hslToSrgb(hsl) } };
  }
  return { ok: true, value: { ...opacity, rgb: [first / max, second / max, third / max] } };
}

export function compositeOver(source: Color, backdrop: Srgb): Srgb {
  if (source.alpha === 1) return source.rgb;
  if (source.alpha === 0) return backdrop;
  const blend = (index: 0 | 1 | 2) => source.rgb[index] * source.alpha + backdrop[index] * (1 - source.alpha);
  return [blend(0), blend(1), blend(2)];
}

const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const fromLinear = (value: number) => value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;

export function relativeLuminance([r, g, b]: Srgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export const criteria = {
  normalAA: 4.5,
  normalAAA: 7,
  largeAA: 3,
  largeAAA: 4.5,
} as const;

export function contrastChecks(ratio: number) {
  return {
    normalAA: ratio >= criteria.normalAA,
    normalAAA: ratio >= criteria.normalAAA,
    largeAA: ratio >= criteria.largeAA,
    largeAAA: ratio >= criteria.largeAAA,
  };
}

export function formatRatio(ratio: number): string {
  const rounded = ratio.toFixed(2);
  const nearThreshold = Object.values(criteria).some((threshold) => ratio < threshold && Number(rounded) === threshold);
  return `${nearThreshold ? '<' : ''}${rounded}:1`;
}

export type Contrast = {
  foreground: Srgb;
  background: Srgb;
  foregroundLuminance: number;
  backgroundLuminance: number;
  ratio: number;
  checks: ReturnType<typeof contrastChecks>;
  baseUsed: boolean;
};

export function evaluateContrast(foreground: Color, background: Color, base?: Color):
  { ok: true; value: Contrast } | { ok: false; error: 'baseRequired' } {
  const baseUsed = background.alpha < 1;
  if (baseUsed && (!base || base.alpha !== 1)) return { ok: false, error: 'baseRequired' };
  const visibleBackground = baseUsed && base ? compositeOver(background, base.rgb) : background.rgb;
  const visibleForeground = compositeOver(foreground, visibleBackground);
  const foregroundLuminance = relativeLuminance(visibleForeground);
  const backgroundLuminance = relativeLuminance(visibleBackground);
  const ratio = contrastRatio(foregroundLuminance, backgroundLuminance);
  return { ok: true, value: {
    foreground: visibleForeground, background: visibleBackground, foregroundLuminance, backgroundLuminance,
    ratio, checks: contrastChecks(ratio), baseUsed,
  } };
}

const octets = ([r, g, b]: Srgb): RGB => [r * 255, g * 255, b * 255];
export const srgbHex = (rgb: Srgb) => rgbToHex(octets(rgb)).toUpperCase();
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const fixedDecimal = (value: number, places: number) => value.toFixed(places).replace(/\.?0+$/, '');

export function opaqueCss([r, g, b]: Srgb): string {
  return `rgb(${fixedDecimal(r * 100, 14)}% ${fixedDecimal(g * 100, 14)}% ${fixedDecimal(b * 100, 14)}%)`;
}

function sourceHsl(color: Color): HSL {
  if (color.hsl) return color.hsl;
  const [h, s, l] = rgbToHsl(octets(color.rgb));
  if (l > 0.00001 && l < 99.99999) return [h, s, l];

  // Near black or white the shared conversion's denominator can lose precision.
  const max = Math.max(...color.rgb);
  const min = Math.min(...color.rgb);
  if (max === min) return [0, 0, l];
  const denominator = l <= 50 ? max + min : (1 - max) + (1 - min);
  return [h, (max - min) / denominator * 100, l];
}

export type Suggestion = { direction: 'dark' | 'light'; css: string; rgb: Srgb; ratio: number };
export type Suggestions = { status: 'alreadyPasses' | 'noSuggestion' | 'available'; candidates: Suggestion[] };

export function suggestForeground(foreground: Color, background: Color, base: Color | undefined, target: number): Suggestions {
  const current = evaluateContrast(foreground, background, base);
  if (!current.ok) return { status: 'noSuggestion', candidates: [] };
  if (current.value.ratio >= target) return { status: 'alreadyPasses', candidates: [] };
  if (foreground.alpha === 0) return { status: 'noSuggestion', candidates: [] };

  const [h, s, l] = sourceHsl(foreground);
  const hue = fixedDecimal(h, 12);
  const saturation = fixedDecimal(clamp(s / 100) * 100, 12);
  // HEX alpha comes from a byte, so this decimal form always round-trips without an exponent.
  const alpha = foreground.alphaToken ?? (foreground.alpha === 1 ? '' : String(foreground.alpha));
  const candidates: Suggestion[] = [];
  for (const direction of ['dark', 'light'] as const) {
    const step = direction === 'dark' ? -1 : 1;
    const first = direction === 'dark' ? Math.ceil(l * 10) - 1 : Math.floor(l * 10) + 1;
    for (let point = first; point >= 0 && point <= 1000; point += step) {
      const lightness = point / 10;
      if (lightness === l) continue;
      const channels = `${hue} ${saturation}% ${lightness}%`;
      const suffix = alpha ? ` / ${alpha}` : '';
      const expanded = `hsl(${channels}${suffix})`;
      const css = expanded.length <= maxColorLength ? expanded : `hsl(${channels}/${alpha})`;
      const parsed = parseColor(css);
      if (!parsed.ok) continue;
      const next = evaluateContrast(parsed.value, background, base);
      if (!next.ok || next.value.ratio < target) continue;
      candidates.push({ direction, css, rgb: next.value.foreground, ratio: next.value.ratio });
      break;
    }
  }
  return { status: candidates.length ? 'available' : 'noSuggestion', candidates };
}

export function replaceColorChannels(hex: string, previous: ParsedColor): string {
  if (!previous.ok || (previous.value.alpha === 1 && previous.value.alphaToken === undefined)) return hex.toUpperCase();
  const { alpha, alphaToken } = previous.value;
  const rgb = parseColor(hex);
  if (!rgb.ok) return previous.value.original;
  const channels = octets(rgb.value.rgb).map(Math.round).join(' ');
  const originalToken = `rgb(${channels} / ${alphaToken ?? String(alpha)})`;
  if (originalToken.length <= maxColorLength) return originalToken;
  if (alpha === 1) return hex.toUpperCase();
  // Long equivalent tokens can be rewritten as compact decimals while preserving alpha.
  for (const [value, suffix] of [[alpha, ''], [alpha * 100, '%']] as const) {
    const [coefficient, exponent] = String(value).split('e-');
    const token = exponent
      ? '.' + '0'.repeat(Number(exponent) - 1) + coefficient.replace('.', '')
      : coefficient.replace(/^0\./, '.');
    const compact = `rgb(${channels}/${token}${suffix})`;
    const parsed = parseColor(compact);
    if (parsed.ok && parsed.value.alpha === alpha) return compact;
  }
  return previous.value.original;
}

export function cssVariables(foreground: Color, background: Color, base?: Color): string {
  const declarations = [
    `--contrast-foreground: ${foreground.original};`,
    `--contrast-background: ${background.original};`,
  ];
  if (background.alpha < 1 && base) declarations.push(`--contrast-base: ${base.original};`);
  return declarations.join('\n');
}

const matrices = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
} as const;

export type Simulation = keyof typeof matrices;

export function simulateColor([r, g, b]: Srgb, simulation: Simulation): string {
  const [red, green, blue] = [toLinear(r), toLinear(g), toLinear(b)];
  const [first, second, third] = matrices[simulation].map(([x, y, z]) => fromLinear(clamp(x * red + y * green + z * blue)));
  return srgbHex([first, second, third]);
}
