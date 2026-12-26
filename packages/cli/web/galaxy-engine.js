/**
 * Context Galaxy (上下文星系) — Pure Zero-Dependency Canvas2D Physics & Clustering Engine
 *
 * Ported faithfully from Arc UI Pro's CustomerGalaxy simulation & camera choreography,
 * generalized for dynamic ContextStudio datasets (0 .. 2400+ nodes) across 5 dimensions:
 *   all | source | project | month | status
 *
 * Invariants:
 * - Zero external dependencies, zero dynamic code evaluation, zero inline styles (strict CSP).
 * - Synchronous backing-buffer resize + immediate same-tick draw() (zero blank flash).
 * - Pointer hover & Gaussian fisheye lens activate ONLY on genuine pointer movement,
 *   never on synthetic layout/scroll events and never stealing keyboard focus.
 * - Full prefers-reduced-motion support (instant spring convergence, zero drift/swirl).
 */

export const GROUP_KEYS = Object.freeze(['all', 'source', 'project', 'month', 'status']);
export const STATUS_KEYS = Object.freeze(['adopted', 'indexed', 'review', 'attention']);
export const STATUS_INDEX = Object.freeze({
  adopted: 0,
  indexed: 1,
  review: 2,
  attention: 3,
});

const STATUS_DEFAULT_LABELS = Object.freeze({
  adopted: '已采纳',
  indexed: '已索引',
  review: '待审核',
  attention: '需关注',
});

const SOURCE_DEFAULT_LABELS = Object.freeze({
  codex: 'Codex',
  'claude-code': 'Claude Code',
  claude: 'Claude',
  botstudio: 'Bot Studio',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  memory: '人工记忆',
  proposal: '知识候选',
});

/**
 * Draw layering: neutral mass (`indexed` = 1) sits underneath at 0.72 alpha,
 * while semantic governance tones (`adopted` = 0, `review` = 2, `attention` = 3)
 * render crisply on top at 0.95 alpha.
 */
const DRAW_LAYER_OF_STATUS = Object.freeze([1, 0, 2, 3]);
const STATUS_OF_DRAW_LAYER = Object.freeze([1, 0, 2, 3]);
const STATUS_ALPHA = Object.freeze([0.95, 0.72, 0.95, 0.95]);

// Core physics & choreography constants (exact CustomerGalaxy tuning).
const DT = 1 / 120;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const COOL = 1.2;
const SETTLE_AT = 0.95;
const SPRING_K = 42;
const ZETA = 0.74;
const SWIRL = 0.85;
const PAD = 1.1;
const DENSITY = 0.8;
const LABEL_BAND = 48;
const CONTROLS_BAND = 34;
const DRIFT = 0.028;
const PERSPECTIVE = 1150;
const GALAXY_TILT = 0.82;
const LENS_SIGMA = 26;
const LENS_MAG = 0.85;
const LEVELS = 7;

export const PHYSICS = Object.freeze({
  DT,
  GOLDEN,
  COOL,
  SETTLE_AT,
  SPRING_K,
  ZETA,
  SWIRL,
  PAD,
  DENSITY,
  LABEL_BAND,
  CONTROLS_BAND,
  DRIFT,
  PERSPECTIVE,
  GALAXY_TILT,
  LENS_SIGMA,
  LENS_MAG,
  LEVELS,
});

/**
 * High-clarity default dark palette (zero dark/army green).
 * View layer overrides via setPalette() with CSS custom properties for Light / Dark themes.
 */
export const DEFAULT_PALETTE = Object.freeze({
  bg: '#141619',
  dots: Object.freeze(['#34D399', '#8A9099', '#F59E0B', '#FB7185']),
  labelPrimary: '#F3F4F6',
  labelMuted: '#9CA3AF',
  ring: '#F3F4F6',
  accent: '#34D399',
});

const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rubber = (over, dim) => (1 - 1 / ((over * 0.55) / Math.max(1, dim) + 1)) * dim;
const band = (v, lo, hi, dim) => (v < lo ? lo - rubber(lo - v, dim) : v > hi ? hi + rubber(v - hi, dim) : v);

function hash(i) {
  let x = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function resolveStatusIndex(node) {
  if (!node || typeof node !== 'object') return 1;
  if (Number.isInteger(node.statusIndex) && node.statusIndex >= 0 && node.statusIndex <= 3) {
    return node.statusIndex;
  }
  const raw = typeof node.status === 'string' ? node.status.trim().toLowerCase() : '';
  if (Object.hasOwn(STATUS_INDEX, raw)) return STATUS_INDEX[raw];
  return 1;
}

export function formatCompactWeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function extractMonth(node) {
  if (typeof node.month === 'string' && node.month.trim()) return node.month.trim();
  if (typeof node.updatedAt === 'string' && node.updatedAt.length >= 7) {
    const m = node.updatedAt.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(m)) return m;
  }
  return 'unknown';
}

function resolveNodeWeight(node) {
  const direct = Number(node?.weight);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const bytes = Number(node?.bytes);
  if (Number.isFinite(bytes) && bytes > 0) return Math.max(1, bytes / 64);
  const turns = Number(node?.turns);
  if (Number.isFinite(turns) && turns > 0) return Math.max(1, turns * 18);
  return 100;
}

function resolveNodeBytes(node) {
  const b = Number(node?.bytes);
  return Number.isFinite(b) && b > 0 ? b : 0;
}

function normalizePalette(input, prev) {
  const base = prev || DEFAULT_PALETTE;
  if (!input || typeof input !== 'object') {
    return {
      bg: base.bg,
      dots: [...base.dots],
      labelPrimary: base.labelPrimary,
      labelMuted: base.labelMuted,
      ring: base.ring,
      accent: base.accent,
    };
  }
  const dots = Array.isArray(input.dots) && input.dots.length >= 4
    ? [
      String(input.dots[0] || base.dots[0]),
      String(input.dots[1] || base.dots[1]),
      String(input.dots[2] || base.dots[2]),
      String(input.dots[3] || base.dots[3]),
    ]
    : [...base.dots];
  return {
    bg: input.bg !== undefined ? input.bg : base.bg,
    dots,
    labelPrimary: String(input.labelPrimary || base.labelPrimary),
    labelMuted: String(input.labelMuted || base.labelMuted),
    ring: String(input.ring || base.ring),
    accent: String(input.accent || base.accent),
  };
}

function truncateText(ctx, text, maxWidth) {
  const s = String(text ?? '');
  if (!s || maxWidth <= 12) return '';
  if (typeof ctx.measureText !== 'function') {
    return s.length > 20 ? `${s.slice(0, 19)}…` : s;
  }
  if (ctx.measureText(s).width <= maxWidth) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${s.slice(0, lo)}…` : '…';
}

export class ContextGalaxyEngine {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [options]
   */
  constructor(canvas, options = {}) {
    if (!canvas) throw new Error('ContextGalaxyEngine requires a canvas element');
    this.canvas = canvas;
    this.ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.options = options || {};

    const ev = this.options.events || {};
    this.callbacks = {
      onHover: this.options.onHover || ev.onHover || ev.hover || null,
      onSelect: this.options.onSelect || ev.onSelect || ev.select || null,
      onFocusChange: this.options.onFocusChange || this.options.onFocus || ev.onFocusChange || ev.focus || null,
      onGroupChange: this.options.onGroupChange || ev.onGroupChange || ev.group || null,
      onViewChange: this.options.onViewChange || ev.onViewChange || ev.view || null,
      onSettle: this.options.onSettle || ev.onSettle || ev.settle || null,
      onInteract: this.options.onInteract || ev.onInteract || ev.interact || null,
    };

    this.drawLabels = this.options.drawLabels !== false;
    this.formatWeight = typeof this.options.formatWeight === 'function'
      ? this.options.formatWeight
      : formatCompactWeight;
    this.formatClusterMeta = typeof this.options.formatClusterMeta === 'function'
      ? this.options.formatClusterMeta
      : (cluster, narrow) => (narrow
        ? `${cluster.count} 项`
        : `${this.formatWeight(cluster.weight, cluster)} · ${cluster.count} 项`);

    this.palette = normalizePalette(this.options.palette, DEFAULT_PALETTE);

    // Viewport & DPR
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.lastAspect = 0;
    this._needsLayout = true;

    // Dataset & typed particle buffers
    this.nodes = [];
    this.groupMeta = null;
    this.n = 0;
    this._allocBuffers(0);

    // Reusable collision grid buffers
    this.cellCount = new Int32Array(1);
    this.cellItems = new Int32Array(1);
    this.cellFill = new Int32Array(1);

    // Bucketed draw buffers
    this.counts = new Int32Array((LEVELS + 1) * 4 + 1);
    this.fillAt = new Int32Array((LEVELS + 1) * 4 + 1);

    // Grouping & layout state
    this.group = GROUP_KEYS.includes(this.options.group) ? this.options.group : 'all';
    this.clusters = [];
    this.bounds = { x0: -100, y0: -100, x1: 100, y1: 100 };
    this.fitZ = 1;

    // Physics state
    this.simT = 99;
    this.simActive = false;
    this.swirl = 1;
    this.settled = true;
    this.intro = false;
    this.introPending = true;
    this.labelAlpha = this.group === 'all' ? 0 : 1;

    // Camera & 3D tilt state
    this.cam = { x: 0, y: 0, lz: 0, vx: 0, vy: 0, vz: 0, tx: 0, ty: 0, tz: 0, omega: 9 };
    this.anchor = null;
    this.tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
    this.plane = { a: this.group === 'all' ? GALAXY_TILT : 0, v: 0, t: this.group === 'all' ? GALAXY_TILT : 0 };
    this.drift = 1;
    this.lens = 0;
    this.zoomed = false;
    this.focusClusterIndex = -1;
    this.highlightSpec = null;

    // Pointer & interaction state (strictly real pointer movement only)
    this.pointers = new Map();
    this.drag = null;
    this.pinch = null;
    this.mouse = { x: 0, y: 0, inside: false, fine: true, lastClientX: NaN, lastClientY: NaN };
    this.lastTap = { t: -1, x: 0, y: 0 };
    this.hovered = -1;
    this.selected = -1;
    this.selectedByKeyboard = false;

    // Loop & lifecycle
    this.raf = 0;
    this.last = 0;
    this.acc = 0;
    this.busy = false;
    this.visible = true;
    this.hidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
    this.destroyed = false;
    this.relayoutTimer = null;

    // Reduced motion detection
    this._reducedMedia = null;
    this._reducedExplicit = typeof this.options.reducedMotion === 'boolean';
    if (this._reducedExplicit) {
      this.reduced = this.options.reducedMotion;
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this._reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced = Boolean(this._reducedMedia.matches);
    } else {
      this.reduced = false;
    }
    if (this.reduced) this.introPending = false;

    // Pre-allocated projection scratch object
    this._projOut = { x: 0, y: 0, f: 1 };

    // Bound event handlers & observers
    this._frame = this._frame.bind(this);
    this._onPointerDown = this.pointerDown.bind(this);
    this._onPointerMove = this.pointerMove.bind(this);
    this._onPointerUp = this.pointerUp.bind(this);
    this._onPointerCancel = this.pointerCancel.bind(this);
    this._onPointerLeave = this.pointerLeave.bind(this);
    this._onDoubleClick = this.doubleClick.bind(this);
    this._onWheel = this.wheel.bind(this);
    this._onWindowResize = () => this.resize();
    this._onVisibilityChange = () => {
      if (typeof document !== 'undefined') this.setHidden(Boolean(document.hidden));
    };
    this._onReducedMediaChange = (e) => {
      if (!this._reducedExplicit) this.setReducedMotion(Boolean(e.matches));
    };
    this._resizeObserver = null;
    this._eventsBound = false;

    if (this.options.autoBind !== false) {
      this._bindDOM();
    }

    // Attempt an initial synchronous size measurement if canvas already has layout dimensions
    this.resize();
  }

  // ---- buffer management ----

  _allocBuffers(count) {
    this.n = count;
    this.base = new Float32Array(count);
    this.rad = new Float32Array(count);
    this.invMass = new Float32Array(count);
    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.tx = new Float32Array(count);
    this.ty = new Float32Array(count);
    this.delay = new Float32Array(count);
    this.lift = new Float32Array(count);
    this.alpha = new Float32Array(count).fill(1);
    this.alphaT = new Float32Array(count).fill(1);
    this.cat = new Uint16Array(count);
    this.statusArr = new Uint8Array(count);
    this.sx = new Float32Array(count);
    this.sy = new Float32Array(count);
    this.sr = new Float32Array(count);
    this.visibleDot = new Uint8Array(count);
    this.bucketOf = new Uint8Array(count);
    this.drawOrder = new Int32Array(count);
    this.stamp = new Int32Array(count);
    this.indices = new Int32Array(count);
    for (let i = 0; i < count; i++) this.indices[i] = i;
  }

  // ---- DOM wiring ----

  _bindDOM() {
    if (this._eventsBound || !this.canvas || typeof this.canvas.addEventListener !== 'function') return;
    this._eventsBound = true;
    const el = this.canvas;
    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
    el.addEventListener('pointercancel', this._onPointerCancel);
    el.addEventListener('pointerleave', this._onPointerLeave);
    el.addEventListener('dblclick', this._onDoubleClick);
    el.addEventListener('wheel', this._onWheel, { passive: false });

    if (typeof ResizeObserver !== 'undefined') {
      const target = el.parentElement || el;
      this._resizeObserver = new ResizeObserver((entries) => {
        if (this.destroyed) return;
        const entry = entries && entries[0];
        if (entry && entry.contentRect) {
          const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1;
          this.resize(entry.contentRect.width, entry.contentRect.height, dpr);
        } else {
          this.resize();
        }
      });
      this._resizeObserver.observe(target);
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this._onWindowResize, { passive: true });
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this._reducedMedia && typeof this._reducedMedia.addEventListener === 'function') {
      this._reducedMedia.addEventListener('change', this._onReducedMediaChange);
    }
  }

  _setDatasetAttr(name, value) {
    if (!this.canvas || !this.canvas.dataset) return;
    if (value) this.canvas.dataset[name] = String(value);
    else delete this.canvas.dataset[name];
  }

  // ---- public lifecycle & configuration API ----

  /**
   * Load or replace dynamic ContextStudio nodes and optional pre-aggregated group metadata.
   * Accepts either `(nodesArray, groupMeta)` or the full `/api/galaxy` payload object.
   */
  setData(nodes, groupMeta = null) {
    if (this.destroyed) return { totalNodes: 0, clusters: [] };

    let list = nodes;
    let meta = groupMeta;
    if (list && !Array.isArray(list) && Array.isArray(list.nodes)) {
      meta = meta || list.groups || null;
      list = list.nodes;
    }

    const rawNodes = Array.isArray(list) ? list : [];
    this.groupMeta = meta && typeof meta === 'object' ? meta : null;
    this.nodes = rawNodes.map((raw, i) => {
      const statusIndex = resolveStatusIndex(raw);
      const status = STATUS_KEYS[statusIndex];
      const weight = resolveNodeWeight(raw);
      const bytes = resolveNodeBytes(raw);
      const month = extractMonth(raw || {});
      return {
        ...raw,
        id: raw?.id != null ? String(raw.id) : `node-${i}`,
        label: raw?.label || raw?.name || raw?.project || `Context #${i + 1}`,
        source: String(raw?.source || 'unknown'),
        project: String(raw?.project || raw?.projectId || '未归类工程'),
        projectId: String(raw?.projectId || raw?.project || 'unassigned'),
        month,
        status,
        statusIndex,
        weight,
        bytes,
      };
    });

    const count = this.nodes.length;
    this._allocBuffers(count);

    // Clear stale selection/hover/focus
    if (this.hovered >= 0) {
      this.hovered = -1;
      this._setDatasetAttr('hover', '');
      this._emitHover(-1, null);
    }
    if (this.selected >= 0) {
      this.selected = -1;
      this._emitSelect(-1, false);
    }
    if (this.focusClusterIndex >= 0) {
      this.focusClusterIndex = -1;
      this._emitFocus(-1);
    }
    this.highlightSpec = null;

    if (count === 0) {
      this.clusters = [];
      this.bounds = { x0: -100, y0: -100, x1: 100, y1: 100 };
      this.fitZ = 1;
      this.simActive = false;
      this.intro = false;
      this.introPending = false;
      this.settled = true;
      this.zoomed = false;
      this.cam = { x: 0, y: 0, lz: 0, vx: 0, vy: 0, vz: 0, tx: 0, ty: 0, tz: 0, omega: 9 };
      this._needsLayout = false;
      this._setDatasetAttr('zoomed', '');
      this._emitGroupChange();
      this._emitSettle(true);
      this.draw();
      return { totalNodes: 0, clusters: [] };
    }

    // Compute log + sqrt scaled base radii with soft outlier cap so extreme weights never starve small dots.
    const rawBase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const wVal = Math.max(1, this.nodes[i].weight);
      rawBase[i] = 6 + Math.pow(Math.log1p(wVal), 1.35) * 1.4 + Math.sqrt(wVal) * 0.35;
      this.statusArr[i] = this.nodes[i].statusIndex;
    }
    const sortedBase = Float32Array.from(rawBase).sort();
    const medianBase = Math.max(1, sortedBase[count >> 1]);
    const capBase = medianBase * 5.5;
    let maxBase = 1;
    for (let i = 0; i < count; i++) {
      const b = Math.min(rawBase[i], capBase);
      this.base[i] = b;
      if (b > maxBase) maxBase = b;
    }
    for (let i = 0; i < count; i++) {
      this.invMass[i] = 1 / (1 + 0.9 * (this.base[i] / maxBase));
    }

    this._needsLayout = true;
    this.introPending = !this.reduced;

    if (this.w >= 10 && this.h >= 10) {
      this._layout(true);
      this._snapAll();
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.lz = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
      this._needsLayout = false;
      this._maybeIntro();
      this._emitGroupChange();
      this.draw();
      this._wake();
    } else {
      // Pre-compute clusters metadata so UI side rail has data even before canvas mounts/unhides.
      this._buildClusterBuckets();
      this._emitGroupChange();
    }

    return { totalNodes: count, clusters: this.getClusters() };
  }

  /**
   * Switch grouping dimension ('all' | 'source' | 'project' | 'month' | 'status').
   * Optional second arg focuses a cluster index or key immediately after re-clustering.
   */
  setGroup(groupKey, focus = -1) {
    if (this.destroyed) return;
    const nextGroup = GROUP_KEYS.includes(groupKey) ? groupKey : 'all';
    if (nextGroup === this.group) {
      if (focus !== -1 && focus !== null && focus !== undefined) {
        this.focusCluster(focus);
      }
      return;
    }
    this.group = nextGroup;
    this.highlightSpec = null;
    if (this.hovered >= 0) {
      this.hovered = -1;
      this._setDatasetAttr('hover', '');
      this._emitHover(-1, null);
    }
    if (this.selected >= 0) {
      this.selected = -1;
      this._emitSelect(-1, false);
    }

    if (this.n === 0) {
      this.clusters = [];
      this.plane.t = nextGroup === 'all' ? GALAXY_TILT : 0;
      this.plane.a = this.plane.t;
      this._emitGroupChange();
      this.draw();
      return;
    }

    if (this.w < 10 || this.h < 10) {
      this._needsLayout = true;
      this._buildClusterBuckets();
      this._emitGroupChange();
      return;
    }

    this._layout(false);
    this._startSim('group');
    const resolvedFocus = this._resolveClusterIndex(focus);
    this._setFocus(resolvedFocus, false);
    if (resolvedFocus < 0) {
      this._fitCamera(this.reduced ? 0 : 5.2);
    }
    this._recomputeAlphas();
    this._emitGroupChange();
    if (this.reduced) {
      this.draw();
    } else {
      this._wake();
    }
  }

  focusCluster(clusterIndexOrKey) {
    if (this.destroyed) return;
    const idx = this._resolveClusterIndex(clusterIndexOrKey);
    this._setFocus(idx, true);
    this._recomputeAlphas();
    if (this.reduced) this.draw();
    this._wake();
  }

  clearFocus() {
    if (this.destroyed) return;
    this._setFocus(-1, true);
    this._recomputeAlphas();
    if (this.reduced) this.draw();
    this._wake();
  }

  /**
   * Highlight a cluster or cross-dimension predicate (dims non-matching nodes).
   * Accepts: null / -1 (clear), cluster index (number), cluster key (string),
   * or `{ group: GroupKey, key: string | number }`.
   */
  setHighlight(spec) {
    if (this.destroyed) return;
    if (spec === null || spec === undefined || spec === -1 || spec === '') {
      this.highlightSpec = null;
    } else if (typeof spec === 'number' || typeof spec === 'string') {
      this.highlightSpec = { group: this.group, key: spec };
    } else if (typeof spec === 'object') {
      this.highlightSpec = {
        group: GROUP_KEYS.includes(spec.group) ? spec.group : this.group,
        key: spec.key !== undefined ? spec.key : spec.cat,
      };
    }
    this._recomputeAlphas();
    if (this.reduced) this.draw();
    this._wake();
  }

  /**
   * Programmatically select a node by index or node id (pass -1 or null to clear).
   */
  selectNode(indexOrId, opts = {}) {
    if (this.destroyed) return;
    let idx = -1;
    if (typeof indexOrId === 'number') {
      idx = indexOrId >= 0 && indexOrId < this.n ? indexOrId : -1;
    } else if (typeof indexOrId === 'string') {
      idx = this.nodes.findIndex((nd) => nd.id === indexOrId);
    }
    const keyboard = Boolean(opts.keyboard);
    this.selected = idx;
    this.selectedByKeyboard = keyboard;
    if (idx >= 0 && opts.panIntoView !== false && this.w >= 10 && this.h >= 10) {
      const z = Math.exp(this.cam.tz);
      const hw = this.w / 2 / Math.max(1e-4, z);
      const hh = this.h / 2 / Math.max(1e-4, z);
      const x = this.px[idx];
      const y = this.py[idx];
      if (Math.abs(x - this.cam.tx) > hw * 0.8 || Math.abs(y - this.cam.ty) > hh * 0.8) {
        this.anchor = null;
        this.cam.tx = x;
        this.cam.ty = y;
        this.cam.omega = 7;
        if (this.reduced) {
          this.cam.x = x;
          this.cam.y = y;
        }
      }
    }
    this._emitSelect(idx, !keyboard);
    this.draw();
    this._wake();
  }

  zoomIn(factor = 1.6) {
    if (this.destroyed || this.w < 10 || this.h < 10) return;
    this.zoomBy(Math.max(1.05, factor));
  }

  zoomOut(factor = 1.6) {
    if (this.destroyed || this.w < 10 || this.h < 10) return;
    this.zoomBy(1 / Math.max(1.05, factor));
  }

  zoomBy(factor, sx = this.w / 2, sy = this.h / 2) {
    if (this.destroyed || this.w < 10 || this.h < 10 || !Number.isFinite(factor) || factor <= 0) return;
    this._zoomAt(sx, sy, factor);
    this._emitInteract();
    if (this.reduced) this.draw();
  }

  resetView() {
    if (this.destroyed) return;
    this._setFocus(-1, true);
    this._recomputeAlphas();
    this._reportView();
    if (this.reduced) this.draw();
    this._wake();
  }

  setPalette(palette) {
    if (this.destroyed) return;
    this.palette = normalizePalette(palette, this.palette);
    this.draw();
    this._wake();
  }

  setReducedMotion(reduced) {
    if (this.destroyed) return;
    this._reducedExplicit = true;
    this.reduced = Boolean(reduced);
    if (this.reduced) {
      this.introPending = false;
      this.lens = 0;
      this.drift = 0;
      this.tilt.x = this.tilt.y = this.tilt.vx = this.tilt.vy = this.tilt.tx = this.tilt.ty = 0;
      this.plane.a = this.plane.t;
      this.plane.v = 0;
      this.labelAlpha = this.group === 'all' ? 0 : 1;
      this._snapAll();
      if (this.anchor) {
        this.cam.lz = this.cam.tz;
        this._applyAnchor();
        this.anchor = null;
        this._clampTargets();
      }
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.lz = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
      this.draw();
    } else {
      this._wake();
    }
  }

  setVisible(visible) {
    if (this.destroyed) return;
    this.visible = Boolean(visible);
    if (this.visible) {
      this._maybeIntro();
      this.resize();
      this._wake();
    } else if (this.raf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  setHidden(hidden) {
    if (this.destroyed) return;
    this.hidden = Boolean(hidden);
    if (this.hidden) {
      if (this.raf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
    } else {
      this._wake();
    }
  }

  /**
   * Synchronous resize + immediate same-tick draw() (mandatory ui-web.md Canvas invariant).
   * Can be invoked with explicit `(width, height, dpr)` or with 0 arguments to measure DOM box.
   */
  resize(width, height, dpr) {
    if (this.destroyed || !this.canvas) return;

    let w = width;
    let h = height;
    if (w === undefined || h === undefined) {
      const host = this.canvas.parentElement || this.canvas;
      if (typeof host.getBoundingClientRect === 'function') {
        const rect = host.getBoundingClientRect();
        w = rect.width;
        h = rect.height;
      } else {
        w = this.canvas.clientWidth || this.canvas.width || 0;
        h = this.canvas.clientHeight || this.canvas.height || 0;
      }
    }

    const nextW = Math.round(Number(w) || 0);
    const nextH = Math.round(Number(h) || 0);
    const nextDpr = dpr !== undefined
      ? clamp(Number(dpr) || 1, 1, 3)
      : (typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1);

    if (nextW < 10 || nextH < 10) return;

    const targetPixelW = Math.round(nextW * nextDpr);
    const targetPixelH = Math.round(nextH * nextDpr);
    const sameLogical = nextW === this.w && nextH === this.h && nextDpr === this.dpr;
    const sameBuffer = this.canvas.width === targetPixelW && this.canvas.height === targetPixelH;

    if (sameLogical && sameBuffer && !this._needsLayout) return;

    const first = this.w === 0 || this._needsLayout;
    const prevAspect = this.lastAspect || (nextW / nextH);
    const nextAspect = nextW / nextH;
    const aspectJump = Math.abs(nextAspect - prevAspect) / Math.max(0.25, prevAspect);

    this.w = nextW;
    this.h = nextH;
    this.dpr = nextDpr;
    this.lastAspect = nextAspect;

    // Resizing backing canvas clears pixels; we MUST synchronously draw() before returning!
    this.canvas.width = targetPixelW;
    this.canvas.height = targetPixelH;

    if (this.n === 0) {
      this._needsLayout = false;
      this.draw();
      return;
    }

    if (first) {
      this._layout(true);
      this._snapAll();
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.lz = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
      this._needsLayout = false;
      this._maybeIntro();
    } else if (this.reduced || (aspectJump > 0.14 && this.n <= 800)) {
      clearTimeout(this.relayoutTimer);
      this.relayoutTimer = null;
      this._layout(false);
      this._snapAll();
      this._refit(true);
    } else {
      this._refit(true);
      clearTimeout(this.relayoutTimer);
      this.relayoutTimer = setTimeout(() => {
        if (this.destroyed || this.n === 0 || this.w < 10 || this.h < 10) return;
        this._layout(false);
        this._startSim('resize');
        this._refit(false);
        this.draw();
        this._wake();
      }, 140);
    }

    // Mandatory synchronous same-tick redraw — zero blank flash!
    this.draw();
    this._wake();
  }

  /**
   * Synchronously render the current frame onto the Canvas2D surface.
   */
  draw() {
    if (this.destroyed) return;
    this._render();
  }

  /** Alias for draw() */
  render() {
    this.draw();
  }

  /**
   * Deterministic single simulation step (exposed for automated QA / tests).
   */
  stepFrame(dt = DT) {
    if (this.destroyed) return;
    const clampedDt = clamp(Number(dt) || DT, 1 / 1000, 0.05);
    this._step(clampedDt);
    this._reportView();
    this.draw();
  }

  getClusters() {
    return this.clusters.map((c) => {
      const p = this.w >= 10 && this.h >= 10
        ? this._project(c.x, c.y, 0, { x: 0, y: 0, f: 1 })
        : { x: 0, y: 0, f: 1 };
      const top = this.w >= 10 && this.h >= 10
        ? this._project(c.x, c.y - c.r, 0, { x: 0, y: 0, f: 1 })
        : { x: 0, y: 0, f: 1 };
      const z = Math.exp(this.cam.lz);
      return {
        index: c.index,
        key: c.key,
        label: c.label,
        count: c.count,
        weight: c.weight,
        bytes: c.bytes,
        statusCounts: [...c.statusCounts],
        statusWeights: [...c.statusWeights],
        x: c.x,
        y: c.y,
        r: c.r,
        screenX: p.x,
        screenY: p.y,
        screenR: c.r * z * p.f,
        labelX: top.x,
        labelY: top.y - 10,
      };
    });
  }

  getNodeScreenPosition(index) {
    if (index < 0 || index >= this.n) return null;
    return {
      x: this.sx[index],
      y: this.sy[index],
      r: this.sr[index],
      visible: this.visibleDot[index] === 1,
      width: this.w,
      height: this.h,
    };
  }

  getState() {
    return {
      group: this.group,
      totalNodes: this.n,
      settled: this.settled,
      simActive: this.simActive,
      zoomed: this.zoomed,
      scale: Math.exp(this.cam.lz),
      fitScale: this.fitZ,
      focusCluster: this.focusClusterIndex,
      selectedIndex: this.selected,
      hoveredIndex: this.hovered,
      width: this.w,
      height: this.h,
      dpr: this.dpr,
      reducedMotion: this.reduced,
      clusters: this.getClusters(),
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.raf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.raf);
    }
    this.raf = 0;
    clearTimeout(this.relayoutTimer);
    this.relayoutTimer = null;

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }

    if (this._eventsBound && this.canvas && typeof this.canvas.removeEventListener === 'function') {
      const el = this.canvas;
      el.removeEventListener('pointerdown', this._onPointerDown);
      el.removeEventListener('pointermove', this._onPointerMove);
      el.removeEventListener('pointerup', this._onPointerUp);
      el.removeEventListener('pointercancel', this._onPointerCancel);
      el.removeEventListener('pointerleave', this._onPointerLeave);
      el.removeEventListener('dblclick', this._onDoubleClick);
      el.removeEventListener('wheel', this._onWheel);
      this._eventsBound = false;
    }

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this._onWindowResize);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this._reducedMedia && typeof this._reducedMedia.removeEventListener === 'function') {
      this._reducedMedia.removeEventListener('change', this._onReducedMediaChange);
    }
    this.pointers.clear();
    this.drag = null;
    this.pinch = null;
  }

  // ---- cluster key mapping ----

  _nodeKeyForGroup(groupKey, node, metaKeySet = null) {
    if (groupKey === 'all') return 'all';
    if (groupKey === 'status') return STATUS_KEYS[node.statusIndex] || 'indexed';
    if (groupKey === 'source') return node.source || 'unknown';
    if (groupKey === 'month') return node.month || 'unknown';
    if (groupKey === 'project') {
      if (metaKeySet) {
        if (metaKeySet.has(node.projectId)) return node.projectId;
        if (metaKeySet.has(node.project)) return node.project;
      }
      return node.projectId || node.project || 'unassigned';
    }
    return 'all';
  }

  _defaultLabelForCluster(groupKey, key, sampleNode) {
    if (groupKey === 'all') return '全部上下文';
    if (groupKey === 'status') return STATUS_DEFAULT_LABELS[key] || key;
    if (groupKey === 'source') return SOURCE_DEFAULT_LABELS[key.toLowerCase()] || key;
    if (groupKey === 'project') return sampleNode?.project || key;
    if (groupKey === 'month') return key === 'unknown' ? '未知月份' : key;
    return key;
  }

  _buildClusterBuckets() {
    const metaList = Array.isArray(this.groupMeta?.[this.group]) ? this.groupMeta[this.group] : null;
    const metaLabels = new Map();
    const metaOrder = new Map();
    const metaKeySet = metaList ? new Set() : null;
    if (metaList) {
      metaList.forEach((entry, idx) => {
        if (!entry || entry.key === undefined) return;
        const k = String(entry.key);
        metaKeySet.add(k);
        metaOrder.set(k, idx);
        if (entry.label) metaLabels.set(k, String(entry.label));
      });
    }

    const bucketMap = new Map();
    for (let i = 0; i < this.n; i++) {
      const nd = this.nodes[i];
      const key = this._nodeKeyForGroup(this.group, nd, metaKeySet);
      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = {
          key,
          label: metaLabels.get(key) || this._defaultLabelForCluster(this.group, key, nd),
          members: [],
          weight: 0,
          bytes: 0,
          statusCounts: [0, 0, 0, 0],
          statusWeights: [0, 0, 0, 0],
        };
        bucketMap.set(key, bucket);
      }
      bucket.members.push(i);
      bucket.weight += nd.weight;
      bucket.bytes += nd.bytes;
      bucket.statusCounts[nd.statusIndex]++;
      bucket.statusWeights[nd.statusIndex] += nd.weight;
    }

    const buckets = [...bucketMap.values()];
    if (this.group === 'status') {
      buckets.sort((a, b) => {
        const oa = metaOrder.has(a.key) ? metaOrder.get(a.key) : STATUS_KEYS.indexOf(a.key);
        const ob = metaOrder.has(b.key) ? metaOrder.get(b.key) : STATUS_KEYS.indexOf(b.key);
        return oa - ob;
      });
    } else if (this.group === 'month') {
      buckets.sort((a, b) => {
        if (metaOrder.has(a.key) && metaOrder.has(b.key)) return metaOrder.get(a.key) - metaOrder.get(b.key);
        return b.key.localeCompare(a.key);
      });
    } else {
      buckets.sort((a, b) => {
        if (metaOrder.has(a.key) && metaOrder.has(b.key)) return metaOrder.get(a.key) - metaOrder.get(b.key);
        if (metaOrder.has(a.key)) return -1;
        if (metaOrder.has(b.key)) return 1;
        return (b.weight - a.weight) || (b.members.length - a.members.length) || a.key.localeCompare(b.key);
      });
    }

    this.clusters = buckets.map((b, index) => ({
      index,
      key: b.key,
      label: b.label,
      count: b.members.length,
      weight: b.weight,
      bytes: b.bytes,
      statusCounts: b.statusCounts,
      statusWeights: b.statusWeights,
      x: 0,
      y: 0,
      r: 20,
    }));

    buckets.forEach((b, cIdx) => {
      for (let k = 0; k < b.members.length; k++) {
        this.cat[b.members[k]] = cIdx;
      }
    });

    return buckets;
  }

  _resolveClusterIndex(clusterIndexOrKey) {
    if (clusterIndexOrKey === null || clusterIndexOrKey === undefined || clusterIndexOrKey === -1) return -1;
    if (typeof clusterIndexOrKey === 'number') {
      return clusterIndexOrKey >= 0 && clusterIndexOrKey < this.clusters.length ? clusterIndexOrKey : -1;
    }
    const keyStr = String(clusterIndexOrKey);
    return this.clusters.findIndex((c) => c.key === keyStr || c.label === keyStr);
  }

  // ---- layout & packing ----

  _effectivePad() {
    if (this.n <= 50) return PAD + 1.5;
    if (this.n <= 200) return PAD + 0.5;
    return PAD;
  }

  _computeRadii() {
    if (this.n === 0) return;
    let sum = 0;
    let maxBase = 1;
    for (let i = 0; i < this.n; i++) {
      const b = this.base[i];
      sum += b * b;
      if (b > maxBase) maxBase = b;
    }

    const stageMin = Math.max(80, Math.min(this.w, this.h));
    const rawScale = Math.sqrt((0.26 * this.w * this.h * DENSITY) / (Math.PI * Math.max(1e-6, sum)));

    // Smoothly cap dot radii for small local datasets (1..50) so dots look tactile & rich,
    // while converging cleanly to CustomerGalaxy's iconic density for 150..2400+ nodes.
    let maxAllowedR;
    let minAllowedR;
    if (this.n <= 12) {
      maxAllowedR = clamp(stageMin * 0.044, 10, 22);
      minAllowedR = 4.5;
    } else if (this.n <= 50) {
      maxAllowedR = clamp(stageMin * 0.036, 9, 18);
      minAllowedR = 3.2;
    } else if (this.n <= 200) {
      maxAllowedR = clamp(stageMin * 0.032, 8, 16);
      minAllowedR = 2.0;
    } else {
      maxAllowedR = clamp(stageMin * 0.036, 8, 20);
      minAllowedR = 1.15;
    }

    const scale = Math.min(rawScale, maxAllowedR / maxBase);
    for (let i = 0; i < this.n; i++) {
      this.rad[i] = clamp(this.base[i] * scale, minAllowedR, maxAllowedR);
    }
  }

  _layout(first) {
    if (this.n === 0 || this.w < 10 || this.h < 10) return;

    this._computeRadii();
    const buckets = this._buildClusterBuckets();
    const cats = buckets.length;
    if (cats === 0) return;

    const lx = new Float32Array(this.n);
    const ly = new Float32Array(this.n);
    const radius = new Array(cats);
    const pad = this._effectivePad();
    const galaxy = this.group === 'all' && cats === 1;

    this.plane.t = galaxy ? GALAXY_TILT : 0;
    if (first || this.reduced) {
      this.plane.a = this.plane.t;
      this.plane.v = 0;
    }

    buckets.forEach((bucket, c) => {
      const list = bucket.members;
      list.sort((a, b) => (this.rad[b] - this.rad[a]) || (a - b));
      if (galaxy) {
        this._spiral(list, lx, ly, pad);
      } else {
        let area = 0;
        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          const own = (this.rad[i] + pad) ** 2;
          const rr = k === 0
            ? 0
            : Math.sqrt((area + own * 0.5) / DENSITY) * (1 + (hash(i) - 0.5) * 0.08);
          const a = k * GOLDEN + c * 1.7 + (hash(i * 3 + 1) - 0.5) * 0.3;
          lx[i] = Math.cos(a) * rr;
          ly[i] = Math.sin(a) * rr;
          area += own;
        }
      }

      if (list.length > 1) {
        const iters = list.length <= 24 ? 28 : 36;
        for (let it = 0; it < iters; it++) {
          this._collide(list, lx, ly, 1, null, pad);
          const pull = it < iters - 6 && !galaxy ? 0.006 : 0;
          if (pull > 0) {
            for (let k = 0; k < list.length; k++) {
              const i = list[k];
              lx[i] *= 1 - pull;
              ly[i] *= 1 - pull;
            }
          }
        }
      }

      const reach = new Array(list.length);
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        reach[k] = Math.hypot(lx[i], ly[i]) + this.rad[i];
      }
      reach.sort((a, b) => a - b);
      const qIdx = Math.min(reach.length - 1, Math.floor(reach.length * (galaxy ? 0.985 : 1)));
      radius[c] = Math.max(14, reach[qIdx] || 14);
    });

    // Two passes: label band & horizontal label half-width are in screen px, so scale by 1/fitZ when zooming out.
    const narrow = this.w < 520;
    const multi = this.group !== 'all';
    let scale = 1;
    let centers = [];

    for (let pass = 0; pass < 2; pass++) {
      const gap = multi ? LABEL_BAND * scale : 0;
      const labelHalf = multi ? (narrow ? 44 : 68) * scale : 0;
      const controls = (narrow ? 46 : CONTROLS_BAND) * scale;
      centers = this._pack(radius, gap, labelHalf);
      this._boundsFor(centers, radius, gap, labelHalf, controls);
      for (let c = 0; c < cats; c++) {
        this.clusters[c].x = centers[c].x;
        this.clusters[c].y = centers[c].y;
        this.clusters[c].r = radius[c];
      }
      this.fitZ = this._fitFor();
      if (this.fitZ >= 0.98) break;
      scale = 1 / Math.max(0.05, this.fitZ);
    }

    for (let i = 0; i < this.n; i++) {
      const p = centers[this.cat[i]];
      this.tx[i] = p.x + lx[i];
      this.ty[i] = p.y + ly[i];
    }

    if (first) {
      this.cam.tx = (this.bounds.x0 + this.bounds.x1) / 2;
      this.cam.ty = (this.bounds.y0 + this.bounds.y1) / 2;
      this.cam.tz = Math.log(Math.max(0.02, this.fitZ));
    }
  }

  /**
   * Golden-angle phyllotaxis core + two trailing logarithmic spiral arms (safe for any N >= 1).
   */
  _spiral(list, lx, ly, pad) {
    const n = list.length;
    if (n === 0) return;

    // Small datasets (<= 18 nodes) form a crisp golden-angle phyllotaxis disc with zero arm sparsity.
    if (n <= 18) {
      let area = 0;
      for (let k = 0; k < n; k++) {
        const i = list[k];
        const own = (this.rad[i] + pad * 1.35) ** 2;
        const rr = k === 0 ? 0 : Math.sqrt((area + own * 0.5) / (DENSITY * 0.85));
        const a = k * GOLDEN;
        lx[i] = Math.cos(a) * rr;
        ly[i] = Math.sin(a) * rr;
        area += own;
      }
      return;
    }

    const coreN = Math.max(3, Math.min(n - 1, Math.round(n * 0.12)));
    let area = 0;
    for (let k = 0; k < coreN; k++) {
      area += (this.rad[list[k]] + pad) ** 2;
    }
    const rc = Math.max(10, Math.sqrt(area / DENSITY));
    const rg = rc * 2.55;
    area = 0;

    for (let k = 0; k < n; k++) {
      const i = list[k];
      if (k < coreN) {
        const own = (this.rad[i] + pad) ** 2;
        const rr = k === 0 ? 0 : Math.sqrt((area + own * 0.5) / DENSITY);
        lx[i] = Math.cos(k * GOLDEN) * rr;
        ly[i] = Math.sin(k * GOLDEN) * rr;
        area += own;
        continue;
      }
      const t = (k - coreN) / Math.max(1, n - coreN);
      const g1 = Math.sqrt(-2 * Math.log(Math.max(1e-6, hash(i * 11 + 3))));
      const g2 = Math.PI * 2 * hash(i * 13 + 5);
      const u = clamp(0.5 * t + 0.5 * hash(i * 17 + 7), 0, 1);
      const radialNoise = Math.max(0.55, 1 + g1 * Math.sin(g2) * 0.05);
      const rr = Math.max(rc * 0.5, (rc * 0.88 + (rg - rc * 0.88) * Math.pow(u, 1.15)) * radialNoise);
      const arm = hash(i * 7 + 2) < 0.5 ? 0 : Math.PI;
      const a = hash(i * 5 + 9) < 0.08
        ? hash(i * 19) * Math.PI * 2
        : arm - 2.9 * Math.log(Math.max(1e-3, rr / rc)) + g1 * Math.cos(g2) * ((0.12 * rg) / rr + 0.05);
      lx[i] = Math.cos(a) * rr;
      ly[i] = Math.sin(a) * rr;
    }
  }

  /**
   * Greedy non-overlapping circle packing into an aspect-matched ellipse.
   */
  _pack(radius, gap, labelHalf) {
    const aspect = clamp(this.w / Math.max(1, this.h), 0.55, 2.4);
    const order = radius.map((_, i) => i).sort((a, b) => (radius[b] - radius[a]) || (a - b));
    const placed = [];
    const out = radius.map(() => ({ x: 0, y: 0 }));
    const angleSteps = order.length > 20 ? 36 : 72;

    for (let oi = 0; oi < order.length; oi++) {
      const c = order[oi];
      const r = Math.max(radius[c], labelHalf);
      let best = { x: 0, y: 0 };
      let cost = Infinity;
      if (placed.length > 0) {
        for (let pi = 0; pi < placed.length; pi++) {
          const p = placed[pi];
          const dist = p.r + r + gap;
          for (let a = 0; a < angleSteps; a++) {
            const t = (a / angleSteps) * Math.PI * 2 + 0.13;
            const x = p.x + Math.cos(t) * dist;
            const y = p.y + Math.sin(t) * dist;
            let overlaps = false;
            for (let qi = 0; qi < placed.length; qi++) {
              const q = placed[qi];
              if (Math.hypot(x - q.x, y - q.y) < q.r + r + gap - 0.01) {
                overlaps = true;
                break;
              }
            }
            if (overlaps) continue;
            const k = (x / aspect) ** 2 + (y * 1.08) ** 2;
            if (k < cost) {
              cost = k;
              best = { x, y };
            }
          }
        }
      }
      out[c] = best;
      placed.push({ x: best.x, y: best.y, r });
    }
    return out;
  }

  _boundsFor(centers, radius, label, labelHalf, controls) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let c = 0; c < centers.length; c++) {
      const p = centers[c];
      const rx = Math.max(radius[c], labelHalf);
      x0 = Math.min(x0, p.x - rx);
      x1 = Math.max(x1, p.x + rx);
      y0 = Math.min(y0, p.y - radius[c] - label);
      y1 = Math.max(y1, p.y + radius[c]);
    }
    y1 += controls;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    for (let c = 0; c < centers.length; c++) {
      centers[c].x -= mx;
      centers[c].y -= my;
    }
    this.bounds = {
      x0: x0 - mx,
      y0: y0 - my,
      x1: x1 - mx,
      y1: y1 - my,
    };
  }

  _fitFor() {
    if (this.clusters.length === 0) return 1;
    const m = Math.min(this.w < 520 ? 14 : 28, Math.floor(Math.min(this.w, this.h) * 0.14));
    const b = this.bounds;
    const bw = Math.max(1, b.x1 - b.x0);
    const bh = Math.max(1, b.y1 - b.y0);
    const availW = Math.max(20, this.w - m * 2);
    const availH = Math.max(20, this.h - m * 2);
    const a = this.plane.t;

    if (a < 0.01) {
      return clamp(Math.min(1.35, availW / bw, availH / bh), 0.02, 1.35);
    }

    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const hw = availW / 2;
    const hh = availH / 2;
    const fits = (z) => {
      for (let ci = 0; ci < this.clusters.length; ci++) {
        const c = this.clusters[ci];
        for (let k = 0; k < 24; k++) {
          const t = (k / 24) * Math.PI * 2;
          const x = (c.x + Math.cos(t) * c.r) * z;
          const y = (c.y + Math.sin(t) * c.r) * z;
          const f = PERSPECTIVE / Math.max(60, PERSPECTIVE - y * sa);
          if (Math.abs(x * f) > hw || Math.abs(y * ca * f) > hh) return false;
        }
      }
      return b.y1 * z * ca < hh;
    };

    let lo = 0.02;
    let hi = 1.35;
    if (fits(hi)) return hi;
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  _refit(snap) {
    this.fitZ = this._fitFor();
    if (!this.zoomed) {
      this.cam.tx = 0;
      this.cam.ty = 0;
      this.cam.tz = Math.log(Math.max(0.02, this.fitZ));
      if (snap) {
        this.cam.x = 0;
        this.cam.y = 0;
        this.cam.lz = this.cam.tz;
        this.cam.vx = this.cam.vy = this.cam.vz = 0;
      }
    } else if (this.focusClusterIndex >= 0 && this.focusClusterIndex < this.clusters.length) {
      this._setFocus(this.focusClusterIndex, true);
      if (snap) {
        this.cam.x = this.cam.tx;
        this.cam.y = this.cam.ty;
        this.cam.lz = this.cam.tz;
        this.cam.vx = this.cam.vy = this.cam.vz = 0;
      }
    }
  }

  /**
   * Position-based uniform-grid collision resolution (index-clamped & NaN-safe).
   */
  _collide(list, xs, ys, strength, weight, pad = PAD) {
    const n = list.length;
    if (n < 2) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let sumR = 0;
    for (let k = 0; k < n; k++) {
      const i = list[k];
      const r = this.rad[i];
      if (xs[i] - r < x0) x0 = xs[i] - r;
      if (ys[i] - r < y0) y0 = ys[i] - r;
      if (xs[i] + r > x1) x1 = xs[i] + r;
      if (ys[i] + r > y1) y1 = ys[i] + r;
      sumR += r;
    }

    let cell = Math.max(3, (sumR / n) * 2.4 + pad);
    let cols = Math.max(1, Math.ceil((x1 - x0) / cell) + 1);
    let rows = Math.max(1, Math.ceil((y1 - y0) / cell) + 1);
    while (cols * rows > 60000) {
      cell *= 1.5;
      cols = Math.max(1, Math.ceil((x1 - x0) / cell) + 1);
      rows = Math.max(1, Math.ceil((y1 - y0) / cell) + 1);
    }

    const cells = cols * rows;
    if (this.cellCount.length < cells + 1) this.cellCount = new Int32Array(cells + 1);
    const count = this.cellCount;
    count.fill(0, 0, cells + 1);

    const half = pad / 2;
    let total = 0;
    for (let k = 0; k < n; k++) {
      const i = list[k];
      const r = this.rad[i] + half;
      const ca = clamp(Math.floor((xs[i] - r - x0) / cell), 0, cols - 1);
      const cb = clamp(Math.floor((xs[i] + r - x0) / cell), 0, cols - 1);
      const ra = clamp(Math.floor((ys[i] - r - y0) / cell), 0, rows - 1);
      const rb = clamp(Math.floor((ys[i] + r - y0) / cell), 0, rows - 1);
      for (let row = ra; row <= rb; row++) {
        for (let col = ca; col <= cb; col++) {
          count[row * cols + col + 1]++;
          total++;
        }
      }
    }

    for (let c = 1; c <= cells; c++) count[c] += count[c - 1];
    if (this.cellItems.length < total) this.cellItems = new Int32Array(Math.ceil(total * 1.5) + 16);
    const items = this.cellItems;
    if (this.cellFill.length < cells) this.cellFill = new Int32Array(cells);
    const fill = this.cellFill;
    fill.fill(0, 0, cells);

    for (let k = 0; k < n; k++) {
      const i = list[k];
      const r = this.rad[i] + half;
      const ca = clamp(Math.floor((xs[i] - r - x0) / cell), 0, cols - 1);
      const cb = clamp(Math.floor((xs[i] + r - x0) / cell), 0, cols - 1);
      const ra = clamp(Math.floor((ys[i] - r - y0) / cell), 0, rows - 1);
      const rb = clamp(Math.floor((ys[i] + r - y0) / cell), 0, rows - 1);
      for (let row = ra; row <= rb; row++) {
        for (let col = ca; col <= cb; col++) {
          const c = row * cols + col;
          items[count[c] + fill[c]++] = i;
        }
      }
    }

    const stamp = this.stamp;
    stamp.fill(-1);
    for (let k = 0; k < n; k++) {
      const i = list[k];
      const ri = this.rad[i];
      const r = ri + half;
      const ca = clamp(Math.floor((xs[i] - r - x0) / cell), 0, cols - 1);
      const cb = clamp(Math.floor((xs[i] + r - x0) / cell), 0, cols - 1);
      const ra = clamp(Math.floor((ys[i] - r - y0) / cell), 0, rows - 1);
      const rb = clamp(Math.floor((ys[i] + r - y0) / cell), 0, rows - 1);
      const wi = weight ? 1 - weight[i] : 1;

      for (let row = ra; row <= rb; row++) {
        for (let col = ca; col <= cb; col++) {
          const c = row * cols + col;
          for (let e = count[c], end = count[c + 1]; e < end; e++) {
            const j = items[e];
            if (j <= i || stamp[j] === i) continue;
            stamp[j] = i;
            const min = ri + this.rad[j] + pad;
            let dx = xs[j] - xs[i];
            let dy = ys[j] - ys[i];
            const d2 = dx * dx + dy * dy;
            if (d2 >= min * min) continue;
            let d = Math.sqrt(d2);
            if (d < 1e-4) {
              dx = hash(i + j + 1) - 0.5;
              dy = hash(i * 7 + j + 3) - 0.5;
              d = Math.hypot(dx, dy);
              if (d < 1e-5) { dx = 1; dy = 0; d = 1; }
            }
            const w = wi * (weight ? 1 - weight[j] : 1);
            const push = ((min - d) / d) * strength * w;
            const mi = 1 / this.invMass[i];
            const mj = 1 / this.invMass[j];
            const share = mj / (mi + mj);
            xs[i] -= dx * push * share;
            ys[i] -= dy * push * share;
            xs[j] += dx * push * (1 - share);
            ys[j] += dy * push * (1 - share);
          }
        }
      }
    }
  }

  // ---- simulation ----

  _recomputeAlphas() {
    if (this.n === 0) return;
    if (this.highlightSpec) {
      const { group, key } = this.highlightSpec;
      const metaList = Array.isArray(this.groupMeta?.[group]) ? this.groupMeta[group] : null;
      const metaKeySet = metaList ? new Set(metaList.map((e) => String(e.key))) : null;
      const keyStr = typeof key === 'number' && group === this.group && this.clusters[key]
        ? this.clusters[key].key
        : String(key);
      for (let i = 0; i < this.n; i++) {
        const nk = this._nodeKeyForGroup(group, this.nodes[i], metaKeySet);
        this.alphaT[i] = nk === keyStr ? 1 : 0.14;
      }
    } else if (this.focusClusterIndex >= 0 && this.clusters.length > 1) {
      for (let i = 0; i < this.n; i++) {
        this.alphaT[i] = this.cat[i] === this.focusClusterIndex ? 1 : 0.18;
      }
    } else {
      this.alphaT.fill(1);
    }

    if (this.reduced) {
      this.alpha.set(this.alphaT);
    }
  }

  _snapAll() {
    this.px.set(this.tx);
    this.py.set(this.ty);
    this.vx.fill(0);
    this.vy.fill(0);
    this.lift.fill(0);
    this.alpha.set(this.alphaT);
    this.simActive = false;
    this.intro = false;
    this.labelAlpha = this.group === 'all' ? 0 : 1;
    if (!this.settled) {
      this.settled = true;
      this._emitSettle(true);
    }
  }

  _startSim(kind) {
    if (this.reduced) {
      this._snapAll();
      return;
    }
    this.simT = 0;
    this.simActive = true;
    this.swirl = kind === 'resize' ? 0 : kind === 'intro' ? 1.15 : 1;
    this.intro = kind === 'intro';
    if (kind === 'group') this.labelAlpha = 0;
    for (let i = 0; i < this.n; i++) {
      const c = this.clusters[this.cat[i]] || { x: 0, y: 0, r: 20 };
      const depth = Math.hypot(this.tx[i] - c.x, this.ty[i] - c.y) / Math.max(1, c.r);
      this.delay[i] = kind === 'resize'
        ? 0
        : (kind === 'intro' ? 0.5 : 0.26) * depth + hash(i) * 0.06;
    }
    if (kind !== 'resize' && this.settled) {
      this.settled = false;
      this._emitSettle(false);
    }
  }

  _maybeIntro() {
    if (!this.introPending || !this.visible || this.w < 10 || this.n === 0 || this.reduced) return;
    this.introPending = false;
    for (let i = 0; i < this.n; i++) {
      const c = this.clusters[this.cat[i]] || { x: 0, y: 0, r: 20 };
      const dx = this.tx[i] - c.x;
      const dy = this.ty[i] - c.y;
      const rr = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx) - 1.35 - hash(i) * 0.5;
      const reach = rr * 1.5 + c.r * (0.45 + hash(i * 3) * 0.5);
      this.px[i] = c.x + Math.cos(a) * reach;
      this.py[i] = c.y + Math.sin(a) * reach;
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.alpha[i] = 0;
    }
    this._startSim('intro');
    this.cam.lz = this.cam.tz - 0.22;
    this.cam.vz = 0;
    this.cam.omega = 3.6;
    this.plane.a = this.plane.t + 0.42;
    this.plane.v = 0;
  }

  _simStep(dt) {
    this.simT += dt;
    const t = this.simT;
    const heat = Math.exp(-t * 3.8) * this.swirl;
    let moving = 0;

    for (let i = 0; i < this.n; i++) {
      if (t < this.delay[i]) {
        this.vx[i] *= 0.96;
        this.vy[i] *= 0.96;
        this.px[i] += this.vx[i] * dt;
        this.py[i] += this.vy[i] * dt;
        moving++;
        continue;
      }
      const k = SPRING_K * this.invMass[i];
      const c = 2 * Math.sqrt(k) * ZETA;
      const dx = this.tx[i] - this.px[i];
      const dy = this.ty[i] - this.py[i];
      const sw = SWIRL * heat * k;
      this.vx[i] += (k * dx - sw * dy - c * this.vx[i]) * dt;
      this.vy[i] += (k * dy + sw * dx - c * this.vy[i]) * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      const speed = Math.hypot(this.vx[i], this.vy[i]);
      this.lift[i] += (Math.min(1, speed / 900) - this.lift[i]) * 0.1;
      if (speed > 1.5 || dx * dx + dy * dy > 0.09) moving++;
    }

    if (t > 0.12 && t < COOL + 0.6 && this.swirl > 0 && this.n > 1) {
      this._collide(this.indices, this.px, this.py, 0.35, this.lift, this._effectivePad());
    }
    if (!this.settled && t > SETTLE_AT) {
      this.settled = true;
      this._emitSettle(true);
    }
    if ((t > COOL && moving === 0) || t > 3.2) {
      this.simActive = false;
      this.intro = false;
      this.px.set(this.tx);
      this.py.set(this.ty);
      this.vx.fill(0);
      this.vy.fill(0);
      this.lift.fill(0);
      if (!this.settled) {
        this.settled = true;
        this._emitSettle(true);
      }
    }
  }

  _rotate(angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let i = 0; i < this.n; i++) {
      const c = this.clusters[this.cat[i]];
      if (!c) continue;
      let x = this.px[i] - c.x;
      let y = this.py[i] - c.y;
      this.px[i] = c.x + x * cos - y * sin;
      this.py[i] = c.y + x * sin + y * cos;
      x = this.tx[i] - c.x;
      y = this.ty[i] - c.y;
      this.tx[i] = c.x + x * cos - y * sin;
      this.ty[i] = c.y + x * sin + y * cos;
    }
  }

  // ---- camera ----

  _range(z) {
    const safeZ = Math.max(0.02, z);
    const hw = this.w / 2 / safeZ;
    const hh = this.h / 2 / safeZ;
    const b = this.bounds;
    const mx = (b.x0 + b.x1) / 2;
    const my = (b.y0 + b.y1) / 2;
    const wide = b.x1 - b.x0 > hw * 2;
    const tall = b.y1 - b.y0 > hh * 2;
    return {
      x0: wide ? Math.min(mx, b.x0 + hw * 0.35) : mx,
      x1: wide ? Math.max(mx, b.x1 - hw * 0.35) : mx,
      y0: tall ? Math.min(my, b.y0 + hh * 0.35) : my,
      y1: tall ? Math.max(my, b.y1 - hh * 0.35) : my,
      hw,
      hh,
    };
  }

  _zoomLimits() {
    const lo = Math.log(Math.max(0.02, this.fitZ));
    const hi = Math.log(Math.max(this.fitZ * 9, 5));
    return { lo, hi };
  }

  _clampTargets() {
    const z = Math.exp(this.cam.tz);
    const r = this._range(z);
    this.cam.tx = clamp(this.cam.tx, r.x0, r.x1);
    this.cam.ty = clamp(this.cam.ty, r.y0, r.y1);
  }

  _fitCamera(omega) {
    this.anchor = null;
    this.cam.tx = 0;
    this.cam.ty = 0;
    this.cam.tz = Math.log(Math.max(0.02, this.fitZ));
    this.cam.omega = omega;
    if (this.reduced || omega === 0) {
      this.cam.x = 0;
      this.cam.y = 0;
      this.cam.lz = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
    }
  }

  _setFocus(clusterIndex, move) {
    const valid = clusterIndex >= 0 && clusterIndex < this.clusters.length && this.clusters.length > 0;
    const next = valid && this.clusters.length > 1 ? clusterIndex : -1;
    if (next !== this.focusClusterIndex) {
      this.focusClusterIndex = next;
      this._emitFocus(next);
    }
    if (!valid) {
      if (move) this._fitCamera(6.5);
      return;
    }
    if (this.clusters.length === 1) {
      if (move) this._zoomAt(this.w / 2, this.h / 2, 1.8);
      return;
    }
    const c = this.clusters[clusterIndex];
    const lim = this._zoomLimits();
    const fitTarget = Math.min(
      Math.max(40, this.w - 56) / Math.max(16, c.r * 2),
      Math.max(40, this.h - 104) / Math.max(16, c.r * 2 + LABEL_BAND),
    );
    const z = clamp(fitTarget, this.fitZ * 1.15, Math.exp(lim.hi));
    this.anchor = null;
    this.cam.tx = c.x;
    this.cam.ty = c.y - LABEL_BAND / 2 / Math.max(0.05, z);
    this.cam.tz = Math.log(Math.max(0.02, z));
    this.cam.omega = 6.2;
    if (this.reduced) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.cam.lz = this.cam.tz;
      this.cam.vx = this.cam.vy = this.cam.vz = 0;
    }
  }

  _zoomAt(sx, sy, factor) {
    const lim = this._zoomLimits();
    const world = this._toWorld(sx, sy);
    this.anchor = { wx: world.x, wy: world.y, sx, sy };
    this.cam.tz = clamp(this.cam.tz + Math.log(factor), lim.lo, lim.hi);
    this.cam.omega = 11;
    if (this.reduced) {
      this.cam.lz = this.cam.tz;
      this._applyAnchor();
      this.anchor = null;
      this._clampTargets();
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this._reportView();
    }
    this._wake();
  }

  _applyAnchor() {
    if (!this.anchor) return;
    const z = Math.exp(this.cam.lz);
    const p = this._onPlane(this.anchor.sx, this.anchor.sy);
    this.cam.x = this.anchor.wx - p.x / Math.max(0.02, z);
    this.cam.y = this.anchor.wy - p.y / Math.max(0.02, z);
    this.cam.tx = this.cam.x;
    this.cam.ty = this.cam.y;
    this.cam.vx = 0;
    this.cam.vy = 0;
  }

  _camStep(dt) {
    const cam = this.cam;
    if ((this.drag && this.drag.moved) || this.pinch) return;
    if (this.reduced) {
      cam.lz = cam.tz;
      if (this.anchor) {
        this._applyAnchor();
        this.anchor = null;
        this._clampTargets();
      }
      cam.x = cam.tx;
      cam.y = cam.ty;
      cam.vx = cam.vy = cam.vz = 0;
      return;
    }
    const w = cam.omega;
    cam.vz += (w * w * (cam.tz - cam.lz) - 2 * w * cam.vz) * dt;
    cam.lz += cam.vz * dt;
    if (this.anchor) {
      this._applyAnchor();
      if (Math.abs(cam.tz - cam.lz) < 1e-4 && Math.abs(cam.vz) < 1e-3) {
        cam.lz = cam.tz;
        cam.vz = 0;
        this.anchor = null;
        this._clampTargets();
        cam.omega = 7;
      }
      return;
    }
    cam.vx += (w * w * (cam.tx - cam.x) - 2 * w * cam.vx) * dt;
    cam.x += cam.vx * dt;
    cam.vy += (w * w * (cam.ty - cam.y) - 2 * w * cam.vy) * dt;
    cam.y += cam.vy * dt;
  }

  _camMoving() {
    const c = this.cam;
    return Boolean(this.anchor)
      || Math.abs(c.tz - c.lz) > 1e-4
      || Math.abs(c.vz) > 1e-3
      || Math.abs(c.tx - c.x) > 0.02
      || Math.abs(c.ty - c.y) > 0.02
      || Math.hypot(c.vx, c.vy) > 0.05;
  }

  _reportView() {
    const zoomed = this.cam.tz > Math.log(Math.max(0.02, this.fitZ)) + 0.04
      || Math.hypot(this.cam.tx, this.cam.ty) > 4;
    if (zoomed !== this.zoomed) {
      this.zoomed = zoomed;
      this._setDatasetAttr('zoomed', zoomed ? 'true' : '');
      this._emitViewChange();
    }
    if (!zoomed && this.focusClusterIndex >= 0 && !this.pinch && !this.drag) {
      this.focusClusterIndex = -1;
      this._recomputeAlphas();
      this._emitFocus(-1);
    }
  }

  // ---- projection & pointer math ----

  _local(e) {
    if (typeof this.canvas.getBoundingClientRect === 'function') {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    return { x: e.clientX || 0, y: e.clientY || 0 };
  }

  _planeAngle() {
    const zoomRatio = Math.exp(this.cam.lz) / Math.max(0.02, this.fitZ);
    return this.plane.a * clamp(1 - (zoomRatio - 1) / 1.8, 0, 1) + this.tilt.x;
  }

  _onPlane(sx, sy) {
    const a = this._planeAngle();
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const X = sx - this.w / 2;
    const Y = sy - this.h / 2;
    const denom = PERSPECTIVE * ca + Y * sa;
    const y = Math.abs(denom) < 1e-3 ? 0 : (Y * PERSPECTIVE) / denom;
    const f = PERSPECTIVE / Math.max(60, PERSPECTIVE - y * sa);
    return { x: X / f, y };
  }

  _toWorld(x, y) {
    const z = Math.exp(this.cam.lz);
    const p = this._onPlane(x, y);
    return { x: this.cam.x + p.x / Math.max(0.02, z), y: this.cam.y + p.y / Math.max(0.02, z) };
  }

  _project(wx, wy, lift, out) {
    const z = Math.exp(this.cam.lz);
    const a = this._planeAngle();
    const b = this.tilt.y;
    const x = (wx - this.cam.x) * z;
    const y = (wy - this.cam.y) * z;
    const f = PERSPECTIVE / Math.max(60, PERSPECTIVE + x * Math.sin(b) - y * Math.sin(a) - lift * 80);
    out.x = this.w / 2 + x * Math.cos(b) * f;
    out.y = this.h / 2 + y * Math.cos(a) * f;
    out.f = f;
    return out;
  }

  // ---- pointer & wheel handlers (zero focus-stealing!) ----

  pointerDown(e) {
    if (this.destroyed || this.n === 0) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (typeof this.canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    const p = this._local(e);
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, type: e.pointerType || 'mouse' });
    if (this.pointers.size === 1) {
      this.anchor = null;
      this.drag = {
        id: e.pointerId,
        sx: p.x,
        sy: p.y,
        lx: p.x,
        ly: p.y,
        lt: e.timeStamp || nowMs(),
        moved: false,
        rawX: this.cam.x,
        rawY: this.cam.y,
        vx: 0,
        vy: 0,
        type: e.pointerType || 'mouse',
      };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const world = this._toWorld(mid.x, mid.y);
      this.drag = null;
      this._setDatasetAttr('dragging', '');
      this.pinch = {
        d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)),
        z0: Math.exp(this.cam.lz),
        wx: world.x,
        wy: world.y,
      };
      this.anchor = null;
      this._setHover(-1, null);
      this._emitInteract();
    }
    this._wake();
  }

  pointerMove(e) {
    if (this.destroyed || this.n === 0) return;
    const p = this._local(e);
    const pType = e.pointerType || 'mouse';
    const isFine = pType === 'mouse' || pType === 'pen';

    // Strict ui-web.md guard: require genuine pointer displacement (ignore stationary scroll-triggered synthetic moves).
    const cx = Number(e.clientX);
    const cy = Number(e.clientY);
    const hasMoved = !Number.isFinite(this.mouse.lastClientX)
      || Math.hypot(cx - this.mouse.lastClientX, cy - this.mouse.lastClientY) >= 0.5;
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      this.mouse.lastClientX = cx;
      this.mouse.lastClientY = cy;
    }

    const tracked = this.pointers.get(e.pointerId);
    if (tracked) {
      tracked.x = p.x;
      tracked.y = p.y;
    }

    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const lim = this._zoomLimits();
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const raw = Math.log((this.pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.d0);
      const lz = band(raw, lim.lo, lim.hi, 0.9);
      const z = Math.exp(lz);
      this.cam.lz = this.cam.tz = lz;
      this.cam.vz = 0;
      this.cam.x = this.cam.tx = this.pinch.wx - (mid.x - this.w / 2) / z;
      this.cam.y = this.cam.ty = this.pinch.wy - (mid.y - this.h / 2) / z;
      this._wake();
      return;
    }

    const d = this.drag;
    if (d && d.id === e.pointerId) {
      if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) > 4) {
        d.moved = true;
        d.rawX = this.cam.x;
        d.rawY = this.cam.y;
        this._setDatasetAttr('dragging', 'true');
        this._setHover(-1, null);
        this._emitInteract();
      }
      if (d.moved) {
        const z = Math.exp(this.cam.lz);
        const r = this._range(z);
        const dx = p.x - d.lx;
        const dy = p.y - d.ly;
        const ts = e.timeStamp || nowMs();
        const dtm = Math.max(1, ts - d.lt);
        d.rawX -= dx / z;
        d.rawY -= dy / z / Math.max(0.4, Math.cos(this._planeAngle()));
        this.cam.x = this.cam.tx = band(d.rawX, r.x0, r.x1, r.hw * 2);
        this.cam.y = this.cam.ty = band(d.rawY, r.y0, r.y1, r.hh * 2);
        this.cam.vx = this.cam.vy = 0;
        const k = Math.min(1, dtm / 40);
        d.vx += ((-dx / z / dtm) * 1000 - d.vx) * k;
        d.vy += ((-dy / z / dtm) * 1000 - d.vy) * k;
        this.tilt.ty = clamp((dx / dtm) * 0.035, -0.16, 0.16);
        this.tilt.tx = clamp((-dy / dtm) * 0.035, -0.16, 0.16);
        d.lx = p.x;
        d.ly = p.y;
        d.lt = ts;
        if (this.reduced) this.draw();
        this._wake();
      }
      return;
    }

    if (isFine && hasMoved) {
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.inside = true;
      this.mouse.fine = true;
      const hitIdx = this._hit(p.x, p.y, 4);
      this._setHover(hitIdx, p);
      if (this.reduced) this.draw();
      this._wake();
    }
  }

  pointerUp(e) {
    if (this.destroyed) return;
    const p = this._local(e);
    this.pointers.delete(e.pointerId);
    if (this.pinch) {
      if (this.pointers.size < 2) {
        const lim = this._zoomLimits();
        this.pinch = null;
        this.drag = null;
        this.pointers.clear();
        this.cam.tz = clamp(this.cam.lz, lim.lo, lim.hi);
        this.cam.omega = 9;
        if (Math.abs(this.cam.tz - this.cam.lz) > 1e-4) {
          this.anchor = { wx: this.cam.x, wy: this.cam.y, sx: this.w / 2, sy: this.h / 2 };
        } else {
          this._clampTargets();
        }
      }
      this._wake();
      return;
    }

    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    this._setDatasetAttr('dragging', '');
    this.tilt.tx = 0;
    this.tilt.ty = 0;

    if (d.moved) {
      const ts = e.timeStamp || nowMs();
      const idle = ts - d.lt > 90;
      const vx = idle ? 0 : clamp(d.vx, -4000, 4000);
      const vy = idle ? 0 : clamp(d.vy, -4000, 4000);
      if (this.reduced) {
        this._clampTargets();
        this.cam.x = this.cam.tx;
        this.cam.y = this.cam.ty;
        this._reportView();
        this.draw();
      } else {
        this.cam.tx = this.cam.x + vx * 0.3;
        this.cam.ty = this.cam.y + vy * 0.3;
        this._clampTargets();
        this.cam.vx = vx;
        this.cam.vy = vy;
        this.cam.omega = 5.4;
      }
    } else {
      const now = e.timeStamp || nowMs();
      if (
        d.type !== 'mouse'
        && now - this.lastTap.t < 320
        && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 30
      ) {
        this.lastTap.t = -1;
        this._doubleAt(p.x, p.y);
      } else {
        this.lastTap = { t: now, x: p.x, y: p.y };
        const i = this._hit(p.x, p.y, d.type === 'mouse' ? 5 : 11);
        this.selected = i;
        this.selectedByKeyboard = d.type !== 'mouse';
        this._emitSelect(i, true);
        this.draw();
      }
    }
    this._wake();
  }

  pointerCancel(e) {
    if (this.destroyed) return;
    this.pointers.delete(e.pointerId);
    if (this.drag && this.drag.id === e.pointerId) {
      this.drag = null;
      this._setDatasetAttr('dragging', '');
    }
    if (this.pointers.size < 2) this.pinch = null;
    this.tilt.tx = 0;
    this.tilt.ty = 0;
    this._clampTargets();
    this._wake();
  }

  pointerLeave() {
    if (this.destroyed) return;
    this.mouse.inside = false;
    this.mouse.lastClientX = NaN;
    this.mouse.lastClientY = NaN;
    if (!this.drag) this._setHover(-1, null);
    if (this.reduced) {
      this.lens = 0;
      this.draw();
    }
    this._wake();
  }

  doubleClick(e) {
    if (this.destroyed || this.n === 0) return;
    const p = this._local(e);
    this._doubleAt(p.x, p.y);
  }

  _doubleAt(x, y) {
    this._emitInteract();
    if (this.selected >= 0) {
      this.selected = -1;
      this._emitSelect(-1, true);
    }
    const world = this._toWorld(x, y);
    const z = Math.exp(this.cam.lz);
    if (this.clusters.length < 2) {
      if (this.zoomed) this.resetView();
      else this._zoomAt(x, y, 2.4);
      if (this.reduced) this.draw();
      return;
    }
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.clusters.length; i++) {
      const c = this.clusters[i];
      const d = Math.hypot(world.x - c.x, world.y - c.y) - c.r;
      if (d < 44 / Math.max(0.05, z) && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0 || best === this.focusClusterIndex) this.resetView();
    else this.focusCluster(best);
  }

  wheel(e) {
    if (this.destroyed || this.n === 0) return;
    const p = this._local(e);
    const pinch = Boolean(e.ctrlKey || e.metaKey);
    const lines = e.deltaMode === 1;
    const mouseLike = lines || (Math.abs(e.deltaY) >= 40 && e.deltaX === 0);
    if (pinch || mouseLike) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      this._zoomAt(p.x, p.y, Math.exp(-e.deltaY * (pinch ? 0.011 : lines ? 0.05 : 0.0022)));
      this._emitInteract();
      if (this.reduced) this.draw();
      return;
    }
    if (!this.zoomed) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    const z = Math.exp(this.cam.lz);
    this.anchor = null;
    this.cam.tx += e.deltaX / Math.max(0.05, z);
    this.cam.ty += e.deltaY / Math.max(0.05, z);
    this._clampTargets();
    this.cam.omega = 14;
    if (this.reduced) {
      this.cam.x = this.cam.tx;
      this.cam.y = this.cam.ty;
      this.draw();
    }
    this._wake();
  }

  _hit(x, y, slop = 4) {
    let bestInside = -1;
    let bestInsideLayer = -1;
    let bestInsideNorm = Infinity;
    let bestEdge = -1;
    let bestEdgeDist = Infinity;

    for (let i = 0; i < this.n; i++) {
      if (!this.visibleDot[i] || this.alpha[i] < 0.35) continue;
      const dx = this.sx[i] - x;
      const dy = this.sy[i] - y;
      const r = Math.max(0.75, this.sr[i]);
      const dist = Math.hypot(dx, dy);
      if (dist <= r) {
        const layer = DRAW_LAYER_OF_STATUS[this.statusArr[i]];
        const norm = dist / r;
        if (layer > bestInsideLayer || (layer === bestInsideLayer && norm < bestInsideNorm)) {
          bestInsideLayer = layer;
          bestInsideNorm = norm;
          bestInside = i;
        }
      } else {
        const edge = dist - r;
        if (edge < slop && edge < bestEdgeDist) {
          bestEdgeDist = edge;
          bestEdge = i;
        }
      }
    }
    return bestInside >= 0 ? bestInside : bestEdge;
  }

  _setHover(index, pointerPos) {
    const prev = this.hovered;
    if (index === prev) {
      if (index >= 0 && pointerPos && this.callbacks.onHover) {
        this._emitHover(index, pointerPos);
      }
      return;
    }
    this.hovered = index;
    this._setDatasetAttr('hover', index >= 0 ? 'true' : '');
    this._emitHover(index, pointerPos);
  }

  // ---- event emitters ----

  _emitHover(index, pointerPos) {
    if (!this.callbacks.onHover) return;
    if (index < 0 || index >= this.n) {
      this.callbacks.onHover(null, -1, null);
      return;
    }
    const screenPos = {
      x: this.sx[index],
      y: this.sy[index],
      r: this.sr[index],
      pointerX: pointerPos ? pointerPos.x : this.mouse.x,
      pointerY: pointerPos ? pointerPos.y : this.mouse.y,
      width: this.w,
      height: this.h,
      fromPointer: true,
    };
    this.callbacks.onHover(this.nodes[index], index, screenPos);
  }

  _emitSelect(index, fromPointer) {
    if (!this.callbacks.onSelect) return;
    if (index < 0 || index >= this.n) {
      this.callbacks.onSelect(null, -1, null);
      return;
    }
    const screenPos = {
      x: this.sx[index],
      y: this.sy[index],
      r: this.sr[index],
      width: this.w,
      height: this.h,
      fromPointer: Boolean(fromPointer),
    };
    this.callbacks.onSelect(this.nodes[index], index, screenPos);
  }

  _emitFocus(clusterIndex) {
    if (!this.callbacks.onFocusChange) return;
    const cluster = clusterIndex >= 0 && clusterIndex < this.clusters.length
      ? this.getClusters()[clusterIndex]
      : null;
    this.callbacks.onFocusChange(cluster, clusterIndex);
  }

  _emitGroupChange() {
    if (!this.callbacks.onGroupChange) return;
    this.callbacks.onGroupChange(this.group, this.getClusters());
  }

  _emitViewChange() {
    if (!this.callbacks.onViewChange) return;
    this.callbacks.onViewChange({
      zoomed: this.zoomed,
      scale: Math.exp(this.cam.lz),
      fitScale: this.fitZ,
      focusCluster: this.focusClusterIndex,
    });
  }

  _emitSettle(settled) {
    if (!this.callbacks.onSettle) return;
    this.callbacks.onSettle(Boolean(settled));
  }

  _emitInteract() {
    if (!this.callbacks.onInteract) return;
    this.callbacks.onInteract();
  }

  // ---- RAF loop ----

  _wake() {
    this.busy = true;
    if (
      this.destroyed
      || this.raf
      || !this.visible
      || this.hidden
      || this.w < 10
      || this.h < 10
      || typeof requestAnimationFrame !== 'function'
    ) {
      return;
    }
    this.last = nowMs();
    this.acc = 0;
    this.raf = requestAnimationFrame(this._frame);
  }

  _frame(now) {
    this.raf = 0;
    if (this.destroyed) return;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= DT && steps < 8) {
      this._step(DT);
      this.acc -= DT;
      steps++;
    }
    if (steps === 8) this.acc = 0;
    this._reportView();
    this._render();
    if (this._active() && this.visible && !this.hidden) {
      this.raf = requestAnimationFrame(this._frame);
    }
  }

  _active() {
    if (this.n === 0) return false;
    if (this.reduced) return this.simActive || this._camMoving() || Boolean(this.drag);
    return this.busy || this.simActive || this._camMoving() || Boolean(this.drag) || Boolean(this.pinch);
  }

  _step(dt) {
    if (this.n === 0) {
      this.busy = false;
      return;
    }
    if (this.simActive) this._simStep(dt);

    if (!this.reduced) {
      const still = this.mouse.inside || Boolean(this.drag) || Boolean(this.pinch) || this.selected >= 0;
      this.drift += ((still ? 0 : 1) - this.drift) * (1 - Math.exp(-dt * 2.5));
      if (this.drift > 0.002) this._rotate(DRIFT * this.drift * dt);

      let busy = !still || this.drift > 0.002;
      const pl = this.plane;
      const pw = this.intro ? 2.6 : 4.4;
      pl.v += (pw * pw * (pl.t - pl.a) - 2 * pw * pl.v) * dt;
      pl.a += pl.v * dt;

      const t = this.tilt;
      const w = 11;
      const zeta = 0.55;
      t.vx += (w * w * (t.tx - t.x) - 2 * zeta * w * t.vx) * dt;
      t.x += t.vx * dt;
      t.vy += (w * w * (t.ty - t.y) - 2 * zeta * w * t.vy) * dt;
      t.y += t.vy * dt;
      if (this.drag && this.drag.moved) {
        t.tx *= 0.9;
        t.ty *= 0.9;
      }

      const zoomRatio = Math.exp(this.cam.lz) / Math.max(0.02, this.fitZ);
      const lensT = this.mouse.inside && this.mouse.fine && !this.drag && !this.pinch
        ? clamp(1 - (zoomRatio - 1.2) / 1.6, 0, 1)
        : 0;
      this.lens += (lensT - this.lens) * (1 - Math.exp(-dt * 10));

      const labelTarget = this.group !== 'all' && this.settled ? 1 : 0;
      const labelGap = labelTarget - this.labelAlpha;
      if (Math.abs(labelGap) > 0.004) {
        this.labelAlpha += labelGap * (1 - Math.exp(-dt * 11));
        busy = true;
      } else {
        this.labelAlpha = labelTarget;
      }

      const k = 1 - Math.exp(-dt * (this.intro ? 5 : 11));
      let fading = false;
      for (let i = 0; i < this.n; i++) {
        if (this.intro && this.simT < this.delay[i] * 0.7) {
          fading = true;
          continue;
        }
        const gap = this.alphaT[i] - this.alpha[i];
        if (gap > 0.003 || gap < -0.003) {
          this.alpha[i] += gap * k;
          fading = true;
        } else {
          this.alpha[i] = this.alphaT[i];
        }
      }

      busy = busy
        || fading
        || Math.abs(lensT - this.lens) > 0.002
        || Math.abs(pl.t - pl.a) > 1e-4
        || Math.abs(pl.v) > 1e-4
        || Math.abs(t.tx - t.x) > 1e-4
        || Math.abs(t.ty - t.y) > 1e-4
        || Math.abs(t.vx) > 1e-4
        || Math.abs(t.vy) > 1e-4;
      this.busy = busy;
    } else {
      this.alpha.set(this.alphaT);
      this.plane.a = this.plane.t;
      this.labelAlpha = this.group === 'all' ? 0 : 1;
      this.lens = 0;
      this.drift = 0;
      this.busy = false;
    }

    this._camStep(dt);
  }

  // ---- rendering ----

  _render() {
    const ctx = this.ctx;
    if (!ctx || this.w < 10 || this.h < 10) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.palette.bg && this.palette.bg !== 'transparent') {
      ctx.globalAlpha = 1;
      ctx.fillStyle = this.palette.bg;
      ctx.fillRect(0, 0, this.w, this.h);
    } else {
      ctx.clearRect(0, 0, this.w, this.h);
    }

    if (this.n === 0) return;

    const z = Math.exp(this.cam.lz);
    const w2 = this.w / 2;
    const h2 = this.h / 2;
    const pa = this._planeAngle();
    const cyT = Math.cos(this.tilt.y);
    const syT = Math.sin(this.tilt.y);
    const cxT = Math.cos(pa);
    const sxT = Math.sin(pa);
    const lens = this.lens * LENS_MAG;
    const mx = this.mouse.x;
    const my = this.mouse.y;
    const s2 = LENS_SIGMA * LENS_SIGMA;

    const counts = this.counts;
    counts.fill(0);

    for (let i = 0; i < this.n; i++) {
      const lift = this.lift[i];
      const x = (this.px[i] - this.cam.x) * z;
      const y = (this.py[i] - this.cam.y) * z;
      const f = PERSPECTIVE / Math.max(60, PERSPECTIVE + x * syT - y * sxT - lift * 80);
      let sx = w2 + x * cyT * f;
      let sy = h2 + y * cxT * f;
      let sr = this.rad[i] * z * f * (1 + lift * 0.3);

      if (lens > 0.001) {
        const dx = sx - mx;
        const dy = sy - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < s2 * 9) {
          const g = Math.exp(-d2 / (2 * s2));
          const m = lens * g;
          sx = mx + dx * (1 + m);
          sy = my + dy * (1 + m);
          sr *= 1 + m * Math.max(0.25, 1 - d2 / (4 * s2));
        }
      }

      this.sx[i] = sx;
      this.sy[i] = sy;
      this.sr[i] = sr;

      const a = this.alpha[i];
      const on = a > 0.02
        && sx > -sr && sx < this.w + sr
        && sy > -sr && sy < this.h + sr;
      this.visibleDot[i] = on ? 1 : 0;
      if (!on) continue;

      const drawLayer = DRAW_LAYER_OF_STATUS[this.statusArr[i]];
      const key = Math.round(a * LEVELS) * 4 + drawLayer;
      this.bucketOf[i] = key;
      counts[key + 1]++;
    }

    for (let k = 1; k < counts.length; k++) counts[k] += counts[k - 1];
    const fill = this.fillAt;
    fill.set(counts);

    for (let i = 0; i < this.n; i++) {
      if (this.visibleDot[i]) {
        this.drawOrder[fill[this.bucketOf[i]]++] = i;
      }
    }

    // Layered batch draw: neutral mass (`indexed`) underneath, semantic status tones crisp on top.
    for (let key = 0; key < counts.length - 1; key++) {
      const from = counts[key];
      const to = counts[key + 1];
      if (from === to) continue;
      const level = key >> 2;
      const layer = key & 3;
      const statusIdx = STATUS_OF_DRAW_LAYER[layer];
      ctx.globalAlpha = (level / LEVELS) * STATUS_ALPHA[statusIdx];
      ctx.fillStyle = this.palette.dots[statusIdx];
      ctx.beginPath();
      for (let e = from; e < to; e++) {
        const i = this.drawOrder[e];
        const r = Math.max(0.75, this.sr[i]);
        ctx.moveTo(this.sx[i] + r, this.sy[i]);
        ctx.arc(this.sx[i], this.sy[i], r, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    // Selection & hover crisp outer rings
    this._drawRing(ctx, this.selected, this.palette.accent, 2);
    if (this.hovered !== this.selected) {
      this._drawRing(ctx, this.hovered, this.palette.ring, 1.5);
    }

    // Crisp cluster labels positioned cleanly above each cluster in grouped modes
    if (this.drawLabels && this.group !== 'all' && this.labelAlpha > 0.01 && this.clusters.length > 0) {
      this._drawClusterLabels(ctx);
    }

    ctx.globalAlpha = 1;
  }

  _drawRing(ctx, i, color, lineWidth) {
    if (i < 0 || i >= this.n || !this.visibleDot[i]) return;
    const r = Math.max(2, this.sr[i]);
    const st = this.statusArr[i];
    ctx.globalAlpha = STATUS_ALPHA[st];
    ctx.fillStyle = this.palette.dots[st];
    ctx.beginPath();
    ctx.arc(this.sx[i], this.sy[i], r, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.arc(this.sx[i], this.sy[i], r + 3.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  _drawClusterLabels(ctx) {
    const compact = this.w < 360;
    const narrow = this.w < 480;
    const maxW = compact ? 84 : narrow ? 96 : 164;
    const titleSize = compact ? 10.5 : narrow ? 11.5 : 12.5;
    const metaSize = compact ? 9.5 : narrow ? 10 : 11;
    const lineGap = compact ? 13 : narrow ? 14 : 15;
    const hasHalo = Boolean(this.palette.bg && this.palette.bg !== 'transparent');
    const titleFont = `500 ${titleSize}px ${FONT_STACK}`;
    const metaFont = `400 ${metaSize}px ${FONT_STACK}`;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    const z = Math.exp(this.cam.lz);
    let highlightKey = null;
    if (this.highlightSpec && this.highlightSpec.group === this.group) {
      highlightKey = typeof this.highlightSpec.key === 'number' && this.clusters[this.highlightSpec.key]
        ? this.clusters[this.highlightSpec.key].key
        : String(this.highlightSpec.key);
    }

    // Pre-project all cluster discs once so labels can avoid overlapping neighboring bubble clusters.
    const projClusters = this.clusters.map((c, ci) => {
      const center = this._project(c.x, c.y, 0, { x: 0, y: 0, f: 1 });
      const top = this._project(c.x, c.y - c.r, 0, { x: 0, y: 0, f: 1 });
      const isHighlighted = highlightKey !== null && c.key === highlightKey;
      const isFocused = this.focusClusterIndex === ci;
      const dimmed = highlightKey !== null
        ? !isHighlighted
        : (this.focusClusterIndex >= 0 && !isFocused);
      return {
        ci,
        c,
        cx: center.x,
        cy: center.y,
        sr: c.r * z * center.f,
        topX: top.x,
        topY: top.y,
        priority: isHighlighted ? 2 : isFocused ? 1 : 0,
        dimmed,
      };
    });

    // Priority order: focused/highlighted cluster first, then largest weight -> largest count.
    const order = [...projClusters].sort((a, b) => (
      (b.priority - a.priority)
      || (b.c.weight - a.c.weight)
      || (b.c.count - a.c.count)
      || (a.ci - b.ci)
    ));

    const padX = 6;
    const padY = 4;
    const topSafeY = lineGap + Math.ceil(titleSize) + 4;
    const bottomSafeY = Math.max(topSafeY, this.h - CONTROLS_BAND - 8);
    const zoomExclusion = { x0: this.w - 144, y0: this.h - 54, x1: this.w, y1: this.h };
    const backExclusion = this.focusClusterIndex >= 0
      ? { x0: 0, y0: 0, x1: 118, y1: 48 }
      : null;

    const boxesOverlap = (a, b, mx = 0, my = 0) => !(
      a.x1 + mx < b.x0 || a.x0 - mx > b.x1 || a.y1 + my < b.y0 || a.y0 - my > b.y1
    );

    const boxHitsCircle = (box, cx, cy, r) => {
      if (r <= 0) return false;
      const nx = clamp(cx, box.x0, box.x1);
      const ny = clamp(cy, box.y0, box.y1);
      const dx = cx - nx;
      const dy = cy - ny;
      return dx * dx + dy * dy < r * r;
    };

    const placedBoxes = [];

    for (let oi = 0; oi < order.length; oi++) {
      const item = order[oi];
      const { ci, c, topX, topY, priority, dimmed } = item;
      const isPriority = priority > 0;

      // Skip labels whose cluster anchor is off-viewport
      if (topX < -maxW || topX > this.w + maxW || topY < -LABEL_BAND || topY > this.h + LABEL_BAND) {
        continue;
      }

      ctx.font = titleFont;
      const title = truncateText(ctx, c.label, maxW);
      const titleW = typeof ctx.measureText === 'function' ? ctx.measureText(title).width : title.length * 6.5;

      ctx.font = metaFont;
      const meta = truncateText(ctx, this.formatClusterMeta(c, narrow), maxW);
      const metaW = typeof ctx.measureText === 'function' ? ctx.measureText(meta).width : meta.length * 5.8;

      const halfW = Math.max(titleW, metaW) / 2 + 4;
      const rawMetaY = topY - 9;

      // Never clamp a non-priority label downward onto its own cluster's dots or upward from bottom controls.
      let metaY;
      if (rawMetaY < topSafeY) {
        if (!isPriority && topSafeY > topY - 2) continue;
        metaY = topSafeY;
      } else if (rawMetaY > bottomSafeY) {
        if (!isPriority) continue;
        metaY = bottomSafeY;
      } else {
        metaY = rawMetaY;
      }

      const titleY = metaY - lineGap;
      const minX = 8 + halfW;
      const maxX = Math.max(minX, this.w - 8 - halfW);
      const lx = clamp(topX, minX, maxX);

      // If horizontal clamping dragged a non-priority label far from its own cluster, skip it cleanly.
      if (!isPriority && Math.abs(lx - topX) > Math.max(42, item.sr + halfW * 0.5)) {
        continue;
      }

      const box = {
        x0: lx - halfW,
        x1: lx + halfW,
        y0: titleY - Math.ceil(titleSize),
        y1: metaY + 3,
      };

      // Avoid floating zoom bar (bottom-right) and back button (top-left when focused)
      if (!isPriority && boxesOverlap(box, zoomExclusion, 2, 2)) continue;
      if (!isPriority && backExclusion && boxesOverlap(box, backExclusion, 2, 2)) continue;

      // Strict label-vs-label collision avoidance for ALL clusters (not only dimmed)
      if (!isPriority && placedBoxes.some((b) => boxesOverlap(box, b, padX, padY))) {
        continue;
      }

      // Prevent non-priority labels from sitting on top of another cluster's dense bubble core
      if (!isPriority) {
        const coreRatio = narrow ? 0.72 : 0.58;
        let hitsOtherBubble = false;
        for (let oj = 0; oj < projClusters.length; oj++) {
          const other = projClusters[oj];
          if (other.ci === ci) continue;
          if (boxHitsCircle(box, other.cx, other.cy, Math.max(0, other.sr * coreRatio))) {
            hitsOtherBubble = true;
            break;
          }
        }
        if (hitsOtherBubble) continue;
      }

      placedBoxes.push(box);

      const alpha = this.labelAlpha * (dimmed ? 0.28 : 1);
      ctx.globalAlpha = alpha;

      // Subtle background-colored halo keeps text legible without pill boxes
      if (hasHalo) {
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = this.palette.bg;
        ctx.font = titleFont;
        ctx.strokeText(title, lx, titleY);
        ctx.font = metaFont;
        ctx.strokeText(meta, lx, metaY);
      }

      ctx.font = titleFont;
      ctx.fillStyle = this.palette.labelPrimary;
      ctx.fillText(title, lx, titleY);

      ctx.font = metaFont;
      ctx.fillStyle = this.palette.labelMuted;
      ctx.fillText(meta, lx, metaY);
    }
  }
}

export default ContextGalaxyEngine;
