import { describe, expect, it } from 'vitest';
import { PeleError, parse, render, supports } from '../../src/index.js';
import { metricsMeasurer } from '../../src/text/measurer.js';

const options = { measurer: metricsMeasurer };
const count = (svg: string, re: RegExp): number => svg.match(re)?.length ?? 0;

const BASIC =
  'cynefin-beta\n  title Incident Response\n  complex\n    "Investigate root cause"\n    "Run chaos experiment"\n  complicated\n    "Expert review needed"\n' +
  '  clear\n    "Restart service"\n  chaotic\n    "Page on-call immediately"\n  confusion\n    "Unknown failure mode"\n';

describe('cynefin rendering', () => {
  it('draws the five domains, their items, and the boundaries', () => {
    const { svg, type } = render(BASIC, options);
    expect(type).toBe('cynefin');
    expect(supports(BASIC)).toBe(true);
    expect(count(svg, /class="pele-cynefin-region"/g)).toBe(5);
    expect(count(svg, /class="pele-cynefin-domain"/g)).toBe(5);
    expect(count(svg, /class="pele-node"/g)).toBe(6);
    for (const name of ['Complex', 'Complicated', 'Clear', 'Chaotic', 'Confusion']) expect(svg).toContain(`>${name}<`);
    expect(svg).toContain('Probe → Sense → Respond');
    expect(svg).toContain('>Disorder<');
    expect(svg).toContain('class="pele-cynefin-cliff"');
    expect(svg).toContain('>Incident Response<');
    for (let i = 1; i <= 5; i++) expect(svg).toContain(`var(--pele-series-${i},`);
    expect(svg).not.toContain('NaN');
  });

  it('draws every domain even when none is declared', () => {
    const { svg } = render('cynefin-beta', options);
    expect(count(svg, /class="pele-cynefin-domain"/g)).toBe(5);
    expect(count(svg, /class="pele-node/g)).toBe(0);
  });

  it('draws transitions with arrowheads and labels, and drops self loops', () => {
    const src = 'cynefin-beta\ncomplex --> complicated : "Pattern identified"\nclear --> chaotic\nclear --> clear : "ignored"\ncomplex --> clear : "diagonal"\nconfusion --> chaotic\n';
    const { svg } = render(src, options);
    expect(count(svg, /class="pele-edge"/g)).toBe(4);
    expect(count(svg, /class="pele-marker"/g)).toBe(4);
    expect(svg).toContain('data-id="complex-complicated"');
    expect(svg).toContain('>Pattern identified</text>');
    expect(svg).not.toContain('ignored');
    const model = parse(src);
    if (model.type === 'cynefin') expect(model.transitions.map((t) => `${t.from}>${t.to}`)).toEqual(['complex>complicated', 'clear>chaotic', 'complex>clear', 'confusion>chaotic']);
  });

  it('caps the confusion list at three items', () => {
    const { svg } = render('cynefin-beta\nconfusion\n"a"\n"b"\n"c"\n"d"\n"e"\n', options);
    expect(count(svg, /class="pele-node"/g)).toBe(3);
    expect(svg).toContain('class="pele-node pele-cynefin-overflow"');
    expect(svg).toContain('>+2 more</text>');
  });

  it('keeps the last block when a domain is declared twice', () => {
    const model = parse('cynefin-beta\ncomplex\n"first"\ncomplex\n"second"\n');
    expect(model.type).toBe('cynefin');
    if (model.type === 'cynefin') expect(model.domains.get('complex')!.items).toEqual([{ label: 'second' }]);
  });

  it('grows to fit long lists and wraps long labels', () => {
    const base = render('cynefin-beta\ncomplex\n"a"\n', options);
    const tall = render('cynefin-beta\ncomplex\n' + '"an item"\n'.repeat(20), options);
    const wide = render('cynefin-beta\ncomplex\n"' + 'word '.repeat(30) + '"\n', options);
    expect(tall.height).toBeGreaterThan(base.height);
    expect(wide.width).toBeLessThan(base.width + 200);
    expect(count(wide.svg, /<tspan/g)).toBeGreaterThan(3);
  });

  it('honours the options', () => {
    const base = render(BASIC, options);
    const front = (body: string): string => `---\nconfig:\n  cynefin:\n${body}---\n${BASIC}`;
    expect(render(front('    showDomainDescriptions: false\n'), options).svg).not.toContain('Probe');
    expect(render(front('    width: 1200\n    height: 900\n'), options).width).toBeGreaterThan(base.width);
    const straight = render(front('    boundaryAmplitude: 0\n'), options).svg;
    expect(straight).not.toBe(base.svg);
    expect(render(front('    seed: 5\n'), options).svg).not.toBe(render(front('    seed: 6\n'), options).svg);
    expect(render(BASIC, { ...options, idPrefix: 'other' }).svg).not.toBe(base.svg);
    expect(render(BASIC, options).svg).toBe(base.svg);
  });

  it('draws titles and accessible names', () => {
    const { svg } = render('---\ntitle: Front\n---\ncynefin-beta\naccTitle: Acc\naccDescr: Described\nclear\n"a"\n', options);
    expect(svg).toContain('>Front<');
    expect(svg).toContain('<title id="pele-title">Acc</title>');
    expect(svg).toContain('<desc id="pele-desc">Described</desc>');
    expect(render('---\ntitle: Front\n---\ncynefin-beta\ntitle Own\n', options).svg).toContain('>Own<');
  });

  it('honours maxWidth without breaking default layout or geometry', () => {
    const simple = 'cynefin-beta\n  complex\n    "A"\n  complicated\n  clear\n  chaotic';
    const base = render(simple, options);
    expect(base.width).toBe(656);
    for (const maxWidth of [undefined, base.width, 1200, 0, -5, NaN, Infinity]) {
      expect(render(simple, { ...options, maxWidth }).svg, String(maxWidth)).toBe(base.svg);
    }
    for (const maxWidth of [640, 360, 359.5, 320, 200]) {
      const narrow = render(simple, { ...options, maxWidth });
      expect(narrow.width, String(maxWidth)).toBeLessThanOrEqual(maxWidth);
      expect(narrow.svg).not.toContain('NaN');
    }
    const tiny = render(simple, { ...options, maxWidth: 1 });
    expect(tiny.width).toBeLessThan(base.width);
    expect(tiny.svg).not.toContain('NaN');

    const wide = `---\nconfig:\n  cynefin:\n    width: 1200\n---\n${simple}`;
    const wideNatural = render(wide, options);
    expect(wideNatural.width).toBe(1216);
    expect(render(wide, { ...options, maxWidth: 1400 }).svg).toBe(wideNatural.svg);
    expect(render(wide, { ...options, maxWidth: 360 }).width).toBeLessThanOrEqual(360);

    const withTransitions = `${BASIC}  complex --> complicated : "Pattern identified"\n  complex --> clear : "Diagonal"\n`;
    for (const maxWidth of [360, 200]) {
      const narrow = render(withTransitions, { ...options, maxWidth });
      expect(narrow.width).toBeLessThanOrEqual(maxWidth);
      expect(narrow.svg).not.toContain('NaN');
      expect(count(narrow.svg, /class="pele-cynefin-region"/g)).toBe(5);
      expect(count(narrow.svg, /class="pele-cynefin-domain"/g)).toBe(5);
      expect(count(narrow.svg, /class="pele-node"/g)).toBe(6);
      expect(count(narrow.svg, /class="pele-edge"/g)).toBe(2);

      const ellipse = narrow.svg.match(/data-id="confusion" d="M([\d.-]+),([\d.-]+)A([\d.-]+),([\d.-]+)/)!;
      const rx = Number(ellipse[3]);
      const ry = Number(ellipse[4]);
      const cx = Number(ellipse[1]) + rx;
      const cy = Number(ellipse[2]);
      expect(cx - rx).toBeGreaterThanOrEqual(0);
      expect(cx + rx).toBeLessThanOrEqual(narrow.width);
      expect(cy - ry).toBeGreaterThanOrEqual(0);
      expect(cy + ry).toBeLessThanOrEqual(narrow.height);

      const rects: { domain: string; x: number; y: number; w: number; h: number }[] = [];
      for (const [, domain, body] of narrow.svg.matchAll(/<g class="pele-cynefin-domain" data-id="([^"]+)">([\s\S]*?)<\/g>(?=<g class="pele-cynefin-domain"|<g class="pele-edges"|<\/svg>)/g)) {
        for (const [, x, y, w, h] of body.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/g)) {
          const r = { domain, x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
          expect(r.x >= 0 && r.x + r.w <= narrow.width && r.y >= 0 && r.y + r.h <= narrow.height).toBe(true);
          for (const [px, py] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
            const d = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
            if (domain === 'confusion') expect(d).toBeLessThanOrEqual(1.01);
            else expect(d).toBeGreaterThanOrEqual(1);
          }
          rects.push(r);
        }
      }
      expect(rects.length).toBe(6);
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i];
        for (const b of rects.slice(i + 1)) {
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
        }
      }
    }

    const bezierBounds = (p0: number, p1: number, p2: number): [number, number] => {
      let lo = Math.min(p0, p2);
      let hi = Math.max(p0, p2);
      const denom = p0 - 2 * p1 + p2;
      if (Math.abs(denom) > 1e-9) {
        const t = (p0 - p1) / denom;
        if (t > 0 && t < 1) {
          const v = (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
      return [lo, hi];
    };
    const parseEdges = (svg: string) =>
      [...svg.matchAll(/<g class="pele-edge" data-id="([^"]+)"><path d="M([\d.-]+),([\d.-]+)Q([\d.-]+),([\d.-]+) ([\d.-]+),([\d.-]+)"/g)].map((m) => ({
        id: m[1],
        sx: Number(m[2]),
        sy: Number(m[3]),
        qx: Number(m[4]),
        qy: Number(m[5]),
        ex: Number(m[6]),
        ey: Number(m[7]),
      }));

    // Transition shafts stay strictly forward even at very narrow widths.
    const directed = `${withTransitions}  clear --> chaotic\n`;
    for (const maxWidth of [176, 200, 240, 320, 360]) {
      const narrow = render(directed, { ...options, maxWidth });
      const edges = parseEdges(narrow.svg);
      const forwardEdge = edges.find((e) => e.id === 'complex-complicated')!;
      const reverseEdge = edges.find((e) => e.id === 'clear-chaotic')!;
      expect(forwardEdge.ex, `complex-complicated @ ${maxWidth}`).toBeGreaterThan(forwardEdge.sx);
      expect(reverseEdge.ex, `clear-chaotic @ ${maxWidth}`).toBeLessThan(reverseEdge.sx);
    }

    // Repeated horizontal, vertical, and diagonal Bezier curves stay inside [0, width] x [0, height].
    const repeated =
      BASIC +
      '  complex --> complicated\n'.repeat(5) +
      '  complex --> chaotic\n'.repeat(5) +
      '  complex --> clear\n'.repeat(5);
    for (const padding of [0, 8]) {
      for (const maxWidth of [200, 320, 360]) {
        const narrow = render(repeated, { ...options, maxWidth, padding });
        expect(narrow.width, `repeated pad=${padding} mw=${maxWidth}`).toBeLessThanOrEqual(maxWidth);
        for (const e of parseEdges(narrow.svg)) {
          const [minX, maxX] = bezierBounds(e.sx, e.qx, e.ex);
          const [minY, maxY] = bezierBounds(e.sy, e.qy, e.ey);
          expect(minX, `${e.id} minX`).toBeGreaterThanOrEqual(0);
          expect(maxX, `${e.id} maxX`).toBeLessThanOrEqual(narrow.width);
          expect(minY, `${e.id} minY`).toBeGreaterThanOrEqual(0);
          expect(maxY, `${e.id} maxY`).toBeLessThanOrEqual(narrow.height);
        }
      }
    }

    // Diagonal transitions stay outside the confusion ellipse even with four confusion items.
    const tallConfusion =
      'cynefin-beta\n  complex\n    "A"\n  complicated\n  clear\n  chaotic\n  confusion\n' +
      '    "Item one with a longer description"\n    "Item two with another description"\n' +
      '    "Item three with more text"\n    "Item four overflow"\n' +
      '  complex --> clear : "Diag"\n  complicated --> chaotic\n';
    for (const maxWidth of [200, 240, 320]) {
      const narrow = render(tallConfusion, { ...options, maxWidth });
      expect(narrow.width).toBeLessThanOrEqual(maxWidth);
      const ellipse = narrow.svg.match(/data-id="confusion" d="M([\d.-]+),([\d.-]+)A([\d.-]+),([\d.-]+)/)!;
      const rx = Number(ellipse[3]);
      const ry = Number(ellipse[4]);
      const cx = Number(ellipse[1]) + rx;
      const cy = Number(ellipse[2]);
      for (const e of parseEdges(narrow.svg)) {
        const [minX, maxX] = bezierBounds(e.sx, e.qx, e.ex);
        const [minY, maxY] = bezierBounds(e.sy, e.qy, e.ey);
        expect(minX).toBeGreaterThanOrEqual(0);
        expect(maxX).toBeLessThanOrEqual(narrow.width);
        expect(minY).toBeGreaterThanOrEqual(0);
        expect(maxY).toBeLessThanOrEqual(narrow.height);
        for (let k = 0; k <= 100; k++) {
          const t = k / 100;
          const u = 1 - t;
          const x = u * u * e.sx + 2 * u * t * e.qx + t * t * e.ex;
          const y = u * u * e.sy + 2 * u * t * e.qy + t * t * e.ey;
          expect(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2, `${e.id} @ ${maxWidth} t=${t}`).toBeGreaterThanOrEqual(1);
        }
      }
    }

    // Long titles stay centered inside [0, width] when config.cynefin.width < maxWidth.
    for (const titleText of [
      'A moderately long Cynefin title here',
      'A very long Cynefin framework title that wraps well past four hundred pixels wide',
    ]) {
      const titled = `---\nconfig:\n  cynefin:\n    width: 200\n    showDomainDescriptions: false\n---\ncynefin-beta\n  title ${titleText}\n  complex\n  complicated\n  clear\n  chaotic\n`;
      const drawn = render(titled, { ...options, maxWidth: 400 });
      expect(drawn.width).toBeLessThanOrEqual(400);
      const titleSvg = drawn.svg.match(/<text class="pele-title"[\s\S]*?<\/text>/)![0];
      const xs = [...titleSvg.matchAll(/\bx="([\d.-]+)"/g)].map((m) => Number(m[1]));
      expect(xs.length).toBeGreaterThan(0);
      for (const x of xs) expect(Math.abs(x - drawn.width / 2)).toBeLessThanOrEqual(1);
      const lines = [...titleSvg.matchAll(/>([^<]+)</g)].map((m) => m[1]);
      for (const line of lines) {
        const half = metricsMeasurer.width(line, 16, 1) / 2;
        expect(xs[0] - half).toBeGreaterThanOrEqual(0);
        expect(xs[0] + half).toBeLessThanOrEqual(drawn.width);
      }
    }

    // Narrow configured widths (100..103) do not overshoot maxWidth due to badge floor width.
    for (let configW = 100; configW <= 103; configW++) {
      const maxWidth = configW + 16;
      const smallConfig = `---\nconfig:\n  cynefin:\n    width: ${configW}\n---\n${BASIC}`;
      expect(render(smallConfig, { ...options, maxWidth }).width, `configW=${configW}`).toBeLessThanOrEqual(maxWidth);
    }
  });

  it('rejects what Mermaid rejects', () => {
    for (const src of ['cynefin-beta\n"orphan"', 'cynefin-beta\ncomplexity', 'cynefin-beta\ncomplex --> nowhere', 'cynefin-beta\ncomplex --> clear clear', 'cynefin-betax']) {
      expect(() => render(src, options), src).toThrow(PeleError);
    }
  });
});
