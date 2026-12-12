// Plays her natural voice through the speakers, and knows how loud it is right now (for her mouth).

export function createAudio() {
  let ctx = null, analyser = null, data = null;
  let peak = 0.05;

  function open() {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;               // the last 20 ms or so
      data = new Float32Array(analyser.fftSize);
      analyser.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  return {
    now: () => open().currentTime,
    // What is coming out of the speakers this moment: a little behind now().
    heard: () => (ctx ? ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) : 0),

    play(samples, rate, at, { onStart, onEnd }) {
      open();
      const buffer = ctx.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(analyser);
      src.start(at);
      const timer = setTimeout(onStart, Math.max(0, (at - ctx.currentTime) * 1000));
      src.onended = onEnd;
      return {
        end: at + buffer.duration,
        stop() { clearTimeout(timer); src.onended = null; try { src.stop(); } catch { /* already over */ } src.disconnect(); }
      };
    },

    // 0..1, against the loudest she has been lately, so quiet and loud voices open her mouth alike.
    loudness() {
      if (!ctx) return 0;
      analyser.getFloatTimeDomainData(data);
      let s = 0;
      for (const x of data) s += x * x;
      const rms = Math.sqrt(s / data.length);
      peak = Math.max(rms, peak * 0.9995, 0.02);
      return Math.min(1, (rms / peak) * 1.6);
    }
  };
}
