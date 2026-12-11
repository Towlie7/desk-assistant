// Speaks a reply one mood section at a time: one utterance per section, so each mood switches exactly
// when its words start. A new reply (or cancel) ends the old run; its onEnd fires once, and anything
// its leftover utterances report afterwards is ignored.

export function createSectionSpeaker({ synth, makeUtterance }) {
  let run = null;   // the run speaking now

  function speak(sections, { onStart = () => {}, onSection = () => {}, onEnd = () => {} } = {}) {
    if (run) run.finish();
    synth.cancel();
    const parts = sections.filter((s) => s.text && s.text.trim());
    if (!parts.length) { run = null; return { cancel() {} }; }

    const me = {
      done: false, started: false, utterances: [],
      finish() {
        if (me.done) return;
        me.done = true;
        if (run === me) run = null;
        onEnd();
      }
    };
    run = me;
    parts.forEach((s, i) => {
      const u = makeUtterance(s.text);
      u.onstart = () => {
        if (me.done) return;
        if (!me.started) { me.started = true; onStart(); }
        onSection(i, s.mood);
      };
      u.onend = () => { if (i === parts.length - 1) me.finish(); };
      // A failed section stops the rest too: speaking on while she counts as finished would let her hear herself.
      u.onerror = () => { if (me.done) return; synth.cancel(); me.finish(); };
      me.utterances.push(u);
      synth.speak(u);
    });
    return {
      utterances: me.utterances,   // held while she speaks: Chromium can lose onend for an utterance nothing references
      cancel() {
        if (me.done) return;
        synth.cancel();
        me.finish();
      }
    };
  }

  return { speak };
}
