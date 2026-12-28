// Every score has its own eight-bar loop and motion envelope. Capture the
// choice with the montage before asynchronous decoding starts.
const rate = 48000;
function scorePosition(sec, duration, { joinAt, bpm }) {
  if (duration <= 32 || sec < joinAt) return sec;
  const loop = (32 * 60) / bpm;
  return joinAt - loop + ((sec - joinAt) % loop);
}
function strengthAt(sec) {
  if (cut.music === 'none') return 0;
  const meter = scores[scoreId].meter;
  const at = scorePosition(sec, S.duration, movieMusic[scoreId]);
  return meter[clamp(Math.floor(at * 60), 0, meter.length - 1)] / 255;
}
function soundtrack(score, fx, plan, song) {
  const { joinAt, bpm } = song;
  const loopSeconds = (32 * 60) / bpm;
  const samples = Math.round(plan.duration * rate);
  const make = () => new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: samples });
  const music = make(),
    effects = make();
  if (score.length < 32 * rate - 2048 || fx.length < 32 * rate - 2048) throw Error('内置音频不完整。');
  for (let ch = 0; ch < 2; ch++) {
    const raw = score.getChannelData(ch),
      target = music.getChannelData(ch);
    const dst = effects.getChannelData(ch),
      src = fx.getChannelData(ch);
    if (plan.duration === 32) target.set(raw.subarray(0, samples));
    else
      for (let i = 0; i < samples; i++) {
        const sec = i / rate,
          at = scorePosition(sec, plan.duration, song);
        let value = raw[Math.round(at * rate)] || 0;
        const splice = at - joinAt + 0.29;
        if (plan.duration > 32 && splice > 0) {
          const k = ((splice / 0.29) * Math.PI) / 2;
          value = value * Math.cos(k) + raw[Math.round((at - loopSeconds) * rate)] * Math.sin(k);
        }
        target[i] = value * smooth(plan.duration - sec, 0, 1.34);
      }
    const copy = (from, to, start, scale = 1) => {
      const len = Math.round((to - from) * rate);
      const first = Math.round(from * rate),
        out = Math.round(start * rate);
      for (let i = 0; i < len && first + i < src.length && out + i < samples; i++)
        dst[out + i] += src[first + i] * scale * Math.min(1, i / 194, (len - i) / 194);
    };
    for (const part of plan.chapters) {
      const { id, start, origin } = part;
      const segment = {
        intro: [0, 3.58],
        week: [4.06, 7.42],
        calendar: [7.93, 17.46],
        depth: [18.04, 21.33],
        race: [21.96, 27.63],
        outro: [28.18, 32],
      }[id];
      if (segment) copy(...segment, start + segment[0] - origin);
      if (start) copy(3.602, 4.025, start - 0.18, 0.76);
    }
  }
  const L = effects.getChannelData(0),
    R = effects.getChannelData(1);
  function tick(at, frequency, power, pan, tail = 0.095, body = 0.25) {
    const pos = Math.round(at * rate),
      len = Math.round(tail * rate);
    const l = Math.sqrt(1 - pan),
      r = Math.sqrt(1 + pan);
    for (let i = 0; i < len && pos + i < samples; i++) {
      const u = i / rate;
      const phase = TAU * frequency * (u - body * 0.008 * (1 - Math.exp(-u / 0.008)));
      const amp =
        power * (1 - Math.exp(-u / 0.0014)) * Math.exp((-6 * i) / len) * Math.min(1, (len - i) / 80);
      const tone = amp * (Math.sin(phase) + 0.26 * Math.sin(phase * 1.96));
      L[pos + i] += l * tone;
      R[pos + i] += r * tone;
    }
  }
  for (const part of plan.chapters) {
    const { id, start } = part;
    if (id === 'months') {
      for (let i = 0; i < 12; i++) tick(start + 0.49 + i * 0.1875, 507 + i * 24, 0.18, ((i % 3) - 1) * 0.27);
      tick(start + 3.23, 1240, 0.22, 0, 0.24);
      tick(start + 3.31, 1630, 0.15, 0, 0.18);
      S.highlights.forEach((a, i) => tick(start + a - 21.7, 714 + i * 107, 0.17, 0));
      continue;
    }
    if (id === 'agents') {
      const { lights, landings } = agentTiming(D.agents.length);
      lights.forEach((at, i) => {
        const pan = (agentSlot(i, lights.length).x - 360) / 550;
        tick(start + at, 705 + 37 * (i % 6), 0.18, pan, 0.116, 0.63);
        tick(start + at + 0.38, 231, 0.092, pan, 0.063, -0.27);
        if (i === 0 || i === lights.length - 1 && lights.length > 2)
          tick(start + landings[i], 249, 0.18, pan, 0.12, -0.42);
      });
    }
    const events = accents(id);
    if (!events.length) continue;
    const f0 = {
      agents: 795,
      projects: 371,
      album: 280,
      clock: 1320,
      heat: 641,
      lengths: 457,
      topics: 677,
      radar: 912,
      terms: 582,
      models: 399,
    }[id];
    events.forEach((time, i) => {
      const pan = 0.48 * (i / Math.max(1, events.length - 1) - 0.5);
      const soft = id === 'clock' || id === 'heat' || id === 'agents';
      tick(start + time, f0 * (1 + 0.081 * (i % 5)), soft ? 0.112 : 0.184, pan, soft ? 0.059 : 0.126, 0.33);
      if (id === 'album' || id === 'projects') tick(start + time + 0.033, 156, 0.25, pan, 0.116, -0.42);
      if (id === 'topics') tick(start + time + 0.15, 1164, 0.142, -pan, 0.105);
    });
    const surprise = {
      agents: events.at(-1) + 0.62,
      heat: 3.12,
      clock: 2.94,
      lengths: 2.09,
      radar: 2.92,
      models: 2.61,
      terms: 0.71,
    }[id];
    if (surprise) {
      tick(start + surprise, 990, 0.194, 0, 0.21);
      tick(start + surprise + 0.064, 1650, 0.124, 0.19, 0.26);
    }
  }
  return [music, effects];
}

let soundCache;
function audioStems() {
  if (!soundCache) {
    const decoder = new OfflineAudioContext(2, rate, rate);
    const plan = montage,
      song = movieMusic[scoreId],
      shift = calendarOffset;
    const pending = Promise.all(
      [scores[scoreId].audio, effectAudio].map((str) =>
        decoder.decodeAudioData(Uint8Array.from(atob(str), (x) => x.charCodeAt(0)).buffer),
      ),
    )
      .then(([original, ui]) => {
        const [score, effects] = soundtrack(original, ui, plan, song);
        if (!plan.chapters.some((c) => c.id === 'calendar')) return [score, effects];
        const left = effects.getChannelData(0),
          right = effects.getChannelData(1);

        for (let i = 0; i < D.active.length; i++) {
          const { n, day, date } = D.active[i],
            peak = i === peakIndex;
          const first = !i || date.slice(0, 7) !== D.active[i - 1].date.slice(0, 7);
          const pressure = Math.log1p(n) / Math.log1p(peakValue);
          const pitch = 665 + 450 * pressure + 83 * pressure * pressure + 42 * Math.sin(day * 4.9);
          const pan = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) * 0.1 - 0.3;
          const at = Math.round((timeMarks[i] + shift) * rate);
          const gap = (timeMarks[i + 1] ?? 17) - timeMarks[i];
          const speed = Math.min(1, Math.max(0.38, gap / 0.074));
          const gain = (0.255 + 0.13 * pressure + 0.045 * first) * Math.sqrt(speed);
          const duration = peak ? 0.248 : 0.071 * speed;
          for (let j = 0; j < Math.floor(duration * rate); j++) {
            const sec = j / rate,
              x = sec / speed;
            const tone = (freq, k) =>
              Math.sin(2 * Math.PI * freq * (x - k * 0.006 * (1 - Math.exp(-x / 0.006))));
            const envelope = (1 - Math.exp(-x / 0.0014)) * Math.exp(-x / 0.014);
            let v = gain * envelope * (tone(pitch * 1.17, 0.57) + 0.37 * tone(pitch * 0.46, -0.26));
            if (first) v += 0.08 * Math.sin(2 * Math.PI * 2160 * x) * Math.exp(-x / 0.006);
            if (peak) {
              v += 0.24 * tone(201, -2) * Math.exp(-sec / 0.029);
              for (const [delay, freq] of [
                [0.035, 1510],
                [0.081, 2025],
              ]) {
                const u = sec - delay;
                if (u >= 0)
                  v +=
                    0.133 *
                    Math.sin(2 * Math.PI * freq * u) *
                    (1 - Math.exp(-u / 0.001)) *
                    Math.exp(-u / 0.038);
              }
            }
            v *= Math.min(1, (duration - sec) * 500);
            left[at + j] += v * Math.sqrt(1 - pan);
            right[at + j] += v * Math.sqrt(1 + pan);
          }
        }
        return [score, effects];
      })
      .catch((error) => {
        if (soundCache === pending) soundCache = null;
        throw error;
      });
    soundCache = pending;
  }
  return soundCache;
}
const mixLevels = [0.97, 1.41];
function limitMix(x) {
  return Math.abs(x) < 0.715 ? x : Math.sign(x) * (0.715 + 0.114 * Math.tanh((Math.abs(x) - 0.715) / 0.114));
}
function mixSound([music, effects], [bg, fx]) {
  const len = Math.round(rate * S.duration);
  const mix = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: len });
  for (let ch = 0; ch < 2; ch++) {
    const a = music.getChannelData(ch),
      b = effects.getChannelData(ch),
      pcm = mix.getChannelData(ch);
    if (a.length < len - 2048 || b.length < len - 2048) throw Error('音频解码不完整。');
    for (let i = 0; i < len; i++) {
      const x = (bg ? mixLevels[0] * (a[i] || 0) : 0) + (fx ? mixLevels[1] * (b[i] || 0) : 0);
      pcm[i] = limitMix(x);
    }
  }
  return mix;
}
