// Some AAC encoders add priming samples while starting timestamps at zero.
// Decode just the lead-in and align it to the mix at packet precision. Drop
// only extra packets, never shorten the report. Opus handles its own pre-skip.
async function primingPackets(chunks, extra, source) {
  if (!extra) return 0;
  const fallback = Math.min(2, extra);
  if (!globalThis.AudioDecoder || !chunks[0].meta?.decoderConfig) return fallback;
  const head = new Float32Array(24576);
  let size = 0,
    decoder;
  try {
    decoder = new AudioDecoder({
      output(frame) {
        try {
          if (size + frame.numberOfFrames > head.length) return;
          frame.copyTo(head.subarray(size), { format: 'f32-planar', planeIndex: 0 });
          size += frame.numberOfFrames;
        } finally {
          frame.close();
        }
      },
      error() {
        size = 0;
      },
    });
    decoder.configure(chunks[0].meta.decoderConfig);
    for (const { chunk } of chunks.slice(0, 24)) decoder.decode(chunk);
    await decoder.flush();
    if (size < head.length / 2) return fallback;
    let best = 0.25,
      offset = fallback;
    for (let lag = 0; lag <= Math.min(4096, extra * 1024); lag += 4) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let i = 512; i < size - lag; i += 17) {
        const x = source[i],
          y = head[i + lag];
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
      const score = xy / Math.sqrt(xx * yy + 1e-16);
      if (score > best) {
        best = score;
        offset = Math.round(lag / 1024);
      }
    }
    return offset;
  } catch {
    return fallback;
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close();
  }
}

// WebCodecs, no screen capture or microphone. Encode against the scene's
// clock so a busy CPU, muted speakers and tab scheduling cannot shift cues.
async function movieFormat() {
  if (!globalThis.VideoEncoder || !globalThis.AudioEncoder || !globalThis.VideoFrame || !globalThis.AudioData)
    return null;
  for (const [mp4, fps, width, height] of [
    [true, 60, 1080, 1920],
    [true, 30, 1080, 1920],
    [true, 30, 720, 1280],
    [false, 30, 1080, 1920],
    [false, 30, 720, 1280],
  ]) {
    const video = {
      codec: mp4 ? (fps === 60 ? 'avc1.42002a' : width === 1080 ? 'avc1.420028' : 'avc1.42001f') : 'vp8',
      width,
      height,
      framerate: fps,
      bitrate: width === 720 ? 2800000 : fps === 60 ? 4800000 : 3800000,
      latencyMode: 'quality',
      ...(mp4 ? { avc: { format: 'avc' } } : {}),
    };
    const audio = {
      codec: mp4 ? 'mp4a.40.2' : 'opus',
      sampleRate: rate,
      numberOfChannels: 2,
      bitrate: 192000,
    };
    try {
      if (
        (await AudioEncoder.isConfigSupported(audio)).supported &&
        (await VideoEncoder.isConfigSupported(video)).supported
      )
        return { mp4, video, audio, fps };
    } catch {
      /* test the next available container */
    }
  }
  return null;
}

async function encodeMovie({ progress, signal, tracks }) {
  const format = await movieFormat();
  if (!format) throw Error('浏览器不支持带声音的视频编码。请用桌面版 Chrome 或 Edge 打开动效 HTML。');
  const { mp4, video, audio, fps } = format;
  const { width, height } = video;
  const ext = mp4 ? 'mp4' : 'webm';
  const total = Math.round(fps * S.duration);
  const step = mp4 ? 1024 : 960;
  const use = mp4 ? Mp4Muxer : WebMMuxer;
  const mux = new use.Muxer({
    target: new use.ArrayBufferTarget(),
    video: { codec: mp4 ? 'avc' : 'V_VP8', width, height, frameRate: fps },
    audio: { codec: mp4 ? 'aac' : 'A_OPUS', numberOfChannels: 2, sampleRate: rate },
    firstTimestampBehavior: 'offset',
    ...(mp4 ? { fastStart: 'in-memory' } : {}),
  });
  progress(0, ext);
  const mix = mixSound(await audioStems(), tracks);
  signal.throwIfAborted();
  let failure,
    frames = 0;
  const chunks = [];
  const fail = (e) => {
    failure = e;
  };
  const v = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        mux.addVideoChunk(chunk, meta);
        frames++;
      } catch (e) {
        fail(e);
      }
    },
    error: fail,
  });
  const a = new AudioEncoder({
    output: (chunk, meta) => {
      chunks.push({ chunk, meta });
    },
    error: fail,
  });
  const us = (i, scale) => Math.round((i * 1e6) / scale);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
  const left = mix.getChannelData(0),
    right = mix.getChannelData(1);
  const pcm = new Float32Array(step * 2);
  let sample = 0;
  const verify = () => {
    signal.throwIfAborted();
    if (failure) throw Error('当前设备未能完成音视频编码，请关闭其他正在录制或导出的视频后重试。');
  };
  try {
    cv.width = width;
    cv.height = height;
    a.configure(audio);
    v.configure(video);
    for (let i = 0; i < total; i++) {
      verify();
      while (v.encodeQueueSize > 5 || a.encodeQueueSize > 16) {
        await wait();
        verify();
      }
      filmFrame(i / fps);
      const timestamp = us(i, fps);
      const frame = new VideoFrame(cv, { timestamp, duration: us(i + 1, fps) - timestamp });
      try {
        v.encode(frame, { keyFrame: i % (2 * fps) === 0 });
      } finally {
        frame.close();
      }
      while (sample < ((i + 1) * rate) / fps && sample < mix.length) {
        const n = Math.min(step, mix.length - sample);
        pcm.set(left.subarray(sample, sample + n));
        pcm.set(right.subarray(sample, sample + n), n);
        const block = new AudioData({
          format: 'f32-planar',
          numberOfChannels: 2,
          sampleRate: rate,
          numberOfFrames: n,
          timestamp: us(sample, rate),
          data: pcm,
        });
        try {
          a.encode(block);
        } finally {
          block.close();
        }
        sample += n;
      }
      if (i % 6 === 5) {
        progress(Math.floor(((i + 1) * 98) / total), ext);
        await wait();
      }
    }
    await Promise.all([v.flush(), a.flush()]);
    verify();
    const expected = mix.length / step;
    if (frames !== total || chunks.length < expected) throw Error('音视频轨不完整，请重试。');
    const trim = mp4 ? await primingPackets(chunks, chunks.length - expected, left) : 0;
    verify();
    for (let i = 0; i < expected; i++) {
      const { chunk, meta } = chunks[i + trim];
      mux.addAudioChunk(chunk, i ? meta : chunks[0].meta, us(i * step, rate));
    }
    mux.finalize();
    const blob = new Blob([mux.target.buffer], { type: 'video/' + ext });
    return { blob, ext, width, height, fps, seconds: S.duration };
  } finally {
    if (v.state !== 'closed') v.close();
    if (a.state !== 'closed') a.close();
    cv.width = 1080;
    cv.height = 1920;
  }
}
