import { PIXEL_LIMIT, SIDE_LIMIT } from '../lib/image-convert';
import { ICONS, SVG_BYTE_LIMIT } from '../lib/favicon-generator';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';
const MAX_ELEMENTS = 2000;
const MAX_DEPTH = 32;
const VIEWBOX_LIMIT = 1_000_000;
const RASTER_SIDE = ICONS[ICONS.length - 1].size;
const NUMBER = '[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?';
const SEPARATOR = '(?:\\s*,\\s*|\\s+)';
const VIEWBOX = new RegExp(`^(${NUMBER})${SEPARATOR}(${NUMBER})${SEPARATOR}(${NUMBER})${SEPARATOR}(${NUMBER})$`);
const LENGTH = new RegExp(`^(${NUMBER})(?:px)?$`);
const ATTRIBUTE_LENGTH = new RegExp(`^${NUMBER}(?:px|%)?$`);
const IDENTIFIER = /^[A-Za-z0-9_.:-]+$/;
const GRADIENT_REFERENCE = /^url\(#([A-Za-z0-9_.:-]+)\)$/;
const DISCARDED_ELEMENTS = new Set(['title', 'desc', 'metadata']);
const COLOR = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+|(?:rgba?|hsla?)\([\da-z.,%+\-\s/]+\))$/i;
const SHAPE_ATTRIBUTES = new Set([
  'id', 'transform', 'color', 'fill', 'fill-rule', 'fill-opacity', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'opacity',
]);
const ELEMENT_ATTRIBUTES = new Map([
  ['svg', new Set(['width', 'height', 'viewBox', 'preserveAspectRatio'])],
  ['g', new Set<string>()],
  ['defs', new Set<string>()],
  ['path', new Set(['d'])],
  ['rect', new Set(['x', 'y', 'width', 'height', 'rx', 'ry'])],
  ['circle', new Set(['cx', 'cy', 'r'])],
  ['ellipse', new Set(['cx', 'cy', 'rx', 'ry'])],
  ['line', new Set(['x1', 'y1', 'x2', 'y2'])],
  ['polyline', new Set(['points'])],
  ['polygon', new Set(['points'])],
  ['linearGradient', new Set(['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod'])],
  ['radialGradient', new Set(['cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientUnits', 'gradientTransform', 'spreadMethod'])],
  ['stop', new Set(['offset', 'stop-color', 'stop-opacity'])],
]);

const failure = (code: 'errorSvg' | 'svgLimit' | 'svgDimensions') => ({ ok: false, code } as const);

function readViewport(root: Element) {
  const viewBox = root.getAttribute('viewBox');
  const match = viewBox?.trim().match(VIEWBOX);
  const box = match?.slice(1).map(Number);
  if (viewBox !== null && (!box || !box.every(Number.isFinite)
    || Math.abs(box[0]) > VIEWBOX_LIMIT || Math.abs(box[1]) > VIEWBOX_LIMIT
    || box[2] <= 0 || box[2] > VIEWBOX_LIMIT || box[3] <= 0 || box[3] > VIEWBOX_LIMIT)) return null;

  const rawWidth = root.getAttribute('width');
  const rawHeight = root.getAttribute('height');
  if ((rawWidth === null) !== (rawHeight === null)) return null;
  const width = rawWidth === null ? box?.[2] : Number(rawWidth.trim().match(LENGTH)?.[1]);
  const height = rawHeight === null ? box?.[3] : Number(rawHeight.trim().match(LENGTH)?.[1]);
  if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height)
    || width < 1 || height < 1 || width > SIDE_LIMIT || height > SIDE_LIMIT || width * height > PIXEL_LIMIT) return null;

  const scale = RASTER_SIDE / Math.max(width, height);
  return {
    width, height,
    rasterWidth: Math.max(1, Math.round(width * scale)),
    rasterHeight: Math.max(1, Math.round(height * scale)),
    viewBox: (box ?? [0, 0, width, height]).join(' '),
  };
}

function isColor(value: string): boolean {
  return COLOR.test(value) && !/^(?:inherit|initial|unset|revert)$/i.test(value) && CSS.supports('color', value);
}

function safeAttribute(name: string, value: string, references: Set<string>): boolean {
  switch (name) {
    case 'fill':
    case 'stroke': {
      const local = value.match(GRADIENT_REFERENCE);
      if (local) {
        references.add(local[1]);
        return true;
      }
      return value === 'none' || isColor(value);
    }
    case 'color':
    case 'stop-color': return isColor(value);
    case 'id': return IDENTIFIER.test(value);
    case 'd': return /^[MmZzLlHhVvCcSsQqTtAaEe0-9.,+\-\s]+$/.test(value);
    case 'points':
    case 'stroke-dasharray': return /^[0-9Ee.,%+\-\s]+$/.test(value) || (name === 'stroke-dasharray' && value === 'none');
    case 'transform':
    case 'gradientTransform': return /^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([0-9Ee.,+\-\s]+\)[,\s]*)+$/.test(value);
    case 'fill-rule': return /^(?:nonzero|evenodd)$/.test(value);
    case 'stroke-linecap': return /^(?:butt|round|square)$/.test(value);
    case 'stroke-linejoin': return /^(?:miter|round|bevel)$/.test(value);
    case 'gradientUnits': return /^(?:userSpaceOnUse|objectBoundingBox)$/.test(value);
    case 'spreadMethod': return /^(?:pad|reflect|repeat)$/.test(value);
    case 'preserveAspectRatio': return /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value);
    default: return ATTRIBUTE_LENGTH.test(value);
  }
}

export function prepareSvg(bytes: Uint8Array) {
  if (bytes.byteLength > SVG_BYTE_LIMIT) return failure('svgLimit');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return failure('errorSvg');
  }
  // Remove only the XML declaration from this check. The parser still validates it.
  if (/<!DOCTYPE|<!ENTITY|<\?/i.test(text.replace(/^<\?xml\s[^?]*\?>/, ''))) return failure('errorSvg');

  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  const original = parsed.documentElement;
  if (parsed.doctype || original?.localName !== 'svg' || original.namespaceURI !== SVG_NS
    || parsed.getElementsByTagName('parsererror').length) return failure('errorSvg');

  const viewport = readViewport(original);
  if (!viewport) return failure('svgDimensions');

  const clean = document.implementation.createDocument(SVG_NS, 'svg');
  const ids = new Map<string, string>();
  const references = new Set<string>();
  let count = 0;
  let exceeded = false;

  function rebuild(input: Element, output: Element | null, depth: number): boolean {
    if (++count > MAX_ELEMENTS || depth > MAX_DEPTH) {
      exceeded = true;
      return false;
    }
    if (output) {
      const attributes = ELEMENT_ATTRIBUTES.get(input.localName);
      if (!attributes || input.namespaceURI !== SVG_NS) return false;
      for (const attribute of input.attributes) {
        const { localName: name, namespaceURI } = attribute;
        if (namespaceURI === XMLNS_NS) continue;
        if (namespaceURI || (!attributes.has(name) && !SHAPE_ATTRIBUTES.has(name))) return false;
        if (depth === 1 && (name === 'width' || name === 'height' || name === 'viewBox')) continue;
        const value = attribute.value.trim();
        if (!safeAttribute(name, value, references)) return false;
        if (name === 'id') {
          if (ids.has(value)) return false;
          ids.set(value, input.localName);
        }
        output.setAttribute(name, value);
      }
    }

    for (const node of input.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const child = node as Element;
        const svgElement = child.namespaceURI === SVG_NS;
        const discard = !output || (svgElement && DISCARDED_ELEMENTS.has(child.localName));
        if (discard) {
          if (svgElement && !DISCARDED_ELEMENTS.has(child.localName) && !ELEMENT_ATTRIBUTES.has(child.localName)) return false;
          if (Array.from(child.attributes).some(attribute => /^(?:href|style|on.*)$/i.test(attribute.localName))) return false;
        }
        if (!discard && child.localName === 'svg') return false;
        const newChild = discard ? null : clean.createElementNS(SVG_NS, child.localName);
        if (!rebuild(child, newChild, depth + 1)) return false;
        if (newChild) output?.append(newChild);
      } else if (node.nodeType !== Node.COMMENT_NODE && output && node.textContent?.trim()) {
        return false;
      }
    }
    return true;
  }

  if (!rebuild(original, clean.documentElement, 1)) return failure(exceeded ? 'svgLimit' : 'errorSvg');
  for (const id of references) {
    if (!['linearGradient', 'radialGradient'].includes(ids.get(id) ?? '')) return failure('errorSvg');
  }
  clean.documentElement.setAttribute('width', String(viewport.rasterWidth));
  clean.documentElement.setAttribute('height', String(viewport.rasterHeight));
  clean.documentElement.setAttribute('viewBox', viewport.viewBox);
  const svg = new XMLSerializer().serializeToString(clean);
  return { ok: true, value: { ...viewport, svg } } as const;
}
