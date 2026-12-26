// The 32-second composition has local cue times. Each chapter can now
// move independently without changing the choreography inside it.
let montage,
  starts,
  names,
  calendarIndex,
  calendarOffset,
  pictures = [],
  localTime = 0,
  still = false;
function setMontage(settings) {
  montage = moviePlan(D, settings);
  S.duration = montage.duration;
  starts = montage.chapters.map((ch) => ch.start).concat(S.duration);
  names = montage.chapters.map((ch) => ch.name);
  calendarIndex = montage.chapters.findIndex((ch) => ch.id === 'calendar');
  calendarOffset = calendarIndex < 0 ? 0 : starts[calendarIndex] - 7.8;
}
setMontage(cut);
const timeMarks = S.calendar;
const peakValue = Math.max(...D.active.map((row) => row.n));
const peakIndex = D.active.findIndex((row) => row.n === peakValue),
  peakT = timeMarks[peakIndex];
const peakDay = D.active[peakIndex];
const pad = (v) => String(v).padStart(2, '0');
const shortDate = (day) => Number(day.date.slice(5, 7)) + ' 月 ' + Number(day.date.slice(8)) + ' 日';
let manual = null,
  dayHits = [],
  reduced = false;
// One clock for data, particles, camera movement, and sound.
const cv = document.querySelector('#film');
const canvas = cv;
const c = canvas.getContext('2d', { alpha: false });
const TAU = 2 * Math.PI,
  W = 720,
  H = 1280;
const INK = '#16191c',
  PAPER = '#ffffff',
  RED = '#c93823',
  VERMILION = '#e5452b',
  ASH = '#59616a',
  RULE = '#dce0e3',
  SOFT = '#f5f6f6';
let meter = 0;
const face = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif',
  latin = '"Helvetica Neue",Arial,' + face;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
  prog = (t, b, d) => clamp((t - b) / d),
  mix = (a, b, x) => a + (b - a) * x;
const out = (x) => 1 - (1 - clamp(x)) ** 3,
  ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x)),
  smooth = (t, a, d) => ease(prog(t, a, d));
const spring = (t, b, d = 0.42, amount = 1) => {
  let x = prog(t, b, d);
  if (x === 0 || x === 1) return x;
  return 1 - (1 - x) ** 3 * Math.cos((4.3 + amount * 1.7) * x);
};
const wave = (t, x, k = 1) => Math.sin(t * x + k),
  pulse = (t, a, d = 0.34) => Math.sin(prog(t, a, d) * Math.PI) ** 2;
const num = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const rand = (i) => {
  let n = Math.sin(52.76 * i + 11) * 43873.673;
  return n - Math.floor(n);
};
let t = 0,
  sc = 0;
const drawAt = (x, y, rot, sx, sy, fn) => {
  if (Math.abs(sx) < 0.001 || Math.abs(sy) < 0.001) return;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(sx, sy);
  fn();
  c.restore();
};
function fade(a, fn) {
  if (a <= 0) return;
  c.save();
  c.globalAlpha *= clamp(a);
  fn();
  c.restore();
}
function rr(x, y, w, h, r, col, border = 0, stroke = INK) {
  if (w <= 0 || h <= 0) return;
  c.beginPath();
  c.roundRect(x, y, w, h, Math.max(0, Math.min(w / 2, h / 2, r)));
  if (col) {
    c.fillStyle = col;
    c.fill();
  }
  if (border) {
    c.lineWidth = border;
    c.strokeStyle = stroke;
    c.stroke();
  }
}
function oval(x, y, w, h, col, border = 0, stroke = INK, rot = 0) {
  if (Math.min(w, h) <= 0) return;
  c.beginPath();
  c.ellipse(x, y, w, h, rot, 0, TAU);
  if (col) {
    c.fillStyle = col;
    c.fill();
  }
  if (border) {
    c.lineWidth = border;
    c.strokeStyle = stroke;
    c.stroke();
  }
}
function dot(x, y, r, col) {
  oval(x, y, r, r, col);
}
function path(points, col, weight = 0, stroke = INK) {
  c.beginPath();
  c.moveTo(...points[0]);
  for (let p of points.slice(1)) c.lineTo(...p);
  if (col) {
    c.closePath();
    c.fillStyle = col;
    c.fill();
  }
  if (weight) {
    c.strokeStyle = stroke;
    c.lineWidth = weight;
    c.stroke();
  }
}
function line(x, y, X, Y, col, w = 2) {
  path(
    [
      [x, y],
      [X, Y],
    ],
    null,
    w,
    col,
  );
}
function txt(str, x, y, size, col = INK, weight = 700, align = 'center', width = 690, font = latin) {
  c.fillStyle = col;
  c.font = weight + ' ' + size + 'px ' + font;
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.fillText(String(str), x, y, width);
}
function star(x, y, r, color, rot = 0) {
  drawAt(x, y, rot, r, r, () => {
    c.beginPath();
    c.moveTo(0, -1);
    for (let i = 0; i < 4; i++) {
      c.quadraticCurveTo(0.16, -0.12, 1, 0);
      c.rotate(TAU / 4);
    }
    c.fillStyle = color;
    c.fill();
  });
}
function burst(a, x, y, dist, cols = [INK, RED, ASH, INK], n = 13, d = 0.55, seed = 0) {
  if (reduced || t < a || t > a + d) return;
  const k = prog(t, a, d);
  fade(1 - ease((k - 0.5) * 2), () => {
    for (let i = 0; i < n; i++) {
      let ang = (i * TAU) / n + rand(i + seed) * 0.45,
        dis = dist * (0.48 + 0.7 * rand(30 + i + seed)) * (0.18 + 0.82 * out(k)),
        X = x + Math.cos(ang) * dis,
        Y = y + Math.sin(ang) * dis + dist * 0.45 * k * k,
        r = (2 + rand(i + 19) * 5) * (1 - k * 0.42),
        color = cols[i % cols.length];
      if (i % 4 == 0) star(X, Y, r * 1.7, color, ang + k * 1.15);
      else if (i % 3 === 0) dot(X, Y, r * 0.8, color);
      else drawAt(X, Y, ang + k * 3, 1, 1, () => rr(-r, -r * 0.4, r * 2.5, r * 0.9, 2, color));
    }
  });
}
function cat(x, y, size, pose = 'cheer', angle = 0, eye = 'happy', color = RED) {
  if (size > 0)
    drawAt(x, y, angle, 1, 1, () =>
      WrappedToyboxMascot.draw(c, pose, 0, 0, size, {
        t: t * 2.4,
        shadow: false,
        eyeMode: eye,
        accent: color,
        reduced,
      }),
    );
}
function paper() {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, W, H);
}
function hdr() {
  dot(57, 68, 9, RED);
  dot(78, 68, 6, INK);
  txt('ContextStudio', 95, 69, 25, INK, 720, 'left');
  txt(D.year + '   /   ' + pad(sc + 1), 668, 69, 23, ASH, 660, 'right');
  line(49, 105, 671, 105, RULE, 1.8);
}
function cap(s, x, y, w, color, ink = INK, size = 25) {
  rr(x - w / 2, y - 28, w, 56, 8, color);
  txt(s, x, y + 1, size, color === RED ? PAPER : ink, 750, 'center', w - 18);
}
function bottom(s, col = ASH) {
  txt(s, 360, 1210, 25, col, 580, 'center', 631);
}
function tag(x, y, label, detail, w, t0) {
  const s = spring(t, t0, 0.36, 0.95);
  drawAt(x, y, 0, s, s, () => {
    line(-w / 2 + 4, -66, w / 2 - 4, -66, RULE, 2);
    txt(label, 0, -18, 44, INK, 850, 'center', w - 15);
    txt(detail, 0, 31, 24, ASH, 580);
  });
}
function planet(x, y, r, angle) {
  drawAt(x, y, angle, 1, 1, () => {
    dot(0, 0, r, PAPER);
    oval(0, 0, r, r, null, 2.5, INK);
    c.save();
    c.clip();
    for (let z = -5; z <= 5; z++) line(-r, r * 0.17 * z, r, r * 0.17 * z, RED, 1.9);
    c.restore();
    oval(0, 0, r * 1.62, r * 0.25, null, 3, INK, 0.05);
  });
}
function orbit(x, y, r, ry, rot, angle, color, size) {
  drawAt(x, y, rot, 1, 1, () => {
    oval(0, 0, r, ry, null, 1.8, '#aab0b6');
    const dx = r * Math.cos(angle),
      dy = ry * Math.sin(angle);
    dot(dx, dy, size, color);
    dot(dx - size * 0.27, dy - size * 0.3, size * 0.26, '#fff9');
  });
}
function counters(a, x, y, size, col, n, runtime = 1.35) {
  const digits = num(n).split(''),
    w = digits.map((i) => (i === ',' ? size * 0.265 : size * 0.59));
  let X = -w.reduce((a, b) => a + b) / 2;
  const p = spring(t, a - 0.08, 0.42, 0.6);
  drawAt(x, y, 0, p, p, () =>
    digits.forEach((d, i) => {
      const dx = X + w[i] / 2;
      X += w[i];
      if (d === ',') {
        txt(',', dx, 0, size, col, 900);
        return;
      }
      const z = out(prog(t, a + 0.04 * i, runtime - 0.04 * i)),
        v = +d + Math.round(13 + i * 4) * (z - 1),
        q = Math.floor(v);
      c.save();
      c.beginPath();
      c.rect(dx - w[i] / 2, -size * 0.457, w[i], size * 0.982);
      c.clip();
      for (let j = 0; j <= 1; j++) txt((q + j + 100) % 10, dx, (q + j - v) * size, size, col, 900);
      c.restore();
    }),
  );
}
function intro() {
  paper();
  hdr(0);
  planet(681, 530, 68, -0.48 + 0.09 * Math.sin(t));
  planet(25, 830, 42, -0.47);
  const e = spring(t, 0.09, 0.55);
  fade(e, () => txt((D.byline || '我') + '  ×  AI', 360, 188 - 45 * (1 - e), 47, INK, 780, 'center', 595));
  const s = spring(t, 0.39, 0.48);
  drawAt(360, 303, -0.025 * s, s, s, () => {
    txt('我的 ' + D.year, 0, 0, 107, INK, 890);
    star(282, -38, 23, RED, 0.25);
    star(-286, 23, 15, INK, -0.22);
  });
  const k = spring(t, -0.22, 0.9),
    y = 601 + 16 * Math.cos(t * 3);

  orbit(360, 615, 305, 106, -0.27, t * 2.6, RED, 14);
  orbit(360, 615, 267, 142, 0.42, 1 - t * 2, ASH, 9);
  cat(360, y + 85 * (1 - k), 338 * k, 'cheer', -0.08 + 0.11 * Math.sin(t * 2.5), t > 2.08 ? 'happy' : 'star');
  for (let j = 0; j < 6; j++) {
    let a = 0.72 + (j * TAU) / 6;
    star(
      360 + 239 * Math.cos(a + t * 0.12),
      y + 173 * Math.sin(a + t * 0.12),
      14 + 6 * wave(t, 4, j * 2),
      j % 2 ? RED : INK,
      a + t * 0.1,
    );
  }
  burst(2.08, 360, 829, 240, [INK, RED, ASH, INK], 21, 0.68);
  const size = Math.min(147, 410 / (num(D.total).length * 0.56));
  const numberWidth = num(D.total)
    .split('')
    .reduce((w, d) => w + (d === ',' ? 0.265 : 0.59) * size, 0);
  counters(0.78, 285, 882, size, RED, D.total, 1.32);
  fade(smooth(t, 0.99, 0.28), () =>
    txt('次输入', 285 + numberWidth / 2 + 91, 909, 40, INK, 760, 'center', 151),
  );
  tag(158, 1070, num(D.sessions), '场对话', 194, 2.52);
  tag(360, 1070, D.days, '个活跃日', 187, 2.75);
  tag(562, 1070, D.streak + ' 天', '最长连续', 194, 2.98);
  bottom(
    D.estimatedInputs
      ? num(D.estimatedInputs) + ' 条输入按会话开始时间统计'
      : D.days === 1
        ? '记录来自 ' + shortDate(D.active[0])
        : shortDate(D.active[0]) + '   —   ' + shortDate(D.active.at(-1)),
  );
}
function crown(x, y, z) {
  drawAt(x, y, -0.1, z, z, () => {
    path(
      [
        [-35, -23],
        [-13, -7],
        [0, -32],
        [16, -7],
        [35, -22],
        [28, 13],
        [-28, 13],
      ],
      RED,
      2.5,
      INK,
    );
    rr(-28, 15, 56, 7, 3, INK);
    [
      [-35, -23],
      [0, -32],
      [35, -22],
    ].forEach((p) => dot(...p, 5, RED));
  });
}
function week() {
  paper();
  hdr(1);
  let e = out(prog(t, 3.78, 0.52));
  fade(e, () => {
    txt('一周里，哪天最忙？', 360, 217 + 45 * (1 - e), 58, INK, 830);
    txt('把全年的输入按星期排一排', 360, 302, 29, ASH, 550);
  });
  const cols = Array(7).fill(ASH),
    y = 1022;
  const high = Math.max(...D.weekdays),
    win = D.weekdays.indexOf(high);
  const day = '周' + '一二三四五六日'[win];
  cols[win] = RED;
  for (let i = 0; i < 5; i++) {
    let yy = y - i * 129;
    line(59, yy, 661, yy, RULE, 1.8);
  }
  const x = (i) => 98 + 87.5 * i,
    h = (i) => (D.weekdays[i] / high) * 475;
  for (let i = 0; i < 7; i++) {
    let n = D.weekdays[i],
      time = S.bars[i],
      j = spring(t, time, 0.51, 0.6),
      height = h(i) * j,
      X = x(i),
      Y = y - height,
      co = cols[i];
    txt('一二三四五六日'[i], X, 1068, 29, i === win ? RED : INK, 720);
    rr(X - 32, y - 7, 64, 7, 3, RULE);
    if (height > 0) {
      rr(X - 33, Y, 66, height, 7, co);

      burst(time + 0.19, X, Y, 63, [co, INK], 7, 0.33, i * 12);
    }
    fade(j, () =>
      txt(num(n * out(prog(t, time, 0.45))), X, Y - 31, i === win ? 29 : 25, co, 780, 'center', 80),
    );
  }
  const leap = clamp((t - 4.22) / 0.28, 0, 6),
    focus = smooth(t, 5.99, 0.43);
  const X = mix(x(leap), win < 3 ? 603 : 107, focus),
    Y = 423 - 37 * Math.abs(Math.sin(Math.PI * leap)) + 7 * Math.cos(7 * t);
  fade(smooth(t, 3.95, 0.26), () =>
    cat(X, Y, 127 + 6 * Math.cos(t * 7), 'cheer', -0.14 * Math.sin(t * 9), 'happy'),
  );
  let w = spring(t, S.crown, 0.43);
  crown(x(win), 467, w);
  burst(S.crown, x(win), 461, 102, [RED, INK, ASH], 18, 0.65);
  drawAt(win < 3 ? 365 : 349, 397, -0.045, w, w, () =>
    cap(day + '  ·  ' + num(high) + ' 次', 0, 0, 315, RED, INK, 31),
  );
  bottom(day + '的输入量，占全年约 ' + pct(high, D.total));
}
const months = [...new Set(D.active.map((e) => Number(e.date.slice(5, 7))))].map((m) => {
  let a = D.active
    .map((e, n) => ({ ...e, time: timeMarks[n], idx: n, d: +e.date.slice(-2) }))
    .filter((e) => +e.date.slice(5, 7) === m);
  return {
    m,
    a,
    time: a[0].time,
    offset: (new Date(Date.UTC(D.year, m - 1, 1)).getUTCDay() + 6) % 7,
    num: new Date(Date.UTC(D.year, m, 0)).getUTCDate(),
  };
});
function dayColor(n) {
  const f = n / peakValue;
  return f >= 0.8 ? RED : f >= 0.45 ? '#f0785c' : f >= 0.2 ? '#ffa88f' : f >= 0.08 ? '#ffc9b6' : '#ffe2d8';
}
function ruler(at) {
  const home = 360;
  c.save();
  c.beginPath();
  c.rect(36, 246, 648, 86);
  c.clip();
  for (let j = 0; j <= 110; j++) {
    let X = home + (j - at * 10) * 13.8;
    if (X < 45 || X > 675) continue;
    const main = j % 10 === 0;
    const a = clamp((330 - Math.abs(X - home)) / 57);
    fade(a, () => {
      let col = Math.abs(X - home) < 25 ? RED : INK;
      if (main && j <= 110) txt(1 + j / 10 + '月', X, 268, 24, col, 720);
      line(X, main ? 291 : 298, X, main ? 315 : 308, main ? col : RULE, main ? 3 : 2);
    });
  }
  c.restore();
  path(
    [
      [348, 327],
      [360, 314],
      [372, 327],
    ],
    RED,
  );
}
function datePage(obj, at, hit, move = 0) {
  const m = obj.m,
    days = obj.a;
  const cell = (d) => {
    const z = d - 1 + obj.offset;
    return [111 + 83 * (z % 7), 553 + 74 * Math.floor(z / 7)];
  };
  const wDays = '一二三四五六日';
  rr(42, 361, 636, 619, 16, PAPER, 2.5, INK);
  line(67, 464, 653, 464, RULE, 2);
  txt(m + ' 月', 78, 423, 45, INK, 840, 'left');
  const n = days.filter((v) => at >= v.time).length;
  if (manual || at < peakT || at >= peakT + 0.62)
    txt(
      (manual ? days.filter((e) => e.d <= manual.d).length : n) + ' 天有记录',
      638,
      425,
      25,
      INK,
      660,
      'right',
    );
  for (let i = 0; i < 7; i++) txt(wDays[i], 111 + 83 * i, 492, 21, i >= 5 ? '#c85040' : ASH, 690);
  const hot = [];
  for (let d = 1; d <= obj.num; d++) {
    const [x, y] = cell(d),
      v = days.find((e) => e.d === d);
    let dt = v ? at - v.time : -99,
      isOn = dt >= 0,
      selected = manual && manual.d === d && manual.m === m;
    if (manual && manual.m === m) isOn = !!v && v.d <= manual.d;
    if ((v && isOn && dt < 0.32 && !manual) || selected) {
      hot.push([d, x, y, v, dt, selected]);
    }
    const color = isOn ? dayColor(v.n) : SOFT;
    const prepare = !reduced && !manual && v && dt < 0 ? 1 - 0.14 * pulse(dt, -0.085, 0.085) : 1;
    drawAt(x, y, 0, prepare, prepare, () => {
      rr(-34, -31, 68, 62, 8, color);
      txt(d, 0, 2, 27, isOn ? (color === RED ? PAPER : INK) : '#82888e', isOn ? 790 : 590);
    });
    if (!move) dayHits.push({ x, y, m, d, n: v?.n || 0, idx: v?.idx ?? -1 });
  }
  for (let [d, x, y, v, dt, selected] of hot) {
    const big = v?.idx === peakIndex;
    const up = selected ? 1 : Math.min(1, Math.max(0, dt / 0.064)),
      rec = selected ? 0.65 : out((dt - 0.064) / 0.234);
    const k = reduced ? 0 : (up - rec) * (big ? 0.48 : 0.27),
      rise = selected ? 6 : (up - rec) * (big ? 17 : 9);
    const primary = selected || hit === v?.idx;
    if (primary && !reduced && !selected) {
      const p = prog(dt, 0, big ? 0.28 : 0.185);
      fade(1 - p, () => oval(x, y, 36 + 22 * p, 34 + 20 * p, null, 4.2, big ? '#ff5049' : INK));
    }
    drawAt(x, y - rise, primary ? -0.025 : 0, 1 + k, 1 + 0.86 * k, () => {
      const fill = v ? dayColor(v.n) : SOFT;
      rr(-34, -32, 68, 62, 9, fill, primary ? 3 : 0, INK);
      txt(d, 0, 1, 28, fill === RED ? PAPER : INK, 850);
    });
    if (v && !selected)
      burst(
        v.time,
        x,
        y - 10,
        big ? 93 : 50,
        [RED, VERMILION, INK, ASH],
        big ? 19 : 4,
        big ? 0.5 : 0.2,
        v.idx,
      );
  }
  for (let k = 0; k < 6; k++) {
    let x = 109 + k * 100;
    dot(x, 377, 9, INK);
    rr(x - 5, 342, 10, 37, 5, INK);
  }
}
function calendar() {
  dayHits = [];
  paper();
  hdr(2);
  let m = 0;
  for (let i = 1; i < months.length; i++) if (t >= months[i].time - (still ? 0 : 0.105)) m = i;
  if (manual) m = months.findIndex((row) => row.m === manual.m);
  let at = manual ? (timeMarks[manual.idx] ?? t) : t;
  let n = manual
    ? D.active.filter((e) => e.date <= D.year + '-' + pad(manual.m) + '-' + pad(manual.d)).length
    : timeMarks.filter((v) => v <= at).length;
  let now = n ? D.active[n - 1] : null;
  const obj = months[m],
    sp = prog(t, obj.time - 0.105, 0.158),
    motion = manual || still ? 1 : out(sp),
    current = m === 0 ? obj.m - 1 : mix(months[m - 1].m - 1, obj.m - 1, motion);
  const k = manual || !n || reduced ? 0 : 0.045 * pulse(at, timeMarks[n - 1], 0.114);
  txt('点亮了', 55, 182, 42, INK, 730, 'left');
  drawAt(251, 179, 0, 1 + k, 1 + k, () => txt(n, 0, 0, n >= 100 ? 62 : 78, RED, 890, 'center', 119));
  txt('个日子', 318, 182, 42, INK, 730, 'left');
  cat(596, 194 + Math.sin(4 * t) * 4, 125, 'magnify', 0.085 * Math.sin(2.9 * t), 'focus');
  ruler(current);
  const entry = spring(t, 7.91, 0.46);
  drawAt(360, 668, -0.028 * (1 - entry), 0.95 + 0.05 * entry, 0.95 + 0.05 * entry, () => {
    c.translate(-360, -668 + 80 * (1 - entry));
    line(69, 994, 651, 994, INK, 2);
    line(99, 1003, 621, 1003, RULE, 2);
    if (!reduced && m > 0 && motion < 0.96) {
      drawAt(-motion * 728, 8 * motion, -0.03 * motion, 1, 1, () =>
        datePage(months[m - 1], months[m].time - 0.001, n - 1, 1),
      );
    }
    const shift = m && !reduced ? 1 - motion : 0;
    drawAt(shift * 732, 0, 0.017 * shift, 1, 1, () => datePage(obj, at, n - 1, shift));
  });
  if (!manual && at >= peakT && at < peakT + 0.62) {
    const s = spring(at, peakT, 0.29);
    fade(1 - smooth(at, peakT + 0.38, 0.21), () =>
      drawAt(509, 419, -0.03, s, s, () => cap('全年最高！', 0, 0, 247, RED, INK, 28)),
    );
  }
  let final = at >= 16.91 && !manual;
  let label = manual ? manual.m + ' 月 ' + manual.d + ' 日' : now ? shortDate(now) : '准备点亮';
  let val = manual ? manual.n : now ? now.n : 0;
  if (final) {
    label = '一共';
    val = D.total;
  }
  line(70, 1143, 650, 1143, RULE, 2);
  txt(label, 82, 1088, 32, INK, 680, 'left');
  for (let i = 0; i < 13; i++) {
    let q = 4 + (6 + 14 * meter) * (0.55 + 0.45 * Math.cos(i * 3.61 + t * 21));
    rr(288 + i * 9, 1087 - q, 5, 2 * q, 2.5, i % 3 === 0 ? ASH : INK);
  }
  txt(num(val) + ' 条输入', 638, 1088, 37, RED, 810, 'right', 230);
  if (at > peakT - 0.005) bottom(shortDate(peakDay) + ' 达到峰值，一天 ' + num(peakValue) + ' 条输入。');
  else bottom('有输入的日子，都会响一声。');
  burst(16.91, 360, 1028, 178, [RED, INK, ASH], 16, 0.6);
}
function bubble(x, y, w, h, col, self) {
  rr(x, y, w, h, Math.min(40, h / 2), col);
  if (self)
    path(
      [
        [x + w - 58, y + h - 16],
        [x + w - 6, y + h + 8],
        [x + w - 24, y + h - 35],
      ],
      col,
    );
  else
    path(
      [
        [x + 51, y + h - 12],
        [x + 6, y + h + 7],
        [x + 23, y + h - 30],
      ],
      col,
    );
}
function depth() {
  paper();
  hdr(3);
  txt('聊得最久的那一次', 360, 201, 58, INK, 840);
  const s = out(prog(t, 17.95, 0.36));
  fade(s, () => txt(num(D.sessions) + ' 场对话里，最多的一场有…', 360, 294, 31, INK, 590));
  const rises = [0, 1, 2, 3, 4, 5].map((i) => 18.12 + i * 0.237);
  for (let i = 0; i < rises.length; i++) {
    const is = i % 2 === 0,
      a = rises[i],
      k = spring(t, a, 0.29),
      w = 200 + rand(i + 199) * 120;
    let y = 808 - (5 - i) * 65 - Math.min(1, smooth(t, a + 0.13, 0.3)) * 74 - 100 * smooth(t, 19.5, 0.36);
    let x = is ? 659 - w : 61;
    fade(0.98 * (1 - smooth(t, 19.57, 0.26)), () =>
      drawAt(x + w / 2, y + 58 * (1 - k), 0, k, k, () => {
        bubble(-w / 2, -35, w, 70, is ? INK : RULE, is);
        for (let j = 0; j < 3; j++)
          dot((j - 1) * 28, 5 - 11 * pulse(t, a + 0.042 * j, 0.21), 7.7, is ? PAPER : ASH);
      }),
    );
  }
  let n = spring(t, 19.58, 0.5),
    rise = out(prog(t, 19.39, 0.39));
  drawAt(360, 517 + 151 * (1 - rise), -0.03 * n, n, n, () => {
    bubble(-276, -151, 552, 302, INK, true);
    txt(num(D.longest), -48, 1, 194, PAPER, 880, 'center', 376);
    txt('轮', 194, 35, 60, PAPER, 770);
  });
  burst(19.78, 356, 520, 344, [INK, INK, RED, VERMILION], 34, 0.68);
  let start = out(prog(t, 18.03, 0.51));
  cat(
    360,
    868 + 65 * (1 - smooth(t, 19.38, 0.38)) + (1 - start) * 170 - 19 * Math.sin(t * 6),
    310,
    t < 19.73 ? 'reading' : 'cheer',
    0.1 * Math.cos(4 * t),
    'happy',
    RED,
  );
  const chat = D.ranking.slice(0, 3).map((row) => row.name);
  while (chat.length < 3) chat.push('•••');
  chat.forEach((label, i) => {
    let at = 20.24 + i * 0.25,
      w = 132 + (i === 2 ? 26 : 0),
      s = spring(t, at, 0.34);
    let x = [135, 556, 170][i],
      y = [803, 867, 1027][i];
    drawAt(x, y + 6 * Math.sin(5 * t + i), [-0.16, 0.11, -0.07][i], s, s, () => {
      bubble(-w / 2, -34, w, 68, [RULE, RED, SOFT][i], i === 1);
      txt(label, 0, 0, 32, i === 1 ? PAPER : INK, 750, 'center', w - 18);
    });
  });
  bottom(
    D.depth[3]
      ? '共有 ' + num(D.depth[3]) + ' 场对话超过 20 轮。'
      : '每场对话平均有 ' + (D.total / D.sessions).toFixed(1) + ' 条输入。',
    INK,
  );
}
const langs = [
  ['Python', 92.1],
  ['Java', 82.7],
  ['JavaScript', 80.2],
  ['C', 69.9],
  ['C++', 66.5],
  ['C#', 64.3],
  ['PHP', 50.4],
  ['Swift', 47.9],
  ['Kotlin', 44.5],
  ['TypeScript', 40.6],
];
function monthScene() {
  paper();
  hdr(4);
  const high = Math.max(...D.months),
    top = D.months.indexOf(high);
  txt('一年里，哪月最忙？', 360, 212, 57, INK, 830);
  txt('按月看看我的输入量', 360, 302, 30, ASH, 580);
  for (let i = 0; i < 12; i++) {
    const n = D.months[i],
      x = 144 + 216 * (i % 3),
      y = 454 + 156 * Math.floor(i / 3);
    const a = 22.19 + i * 0.1875,
      p = spring(t, a - 0.06, 0.48);
    const winner = top === i;
    drawAt(x, y, 0, p, p, () => {
      line(-83, -66, 83, -66, winner ? RED : RULE, winner ? 4 : 1.6);
      txt(i + 1 + ' 月', 0, -37, 23, winner ? RED : ASH, 640);
      txt(num(out(prog(t, a, 0.38)) * n), 0, 4, 37, winner ? RED : INK, 820, 'center', 168);
      rr(-75, 38, 150, 7, 3, RULE);
      rr(-75, 38, ((150 * n) / high) * out(prog(t, a, 0.35)), 7, 3, winner ? RED : ASH);
    });
  }
  const X = 144 + 216 * (top % 3),
    Y = 454 + 156 * Math.floor(top / 3);
  crown(X + 61, Y - 57, 0.83 * spring(t, S.winner, 0.33));
  burst(S.winner, X, Y, 150);
  let k = spring(t, S.winner, 0.4);
  drawAt(360, 1100, -0.026, k, k, () =>
    cap(top + 1 + ' 月  ·  ' + num(high) + ' 次输入', 0, 0, 398, RED, INK, 32),
  );
  S.highlights.forEach((a, i) => burst(a, 229 + i * 126, 1062, 62, [INK, RED, ASH], 8, 0.44, i));
  bottom('这一年，我在 ' + D.months.filter(Boolean).length + ' 个月里留下了记录。');
}
function race() {
  if (!D.ranking.length) return monthScene();

  paper();
  hdr(4);
  const k = spring(t, 21.73, 0.46);
  drawAt(360, 190 + 38 * (1 - k), 0, 0.93 + 0.07 * k, 0.93 + 0.07 * k, () =>
    txt('我最常用的「编程语言」', 0, 0, 53, INK, 850),
  );

  line(348, 262, 348, 1049, RULE, 2);
  const end = spring(t, S.winner, 0.39);
  [
    [192, INK, '2018', '经典榜单示意'],
    [514, RED, String(D.year), '我的常用短语'],
  ].forEach(([x, h, year, label], j) => {
    let k = spring(t, 21.77 + 0.115 * j, 0.33);
    drawAt(x, 295, 0, k, k, () => {
      txt(year, 0, 1, 76, h, 880);
      txt(label, 0, 69, 26, j ? RED : ASH, 670);
    });
  });
  for (let i = 0; i < 10; i++) {
    let y = 438 + 65 * i,
      a = S.ranking[i],
      q = out(prog(t, a - 0.065, 0.43)),
      p = spring(t, a - 0.052, 0.33);
    let b = i < 3 ? pulse(t, S.highlights[i] - 0.09, 0.35) : 0;
    fade(p, () => txt(i + 1, 37, y + 1, 23, i < 3 ? [RED, INK, VERMILION][i] : ASH, 790));
    for (let j = 0; j < 2; j++) {
      if (j && !D.ranking[i]) continue;
      const x = j ? 371 : 65,
        w = j ? 301 : 263;
      const row = j ? [D.ranking[i].name, D.ranking[i].count] : langs[i];
      const value = row[1],
        fraction = value / (j ? D.ranking[0].count : 100);
      const z = 1 + (j ? 0.039 * b : 0);
      drawAt(x + w / 2, y, 0, z, z, () => {
        const dx = -w / 2;
        rr(dx, 19, w, 5, 2, RULE);
        rr(dx, 19, w * q * fraction, 5, 2, j ? RED : INK);
        fade(p, () => {
          txt(row[0], dx, -4, j ? 28 : 25, INK, 720, 'left', w - 95);
          const str = j ? num(q * value) : (q * value).toFixed(1);
          txt(str, w / 2, -4, 24, j ? RED : ASH, 700, 'right', 88);
        });
      });
    }
    if (i < 3 && D.ranking[i]) {
      burst(S.highlights[i], 668, y, 46, [RED, ASH, INK], 8, 0.31, i);
    }
  }
  let s = 1 + 0.038 * pulse(t, S.winner, 0.33);
  fade(end, () =>
    drawAt(359, 1113, -0.022, s * end, s * end, () => {
      cap(
        '第一名  「' + D.ranking[0].name + '」  ' + num(D.ranking[0].count) + ' 次',
        15,
        0,
        483,
        RED,
        INK,
        30,
      );
      crown(-247, 0, 0.81);
    }),
  );
  burst(S.winner, 360, 1113, 239, [RED, ASH, ASH, INK], 27, 0.63);
  bottom('左列为热度示意，右列按含该短语的输入数排名。', ASH);
}
function outro() {
  paper();
  hdr(5);
  const k = spring(t, 28.08, 0.44);
  fade(k, () => txt((D.byline || '我') + '的', 360, 207 + 45 * (1 - k), 46, INK, 720, 'center', 615));
  String(D.year)
    .split('')
    .forEach((str, i) => {
      let p = spring(t, S.numbers[i] - 0.07, 0.46),
        xx = 136 + 149 * i;
      drawAt(xx, 403 + 104 * (1 - p) + 4 * Math.sin(t * 4 + i), 0.035 * Math.sin(t * 3 + i), p, p, () => {
        txt(str, 0, 0, 264, i === 3 ? RED : INK, 900);
      });
    });
  const y = 807 + 16 * Math.sin(t * 4),
    p = spring(t, 28.22, 0.63);
  orbit(360, 787, 306, 99, 0.21, t * 3, RED, 12);
  orbit(360, 787, 291, 122, -0.48, 1 - t * 2.6, ASH, 11);
  planet(635, 631, 42, -0.37 + 0.13 * Math.sin(t * 3));
  planet(93, 907, 34, 0.34);
  cat(
    360,
    y + 42 * (1 - p) - 68 * pulse(t, 29.58, 0.52),
    353 * p,
    'cheer',
    0.08 * Math.cos(t * 5),
    t > 30.5 ? 'happy' : 'star',
  );
  burst(29.68, 360, 768, 401, [INK, ASH, RED, ASH], 67, 1.4, 25);
  for (let i = 0; i < 3; i++) {
    const p = spring(t, S.last[i], 0.32);
    drawAt([148, 355, 560][i], 1066, 0, p, p, () =>
      txt(
        [D.days + ' 天', num(D.sessions) + ' 场对话', num(D.total) + ' 次输入'][i],
        0,
        0,
        31,
        [INK, INK, RED][i],
        780,
        'center',
        193,
      ),
    );
  }
  const stamp = spring(t, S.stamp - 0.105, 0.36);
  drawAt(360, 1182, -0.045 * stamp, stamp, stamp, () => {
    rr(-220, -50, 440, 86, 9, null, 4, RED);
    txt('明年，继续！', 0, -5, 44, RED, 860);
    star(-170, -5, 21, RED);
    star(170, -5, 21, RED);
  });
  burst(S.stamp, 359, 1165, 210, [RED, INK, ASH], 14, 0.6, 39);
}
const scenes = {
  intro,
  week,
  calendar,
  depth,
  race,
  outro,
  months: monthScene,
  agents: agentScene,
  projects: projectScene,
  clock: clockScene,
  heat: heatScene,
  lengths: lengthScene,
  topics: topicScene,
  radar: radarScene,
  terms: wordScene,
  models: usageScene,
  album: albumScene,
};
function wipe(a, i) {
  if (reduced || Math.abs(t - a) > 0.254) return;
  let q = (t - a) / 0.254,
    x = W / 2 + q * (W + 204);
  drawAt(x, 640, -0.14, 1, 1, () => {
    const color = SOFT;
    rr(-513, -753, 1026, 1506, 55, color);
    rr(-536, -753, 7, 1506, 3, RED);
    for (let k = -3; k <= 3; k++) star(0, k * 194, 45, RED, (t - a) * 6 + 0.4 * k);
  });
}
function filmFrame(seconds, paused = false) {
  still = paused;
  const absolute = clamp(seconds, 0, S.duration);
  sc = 0;
  while (sc + 1 < names.length && absolute >= starts[sc + 1]) sc++;
  const chapter = montage.chapters[sc];
  localTime = absolute - chapter.start;
  t = chapter.origin + localTime;
  c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  c.globalAlpha = 1;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  meter = reduced ? 0.25 : E[Math.min(E.length - 1, Math.floor(scorePosition(absolute) * 60))] / 255;
  const zoom = sc === calendarIndex || reduced ? 1 : 1 + 0.008 * meter;
  drawAt(360, 640, 0, zoom, zoom, () => {
    c.translate(-360, -640);
    scenes[chapter.id]();
  });
  t = absolute;
  if (still) return;
  if (sc > 0) wipe(starts[sc], sc - 1);
  if (sc + 1 < names.length) wipe(starts[sc + 1], sc);
}
