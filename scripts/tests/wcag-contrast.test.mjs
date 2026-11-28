import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compositeOver, contrastChecks, contrastRatio, cssVariables, evaluateContrast, formatRatio,
  parseColor, relativeLuminance, replaceColorChannels, simulateColor, suggestForeground,
} from '../../src/lib/wcag-contrast.ts';

function color(input) {
  const parsed = parseColor(input);
  assert.equal(parsed.ok, true, input);
  return parsed.value;
}
function evaluate(fg, bg, base) {
  const result = evaluateContrast(color(fg), color(bg), base === undefined ? undefined : color(base));
  assert.equal(result.ok, true);
  return result.value;
}
function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
}

test('short HEX expands each digit, including alpha, and retains the trimmed input', () => {
  const value = color('  #AbC8 ');
  assert.deepEqual(value.rgb, [170 / 255, 187 / 255, 204 / 255]);
  assert.equal(value.alpha, 136 / 255);
  assert.equal(value.original, '#AbC8');
  assert.deepEqual(color('#AABBCC88').rgb, value.rgb);
});

test('modern RGB, legacy RGBA and wrapped HSL agree with float precision', () => {
  for (const input of ['rgb(100% 0% 0% / 50%)', 'RGBA(255,0,0,.5)', 'hsl(-360deg 100% 50% / .5)', 'hsla(720,100%,50%,50%)']) {
    const value = color(input);
    assert.deepEqual(value.rgb, [1, 0, 0]);
    assert.equal(value.alpha, 0.5);
  }
  assert.equal(color('hsl(0 0% 50.1%)').rgb[0], 0.501);
  assert.deepEqual(color('rgb(12.5 2 3)').rgb, [12.5 / 255, 2 / 255, 3 / 255]);
});

test('rejects malformed, mixed, out-of-range and unsupported input without clipping', () => {
  const invalid = {
    range: ['rgb(256,0,0)', 'rgb(-1 0 0)', 'hsl(9 101% 50%)', 'rgb(0 0 0 / 101%)', 'rgba(0,0,0,1.1)'],
    syntax: ['rgb(1, 2 3)', 'rgb(0%, 0, 0%)', 'hsl(0 0% 50% / .)', 'rgb(0,0,0 /.5)', 'rgb(1 2 3 /)', 'rgb(1e1 0 0)', 'rgb(NaN 0 0)', 'rgb(Infinity 0 0)', 'rgb(1 2 3); color: red', 'var(--color)', 'red', 'linear-gradient(#fff, #000)', '#fffff', 'rgb(0\u00a00 0)'],
    unsupportedSpace: ['color(display-p3 1 0 0)', 'oklch(0.5 0.1 49)', 'device-cmyk(0 0 0 0)'],
    tooLong: [' '.repeat(125) + '#fff', String.fromCodePoint(0x1f49a).repeat(65)],
    empty: ['', ' \t '],
  };
  for (const [error, inputs] of Object.entries(invalid)) {
    for (const input of inputs) assert.deepEqual(parseColor(input), { ok: false, error }, input);
  }
  assert.equal(color(' '.repeat(124) + '#fff').original, '#fff');
});

test('contrast and sRGB transfer function use the exact boundary and both branches', () => {
  assert.equal(evaluate('#000', '#fff').ratio, 21);
  assert.equal(evaluate('#4c9', '#4c9').ratio, 1);
  assert.equal(contrastRatio(1, 0), 21);
  for (const channel of [0.04044999, 0.04045]) near(relativeLuminance([channel, 0, 0]), 0.2126 * channel / 12.92);
  const high = 0.04045001;
  near(relativeLuminance([high, 0, 0]), 0.2126 * ((high + 0.055) / 1.055) ** 2.4);
});

test('alpha composites in order with unrounded channels', () => {
  const halfBlack = 'rgb(0 0 0 / 50%)';
  assert.deepEqual(compositeOver(color(halfBlack), color('#fff').rgb), [0.5, 0.5, 0.5]);
  near(evaluate(halfBlack, '#fff').ratio, 3.9766530, 1e-7);
  const result = evaluate(halfBlack, halfBlack, '#fff');
  assert.deepEqual(result.foreground, [0.25, 0.25, 0.25]);
  assert.deepEqual(result.background, [0.5, 0.5, 0.5]);
  near(result.ratio, 2.6174800, 1e-7);
  assert.equal(formatRatio(result.ratio), '2.62:1');
});

test('the base is required only for translucent backgrounds and the fully transparent foreground matches the result background', () => {
  for (const base of [undefined, color('#fffa'), color('transparent')]) {
    assert.deepEqual(evaluateContrast(color('#111'), color('#0008'), base), { ok: false, error: 'baseRequired' });
  }
  assert.equal(evaluate('#000', '#fff', 'transparent').baseUsed, false);
  assert.equal(evaluate('TrAnSpArEnT', '#123').ratio, 1);
});

test('statuses compare the unrounded value and display subthreshold rounding explicitly', () => {
  assert.deepEqual(contrastChecks(3), { normalAA: false, normalAAA: false, largeAA: true, largeAAA: false });
  assert.deepEqual(contrastChecks(4.5), { normalAA: true, normalAAA: false, largeAA: true, largeAAA: true });
  assert.deepEqual(contrastChecks(7), { normalAA: true, normalAAA: true, largeAA: true, largeAAA: true });
  assert.equal(contrastChecks(4.499).normalAA, false);
  assert.equal(formatRatio(4.499), '<4.50:1');
  assert.equal(formatRatio(2.999), '<3.00:1');
  assert.equal(formatRatio(6.999), '<7.00:1');
  const result = evaluate('#777777', '#FFFFFF');
  assert.equal(formatRatio(result.ratio), '4.48:1');
  assert.deepEqual(result.checks, contrastChecks(3));
  assert.equal(formatRatio(evaluate('#767676', '#FFFFFF').ratio), '4.54:1');
});

test('suggestions round-trip and choose the nearest passing point on each side', () => {
  const white = color('#fff');
  const result = suggestForeground(color('#777'), white, undefined, 4.5);
  assert.equal(result.status, 'available');
  assert.deepEqual(result.candidates.map(({ direction, css }) => [direction, css]), [['dark', 'hsl(0 0% 46.5%)']]);
  assert.ok(evaluate(result.candidates[0].css, '#fff').ratio >= 4.5);
  assert.ok(evaluate('hsl(0 0% 46.6%)', '#fff').ratio < 4.5);

  const pair = suggestForeground(color('#757575'), color('#757575'), undefined, 4.5);
  assert.deepEqual(pair.candidates.map(({ direction }) => direction), ['dark', 'light']);
  for (const { css, direction } of pair.candidates) {
    const candidate = evaluate(css, '#757575');
    assert.ok(candidate.ratio >= 4.5);
    const lightness = color(css).hsl[2] + (direction === 'dark' ? 0.1 : -0.1);
    assert.ok(evaluate(`hsl(0 0% ${lightness.toFixed(1)}%)`, '#757575').ratio < 4.5);
  }

  const base = color('#fff');
  const bg = color('rgb(255 255 255 / 40%)');
  const source = color('hsl(-310deg 42.099% 90% / 93%)');
  const [candidate] = suggestForeground(source, bg, base, 4.5).candidates;
  const checked = color(candidate.css);
  assert.deepEqual(checked.hsl.slice(0, 2), [50, 42.099]);
  assert.equal(checked.alphaToken, '93%');
  assert.equal(checked.alpha, source.alpha);
  assert.equal(bg.original, 'rgb(255 255 255 / 40%)');
  const effective = evaluate(candidate.css, bg.original, base.original);
  assert.ok(effective.ratio >= 4.5);
  assert.deepEqual(effective.background, [1, 1, 1]);
  const hexSource = color('#ffccccf1');
  const [hexCandidate] = suggestForeground(hexSource, white, undefined, 4.5).candidates;
  assert.equal(color(hexCandidate.css).alpha, 241 / 255);
});

test('transparent or low-alpha suggestions can be infeasible, and passing pairs need no change', () => {
  for (const text of ['transparent', 'rgb(0 0 0 / .01)']) {
    assert.deepEqual(suggestForeground(color(text), color('#fff'), undefined, 4.5), { status: 'noSuggestion', candidates: [] });
  }
  assert.deepEqual(suggestForeground(color('#000'), color('#fff'), undefined, 4.5), { status: 'alreadyPasses', candidates: [] });
});

test('simulation linearizes, multiplies the three matrices and clips to displayable sRGB', () => {
  const modes = ['protan', 'deutan', 'tritan'];
  assert.deepEqual(modes.map((mode) => simulateColor(color('#f00').rgb, mode)), ['#6D5F00', '#A39000', '#FF000F']);
  assert.deepEqual(modes.map((mode) => simulateColor(color('#000').rgb, mode)), ['#000000', '#000000', '#000000']);
});

test('the picker retains valid opacity and CSS copies the original text with only participating layers', () => {
  const next = replaceColorChannels('#ABCDEF', parseColor('hsla(0, 0%, 0%, 48.0%)'));
  assert.equal(next, 'rgb(171 205 239 / 48.0%)');
  assert.equal(color(next).alpha, 0.48);
  assert.equal(color(replaceColorChannels('#012345', parseColor('#0008'))).alpha, 136 / 255);
  const paddedAlpha = parseColor(`rgb(0 0 0/0.5${'0'.repeat(108)})`);
  const compact = color(replaceColorChannels('#ABCDEF', paddedAlpha));
  assert.deepEqual(compact.rgb, color('#ABCDEF').rgb);
  assert.equal(compact.alpha, 0.5);
  const foreground = color(' rgba(0,0,0,.5) ');
  assert.equal(cssVariables(foreground, color('#FFF'), color('#EEE')),
    '--contrast-foreground: rgba(0,0,0,.5);\n--contrast-background: #FFF;');
  assert.equal(cssVariables(foreground, color('#0008'), color('#FFF')),
    '--contrast-foreground: rgba(0,0,0,.5);\n--contrast-background: #0008;\n--contrast-base: #FFF;');
});
