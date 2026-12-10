import type { Config } from '../../preprocess.js';
import { escText, labelSvg, num } from '../../svg/builder.js';
import { marker, markerTrim } from '../../svg/edges.js';
import { svgDocument } from '../../svg/root.js';
import { ROUNDED, seriesColor } from '../../svg/theme.js';
import { layoutLabel, type Label } from '../../text/label.js';
import { Style, defaultMeasurer } from '../../text/measurer.js';
import type { RenderOptions, Rendered } from '../../types.js';
import { tighten } from '../common/fit-width.js';
import { breakLabel } from '../common/literal-label.js';
import { FOLD, HORIZON, backward, cliff, curvePath, ellipsePath, forward, resolveSeed, wave } from './boundaries.js';
import type { CynefinModel, DomainName } from './model.js';

// [domain, column, row, series color]
const QUADRANTS: readonly (readonly [DomainName, number, number, number])[] = [
  ['complex', 0, 0, 0],
  ['complicated', 1, 0, 1],
  ['chaotic', 0, 1, 3],
  ['clear', 1, 1, 2],
];
const CONFUSION_COLOR = 4;

// [name, decision model, kind of practice]
const META = new Map<DomainName, readonly [string, string, string]>([
  ['complex', ['Complex', 'Probe → Sense → Respond', 'Emergent Practices']],
  ['complicated', ['Complicated', 'Sense → Analyse → Respond', 'Good Practices']],
  ['clear', ['Clear', 'Sense → Categorise → Respond', 'Best Practices']],
  ['chaotic', ['Chaotic', 'Act → Sense → Respond', 'Novel Practices']],
  ['confusion', ['Confusion', '', 'Disorder']],
]);

const MAX_CONFUSION_ITEMS = 3;
const ITEM_MAX_WIDTH = 200;
const ITEM_PAD_X = 10;
const ITEM_PAD_Y = 4;
const ITEM_GAP = 6;
const HEAD_GAP = 10;
const MARGIN = 20;
const CLEARANCE = 10;
const MIN_WIDTH = 160;

interface Badge {
  text: string;
  label: Label;
  w: number;
  h: number;
  overflow: boolean;
}

interface Block {
  name: DomainName;
  title: Label;
  subtitles: Label[];
  badges: Badge[];
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function setting(config: Config, key: string, fallback: number, min: number, max: number): number {
  const value = (config.cynefin as Config | undefined)?.[key];
  return typeof value === 'number' && value >= min && value <= max ? value : fallback;
}

export function renderCynefin(model: CynefinModel, config: Config, options: RenderOptions): Rendered {
  return tighten(options, (narrow) => draw(model, config, options, narrow));
}

function draw(model: CynefinModel, config: Config, options: RenderOptions, narrow: boolean): Rendered {
  const size = options.fontSize ?? 16;
  const small = Math.round(size * 0.8125);
  const itemSize = Math.round(size * 0.875);
  const itemLine = Math.round(itemSize * 1.5);
  const measurer = options.measurer ?? defaultMeasurer(options.fontFamily, options.fontFamilyMono);
  const pad = options.padding ?? 8;
  const icons = options.icons;
  const showDescriptions = (config.cynefin as Config | undefined)?.showDomainDescriptions !== false;
  const amplitude = setting(config, 'boundaryAmplitude', 8, 0, 50);
  const seed = resolveSeed(setting(config, 'seed', 0, -1e15, 1e15), options.idPrefix ?? 'pele');

  const configW = setting(config, 'width', 640, 100, 10000);
  const budgetW = narrow ? Math.max(Math.min(MIN_WIDTH, configW), Math.floor(options.maxWidth!) - 2 * pad) : Infinity;
  const quadBudget = budgetW / 2;
  const margin = narrow ? Math.min(MARGIN, Math.max(8, Math.round(quadBudget * 0.08))) : MARGIN;
  const contentRoom = narrow ? Math.max(24, quadBudget - 2 * margin) : 4000;
  // Confusion sits inside an ellipse of semi-axis 0.71 * w + 8, which must fit inside one quadrant half.
  const confusionRoom = narrow ? Math.max(24, Math.floor((quadBudget - margin - 8) / 0.71)) : 4000;
  const badgePadX = narrow ? Math.min(ITEM_PAD_X, Math.max(6, Math.round(contentRoom * 0.08))) : ITEM_PAD_X;
  const fit = (label: Label, room: number): Label => (narrow ? breakLabel(label, measurer, room) : label);

  const badge = (text: string, overflow: boolean, room: number): Badge => {
    const max = narrow ? Math.min(ITEM_MAX_WIDTH, Math.max(1, room - 2 * badgePadX)) : ITEM_MAX_WIDTH;
    const label = fit(layoutLabel(text, false, measurer, itemSize, max), max);
    return { text, label, w: label.width + 2 * badgePadX, h: Math.max(label.height, itemLine) + 2 * ITEM_PAD_Y, overflow };
  };

  const block = (name: DomainName): Block => {
    const meta = META.get(name)!;
    const room = name === 'confusion' ? confusionRoom : contentRoom;
    const title = fit(layoutLabel(meta[0], false, measurer, size, room, Style.Bold), room);
    const subtitles: Label[] = [];
    if (showDescriptions) {
      for (const text of [meta[1], meta[2]]) {
        if (text) subtitles.push(fit(layoutLabel(text, false, measurer, small, room, Style.Italic), room));
      }
    }
    const items = model.domains.get(name)?.items ?? [];
    const shown = name === 'confusion' && items.length > MAX_CONFUSION_ITEMS ? MAX_CONFUSION_ITEMS : items.length;
    const badges: Badge[] = [];
    for (let i = 0; i < shown; i++) badges.push(badge(items[i].label, false, room));
    if (shown < items.length) badges.push(badge(`+${items.length - shown} more`, true, room));
    let w = title.width;
    let h = title.height;
    for (const s of subtitles) {
      w = Math.max(w, s.width);
      h += s.height;
    }
    if (badges.length > 0) h += HEAD_GAP - ITEM_GAP;
    for (const b of badges) {
      w = Math.max(w, b.w);
      h += ITEM_GAP + b.h;
    }
    return { name, title, subtitles, badges, w, h, cx: 0, cy: 0 };
  };

  const quadrants = QUADRANTS.map(([name]) => block(name));
  const confusion = block('confusion');
  const minRx = narrow ? Math.min(88, Math.max(24, quadBudget - margin)) : 88;
  const minRy = narrow ? Math.min(64, Math.round((minRx * 64) / 88)) : 64;
  const rx = Math.max(minRx, confusion.w * 0.71 + 8);
  const ry = Math.max(minRy, confusion.h * 0.71 + 6);

  let quadW = (narrow ? Math.min(configW, budgetW) : configW) / 2;
  let quadH = setting(config, 'height', 440, 100, 10000) / 2;
  if (narrow) {
    quadW = Math.max(quadW, rx + margin);
    quadH = Math.max(quadH, ry + margin);
  }
  for (const b of quadrants) {
    quadW = Math.max(quadW, b.w + 2 * margin);
    quadH = Math.max(quadH, b.h + 2 * margin);
  }
  // A block sits in the middle of its quadrant, so its inner corner must stay clear of the ellipse.
  for (const b of quadrants) {
    const dx = (quadW - b.w) / 2;
    const dy = (quadH - b.h) / 2;
    if ((dx / (rx + CLEARANCE)) ** 2 + (dy / (ry + CLEARANCE)) ** 2 >= 1) continue;
    const wider = b.w + 2 * (rx + CLEARANCE);
    const taller = b.h + 2 * (ry + CLEARANCE);
    if ((!narrow || wider <= quadBudget) && wider * quadH <= quadW * taller) quadW = Math.max(quadW, wider);
    else quadH = Math.max(quadH, taller);
  }

  if (narrow) {
    const pos = new Map<DomainName, readonly [number, number]>(QUADRANTS.map(([name, col, row]) => [name, [col, row]]));
    const hasDiagonal = model.transitions.some((t) => {
      const a = pos.get(t.from);
      const b = pos.get(t.to);
      return a !== undefined && b !== undefined && a[0] !== b[0] && a[1] !== b[1];
    });
    if (hasDiagonal) quadH = Math.max(quadH, Math.ceil(ry / 0.42));
  }

  const width = 2 * quadW;
  const height = 2 * quadH;
  const titleMax = narrow ? Math.min(width, budgetW) : 4000;
  const title = fit(layoutLabel(model.title, false, measurer, size, titleMax, Style.Bold), titleMax);
  const titleHeight = title.height > 0 ? title.height + 12 : 0;
  const innerWidth = Math.max(width, title.width);
  const x0 = pad + (innerWidth - width) / 2;
  const y0 = pad + titleHeight;
  const cx = x0 + quadW;
  const cy = y0 + quadH;
  const right = x0 + width;
  const bottom = y0 + height;

  const waveAmp = narrow ? Math.min(amplitude, Math.max(2, Math.round((amplitude * width) / 640))) : amplitude;
  const fold = wave(y0, cy, cx, seed, waveAmp, { ...FOLD, segments: 4, pinEnd: true });
  const west = wave(x0, cx, cy, seed + 100, waveAmp, { ...HORIZON, segments: 4, pinEnd: true });
  const east = wave(cx, right, cy, seed + 200, waveAmp, { ...HORIZON, segments: 4, pinStart: true });
  const drop = cliff(cx, cy, bottom, width * 0.03);
  const at = (curve: number[], end: boolean): string =>
    end ? `${num(curve[curve.length - 2])},${num(curve[curve.length - 1])}` : `${num(curve[0])},${num(curve[1])}`;

  const regions = new Map<DomainName, string>([
    ['complex', `M${num(x0)},${num(y0)}L${at(fold, false)}${forward(fold)}${backward(west)}Z`],
    ['complicated', `M${at(fold, false)}L${num(right)},${num(y0)}L${at(east, true)}${backward(east)}${backward(fold)}Z`],
    ['chaotic', `M${at(west, false)}${forward(west)}${forward(drop)}L${num(x0)},${num(bottom)}Z`],
    ['clear', `M${at(east, false)}${forward(east)}L${num(right)},${num(bottom)}L${at(drop, true)}${backward(drop)}Z`],
  ]);

  let fills = '';
  for (const [name, , , color] of QUADRANTS) {
    fills += `<path class="pele-cynefin-region" data-id="${name}" d="${regions.get(name)!}" fill="${seriesColor(color)}" fill-opacity="0.14"/>`;
  }
  const boundaries =
    `<g class="pele-cynefin-boundaries" fill="none" stroke="var(--_b)" stroke-dasharray="6 3">` +
    `<path d="${curvePath(fold)}"/><path d="${curvePath(west)}"/><path d="${curvePath(east)}"/>` +
    `<path class="pele-cynefin-cliff" d="${curvePath(drop)}" stroke="var(--_l)" stroke-width="2" stroke-dasharray="none" stroke-linecap="round"/></g>`;
  const oval = ellipsePath(cx, cy, rx, ry);
  const ellipse =
    `<path d="${oval}" fill="var(--_bg)"/>` +
    `<path class="pele-cynefin-region" data-id="confusion" d="${oval}" fill="${seriesColor(
      CONFUSION_COLOR
    )}" fill-opacity="0.18" stroke="var(--_b)" stroke-dasharray="4 2"/>`;

  const drawBlock = (b: Block): string => {
    let y = b.cy - b.h / 2;
    let out = labelSvg(b.title, b.cx, y + b.title.height / 2, ' class="pele-label" font-weight="var(--_hw)"');
    y += b.title.height;
    for (const s of b.subtitles) {
      out += labelSvg(s, b.cx, y + s.height / 2, ` class="pele-cynefin-subtitle" font-size="${small}" font-style="italic" fill="var(--_m)"`);
      y += s.height;
    }
    y += HEAD_GAP - ITEM_GAP;
    for (const item of b.badges) {
      y += ITEM_GAP;
      out +=
        `<g class="pele-node${item.overflow ? ' pele-cynefin-overflow' : ''}"${item.overflow ? '' : ` data-id="${escText(item.text)}"`}>` +
        `<rect x="${num(b.cx - item.w / 2)}" y="${num(y)}" width="${num(item.w)}" height="${num(
          item.h
        )}" fill="var(--_bg)" stroke="var(--_b)"${item.overflow ? ' stroke-dasharray="3 2"' : ''}${ROUNDED}/>` +
        labelSvg(item.label, b.cx, y + item.h / 2, ` class="pele-label" font-size="${itemSize}"${item.overflow ? ' fill="var(--_m)"' : ''}`, icons) +
        '</g>';
      y += item.h;
    }
    return `<g class="pele-cynefin-domain" data-id="${b.name}">${out}</g>`;
  };

  const blocks = new Map<DomainName, Block>();
  let domains = '';
  QUADRANTS.forEach(([name, col, row], index) => {
    const b = quadrants[index];
    b.cx = x0 + quadW * (col + 0.5);
    b.cy = y0 + quadH * (row + 0.5);
    blocks.set(name, b);
    domains += drawBlock(b);
  });
  confusion.cx = cx;
  confusion.cy = cy;
  blocks.set('confusion', confusion);
  domains += drawBlock(confusion);

  const blockPad = narrow ? Math.min(8, Math.max(2, Math.floor(margin * 0.25))) : 8;
  const ellipsePad = narrow ? 2 : 4;
  const inside = (b: Block, x: number, y: number): boolean =>
    b === confusion
      ? ((x - cx) / (rx + ellipsePad)) ** 2 + ((y - cy) / (ry + ellipsePad)) ** 2 <= 1
      : Math.abs(x - b.cx) <= b.w / 2 + blockPad && Math.abs(y - b.cy) <= b.h / 2 + blockPad;

  // Largest |p - m| for a 1D quadratic Bezier (a, p, c) whose true extremum stays inside [lo, hi].
  const maxCtrl = (a: number, c: number, n: number, lo: number, hi: number): number => {
    if (Math.abs(n) <= 1e-6) return Infinity;
    const m = (a + c) / 2;
    const h = Math.abs(c - a) / 2;
    const limit = n > 0 ? hi - m : m - lo;
    if (limit <= 0) return 0;
    return limit >= h ? limit + Math.sqrt(limit * limit - h * h) : 0;
  };

  let edges = '';
  const seen = new Map<string, number>();
  for (const transition of model.transitions) {
    const from = blocks.get(transition.from);
    const to = blocks.get(transition.to);
    if (!from || !to || from === to) continue;
    const key = transition.from < transition.to ? `${transition.from} ${transition.to}` : `${transition.to} ${transition.from}`;
    const repeat = seen.get(key) ?? 0;
    seen.set(key, repeat + 1);

    const dx = to.cx - from.cx;
    const dy = to.cy - from.cy;
    const len = Math.hypot(dx, dy) || 1;
    const mx = (from.cx + to.cx) / 2;
    const my = (from.cy + to.cy) / 2;
    // Curves bow away from the middle of the diagram, which keeps them off the ellipse.
    const outward = -dy * (mx - cx) + dx * (my - cy) >= 0 ? 1 : -1;
    const nx = (-dy / len) * outward;
    const ny = (dx / len) * outward;
    // A diagonal runs through the middle, so it bows far enough to pass the ellipse.
    const diagonal = from !== confusion && to !== confusion && Math.abs(dx) > 1 && Math.abs(dy) > 1;
    const diagClear = narrow ? Math.min(16, Math.max(4, quadW - rx - 4)) : 16;
    let bow = (diagonal ? 2 * (Math.hypot(rx * nx, ry * ny) + diagClear) : len * 0.15) + repeat * 56;
    const STEPS = 48;
    let px: number;
    let py: number;
    if (narrow) {
      const dMaxX = maxCtrl(from.cx, to.cx, nx, x0 + 4, right - 4);
      const dMaxY = maxCtrl(from.cy, to.cy, ny, y0 + 4, bottom - 4);
      const limitX = Math.abs(nx) > 1e-6 ? dMaxX / Math.abs(nx) : Infinity;
      const limitY = Math.abs(ny) > 1e-6 ? dMaxY / Math.abs(ny) : Infinity;
      bow = Math.min(bow, limitX, limitY);
      px = mx + nx * bow;
      py = my + ny * bow;
      if (diagonal) {
        const clearance = (cpx: number, cpy: number): number => {
          let minD = Infinity;
          for (let k = 0; k <= STEPS; k++) {
            const t = k / STEPS;
            const u = 1 - t;
            const x = u * u * from.cx + 2 * u * t * cpx + t * t * to.cx;
            const y = u * u * from.cy + 2 * u * t * cpy + t * t * to.cy;
            const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
            if (d < minD) minD = d;
          }
          return minD;
        };
        let best = clearance(px, py);
        if (best < 1.02) {
          const candidates: [number, number][] = [];
          if (Number.isFinite(dMaxX) && dMaxX > Math.abs(dx) / 2) {
            const cpx = mx + Math.sign(nx) * dMaxX;
            const tx = 0.5 + dx / (4 * (cpx - mx));
            const alignY = (-(tx - 0.5) * dy) / (2 * tx * (1 - tx));
            candidates.push([cpx, my + Math.sign(ny) * Math.min(dMaxY, Math.abs(alignY) * 1.2)]);
          }
          if (Number.isFinite(dMaxY) && dMaxY > Math.abs(dy) / 2) {
            const cpy = my + Math.sign(ny) * dMaxY;
            const ty = 0.5 + dy / (4 * (cpy - my));
            const alignX = (-(ty - 0.5) * dx) / (2 * ty * (1 - ty));
            candidates.push([mx + Math.sign(nx) * Math.min(dMaxX, Math.abs(alignX) * 1.2), cpy]);
          }
          for (const [cpx, cpy] of candidates) {
            const d = clearance(cpx, cpy);
            if (d > best) {
              best = d;
              px = cpx;
              py = cpy;
            }
          }
        }
      }
    } else {
      px = mx + nx * bow;
      py = my + ny * bow;
    }
    const point = (t: number): [number, number] => {
      const u = 1 - t;
      return [u * u * from.cx + 2 * u * t * px + t * t * to.cx, u * u * from.cy + 2 * u * t * py + t * t * to.cy];
    };
    const crossing = (b: Block, lo: number, hi: number, leaving: boolean): number => {
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (inside(b, ...point(mid)) === leaving) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    let i = 1;
    while (i <= STEPS && inside(from, ...point(i / STEPS))) i++;
    if (i > STEPS) continue;
    const t0 = crossing(from, (i - 1) / STEPS, i / STEPS, true);
    if (narrow && inside(to, ...point(t0))) continue;
    while (i <= STEPS && !inside(to, ...point(i / STEPS))) i++;
    const t1 = i > STEPS ? 1 : crossing(to, Math.max(t0, (i - 1) / STEPS), i / STEPS, false);
    if (t1 <= t0) continue;

    const [sx, sy] = point(t0);
    let [ex, ey] = point(t1);
    const blossom = (a: number, b: number, c: number): number => (1 - t0) * (1 - t1) * a + ((1 - t0) * t1 + t0 * (1 - t1)) * b + t0 * t1 * c;
    let qx = blossom(from.cx, px, to.cx);
    let qy = blossom(from.cy, py, to.cy);
    const el = Math.hypot(ex - qx, ey - qy) || 1;
    const ux = (ex - qx) / el;
    const uy = (ey - qy) / el;
    const head = marker('arrow_point', ex, ey, ux, uy, 'var(--_l)');
    const trim = markerTrim('arrow_point');
    if (narrow) {
      const atS = (s: number): [number, number] => {
        const u = 1 - s;
        return [u * u * sx + 2 * u * s * qx + s * s * ex, u * u * sy + 2 * u * s * qy + s * s * ey];
      };
      let lo = 0.25;
      let hi = 1;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        const [bx, by] = atS(mid);
        if (Math.hypot(ex - bx, ey - by) > trim) lo = mid;
        else hi = mid;
      }
      const s = (lo + hi) / 2;
      qx = (1 - s) * sx + s * qx;
      qy = (1 - s) * sy + s * qy;
      [ex, ey] = atS(s);
    } else {
      ex -= ux * trim;
      ey -= uy * trim;
    }

    let text = '';
    if (transition.label) {
      const edgeMax = narrow ? Math.min(ITEM_MAX_WIDTH, Math.max(40, width - 8)) : ITEM_MAX_WIDTH;
      const label = fit(layoutLabel(transition.label, false, measurer, small, edgeMax), edgeMax);
      const [lx, ly] = point((t0 + t1) / 2);
      const away = (Math.abs(nx) * label.width) / 2 + (Math.abs(ny) * label.height) / 2 + 6;
      const half = label.width / 2 + 4;
      const tx = Math.min(Math.max(lx + nx * away, x0 + half), Math.max(right - half, x0 + half));
      const halfH = label.height / 2 + 4;
      const ty = narrow ? Math.min(Math.max(ly + ny * away, y0 + halfH), Math.max(bottom - halfH, y0 + halfH)) : ly + ny * away;
      text = labelSvg(label, tx, ty, ` class="pele-edge-label" font-size="${small}"`, icons);
    }
    edges +=
      `<g class="pele-edge" data-id="${transition.from}-${transition.to}">` +
      `<path d="M${num(sx)},${num(sy)}Q${num(qx)},${num(qy)} ${num(ex)},${num(ey)}" fill="none" stroke="var(--_l)"/>` +
      head +
      text +
      '</g>';
  }

  const totalWidth = Math.ceil(innerWidth + 2 * pad);
  const totalHeight = Math.ceil(height + titleHeight + 2 * pad);
  const content =
    labelSvg(title, x0 + width / 2, pad + title.height / 2, ' class="pele-title" font-weight="var(--_tw)"') +
    `<g class="pele-cynefin-regions">${fills}</g>` +
    boundaries +
    ellipse +
    domains +
    (edges ? `<g class="pele-edges">${edges}</g>` : '');

  return {
    svg: svgDocument('cynefin', totalWidth, totalHeight, size, options, model, content),
    width: totalWidth,
    height: totalHeight,
    links: [],
  };
}
