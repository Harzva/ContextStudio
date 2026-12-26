// The same sample clock drives listening, individual taps and the movie.
// The score and transition sounds are original, non-personal stereo stems.
// Calendar chirps are synthesized here from the current report only.
const rate = 48000;
let soundCache;
function audioStems() {
  if (!soundCache) {
    const decoder = new OfflineAudioContext(2, rate, rate);
    soundCache = Promise.all(
      stems.map((str) => decoder.decodeAudioData(Uint8Array.from(atob(str), (x) => x.charCodeAt(0)).buffer)),
    )
      .then(([score, effects]) => {
        const left = effects.getChannelData(0),
          right = effects.getChannelData(1);
        for (let i = 0; i < D.active.length; i++) {
          const { n, day, date } = D.active[i],
            peak = i === peakIndex;
          const first = !i || date.slice(0, 7) !== D.active[i - 1].date.slice(0, 7);
          const pressure = Math.log1p(n) / Math.log1p(peakValue);
          const pitch = 665 + 450 * pressure + 83 * pressure * pressure + 42 * Math.sin(day * 4.9);
          const pan = ((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7) * 0.1 - 0.3;
          const at = Math.round(timeMarks[i] * rate);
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
        soundCache = null;
        throw error;
      });
  }
  return soundCache;
}
function mixSound([music, effects], [bg, fx]) {
  const len = rate * S.duration;
  const mix = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: len });
  for (let ch = 0; ch < 2; ch++) {
    const a = music.getChannelData(ch),
      b = effects.getChannelData(ch),
      pcm = mix.getChannelData(ch);
    if (a.length < len - 2048 || b.length < len - 2048) throw Error('音频解码不完整。');
    for (let i = 0; i < len; i++) {
      const x = (bg ? 0.97 * (a[i] || 0) : 0) + (fx ? 1.41 * (b[i] || 0) : 0);
      pcm[i] =
        Math.abs(x) < 0.715 ? x : Math.sign(x) * (0.715 + 0.114 * Math.tanh((Math.abs(x) - 0.715) / 0.114));
    }
  }
  return mix;
}
