export const COLOR_LIMITS = [5, 6, 7, 8] as const;
export const DEFAULT_COLOR_LIMIT = 6;
export const SAMPLE_SIDE = 256;
export const EXAMPLE_HEIGHT = 24;
export const EXAMPLE_BANDS = [
  { hex: '#C95D44', width: 24 },
  { hex: '#E5A947', width: 20 },
  { hex: '#234450', width: 16 },
  { hex: '#4A8F7A', width: 12 },
  { hex: '#F1E7D4', width: 8 },
  { hex: '#707070', width: 4 },
] as const;

export interface PaletteColor {
  hex: string;
  rgb: string;
  count: number;
  share: number;
  locked: boolean;
}

interface PaletteStats {
  sampleWidth: number;
  sampleHeight: number;
  visiblePixels: number;
  eligiblePixels: number;
  colors: PaletteColor[];
}

export type PaletteResult = PaletteStats & {
  status: 'ready' | 'no-visible' | 'all-excluded';
  assignments: Map<number, Set<number>>;
};
type Invalid = { status: 'invalid-input' } | { status: 'invalid-locks' };
type Samples = Readonly<{
  width: number;
  height: number;
  visiblePixels: number;
  histogram: ReadonlyMap<number, number>;
}>;

type Pixel = {
  key: number;
  rgb: [number, number, number];
  count: number;
};
type Box = { pixels: Pixel[]; weight: number; channel: number; score: number };

export function sampleDimensions(width: number, height: number) {
  const scale = Math.min(1, SAMPLE_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function readSamples(rgba: Uint8ClampedArray, width: number, height: number): Samples | null {
  if (![width, height].every(side => Number.isInteger(side) && side >= 1 && side <= SAMPLE_SIDE)
    || !(rgba instanceof Uint8ClampedArray) || rgba.length !== width * height * 4) return null;
  const histogram = new Map<number, number>();
  let visiblePixels = 0;
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (rgba[offset + 3] < 128) continue;
    const key = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
    visiblePixels++;
  }
  return { width, height, visiblePixels, histogram };
}

export function colorKey(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

function rgb(key: number): Pixel['rgb'] {
  return [key >> 16, (key >> 8) & 255, key & 255];
}

function makeBox(pixels: Pixel[]): Box {
  const min = [255, 255, 255];
  const max = [0, 0, 0];
  let weight = 0;
  for (const pixel of pixels) {
    weight += pixel.count;
    for (let axis = 0; axis < 3; axis++) {
      const value = pixel.rgb[axis];
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  const spans = max.map((value, axis) => value - min[axis]);
  const span = Math.max(...spans);
  return { pixels, weight, channel: spans.indexOf(span), score: span ** 2 * weight };
}

function distance([r, g, b]: Pixel['rgb'], [x, y, z]: Pixel['rgb'], scale = 1): number {
  return (r * scale - x) ** 2 + (g * scale - y) ** 2 + (b * scale - z) ** 2;
}

function boxRepresentative({ pixels, weight }: Box): Pixel {
  const sums: Pixel['rgb'] = [0, 0, 0];
  for (const { rgb, count } of pixels) {
    sums[0] += rgb[0] * count;
    sums[1] += rgb[1] * count;
    sums[2] += rgb[2] * count;
  }
  // Compare squared distances multiplied by weight² to keep exact ties in integer arithmetic.
  let nearest = pixels[0];
  let best = Infinity;
  for (const pixel of pixels) {
    const score = distance(pixel.rgb, sums, weight);
    if (score < best || (score === best && pixel.key < nearest.key)) {
      nearest = pixel;
      best = score;
    }
  }
  return nearest;
}

function medianCut(pixels: Pixel[], limit: number): Pixel[] {
  if (!pixels.length || !limit) return [];
  const boxes = [makeBox(pixels)];
  while (boxes.length < limit) {
    let widest = 0;
    for (let i = 1; i < boxes.length; i++) {
      if (boxes[i].score > boxes[widest].score) widest = i;
    }
    const { pixels, channel, score, weight } = boxes[widest];
    if (!score) break;
    pixels.sort((a, b) => a.rgb[channel] - b.rgb[channel] || a.key - b.key);
    let cut = 0;
    let cumulative = 0;
    // The median key starts the right box, with the boundary clamped to keep both nonempty.
    for (; cut < pixels.length - 1; cut++) {
      cumulative += pixels[cut].count;
      if (cumulative * 2 >= weight) break;
    }
    cut = Math.max(1, cut);
    boxes.splice(widest, 1, makeBox(pixels.slice(0, cut)), makeBox(pixels.slice(cut)));
  }
  return boxes.map(boxRepresentative);
}

const validKey = (key: number) => Number.isInteger(key) && key >= 0 && key <= 0xFFFFFF;

export function quantifySamples(
  samples: Samples, limit: number, locked: ReadonlySet<number> = new Set(),
  excluded: ReadonlySet<number> = new Set(),
): PaletteResult | Invalid {
  if (!COLOR_LIMITS.some(value => value === limit) || ![...excluded].every(validKey)) {
    return { status: 'invalid-input' };
  }
  if (locked.size > limit || [...locked].some(key => !samples.histogram.has(key) || excluded.has(key))) {
    return { status: 'invalid-locks' };
  }
  const { width: sampleWidth, height: sampleHeight, visiblePixels } = samples;
  const eligible: Pixel[] = [];
  let eligiblePixels = 0;
  for (const [key, count] of samples.histogram) {
    if (excluded.has(key)) continue;
    eligible.push({ key, count, rgb: rgb(key) });
    eligiblePixels += count;
  }
  const colors: PaletteColor[] = [];
  const assignments = new Map<number, Set<number>>();
  if (!eligiblePixels) {
    return { status: visiblePixels ? 'all-excluded' : 'no-visible', sampleWidth, sampleHeight,
      visiblePixels, eligiblePixels, colors, assignments };
  }
  const representatives = [
    ...eligible.filter(pixel => locked.has(pixel.key)),
    ...medianCut(eligible.filter(pixel => !locked.has(pixel.key)), limit - locked.size),
  ];
  const clusters = representatives.map(pixel => ({
    ...pixel, count: 0, keys: new Set<number>(),
  }));
  for (const pixel of eligible) {
    let nearest = clusters[0];
    let best = Infinity;
    for (const cluster of clusters) {
      const score = distance(pixel.rgb, cluster.rgb);
      if (score < best || (score === best && cluster.key < nearest.key)) {
        nearest = cluster;
        best = score;
      }
    }
    nearest.count += pixel.count;
    nearest.keys.add(pixel.key);
  }
  clusters.sort((a, b) => b.count - a.count || a.key - b.key);
  for (const { key, rgb, count, keys } of clusters) {
    assignments.set(key, keys);
    colors.push({
      hex: '#' + key.toString(16).padStart(6, '0').toUpperCase(),
      rgb: `rgb(${rgb.join(', ')})`,
      count,
      share: count / eligiblePixels,
      locked: locked.has(key),
    });
  }
  return { status: 'ready', sampleWidth, sampleHeight, visiblePixels, eligiblePixels, colors, assignments };
}

export function extractPalette(
  rgba: Uint8ClampedArray, width: number, height: number, limit: number,
  locked?: ReadonlySet<number>, excluded?: ReadonlySet<number>,
): PaletteResult | Invalid {
  const samples = readSamples(rgba, width, height);
  return samples ? quantifySamples(samples, limit, locked, excluded) : { status: 'invalid-input' };
}

export function paletteExport({ sampleWidth, sampleHeight, visiblePixels, eligiblePixels, colors }: PaletteStats) {
  return {
    version: 1, sampleWidth, sampleHeight, visiblePixels, eligiblePixels,
    colors: colors.map(({ hex, rgb, count, share, locked }) => ({ hex, rgb, count, share, locked })),
  };
}
