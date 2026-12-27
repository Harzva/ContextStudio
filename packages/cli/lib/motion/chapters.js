// The renderer and the sound designer use the same local entrance times.
function accents(id) {
  const steps = (n, gap, start = 0.56) => Array.from({ length: n }, (_, i) => start + i * gap);
  switch (id) {
    case 'agents':
      return agentTiming(D.agents.length).arrivals;
    case 'projects':
      return steps(Math.max(projectRows().length || D.portfolio.distribution?.length || 1, 1), 0.31, 0.8);
    case 'clock':
      return steps(24, 0.092, 0.56);
    case 'lengths':
      return steps(4, 0.41, 0.55);
    case 'heat':
      return steps(12, 0.199, 0.45);
    case 'radar':
      return steps(8, 0.249, 0.56);
    case 'topics':
      return steps(Math.max(D.focus.intents.length, D.focus.topics.length), 0.41, 0.66);
    case 'terms':
      return steps(D.focus.words.length, 0.181, 0.42);
    case 'models':
      return steps(Math.max(D.usage.families.length, 1), 0.255, 0.62);
    case 'album':
      return steps(pictures.length, 2.3, 0.36);
    default:
      return [];
  }
}
function pageTitle(title, sub) {
  paper();
  hdr();
  const a = out(prog(t, 0.028, 0.38));
  fade(a, () => {
    txt(title, 360, 196 + 38 * (1 - a), 56, INK, 850, 'center', 610);
    if (sub) txt(sub, 360, 282 + 22 * (1 - a), 28, ASH, 580, 'center', 608);
  });
}
function polar(x, y, r, angle) {
  return [x + r * Math.sin(angle), y - r * Math.cos(angle)];
}
function arc(x, y, r, start, end, width, col) {
  if (end <= start) return;
  c.beginPath();
  c.arc(x, y, r, start - Math.PI / 2, end - Math.PI / 2);
  c.lineWidth = width;
  c.strokeStyle = col;
  c.stroke();
}
function pct(x, n) {
  if (!n || !x) return '0%';
  if (x === n) return '100%';
  const value = (100 * x) / n;
  // Avoid implying that a small but present category is absent.
  if (value < 0.5 || value >= 99.5) {
    const precise = value.toFixed(2);
    if (precise === '0.00') return '<0.01%';
    if (precise === '100.00') return '>99.99%';
    return precise + '%';
  }
  return Math.round(value) + '%';
}
function accentStamp(label, at, width = 440, y = 1095) {
  const k = spring(t, at, 0.43);
  drawAt(360, y, -0.032, k, k, () => cap(label, 0, 0, width, RED, INK, 30));
  burst(at, 360, y, 190, [INK, RED, ASH], 13, 0.48);
}
const movieMarks = new Map();
function drawBrand(name, left, center, size, at) {
  const image = movieMarks.get(name);
  if (!image) return;
  // Use the same entrance clock as the counter and its sound.
  const edge = size * (0.72 + 0.28 * spring(t, at, 0.36));
  c.drawImage(image, left + (size - edge) / 2, center - edge / 2, edge, edge);
}
// The wall uses the whole supported roster, but only recorded agents can
// light up. Inactive positions never load an image or contribute a count.
function agentSlot(i, count) {
  if (count <= 3) {
    if (i < count)
      return { x: 360 + (i - (count - 1) / 2) * (count === 2 ? 294 : 208),
        y: 442, size: count === 1 ? 158 : count === 2 ? 136 : 106 };
    const off = i - count;
    return { x: 126 + (off % 4) * 156, y: 746 + Math.floor(off / 4) * 88, size: 28 };
  }
  return { x: 148 + (i % 3) * 212, y: 367 + Math.floor(i / 3) * 145, size: 58 };
}

// A ballistic flight followed by two shorter rebounds. Evaluate at absolute
// frame time so seeking, live preview and both export frame rates agree.
function agentHop(age, height, duration) {
  if (reduced || age < 0) return 0;
  for (let i = 0; i < 3; i++) {
    if (age < duration) {
      const p = age / duration;
      return height * 4 * p * (1 - p);
    }
    age -= duration;
    duration *= 0.54;
    height *= 0.54 ** 2;
  }
  return 0;
}

function agentWall(agents, timing, opacity) {
  if (opacity <= 0) return;
  const { lights } = timing;
  const big = agents.length <= 3;
  const on = lights.filter((at) => t >= at).length;
  const values = agents.map(({ count }, i) =>
    t < lights[i] ? 0 : Math.max(1, Math.round(count * out(prog(t, lights[i], 0.42)))),
  );
  const total = values.reduce((sum, n) => sum + n, 0);
  const unlit = movieAgentNames.filter((name) => !agents.some((a) => a.name === name));
  fade(opacity, () => {
    const last = lights[on - 1];
    const pop = !reduced && on ? 1 + 0.13 * pulse(t, last, 0.18) : 1;
    txt('已点亮', 153, 273, 29, ASH, 640, 'right', 106);
    drawAt(204, 272, 0, pop, pop, () => txt(on, 0, 0, 63, RED, 870, 'center', 78));
    txt('/ ' + movieAgentNames.length + ' 种', 250, 273, 28, ASH, 650, 'left', 113);
    line(381, 255, 381, 290, RULE, 2);
    txt(num(total), 543, 273, 40, INK, 810, 'right', 146);
    txt('次输入', 555, 273, 27, ASH, 620, 'left', 116);
    if (big) line(58, 678, 662, 678, RULE, 2);
    for (let i = 0; i < movieAgentNames.length; i++) {
      const { x, y, size } = agentSlot(i, agents.length);
      const row = agents[i];
      const label = row?.name ?? unlit[i - agents.length];
      const large = big && !!row;
      const nameY = y + (large ? 113 : big ? 33 : 46);
      const max = large ? (agents.length <= 2 ? 266 : 198) : big ? 148 : 198;
      const lit = i < on;
      if (!lit) {
        const radius = size * 0.4;
        arc(x, y, radius, 0, TAU, large ? 3 : 2, RULE);
        dot(x, y, radius * 0.19, RULE);
      }
      const alpha = row && !reduced ? 1 - smooth(t, timing.landings[i] - 0.95, 0.22) : 1;
      fade(alpha, () => {
        txt(label, x, nameY, large ? 32 : big ? 20 : 23, lit ? INK : '#858d95',
          lit ? 760 : 520, 'center', max);
        if (lit) {
          const v = values[i];
          const scale = reduced ? 1 : spring(t, lights[i], 0.32);
          drawAt(x, nameY + (large ? 61 : 29), 0, scale, scale, () => {
            txt(num(v) + ' 次', 0, 0, large ? 42 : 25, RED, 770, 'center', max);
          });
        }
      });
    }
    bottom('只点亮这一年有输入记录的智能体。');
  });
}

// The very same images travel from the wall to the ranking. A missing
// graphic gets a light at its named position, never a fabricated logo.
function flyingAgent(row, i, timing, destX, destY, destSize) {
  const at = timing.lights[i];
  if (t < at) return;
  const { x, y, size } = agentSlot(i, timing.lights.length);
  const image = movieMarks.get(row.name);
  const age = t - at;
  const big = size > 80;
  const land = timing.landings[i];
  const flight = reduced ? Number(t >= timing.wall) : smooth(t, land - 0.72, 0.72);
  const hop = agentHop(age, big ? 64 : i < 3 ? 29 : 18, 0.38) +
    agentHop(t - timing.wall + 1.32 - i * 0.013, big ? 39 : 15, 0.32);
  const lift = (1 - flight) * hop + agentHop(t - land, destSize * 0.32, 0.21);
  const arcProgress = Math.sin(Math.PI * flight);
  const px = mix(x, destX, flight) + arcProgress * (i % 2 ? 24 : -22);
  const py = mix(y, destY, flight) - lift - arcProgress * (i % 2 ? 46 : 70);
  const radius = size * 0.53;
  const k = reduced ? 1 : spring(t, at, 0.33);
  // Pull back in mid-flight so neighbouring marks have room to cross.
  const edge = mix(size, destSize, flight) * k * (1 - 0.74 * arcProgress);
  if (flight < 1 && !reduced) {
    const ring = prog(t, at, 0.43);
    fade((1 - ring) ** 2, () => arc(x, y, radius * (0.75 + ring * 0.75), 0, TAU, 3, RED));
    burst(at, x, y - 13, radius * 1.35, [RED, INK, VERMILION], big ? 9 : 5, 0.39, i * 9);
  }
  if (image) {
    c.drawImage(image, px - edge / 2, py - edge / 2, edge, edge);
  } else {
    fade(1 - flight, () => {
      dot(px, py, edge * 0.22, RED);
      dot(px, py, edge * 0.095, PAPER);
    });
  }
}

function agentScene() {
  const agents = D.agents,
    n = agents.length,
    lead = agents[0],
    pair = n > 7,
    rows = pair ? Math.ceil(n / 2) : n;
  const timing = agentTiming(n);
  const start = timing.arrivals;
  const ranking = reduced ? Number(t >= timing.wall) : smooth(t, timing.wall, 0.27);
  const wall = reduced ? 1 - ranking : 1 - smooth(t, timing.wall - 0.56, 0.22);
  pageTitle('这一年，和谁一起做事？');
  agentWall(agents, timing, wall * out(prog(t, 0.12, 0.35)));
  fade(ranking, () => txt(n + ' 种智能体 · 按输入次数排列', 360, 282, 28, ASH, 580, 'center', 608));
  const rise = reduced ? ranking : spring(t, timing.wall + 0.14, 0.56);
  drawAt(360, 435, 0, rise, rise, () => {
    orbit(0, 0, 237, 69, -0.214, t * 2, RED, 11);
    orbit(0, 0, 216, 78, 0.233, 2 - t * 2, ASH, 8);
    cat(0, -6 + 7 * Math.sin(t * 3), 197, 'megaphone', 0.08 * Math.cos(2 * t), 'happy');
    star(248, -60, 18, RED, t * 0.37);
    star(-226, 46, 13, INK, -t * 0.41);
  });
  // Keep one baseline and scale for every bar, even in a partial icon set.
  const showMarks = agents.some(({ name }) => movieMarks.has(name));
  const spacious = n <= 3;
  const gap = Math.min(n === 2 ? 196 : spacious ? 166 : 112, 505 / rows);
  const y0 = (n < 3 ? 552 : 575) + (500 - (rows - 1) * gap) / 2;
  agents.forEach(({ name, count }, i) => {
    const x = pair ? 38 + 332 * Math.floor(i / rows) : 58;
    const y = y0 + (i % rows) * gap;
    const w = pair ? 312 : 604;
    const k = reduced ? ranking : out(prog(t, start[i], 0.46)),
      hi = i === 0;
    const size = spacious ? 89 : pair ? Math.min(43, gap - 9) : Math.min(62, gap - 12);
    flyingAgent(agents[i], i, timing, x + size / 2, y + (spacious ? 8 : -6), size);
    fade(k, () => {
      const dy = y + (reduced ? 0 : 18 * (1 - k));
      const inset = showMarks ? size + (spacious ? 22 : pair ? 10 : 16) : 0;
      const left = x + inset,
        span = w - inset;
      const baseline = dy - (spacious ? 22 : 11);
      const numberWidth = pair ? 78 : spacious ? 174 : 159;
      txt(
        name,
        left,
        baseline,
        spacious ? 38 : pair ? 26 : 32,
        hi ? RED : INK,
        hi ? 830 : 675,
        'left',
        span - numberWidth - 10,
      );
      txt(
        num(count * k),
        x + w,
        baseline,
        spacious ? 39 : pair ? 25 : 31,
        hi ? RED : ASH,
        755,
        'right',
        numberWidth,
      );
      const bar = dy + (spacious ? 11 : 12);
      const thickness = spacious ? 9 : 6;
      rr(left, bar, span, thickness, 3, RULE);
      rr(left, bar, Math.max(4, (span * count) / lead.count) * k, thickness, 3, hi ? RED : INK);
      if (spacious) {
        fade(out(prog(t, start[i] + 0.18, 0.29)), () => {
          txt('占全年输入 ' + pct(count, D.total), left, dy + 48, 25, ASH, 570, 'left', span);
        });
      }
    });
  });
  const win = start.at(-1) + 0.62;
  const stamp = spacious
    ? '年度搭档  ·  ' + lead.name
    : lead.name + '  ·  ' + pct(lead.count, D.total) + ' 的输入';
  accentStamp(stamp, win, 482, 1120);
  fade(ranking, () => bottom('只统计这一年有输入记录的智能体。'));
}
function folderIcon(x, y, z, color) {
  drawAt(x, y, 0, z, z, () => {
    path(
      [
        [-46, -28],
        [-14, -28],
        [-2, -17],
        [45, -17],
        [45, 32],
        [-46, 32],
      ],
      color,
    );
    rr(-45, -9, 95, 42, 6, PAPER, 3, color);
    line(-29, 6, -1, 6, color, 4);
  });
}
function projectRows() {
  return D.portfolio.named && cut.includeProjects !== false ? D.portfolio.rows : [];
}
// Size the name against the final number so it stays still as the counter rolls.
const projectCaptions = new WeakMap();
function projectCaption(row) {
  if (projectCaptions.has(row)) return projectCaptions.get(row);
  c.font = '785 34px ' + latin;
  const width = Math.min(492, 574 - Math.min(159, c.measureText(num(row.inputs)).width));
  const { name } = row;
  c.font = '735 34px ' + latin;
  let lines = [name];
  if (c.measureText(name).width > width * 1.2) {
    c.font = '735 28px ' + latin;
    let cost = Infinity;
    for (let i = 1; i < name.length; i++) {
      const a = name.slice(0, i),
        b = name.slice(i);
      const size = Math.max(c.measureText(a).width, c.measureText(b).width);
      // Prefer word breaks. Keep each separator and the entire original name.
      const penalty = /[_. -]$/.test(a) ? 0 : 52;
      if (size + penalty < cost) {
        cost = size + penalty;
        lines = [a, b];
      }
    }
  }
  const layout = { width, lines };
  projectCaptions.set(row, layout);
  return layout;
}
function projectScene() {
  const { count, distribution } = D.portfolio,
    rows = projectRows(),
    named = rows.length > 0,
    starts = accents('projects');
  pageTitle(
    named ? '这一年，我做过什么？' : '这一年，做得有多深？',
    named ? '我的几个代表项目' : distribution ? '按每个工程的输入次数分组' : '这一年留下的工程足迹',
  );
  const k = spring(t, 0.31, 0.51);
  drawAt(360, 436, 0, k, k, () => {
    folderIcon(-219, -4, 1.28, RED);
    txt(num(count * out(prog(t, 0.3, 0.84))), 24, -3, 110, INK, 880, 'center', 291);
    txt('条工程记录', 236, 20, 28, INK, 720, 'center', 158);
  });
  line(52, 529, 668, 529, INK, 3);
  if (!named) {
    if (distribution) {
      txt('每个工程的输入次数', 58, 578, 24, ASH, 640, 'left');
      txt('工程记录数', 658, 578, 24, ASH, 640, 'right');
      const labels = ['1 次', '2 – 9 次', '10 – 49 次', '至少 50 次'];
      const high = Math.max(...distribution),
        best = distribution.indexOf(high);
      distribution.forEach((n, i) => {
        const at = starts[i],
          y = 670 + 106 * i,
          col = i === best ? RED : INK;
        const e = out(prog(t, at, 0.54));
        fade(e, () => {
          txt(labels[i], 57, y - 13, 33, col, 735, 'left');
          txt(num(n * e), 658, y - 13, 34, col, 785, 'right');
          rr(57, y + 15, 600, 9, 4, RULE);
          if (n) rr(57, y + 15, Math.max(3, (600 * n) / high) * e, 9, 4, col);
        });
      });
      accentStamp(
        '输入至少 10 次的工程  ·  ' + num(distribution[2] + distribution[3]) + ' 条',
        starts[3] + 0.7,
        534,
        1115,
      );
      bottom('同一项目可能对应多条工程记录。');
    } else {
      cat(360, 778 + 13 * Math.sin(2 * t), 294, 'toolbox', 0.08 * Math.sin(t * 2));
      const show = out(prog(t, starts[0], 0.51));
      fade(show, () => {
        txt(num(D.total * show) + ' 次输入', 360, 1008, 50, INK, 820);
        txt(num(D.sessions) + ' 场对话  ·  ' + num(D.days) + ' 个活跃日', 360, 1096, 30, ASH, 660);
      });
      bottom('这份年报只展示工程总数。');
    }
    return;
  }
  txt('工程名称', 58, 578, 24, ASH, 640, 'left');
  txt('输入次数', 658, 578, 24, ASH, 640, 'right');
  const step = Math.min(107, 504 / Math.max(1, rows.length));
  rows.forEach((r, i) => {
    const y = 633 + (477 - step * rows.length) / 2 + step * (i + 0.5);
    const e = spring(t, starts[i], 0.44);
    const col = i ? INK : RED;
    fade(e, () => {
      const x = 56 - 58 * (1 - e);
      const { width, lines } = projectCaption(r);
      if (lines.length === 1) txt(lines[0], x, y - 13, 34, col, 735, 'left', width);
      else {
        txt(lines[0], x, y - 31, 28, col, 735, 'left', width);
        txt(lines[1], x, y - 1, 28, col, 735, 'left', width);
      }
      txt(num(r.inputs * out(prog(t, starts[i], 0.53))), 656, y - 13, 34, col, 785, 'right', 159);
      rr(57, y + 21, 598, 6, 3, RULE);
      rr(57, y + 21, ((598 * r.inputs) / rows[0].inputs) * out(prog(t, starts[i], 0.63)), 6, 3, col);
    });
  });
  bottom('仅显示工程短名，按输入次数排序。');
}
function clockScene() {
  const h = D.hours,
    top = Math.max(...h),
    win = h.indexOf(top),
    times = accents('clock');
  const center = 665,
    angle = TAU / 24;
  pageTitle('每天几点最忙？', '把每个小时的输入，放回钟面。');
  for (let i = 0; i < 24; i++) {
    const k = out(prog(t, times[i], 0.52)),
      a = i * angle;
    const point = (r) => polar(360, center, r, a);
    line(...point(143), ...point(256), RULE, 1.6);
    const high = i === win,
      col = high ? RED : INK;
    if (h[i] && k) line(...point(145), ...point(145 + (108 * k * h[i]) / top), col, high ? 24 : 16);
    if (i % 3 === 0) txt(pad(i), ...point(287), 26, high ? RED : INK, high ? 800 : 630);
    else dot(...point(278), 2.6, ASH);
  }
  const p = out(prog(t, 0.42, 2.66)),
    pointer = angle * (win + 24) * p;
  oval(360, center, 130, 130, PAPER, 2.4, INK);
  for (let i = 0; i < 60; i++) dot(...polar(360, center, 117, (TAU * i) / 60), i % 5 === 0 ? 3 : 1.3, ASH);
  line(...polar(360, center, -16, pointer), ...polar(360, center, 88, pointer), RED, 7);
  dot(360, center, 9, INK);
  const k = spring(t, 2.83, 0.39);
  drawAt(360, center, 0.016, k, k, () => {
    dot(0, 0, 106, PAPER);
    txt(pad(win) + ':00', 0, -20, 52, RED, 840);
    txt(num(top) + ' 次', 0, 37, 29, INK, 670);
  });
  burst(2.84, ...polar(360, center, 245, win * angle), 79, [RED, INK, ASH], 9, 0.49);
  accentStamp(pad(win) + ':00 – ' + pad(win + 1) + ':00  最活跃', 2.94, 491, 1067);
  const night = h.slice(0, 5).reduce((a, b) => a + b, 0) + h[23];
  bottom('深夜 23 点到清晨 5 点，留下了 ' + num(night) + ' 次输入。');
}
function heatScene() {
  pageTitle('把一年摊开看', '每格是一天，颜色越深，输入越多。');
  const times = accents('heat');
  const counts = Array(366).fill(0);
  D.active.forEach((e) => (counts[e.day] = e.n));
  let offset = 0;
  for (let m = 0; m < 12; m++) {
    const days = new Date(Date.UTC(D.year, m + 1, 0)).getUTCDate();
    const weekday = (new Date(Date.UTC(D.year, m, 1)).getUTCDay() + 6) % 7;
    const u = spring(t, times[m], 0.42),
      x = 151 + 209 * (m % 3),
      y = 397 + 177 * Math.floor(m / 3);
    drawAt(x, y, 0, u, u, () => {
      txt(m + 1 + ' 月', -77, -63, 24, D.months[m] ? INK : ASH, 705, 'left');
      for (let day = 0; day < days; day++) {
        const i = day + weekday,
          n = counts[day + offset];
        const x = -76 + 22 * (i % 7),
          y = -37 + 19 * Math.floor(i / 7);
        const reveal = t > times[m] + day * 0.012;
        rr(x, y, 18, 15, 3, n && reveal ? dayColor(n) : SOFT);
        if (n && offset + day === peakDay.day) rr(x - 1, y - 1, 20, 17, 4, null, 2, INK);
      }
    });
    offset += days;
  }
  accentStamp('连续活跃最久的 ' + num(D.streak) + ' 天', 3.12, 458, 1089);
  bottom('这一年，共有 ' + num(D.days) + ' 天留下输入。');
}
function lengthScene() {
  pageTitle('有多少对话聊得很深？', '每场对话按我的输入次数分组。');
  const labels = ['只有 1 轮', '2 – 5 轮', '6 – 20 轮', '超过 20 轮'],
    times = accents('lengths');
  const cols = [INK, '#78818a', '#dea298', RED];
  let a = 0;
  const y = 560;
  for (let i = 0; i < 4; i++) {
    const n = D.depth[i],
      length = (n / D.sessions) * TAU,
      p = out(prog(t, times[i], 0.58));
    c.save();
    c.lineCap = 'butt';
    if (n) arc(360, y, 180, a, a + Math.max(0.002, length - 0.017) * p, 67, cols[i]);
    c.restore();
    const row = 853 + i * 77;
    fade(p, () => {
      dot(88, row, 11, cols[i]);
      txt(labels[i], 120, row, 31, INK, 640, 'left');
      txt(num(n * p) + ' 场', 501, row, 33, INK, 780, 'right', 184);
      txt(pct(n, D.sessions), 642, row, 27, ASH, 680, 'right', 120);
    });
    a += length;
  }
  txt(num(D.sessions * out(prog(t, 0.39, 1.18))), 360, y - 18, 66, INK, 850, 'center', 250);
  txt('场对话', 360, y + 45, 27, ASH, 620);
  burst(times[3] + 0.31, 480, 414, 90);
  bottom('最长的一场，我输入了 ' + num(D.longest) + ' 次。');
}
function topicScene() {
  pageTitle('我最常让 AI 做什么？', '同一条输入可以同时命中多个分类。');
  const draw = (rows, name, top, col) => {
    const times = accents('topics');
    txt(name, 54, top, 30, INK, 750, 'left');
    line(52, top + 36, 668, top + 36, INK, 2);
    const step = Math.min(87, 322 / rows.length);
    rows.forEach((r, i) => {
      const k = out(prog(t, times[i] + (top > 600 ? 0.15 : 0), 0.51));
      const y = top + 50 + step * (i + 0.5);
      const width = (271 * r.count) / rows[0].count;
      fade(k, () => {
        txt(r.name, 55, y, 27, i === 0 ? col : INK, 700, 'left', 192);
        rr(267, y - 9, 271, 18, 4, SOFT);
        rr(267, y - 9, k * width, 18, 4, i === 0 ? col : '#8c9399');
        txt(num(k * r.count), 663, y, 28, i === 0 ? col : INK, 745, 'right', 115);
      });
    });
  };
  draw(D.focus.intents, '常做的事', 362, RED);
  draw(D.focus.topics, '聊到的话题', 779, RED);
  bottom('统计固定词表的命中次数，最多展示前五项。');
}
function radarScene() {
  const rows = D.focus.radar,
    max = Math.max(...rows.map((x) => x.count)),
    times = accents('radar');
  pageTitle('这一年，我在关注什么？', '八个方向，看看话题落在哪里。');
  const p = (i, r) => polar(360, 677, r, (TAU * i) / 8);
  for (let j = 1; j <= 4; j++) {
    const poly = rows.map((_, i) => p(i, j * 55));
    path([...poly, poly[0]], null, j === 4 ? 2.5 : 2, j === 4 ? ASH : RULE);
  }
  const pts = rows.map(({ count, name }, i) => {
    line(...p(i, 0), ...p(i, 220), RULE, 1.5);
    const s = spring(t, times[i], 0.54);
    const [x, y] = p(i, 283);
    const k = out(prog(t, times[i], 0.38));
    fade(k, () => {
      txt(name, x, y - 15, 26, INK, 700, 'center', 132);
      txt(num(count * k), x, y + 19, 27, count === max ? RED : ASH, 760, 'center', 130);
    });
    return p(i, ((220 * count) / max) * s);
  });
  path([...pts, pts[0]], '#eb4a332b', 4, RED);
  pts.forEach((pt, i) => dot(...pt, 7 * spring(t, times[i], 0.41), RED));
  accentStamp('提到最多的方向是「' + rows.find((r) => r.count === max).name + '」', 2.92, 532, 1092);
  bottom('按提及次数绘制，外圈代表最高频次。');
}
function wordScene() {
  pageTitle('经常打出的那些词', '关键词按出现的输入条数排序。');
  const rows = D.focus.words,
    times = accents('terms');
  const top = rows[0];
  const k = spring(t, times[0], 0.5);
  drawAt(360, 455, -0.04, k, k, () => {
    txt(top.name, 0, -17, 120, RED, 900, 'center', 548);
    txt(num(top.count) + ' 条输入', 0, 86, 32, INK, 750);
    star(-272, -94, 22, INK, 0.26 + t * 0.33);
    star(276, 53, 16, RED, 0.73);
  });
  burst(0.71, 360, 451, 260, [INK, RED, ASH], 20, 0.66);
  rows.slice(1).forEach((item, i) => {
    const row = Math.floor(i / 3),
      col = i % 3;
    const remaining = Math.min(3, rows.length - 1 - row * 3);
    const x = 360 + (col - (remaining - 1) * 0.5) * 202;
    const y = 663 + row * 99 + Math.sin(3 * t + i) * 4;
    const k = spring(t, times[i + 1], 0.36);
    drawAt(x, y, 0.1 * (rand(i + 9) - 0.5), k, k, () => {
      const ink = i % 5 === 0 ? RED : i % 3 ? INK : ASH;
      txt(item.name, 0, -12, 44 - 1.05 * i, ink, 760, 'center', 172);
      txt(num(item.count), 0, 28, 22, ASH, 580);
    });
  });
  if (rows.length < 5) cat(360, 980, 256, 'artist', 0.09 * Math.cos(3 * t));
  bottom('同一条输入里，每个关键词只记一次。');
}
function usageScene() {
  const { modelSessions, families, tokens, tokenSessions } = D.usage;
  const times = accents('models');
  pageTitle(
    '哪些模型留下了记录？',
    families.length ? '有模型记录的对话共 ' + num(modelSessions) + ' 场' : '这里只统计有用量记录的对话。',
  );
  const y0 = families.length < 4 ? 492 : 381;
  const left = families.some(({ name }) => movieMarks.has(name)) ? 116 : 56;
  families.forEach((r, i) => {
    const y = y0 + i * Math.min(97, 502 / families.length);
    const rise = out(prog(t, times[i], 0.59));
    fade(rise, () => {
      drawBrand(r.name, 55, y, 46, times[i]);
      txt(r.name, left, y, 31, i ? INK : RED, 750, 'left', 274 - left);
      rr(293, y - 12, 231, 24, 4, RULE);
      rr(293, y - 12, (rise * 231 * r.count) / families[0].count, 24, 4, i ? ASH : RED);
      txt(num(rise * r.count) + ' 场', 660, y, 30, INK, 700, 'right', 124);
    });
  });
  if (!families.length) cat(360, 583, 328, 'reading', 0.06 * Math.sin(t * 3));
  const k = spring(t, 2.61, 0.54);
  drawAt(360, 1022, 0, k, k, () => {
    line(-292, -99, 292, -99, INK, 3);
    txt(tokens ? num(tokens) : num(modelSessions), 0, -17, 67, RED, 860, 'center', 591);
    txt(
      tokens ? '已记录的 Token  ·  覆盖 ' + num(tokenSessions) + ' 场对话' : '场对话记录了模型名称',
      0,
      60,
      27,
      INK,
      640,
      'center',
      603,
    );
  });
  bottom('仅含有记录的部分，同一场可使用多个模型。');
}
function albumScene() {
  const cue = accents('album'),
    n = pictures.length;
  pageTitle('把作品也装进这一年', '从一个想法，做到看得见。');
  if (!n) return;
  let index = 0;
  while (index + 1 < n && t > cue[index + 1] - 0.16) index++;
  for (let i = Math.max(index - 1, 0); i <= index; i++) {
    const local = t - cue[i] + 0.16,
      p = spring(local, 0, 0.58),
      exit = i === index ? 0 : out(prog(t, cue[index] - 0.16, 0.45));
    if (exit >= 1) continue;
    const img = pictures[i],
      scale = Math.min(547 / img.naturalWidth, 622 / img.naturalHeight);
    const w = img.naturalWidth * scale,
      h = img.naturalHeight * scale;
    const angle = (i % 2 ? 0.025 : -0.03) * (1 - exit);
    drawAt(360 + 755 * (1 - p) - 833 * exit, 678 + 83 * (1 - p), angle + 0.066 * (1 - p), 1, 1, () => {
      const height = Math.max(392, h + 105);
      rr(-298, -height / 2, 596, height, 12, PAPER, 3, INK);
      const y = -height / 2 + 22;
      c.drawImage(img, -w / 2, y + (height - 105 - h) / 2, w, h);
      line(-268, height / 2 - 63, 268, height / 2 - 63, RULE, 2);
      txt(cut.labels[i] || D.year + '  ·  作品记录', -269, height / 2 - 29, 27, INK, 700, 'left', 391);
      txt(pad(i + 1) + '  /  ' + pad(n), 268, height / 2 - 29, 25, INK, 730, 'right');
      rr(-74, -height / 2 - 12, 148, 25, 3, RED);
    });
    burst(cue[i] + 0.13, 569, 361, 122, [RED, INK, ASH], 9, 0.45);
  }
  for (let i = 0; i < n; i++)
    dot(360 + (i - (n - 1) / 2) * 29, 1124, i === index ? 8 : 5, i === index ? RED : RULE);
  bottom((D.byline || '我') + '的作品相册');
}
