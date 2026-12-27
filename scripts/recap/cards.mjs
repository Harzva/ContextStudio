// A self-contained SVG renderer for the four sizes in the sharing gallery.
export const shareCards = {
  poster: { slug: 'poster-9x16', width: 1080, height: 1920, label: '9:16 竖版海报' },
  card: { slug: 'card-1x1', width: 1080, height: 1080, label: '1:1 方形卡片' },
  banner: { slug: 'banner-16x9', width: 1920, height: 1080, label: '16:9 横版封面' },
  calendar: { slug: 'calendar-4x5', width: 1080, height: 1350, label: '4:5 年历' },
};

// A year's orbit and its printed calendar use the very same daily samples.
// Only the byline and aggregate statistics reach a card. No filenames,
// ranking labels, optional artwork, transcript or externally loaded fonts.
export function shareCardSvg(data, format = 'poster') {
  if (typeof format !== 'string' || !Object.hasOwn(shareCards, format))
    throw Error('请选择有效的分享图片格式。');
  const { width: w, height: h, label } = shareCards[format];
  const { year, total, sessions, days, streak, active, months } = data;
  const ink = '#16191C',
    red = '#C93823',
    flame = '#E5452B',
    paper = '#FFFFFF';
  const line = '#DCE0E3',
    ash = '#59616A',
    fog = '#F1F3F4';
  const by = data.byline || '我';
  const esc = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
    );
  const number = (n) => n.toLocaleString('en-US');
  const pair = (n) => String(n).padStart(2, '0');
  const date = ({ date }) => date.slice(5).replace('-', '.');
  const peak = active.reduce((best, row) => (row.n > best.n ? row : best));
  const count = new Array((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000).fill(0);
  for (const { day, n } of active) count[day] = n;
  const monthStart = (m) => (Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / 86400000;
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      w +
      '" height="' +
      h +
      '" viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '" role="img" font-family="Helvetica Neue,Arial,PingFang SC,Microsoft YaHei,sans-serif">',
    '<title>' + esc(by) + ' × AI · ' + year + ' · ' + label + '</title>',
  ];
  const add = (tag) => svg.push(tag);
  const round = (v) => Math.round(v * 100) / 100;
  function rect(x, y, width, height, fill, r = 0) {
    add(
      '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        width +
        '" height="' +
        height +
        '" fill="' +
        fill +
        '" rx="' +
        r +
        '"/>',
    );
  }
  function stroke(x, y, X, Y, color = line, width = 2) {
    add(
      '<path d="M' +
        round(x) +
        ' ' +
        round(y) +
        'L' +
        round(X) +
        ' ' +
        round(Y) +
        '" stroke="' +
        color +
        '" stroke-width="' +
        width +
        '"/>',
    );
  }
  function circle(x, y, r, fill, border = 'none', width = 0) {
    add(
      '<circle cx="' +
        round(x) +
        '" cy="' +
        round(y) +
        '" r="' +
        r +
        '" fill="' +
        fill +
        '" stroke="' +
        border +
        '" stroke-width="' +
        width +
        '"/>',
    );
  }
  // Shrink long names and large values uniformly instead of squeezing glyphs.
  function text(value, x, y, size, color = ink, weight = 700, align = 'start', max = w - 135) {
    const units = Array.from(String(value)).reduce(
      (n, char) =>
        n + (/[0-9]/.test(char) ? 0.595 : /[ .,·:]/.test(char) ? 0.3 : /[a-zA-Z]/.test(char) ? 0.77 : 1.055),
      0,
    );
    const actual = Math.min(size, max / Math.max(1, units));
    add(
      '<text x="' +
        round(x) +
        '" y="' +
        round(y) +
        '" font-size="' +
        round(actual) +
        '" font-weight="' +
        weight +
        '" text-anchor="' +
        align +
        '" fill="' +
        color +
        '">' +
        esc(value) +
        '</text>',
    );
  }
  function spark(x, y, r, color, angle = 0) {
    add(
      '<path transform="translate(' +
        round(x) +
        ' ' +
        round(y) +
        ') rotate(' +
        angle +
        ') scale(' +
        r +
        ')" fill="' +
        color +
        '" d="M0 -1Q.08 -.08 1 0Q.08 .08 0 1Q-.08 .08 -1 0Q-.08 -.08 0 -1Z"/>',
    );
  }
  function seal(x, y, r) {
    const a = -23;
    add(
      '<ellipse cx="' +
        x +
        '" cy="' +
        y +
        '" rx="' +
        r * 1.35 +
        '" ry="' +
        r * 0.38 +
        '" transform="rotate(' +
        a +
        ' ' +
        x +
        ' ' +
        y +
        ')" fill="none" stroke="' +
        ink +
        '" stroke-width="3"/>',
    );
    spark(x, y, r, flame, 9);
    circle(x + r, y - r * 0.63, r * 0.11, ink);
  }
  function mast(margin = 72) {
    rect(0, 0, w, h, paper);
    circle(margin + 12, 82, 12, red);
    circle(margin + 40, 82, 8, ink);
    text('ContextStudio', margin + 64, 96, 38, ink, 780);
    text('AI 年度手账    /    ' + year, w - margin, 94, 30, ash, 630, 'end');
    stroke(margin, 141, w - margin, 141, ink, 3);
  }
  function signature(x, y, size, max) {
    text(by + '  ×  AI', x, y, size, ink, 760, 'start', max);
  }
  function wheel(cx, cy, radius, center) {
    // Keep a gap for each inactive day and mark the first maximum in ink.
    const p = (day, distance) => {
      const theta = (2 * Math.PI * day) / count.length;
      return [cx + radius * distance * Math.sin(theta), cy - radius * distance * Math.cos(theta)];
    };
    for (const r of [0.59, 0.723, 0.861, 1]) circle(cx, cy, round(r * radius), 'none', line, 1.6);
    const inkBars = [],
      redBars = [],
      faint = [];
    for (let day = 0; day < count.length; day++) {
      const k = Math.sqrt(count[day] / peak.n);
      const a = p(day, 0.592),
        b = p(day, 0.63 + 0.37 * k);
      const row = !k ? faint : k > 0.48 ? redBars : inkBars;
      row.push('M' + a.map(round).join(' ') + 'L' + b.map(round).join(' '));
    }
    for (const [paths, color] of [
      [faint, line],
      [inkBars, ink],
      [redBars, flame],
    ])
      add(
        '<path d="' +
          paths.join('') +
          '" fill="none" stroke="' +
          color +
          '" stroke-width="' +
          round(radius * 0.0068) +
          '"/>',
      );
    for (let m = 0; m < 12; m++) {
      const idx = monthStart(m),
        a = p(idx, 1),
        b = p(idx, 1.037),
        t = p(idx, 1.106);
      stroke(...a, ...b, ink, 3);
      text(pair(m + 1), t[0], t[1] + radius * 0.024, radius * 0.067, ash, 640, 'middle');
    }
    const [x, y] = p(peak.day, 0.993);
    circle(x, y, 12, ink, paper, 3);
    circle(x, y, 4.6, flame);
    if (center === 'total') {
      text('全年输入', cx, cy - 92, 36, ink, 680, 'middle');
      text(number(total), cx, cy + 44, 141, red, 850, 'middle', radius * 1.04);
      text(date(active[0]) + '  —  ' + date(active.at(-1)), cx, cy + 126, 28, ash, 560, 'middle');
    } else {
      text(String(year), cx, cy + 42, 148, ink, 850, 'middle', radius * 1.02);
      spark(cx, cy - 109, 33, red);
      text('每条刻度代表一天', cx, cy + 111, 23, ash, 580, 'middle');
    }
  }
  function stats(x, y, width, rows, size = 65) {
    const span = width / rows.length;
    rows.forEach(([val, label], i) => {
      const cx = x + (i + 0.5) * span;
      if (i) stroke(cx - span / 2, y - 52, cx - span / 2, y + 64);
      text(val, cx, y + 2, size, ink, 800, 'middle', span - 29);
      text(label, cx, y + 59, 29, ash, 580, 'middle', span - 24);
    });
  }
  function skyline(x, floor, width, height) {
    const max = Math.max(...months),
      step = width / 12;
    stroke(x, floor, x + width, floor, line);
    months.forEach((n, i) => {
      const h = Math.max(3, Math.round((height * n) / max)),
        left = x + i * step;
      rect(round(left + 8), floor - h, round(step - 16), h, !n ? line : n === max ? red : ink, 3);
      text(pair(i + 1), left + step / 2, floor + 41, 23, n === max ? red : ash, 670, 'middle');
    });
  }
  function peakLine(y, margin) {
    stroke(margin, y - 55, w - margin, y - 55);
    spark(margin + 17, y - 1, 21, red);
    text('输入最多的一天', margin + 56, y + 10, 30, ink, 650);
    text(
      date(peak) + '    /    ' + number(peak.n) + ' 次输入',
      w - margin,
      y + 10,
      30,
      red,
      720,
      'end',
      w - 540,
    );
  }
  const sessionStat = [number(sessions), '场对话'];
  const dayStat = [days, '个活跃日'],
    streakStat = [streak + ' 天', '最长连续'];
  const inputStat = [number(total), '次输入'];
  mast(format === 'banner' ? 92 : 72);
  if (format === 'poster') {
    signature(73, 258, 62, 710);
    text(year, 58, 455, 219, ink, 860);
    seal(848, 341, 108);
    wheel(540, 956, 397, 'total');
    stroke(72, 1467, 1008, 1467);
    stats(69, 1572, 942, [sessionStat, dayStat, streakStat], 77);
    text('单场最长', 72, 1726, 32, ash, 610);
    text(number(data.longest) + ' 轮', 1008, 1727, 38, ink, 740, 'end', 675);
    peakLine(1831, 72);
  } else if (format === 'card') {
    signature(72, 239, 48, 653);
    text(days, 60, 466, 238, red, 850);
    text('个活跃日', 79, 544, 55, ink, 780);
    seal(818, 376, 123);
    stats(65, 682, 950, [inputStat, sessionStat, streakStat]);
    text('每月输入量', 73, 822, 27, ash, 610);
    text('最高  ' + number(Math.max(...months)) + ' 次', 1006, 822, 27, red, 660, 'end');
    skyline(66, 975, 948, 111);
  } else if (format === 'banner') {
    signature(94, 281, 64, 782);
    text(number(total), 79, 512, 236, red, 850, 'start', 747);
    text('次输入', 96, 606, 66, ink, 810);
    stroke(96, 681, 875, 681);
    stats(71, 797, 827, [sessionStat, dayStat, streakStat], 71);
    text(
      '输入最多的一天    ' + date(peak) + '    /    ' + number(peak.n) + ' 次',
      94,
      964,
      31,
      ash,
      600,
      'start',
      790,
    );
    wheel(1417, 589, 366, 'year');
  } else {
    signature(72, 225, 44, 557);
    text(days + ' 个活跃日', 1008, 229, 53, ink, 800, 'end', 364);
    const colors = [fog, '#FBD5CB', '#F8A08D', flame, red];
    const swatch = (n) => (!n ? colors[0] : colors[1 + Math.min(3, Math.floor(4 * Math.sqrt(n / peak.n)))]);
    for (let m = 0; m < 12; m++) {
      const x = 75 + (m % 3) * 331,
        y = 301 + Math.floor(m / 3) * 222;
      const start = monthStart(m),
        end = monthStart(m + 1);
      const weekday = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7;
      text(pair(m + 1) + ' 月', x, y, 28, ink, 760);
      text(number(months[m]), x + 259, y, 25, ash, 560, 'end', 142);
      for (let i = start; i < end; i++) {
        const j = i - start + weekday;
        const left = x + (j % 7) * 38,
          top = y + 19 + Math.floor(j / 7) * 26;
        rect(left, top, 32, 20, swatch(count[i]), 3);
        if (i === peak.day) circle(left + 16, top + 10, 5, paper);
      }
    }
    text('每日输入量', 73, 1180, 26, ash, 580);
    text('少', 279, 1180, 23, ash, 550, 'end');
    colors.forEach((fill, i) => rect(299 + 38 * i, 1159, 32, 20, fill, 3));
    text('多', 505, 1180, 23, ash, 550);
    text('全年  ' + number(total) + ' 次', 1007, 1180, 28, ink, 680, 'end', 441);
    peakLine(1280, 72);
  }
  return svg.join('') + '</svg>';
}
