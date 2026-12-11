// Decides, frame by frame, when someone has started and finished talking.
//   'waiting'  nothing said yet
//   'speech'   talking (or a short pause inside it)
//   'end'      silence long enough after speech: the request is over
//   'timeout'  nobody started talking in time
//   'max'      the recording hit its length cap
export function createEndpointer({ frameMs = 20, silenceMs = 800, maxMs = 20000, startTimeoutMs = Infinity, minLevel = 0.01 } = {}) {
  let frames = 0, silent = 0, started = false;
  return {
    feed(frame) {
      frames++;
      let sum = 0;
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
      const loud = frame.length > 0 && Math.sqrt(sum / frame.length) > minLevel;
      const elapsed = frames * frameMs;
      if (!started) {
        if (loud) { started = true; silent = 0; return elapsed >= maxMs ? 'max' : 'speech'; }
        return elapsed >= startTimeoutMs ? 'timeout' : 'waiting';
      }
      silent = loud ? 0 : silent + 1;
      if (silent * frameMs >= silenceMs) return 'end';
      if (elapsed >= maxMs) return 'max';
      return 'speech';
    }
  };
}
