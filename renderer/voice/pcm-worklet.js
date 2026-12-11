// Runs on the audio thread: collects the microphone (already 16 kHz mono, set by the AudioContext)
// into 20 ms frames of 320 samples and hands each one to the page.
class PcmFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(320);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === 320) { this.port.postMessage(this.buf); this.buf = new Float32Array(320); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('pcm-frames', PcmFrames);
