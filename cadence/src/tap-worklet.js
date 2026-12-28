// Transmet le son capté, mélangé en mono, par blocs de 2048 échantillons.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; }
  process([input]) {
    const c = input.length, len = input[0]?.length ?? 128;
    for (let i = 0; i < len; i++) {
      let v = 0; for (let k = 0; k < c; k++) v += input[k][i];
      this.b[this.n++] = c ? v / c : 0;
      if (this.n === 2048) { this.port.postMessage({ s: this.b, end: currentTime + (i + 1) / sampleRate }); this.b = new Float32Array(2048); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
