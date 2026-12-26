import { ContextGalaxyEngine, GROUP_KEYS, STATUS_KEYS, formatCompactWeight, resolveStatusIndex } from '/galaxy-engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const DIMENSION_META = Object.freeze({
  all: { label: '全部', breakdownTitle: '按状态分布' },
  source: { label: '来源', breakdownTitle: '按来源分布' },
  project: { label: '工程', breakdownTitle: '按工程分布' },
  month: { label: '月份', breakdownTitle: '按月份分布' },
  status: { label: '状态', breakdownTitle: '按状态分布' },
});

const STATUS_LABELS = Object.freeze({
  adopted: '已采纳',
  indexed: '已索引',
  review: '待审核',
  attention: '需关注',
});

const KIND_LABELS = Object.freeze({
  session: '会话记录',
  memory: '已确认记忆',
  proposal: '知识候选',
});

const SOURCE_LABELS = Object.freeze({
  codex: 'Codex',
  'claude-code': 'Claude Code',
  claude: 'Claude',
  botstudio: 'Bot Studio',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  memory: '人工记忆',
  proposal: '知识候选',
});

const REASON_LABELS = Object.freeze({
  'confirmed-memory': '人工确认的长期记忆',
  'backed-memory': '已沉淀为确认记忆的来源会话',
  'approved-proposal': '已审核通过并入库的知识',
  approved: '已审核通过',
  'pending-proposal': '待人工审核的知识候选',
  'pending-review': '关联待审核知识候选',
  'high-volume': '高频长会话，建议审阅并沉淀要点',
  'redaction-flagged': '包含脱敏标记，建议核查权限范围',
  orphaned: '未归属工程或零轮次会话，建议检查',
  stale: '源证据已变更，知识候选已过期',
  rejected: '审核已拒绝',
  revoked: '已撤回知识条目',
  'soft-revoke': '已软撤回的外部记录',
  failed: '扫描或导入存在异常',
  normal: '正常索引的授权上下文',
});

function formatCount(n) {
  const num = Math.max(0, Math.round(Number(n) || 0));
  return num.toLocaleString('en-US');
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(n >= 10240 ? 0 : 1)} KB`;
  return `${Math.round(n)} B`;
}

function sourceDisplay(source) {
  if (!source) return '未知来源';
  return SOURCE_LABELS[String(source).toLowerCase()] || String(source);
}

function nodeKeyForDimension(dim, node, metaKeySet) {
  if (dim === 'all') return 'all';
  if (dim === 'status') return STATUS_KEYS[resolveStatusIndex(node)] || 'indexed';
  if (dim === 'source') return node.source || 'unknown';
  if (dim === 'month') return node.month || 'unknown';
  if (dim === 'project') {
    if (metaKeySet) {
      if (node.projectId && metaKeySet.has(node.projectId)) return node.projectId;
      if (node.project && metaKeySet.has(node.project)) return node.project;
    }
    return node.projectId || node.project || 'unassigned';
  }
  return 'all';
}

function defaultLabelForDimension(dim, key, sampleNode) {
  if (dim === 'all') return '全部上下文';
  if (dim === 'status') return STATUS_LABELS[key] || key;
  if (dim === 'source') return sourceDisplay(key);
  if (dim === 'project') return sampleNode?.project || key;
  if (dim === 'month') return key === 'unknown' ? '未知月份' : key;
  return key;
}

/**
 * Rolling digit counter using pure data-digit attributes (zero inline styles).
 */
function updateRollText(host, text, reduced) {
  const str = String(text);
  if (reduced) {
    host.dataset.rollSig = '';
    host.textContent = str;
    return;
  }

  const chars = [...str];
  const sig = chars.map((c) => (c >= '0' && c <= '9' ? 'd' : `s${c}`)).join('|');
  const existingRoll = host.firstElementChild;

  if (existingRoll && existingRoll.classList.contains('roll') && host.dataset.rollSig === sig) {
    const sr = existingRoll.querySelector('.sr-only');
    if (sr) sr.textContent = str;
    const strips = existingRoll.querySelectorAll('.roll-strip');
    let di = 0;
    for (const ch of chars) {
      if (ch >= '0' && ch <= '9') {
        if (strips[di]) strips[di].dataset.digit = ch;
        di++;
      }
    }
    return;
  }

  const roll = document.createElement('span');
  roll.className = 'roll';

  const sr = document.createElement('span');
  sr.className = 'sr-only';
  sr.textContent = str;

  const visual = document.createElement('span');
  visual.className = 'roll-visual';
  visual.setAttribute('aria-hidden', 'true');

  const pendingStrips = [];
  let digitIdx = 0;

  for (const ch of chars) {
    if (ch < '0' || ch > '9') {
      const sym = document.createElement('span');
      sym.className = 'roll-sym';
      sym.textContent = ch;
      visual.append(sym);
      continue;
    }

    const wheel = document.createElement('span');
    wheel.className = 'roll-wheel';

    const strip = document.createElement('span');
    strip.className = 'roll-strip';
    strip.dataset.digit = '0';
    strip.dataset.idx = String(Math.min(6, digitIdx));
    digitIdx++;

    for (const d of DIGITS) {
      const cell = document.createElement('span');
      cell.textContent = d;
      strip.append(cell);
    }

    wheel.append(strip);
    visual.append(wheel);
    pendingStrips.push([strip, ch]);
  }

  roll.append(sr, visual);
  host.dataset.rollSig = sig;
  host.replaceChildren(roll);

  if (pendingStrips.length > 0 && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      for (const [strip, ch] of pendingStrips) {
        strip.dataset.digit = ch;
      }
    });
  } else {
    for (const [strip, ch] of pendingStrips) {
      strip.dataset.digit = ch;
    }
  }
}

function buildSegmentedBar(rowValue, maxValue, statusBreakdown) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'galaxy-bar');
  svg.setAttribute('viewBox', '0 0 100 5');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const track = document.createElementNS(SVG_NS, 'rect');
  track.setAttribute('x', '0');
  track.setAttribute('y', '0');
  track.setAttribute('width', '100');
  track.setAttribute('height', '5');
  track.setAttribute('rx', '2.5');
  track.setAttribute('class', 'galaxy-bar-track');
  svg.append(track);

  if (maxValue <= 0 || rowValue <= 0) return svg;

  const totalWidth = Math.max(4, Math.min(100, (rowValue / maxValue) * 100));
  const parts = STATUS_KEYS
    .map((key, idx) => ({ key, value: Number(statusBreakdown[idx]) || 0 }))
    .filter((p) => p.value > 0);

  if (parts.length === 0) return svg;

  const sumParts = parts.reduce((acc, p) => acc + p.value, 0) || 1;
  const gap = parts.length > 1 ? 0.9 : 0;
  const usable = Math.max(2, totalWidth - gap * (parts.length - 1));

  let cursor = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const isLast = i === parts.length - 1;
    const w = isLast
      ? Math.max(1.2, totalWidth - cursor)
      : Math.max(1.2, (p.value / sumParts) * usable);

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', cursor.toFixed(2));
    rect.setAttribute('y', '0');
    rect.setAttribute('width', Math.max(0.8, Math.min(w, 100 - cursor)).toFixed(2));
    rect.setAttribute('height', '5');
    rect.setAttribute('rx', '2');
    rect.setAttribute('class', `galaxy-bar-seg-${p.key}`);
    svg.append(rect);

    cursor += w + gap;
  }

  return svg;
}

export function createGalaxyView({ onExplore, onPack, onConnectSources }) {
  const els = {
    section: document.getElementById('galaxy'),
    toolbar: document.getElementById('galaxyToolbar'),
    tabs: document.getElementById('galaxyTabs'),
    stagePanel: document.getElementById('galaxyStagePanel'),
    workspace: document.getElementById('galaxyWorkspace'),
    stage: document.getElementById('galaxyStage'),
    canvas: document.getElementById('galaxyCanvas'),
    back: document.getElementById('galaxyBack'),
    hint: document.getElementById('galaxyHint'),
    zoomOut: document.getElementById('galaxyZoomOut'),
    zoomIn: document.getElementById('galaxyZoomIn'),
    reset: document.getElementById('galaxyReset'),
    card: document.getElementById('galaxyCard'),
    cardTitle: document.getElementById('galaxyCardTitle'),
    cardMeta: document.getElementById('galaxyCardMeta'),
    cardStatus: document.getElementById('galaxyCardStatus'),
    cardKind: document.getElementById('galaxyCardKind'),
    cardVolume: document.getElementById('galaxyCardVolume'),
    cardWeight: document.getElementById('galaxyCardWeight'),
    cardReason: document.getElementById('galaxyCardReason'),
    cardClose: document.getElementById('galaxyCardClose'),
    actionExplore: document.getElementById('galaxyActionExplore'),
    actionPack: document.getElementById('galaxyActionPack'),
    scope: document.getElementById('galaxyScope'),
    heroLabel: document.getElementById('galaxyHeroLabel'),
    heroCount: document.getElementById('galaxyHeroCount'),
    heroSub: document.getElementById('galaxyHeroSub'),
    kpiAdopted: document.getElementById('galaxyKpiAdopted'),
    kpiReview: document.getElementById('galaxyKpiReview'),
    kpiAttention: document.getElementById('galaxyKpiAttention'),
    breakdownTitle: document.getElementById('galaxyBreakdownTitle'),
    rows: document.getElementById('galaxyRows'),
    truncated: document.getElementById('galaxyTruncated'),
    empty: document.getElementById('galaxyEmpty'),
    connectSources: document.getElementById('galaxyConnectSources'),
    live: document.getElementById('galaxyLive'),
  };

  const tabButtons = [...els.tabs.querySelectorAll('[role="tab"]')];
  const sortButtons = [...els.section.querySelectorAll('.galaxy-sort button')];

  const reducedMedia = typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const schemeMedia = typeof matchMedia === 'function'
    ? matchMedia('(prefers-color-scheme: dark)')
    : null;

  let reducedMotion = Boolean(reducedMedia?.matches);
  let active = false;
  let payload = null;
  let loaded = false;
  let group = 'all';
  let sort = 'weight';
  let focusClusterIndex = -1;
  let focusClusterKey = null;
  let hoveredNode = null;
  let selectedNode = null;
  let selectedIndex = -1;
  let cardNode = null;
  let cardPointerInside = false;
  let hoverClearTimer = null;
  let rowHoverKey = null;
  let touched = false;

  const dimensionRowsCache = new Map();

  function readThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    const isDark = document.documentElement.dataset.theme === 'dark';
    return {
      bg: read('--stage-bg', isDark ? '#141619' : '#FFFFFF'),
      dots: [
        read('--tone-adopted', isDark ? '#34D399' : '#10B981'),
        read('--tone-indexed', isDark ? '#8A9099' : '#64748B'),
        read('--tone-review', isDark ? '#F59E0B' : '#D97706'),
        read('--tone-attention', isDark ? '#FB7185' : '#E11D48'),
      ],
      labelPrimary: read('--heading', isDark ? '#F3F4F6' : '#202123'),
      labelMuted: read('--muted', isDark ? '#9CA3AF' : '#646669'),
      ring: read('--heading', isDark ? '#F3F4F6' : '#202123'),
      accent: read('--tone-adopted', isDark ? '#34D399' : '#10B981'),
    };
  }

  function announce(text) {
    els.live.textContent = text;
  }

  function markInteracted() {
    if (touched) return;
    touched = true;
    els.hint.dataset.hidden = 'true';
  }

  function computeDimensionRows(dim) {
    if (dimensionRowsCache.has(dim)) return dimensionRowsCache.get(dim);
    const nodes = Array.isArray(payload?.nodes) ? payload.nodes : [];
    const metaList = Array.isArray(payload?.groups?.[dim]) ? payload.groups[dim] : null;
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

    const map = new Map();
    for (const node of nodes) {
      const key = nodeKeyForDimension(dim, node, metaKeySet);
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          label: metaLabels.get(key) || defaultLabelForDimension(dim, key, node),
          count: 0,
          weight: 0,
          bytes: 0,
          statusCounts: [0, 0, 0, 0],
          statusWeights: [0, 0, 0, 0],
        };
        map.set(key, row);
      }
      const stIdx = resolveStatusIndex(node);
      const w = Number(node.weight) || 0;
      const b = Number(node.bytes) || 0;
      row.count += 1;
      row.weight += w;
      row.bytes += b;
      row.statusCounts[stIdx] += 1;
      row.statusWeights[stIdx] += w;
    }

    const list = [...map.values()];
    if (dim === 'status') {
      list.sort((a, b) => STATUS_KEYS.indexOf(a.key) - STATUS_KEYS.indexOf(b.key));
    } else if (metaOrder.size > 0) {
      list.sort((a, b) => {
        const oa = metaOrder.has(a.key) ? metaOrder.get(a.key) : 9999;
        const ob = metaOrder.has(b.key) ? metaOrder.get(b.key) : 9999;
        return oa - ob || b.weight - a.weight;
      });
    } else {
      list.sort((a, b) => b.weight - a.weight || b.count - a.count);
    }

    dimensionRowsCache.set(dim, list);
    return list;
  }

  function currentFocusRow() {
    if (!payload || group === 'all' || !focusClusterKey) return null;
    const rows = computeDimensionRows(group);
    return rows.find((r) => r.key === focusClusterKey) || null;
  }

  function renderSummary() {
    if (!payload || !payload.nodes?.length) return;
    const focused = currentFocusRow();
    const s = payload.summary || {};

    if (focused) {
      els.scope.textContent = `${DIMENSION_META[group].label} · ${focused.label}`;
      els.heroLabel.textContent = '当前星团上下文';
      updateRollText(els.heroCount, formatCount(focused.count), reducedMotion);
      els.heroSub.textContent = `权重 ${formatCompactWeight(focused.weight)} · ${formatBytes(focused.bytes)}`;
      updateRollText(els.kpiAdopted, formatCount(focused.statusCounts[0]), reducedMotion);
      updateRollText(els.kpiReview, formatCount(focused.statusCounts[2]), reducedMotion);
      updateRollText(els.kpiAttention, formatCount(focused.statusCounts[3]), reducedMotion);
    } else {
      els.scope.textContent = group === 'all' ? '全部上下文' : `按${DIMENSION_META[group].label}聚类`;
      els.heroLabel.textContent = '已授权上下文';
      const totalCount = s.totalNodes ?? payload.nodes.length;
      const totalWeight = s.totalWeight ?? 0;
      const totalBytes = s.totalBytes ?? 0;
      updateRollText(els.heroCount, formatCount(totalCount), reducedMotion);
      els.heroSub.textContent = `权重 ${formatCompactWeight(totalWeight)} · ${formatBytes(totalBytes)}`;
      const sc = s.statusCounts || {};
      updateRollText(els.kpiAdopted, formatCount(sc.adopted ?? 0), reducedMotion);
      updateRollText(els.kpiReview, formatCount(sc.review ?? 0), reducedMotion);
      updateRollText(els.kpiAttention, formatCount(sc.attention ?? 0), reducedMotion);
    }

    if (payload.truncated) {
      els.truncated.hidden = false;
      els.truncated.textContent = `已展示高权重前 ${formatCount(payload.nodes.length)} / ${formatCount(payload.totalAvailable)} 项上下文`;
    } else {
      els.truncated.hidden = true;
      els.truncated.textContent = '';
    }
  }

  function applyHighlight() {
    if (!engine) return;
    const rowGroup = group === 'all' ? 'status' : group;
    if (rowHoverKey) {
      engine.setHighlight({ group: rowGroup, key: rowHoverKey });
    } else if (focusClusterKey && group !== 'all') {
      engine.setHighlight({ group, key: focusClusterKey });
    } else {
      engine.setHighlight(null);
    }
  }

  function renderBreakdown() {
    if (!payload || !payload.nodes?.length) {
      els.rows.replaceChildren();
      return;
    }

    const rowGroup = group === 'all' ? 'status' : group;
    els.breakdownTitle.textContent = DIMENSION_META[group].breakdownTitle;

    const baseRows = computeDimensionRows(rowGroup);
    const sorted = [...baseRows].sort((a, b) => {
      const diff = sort === 'weight' ? b.weight - a.weight : b.count - a.count;
      return diff || b.count - a.count || a.label.localeCompare(b.label);
    });

    const maxVal = sorted.reduce((m, r) => Math.max(m, sort === 'weight' ? r.weight : r.count), 0);
    const frag = document.createDocumentFragment();

    for (const row of sorted) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'galaxy-row';
      btn.dataset.key = row.key;
      const isFocused = group !== 'all' && focusClusterKey === row.key;
      btn.setAttribute('aria-pressed', String(isFocused));
      if (rowHoverKey === row.key) btn.dataset.lit = 'true';

      const primaryVal = sort === 'weight' ? row.weight : row.count;
      const primaryText = sort === 'weight' ? formatCompactWeight(row.weight) : formatCount(row.count);
      const secondaryParts = [
        sort === 'weight' ? `${formatCount(row.count)} 项` : `权重 ${formatCompactWeight(row.weight)}`,
        formatBytes(row.bytes),
      ];
      if (rowGroup !== 'status' && row.statusCounts[3] > 0) {
        secondaryParts.push(`${row.statusCounts[3]} 项需关注`);
      }

      btn.setAttribute(
        'aria-label',
        `${row.label}：${formatCount(row.count)} 项上下文，权重 ${formatCompactWeight(row.weight)}，${formatBytes(row.bytes)}。${group === 'all' ? '点击按状态聚类并聚焦' : isFocused ? '点击返回全局视图' : '点击飞入该星团'}`
      );

      const top = document.createElement('span');
      top.className = 'galaxy-row-top';

      const name = document.createElement('span');
      name.className = 'galaxy-row-name';
      name.textContent = row.label;

      const value = document.createElement('span');
      value.className = 'galaxy-row-value num';
      value.textContent = primaryText;

      top.append(name, value);

      const breakdownArr = sort === 'weight' ? row.statusWeights : row.statusCounts;
      const bar = buildSegmentedBar(primaryVal, maxVal, breakdownArr);

      const meta = document.createElement('span');
      meta.className = 'galaxy-row-meta num';
      meta.textContent = secondaryParts.join(' · ');

      btn.append(top, bar, meta);

      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        rowHoverKey = row.key;
        btn.dataset.lit = 'true';
        applyHighlight();
      });
      btn.addEventListener('pointerleave', () => {
        if (rowHoverKey === row.key) rowHoverKey = null;
        delete btn.dataset.lit;
        applyHighlight();
      });
      btn.addEventListener('focus', () => {
        rowHoverKey = row.key;
        applyHighlight();
      });
      btn.addEventListener('blur', () => {
        if (rowHoverKey === row.key) rowHoverKey = null;
        applyHighlight();
      });
      btn.addEventListener('click', () => {
        markInteracted();
        rowHoverKey = null;
        if (group === 'all') {
          chooseGroup('status', row.key);
          return;
        }
        if (focusClusterKey === row.key) {
          engine.resetView();
        } else {
          engine.focusCluster(row.key);
        }
      });

      li.append(btn);
      frag.append(li);
    }

    els.rows.replaceChildren(frag);
  }

  function syncRowPressedState() {
    for (const btn of els.rows.querySelectorAll('.galaxy-row')) {
      const pressed = group !== 'all' && focusClusterKey === btn.dataset.key;
      btn.setAttribute('aria-pressed', String(pressed));
    }
  }

  function populateCard(node, screenPos, pinned) {
    cardNode = node;
    const statusKey = STATUS_KEYS[resolveStatusIndex(node)] || 'indexed';
    const statusLabel = STATUS_LABELS[statusKey] || statusKey;
    const kindLabel = KIND_LABELS[node.kind] || node.kind || '上下文';
    const projectLabel = node.project || '未归属工程';
    const monthLabel = node.month && node.month !== 'unknown' ? node.month : '月份未知';

    els.card.dataset.tone = statusKey;
    els.card.dataset.pinned = String(Boolean(pinned));
    if (screenPos && Number.isFinite(screenPos.x) && Number.isFinite(screenPos.width) && screenPos.width > 0) {
      els.card.dataset.side = screenPos.x > screenPos.width * 0.54 ? 'left' : 'right';
    }

    els.cardTitle.textContent = node.label || projectLabel || node.id;
    els.cardMeta.textContent = `${sourceDisplay(node.source)} · ${projectLabel} · ${monthLabel}`;

    const swatch = document.createElement('span');
    swatch.className = 'galaxy-swatch';
    swatch.dataset.tone = statusKey;
    swatch.setAttribute('aria-hidden', 'true');
    els.cardStatus.replaceChildren(swatch, document.createTextNode(statusLabel));

    els.cardKind.textContent = kindLabel;
    els.cardVolume.textContent = `${formatCount(node.turns)} 轮 · ${formatBytes(node.bytes)}`;
    els.cardWeight.textContent = formatCompactWeight(node.weight);

    const reasonText = node.statusReason && REASON_LABELS[node.statusReason]
      ? REASON_LABELS[node.statusReason]
      : '';
    els.cardReason.textContent = reasonText;

    els.card.dataset.open = 'true';
  }

  function hideCard() {
    els.card.dataset.open = 'false';
    els.card.dataset.pinned = 'false';
  }

  function scheduleHoverHide() {
    clearTimeout(hoverClearTimer);
    hoverClearTimer = setTimeout(() => {
      if (!selectedNode && !hoveredNode && !cardPointerInside) {
        hideCard();
      }
    }, 260);
  }

  function dismissSelection() {
    clearTimeout(hoverClearTimer);
    selectedNode = null;
    selectedIndex = -1;
    hoveredNode = null;
    hideCard();
    engine.selectNode(-1);
  }

  function updateTabSelection(nextGroup) {
    for (const btn of tabButtons) {
      const isCurrent = btn.dataset.group === nextGroup;
      btn.setAttribute('aria-selected', String(isCurrent));
      btn.tabIndex = isCurrent ? 0 : -1;
    }
    els.stagePanel.setAttribute('aria-labelledby', `galaxy-tab-${nextGroup}`);
  }

  function chooseGroup(nextGroup, focusKeyOrIdx = -1) {
    if (!GROUP_KEYS.includes(nextGroup)) return;
    markInteracted();
    rowHoverKey = null;

    if (nextGroup === group) {
      if (focusKeyOrIdx !== -1 && focusKeyOrIdx !== null && focusKeyOrIdx !== undefined) {
        engine.focusCluster(focusKeyOrIdx);
      }
      return;
    }

    group = nextGroup;
    focusClusterIndex = -1;
    focusClusterKey = null;
    selectedNode = null;
    selectedIndex = -1;
    hoveredNode = null;
    hideCard();
    els.back.hidden = true;

    updateTabSelection(group);
    engine.selectNode(-1);
    engine.setGroup(group, focusKeyOrIdx);

    renderSummary();
    renderBreakdown();
    announce(group === 'all' ? '已切换为全部上下文星系视图' : `已按${DIMENSION_META[group].label}聚类`);
  }

  function stepNodeByWeight(dir) {
    const nodes = payload?.nodes || [];
    if (!nodes.length) return;
    const metaList = Array.isArray(payload?.groups?.[group]) ? payload.groups[group] : null;
    const metaKeySet = metaList ? new Set(metaList.map((m) => String(m.key))) : null;

    const indices = [];
    for (let i = 0; i < nodes.length; i++) {
      if (focusClusterKey && group !== 'all') {
        if (nodeKeyForDimension(group, nodes[i], metaKeySet) !== focusClusterKey) continue;
      }
      indices.push(i);
    }
    if (!indices.length) return;
    indices.sort((a, b) => (nodes[b].weight - nodes[a].weight) || (a - b));
    const at = indices.indexOf(selectedIndex);
    const nextIdx = at < 0
      ? (dir > 0 ? indices[0] : indices[indices.length - 1])
      : indices[Math.min(indices.length - 1, Math.max(0, at + dir))];

    engine.selectNode(nextIdx, { keyboard: true, panIntoView: true });
    const nd = nodes[nextIdx];
    if (nd) {
      announce(`${nd.label}，${sourceDisplay(nd.source)}，${STATUS_LABELS[STATUS_KEYS[resolveStatusIndex(nd)]]}`);
    }
  }

  const engine = new ContextGalaxyEngine(els.canvas, {
    group: 'all',
    palette: readThemePalette(),
    reducedMotion,
    drawLabels: true,
    autoBind: true,
    onHover(node, _index, screenPos) {
      hoveredNode = node || null;
      if (node) {
        clearTimeout(hoverClearTimer);
        if (!selectedNode) {
          populateCard(node, screenPos, false);
        }
      } else if (!selectedNode) {
        scheduleHoverHide();
      }
    },
    onSelect(node, index, screenPos) {
      clearTimeout(hoverClearTimer);
      selectedNode = node || null;
      selectedIndex = node ? index : -1;
      if (node) {
        markInteracted();
        populateCard(node, screenPos, true);
      } else {
        els.card.dataset.pinned = 'false';
        if (!hoveredNode && !cardPointerInside) {
          hideCard();
        }
      }
    },
    onFocusChange(cluster, clusterIndex) {
      focusClusterIndex = clusterIndex;
      focusClusterKey = cluster ? cluster.key : null;
      els.back.hidden = !cluster || group === 'all';
      renderSummary();
      syncRowPressedState();
      applyHighlight();
      if (cluster) {
        announce(`已聚焦星团 ${cluster.label}，共 ${formatCount(cluster.count)} 项上下文`);
      }
    },
    onGroupChange(nextGroup) {
      if (nextGroup !== group) {
        group = nextGroup;
        updateTabSelection(group);
        renderSummary();
        renderBreakdown();
      }
    },
    onViewChange({ zoomed }) {
      els.reset.disabled = !zoomed && focusClusterIndex < 0;
    },
    onInteract() {
      markInteracted();
    },
  });

  // Bind UI Controls
  for (const btn of tabButtons) {
    btn.addEventListener('click', () => chooseGroup(btn.dataset.group));
  }

  els.tabs.addEventListener('keydown', (e) => {
    const idx = GROUP_KEYS.indexOf(group);
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % GROUP_KEYS.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + GROUP_KEYS.length) % GROUP_KEYS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = GROUP_KEYS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    chooseGroup(GROUP_KEYS[next]);
    tabButtons[next]?.focus();
  });

  for (const btn of sortButtons) {
    btn.addEventListener('click', () => {
      const nextSort = btn.dataset.sort;
      if (!nextSort || nextSort === sort) return;
      sort = nextSort;
      for (const b of sortButtons) {
        b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
      }
      renderBreakdown();
    });
  }

  els.zoomIn.addEventListener('click', () => {
    markInteracted();
    engine.zoomIn(1.6);
  });

  els.zoomOut.addEventListener('click', () => {
    markInteracted();
    engine.zoomOut(1.6);
  });

  els.reset.addEventListener('click', () => {
    markInteracted();
    engine.resetView();
  });

  els.back.addEventListener('click', () => {
    markInteracted();
    engine.resetView();
  });

  els.card.addEventListener('pointerenter', () => {
    cardPointerInside = true;
    clearTimeout(hoverClearTimer);
  });

  els.card.addEventListener('pointerleave', () => {
    cardPointerInside = false;
    if (!selectedNode && !hoveredNode) {
      scheduleHoverHide();
    }
  });

  els.cardClose.addEventListener('click', () => {
    dismissSelection();
  });

  els.actionExplore.addEventListener('click', () => {
    if (!cardNode) return;
    const node = cardNode;
    dismissSelection();
    if (typeof onExplore === 'function') onExplore(node);
  });

  els.actionPack.addEventListener('click', () => {
    if (!cardNode) return;
    const node = cardNode;
    dismissSelection();
    if (typeof onPack === 'function') onPack(node);
  });

  els.connectSources.addEventListener('click', () => {
    if (typeof onConnectSources === 'function') onConnectSources();
  });

  els.stage.addEventListener('keydown', (e) => {
    if (e.target && e.target !== els.stage && e.target.closest('button')) return;
    const clusters = engine.getClusters();
    let handled = true;

    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && group !== 'all' && clusters.length > 1) {
      const ordered = [...clusters].sort((a, b) => b.weight - a.weight).map((c) => c.index);
      const at = ordered.indexOf(focusClusterIndex);
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const next = ordered[at < 0 ? (dir > 0 ? 0 : ordered.length - 1) : (at + dir + ordered.length) % ordered.length];
      dismissSelection();
      engine.focusCluster(next);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      stepNodeByWeight(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      stepNodeByWeight(-1);
    } else if (e.key === '+' || e.key === '=') {
      engine.zoomIn(1.6);
    } else if (e.key === '-' || e.key === '_') {
      engine.zoomOut(1.6);
    } else if (e.key === 'Escape' && selectedNode) {
      dismissSelection();
    } else if (e.key === 'Escape' || e.key === '0' || e.key === 'Home') {
      dismissSelection();
      engine.resetView();
    } else {
      handled = false;
    }

    if (handled) {
      e.preventDefault();
      markInteracted();
    }
  });

  // Theme & motion reactivity
  function syncTheme() {
    engine.setPalette(readThemePalette());
  }

  const themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (schemeMedia && typeof schemeMedia.addEventListener === 'function') {
    schemeMedia.addEventListener('change', syncTheme);
  }

  if (reducedMedia && typeof reducedMedia.addEventListener === 'function') {
    reducedMedia.addEventListener('change', (e) => {
      reducedMotion = e.matches;
      engine.setReducedMotion(reducedMotion);
    });
  }

  function setData(nextPayload) {
    payload = nextPayload || { nodes: [], groups: {}, summary: {} };
    loaded = true;
    dimensionRowsCache.clear();
    rowHoverKey = null;
    focusClusterIndex = -1;
    focusClusterKey = null;
    selectedNode = null;
    selectedIndex = -1;
    hoveredNode = null;
    hideCard();
    els.back.hidden = true;
    els.reset.disabled = true;

    const hasNodes = Array.isArray(payload.nodes) && payload.nodes.length > 0;
    els.empty.hidden = hasNodes;
    els.toolbar.hidden = !hasNodes;
    els.workspace.hidden = !hasNodes;

    if (!hasNodes) {
      engine.setData([], {});
      engine.setVisible(false);
      els.rows.replaceChildren();
      announce('当前尚无已授权的上下文数据');
      return;
    }

    syncTheme();
    engine.setData(payload);
    engine.setGroup(group, -1);
    renderSummary();
    renderBreakdown();

    if (active) {
      engine.setVisible(true);
      engine.resize();
    }
  }

  function setActive(isActive) {
    active = Boolean(isActive);
    const hasNodes = Boolean(payload?.nodes?.length);
    if (active && hasNodes) {
      syncTheme();
      engine.setVisible(true);
      engine.resize();
    } else {
      engine.setVisible(false);
    }
  }

  function invalidate() {
    loaded = false;
  }

  function clear() {
    loaded = false;
    setData({ nodes: [], groups: {}, summary: {} });
    loaded = false;
  }

  function isLoaded() {
    return loaded;
  }

  function destroy() {
    clearTimeout(hoverClearTimer);
    themeObserver.disconnect();
    engine.destroy();
  }

  return {
    setData,
    setActive,
    syncTheme,
    invalidate,
    clear,
    isLoaded,
    destroy,
    getEngine: () => engine,
  };
}
