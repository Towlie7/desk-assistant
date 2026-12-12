// Sends each utterance to the natural voice or to Windows. If the natural voice fails part way, the text it had
// not spoken yet, and the rest of that reply, is spoken by Windows. cancel() (which every new reply does first)
// gives the natural voice another chance.

// toWindows(text) makes a Windows utterance with her best Windows voice. onProblem(message) hears how the natural
// voice is doing: why it failed, or '' once it has worked.
export function createRouter({ natural, windows, toWindows, onProblem = () => {} }) {
  let gen = 0, failed = false;
  let pending = [];            // given to the natural voice, not finished yet
  const held = new Set();      // Windows utterances being spoken: Chromium can lose onend for one nothing references

  function handOver(u, text, started) {
    const w = toWindows(text);
    held.add(w);
    w.onstart = () => { if (!started) u.onstart(); };
    w.onboundary = (e) => { if (u.onboundary) u.onboundary(e, w); };
    w.onend = () => { held.delete(w); u.onend(); };
    w.onerror = (e) => { held.delete(w); u.onerror(e); };
    windows.speak(w);
  }

  function speak(u) {
    if (!u.natural) { windows.speak(u); return; }
    if (failed) { handOver(u, u.text, false); return; }
    const g = gen;
    let started = false;
    pending.push(u);
    natural.speak({
      text: u.text, voice: u.voice, rate: u.rate,
      onstart: () => { if (g === gen) { started = true; u.onstart(); } },
      onend: () => {
        if (g !== gen) return;
        pending = pending.filter((p) => p !== u);
        onProblem('');
        u.onend();
      },
      onerror: ({ error, rest }) => {
        if (g !== gen) return;
        failed = true;
        onProblem(error);
        const left = pending;
        pending = [];
        for (const p of left) handOver(p, p === u ? rest : p.text, p === u && started);
      }
    });
  }

  function cancel() {
    gen++;
    failed = false;
    pending = [];
    held.clear();
    natural.cancel();
    windows.cancel();
  }

  return { speak, cancel };
}
