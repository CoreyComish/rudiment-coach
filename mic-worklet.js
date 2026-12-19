// Rudiment Coach: onset (hit) detector, runs on the audio thread.
// Input is the mic signal after a high-pass filter (set up on the main thread),
// so the pad's stick attack stands out and the app's soft sine click mostly doesn't.
// Posts {o: frame, p: peak} for each hit (frame = sample index on the AudioContext clock)
// and {l: level} about every 30 ms for the level meter.
class Onset extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    this.rf = Math.exp(-1 / (0.004 * sr)); // fast envelope release, 4 ms
    this.up = 1 / (1.0 * sr); // noise floor rises slowly (1 s)
    this.dn = 1 / (0.02 * sr); // and falls quickly (20 ms)
    this.ref = Math.round(0.025 * sr); // at most one hit per 25 ms
    this.rearmT = Math.round(0.12 * sr);
    this.pkT = Math.round(0.008 * sr); // measure each hit's peak over 8 ms
    this.fast = 0;
    this.floor = 1e-4;
    this.last = -1e12;
    this.armed = true;
    this.pk = 0;
    this.pend = null;
    this.lv = 0;
    this.lvN = 0;
    this.setSens(6);
    this.port.onmessage = (e) => {
      if (e.data && e.data.sens != null) this.setSens(e.data.sens);
    };
  }
  // sensitivity 1-10: higher = quieter hits count
  setSens(s) {
    this.ratio = 3 + (10 - s) * 2.5;
    this.min = Math.pow(10, -(2 + s * 0.25));
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    const base =
      typeof currentFrame === "number" ? currentFrame : Math.round(currentTime * sampleRate);
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        const x = Math.abs(ch[i]),
          f = base + i;
        const fa = (this.fast = x > this.fast ? x : this.fast * this.rf);
        this.floor += (fa - this.floor) * (fa > this.floor ? this.up : this.dn);
        if (this.floor < 1e-5) this.floor = 1e-5;
        if (fa > this.lv) this.lv = fa;
        if (this.pend) {
          if (fa > this.pend.p) this.pend.p = fa;
          if (f - this.pend.o >= this.pkT) {
            this.port.postMessage({ o: this.pend.o, p: this.pend.p });
            this.pk = this.pend.p;
            this.pend = null;
          }
        }
        if (!this.armed && !this.pend && (fa < this.pk * 0.3 || f - this.last > this.rearmT))
          this.armed = true;
        // A much louder attack soon after a quiet one (say a real hit just after the click
        // leaking in) is a hit of its own, even inside the 25 ms guard.
        const louder = !this.pend && f - this.last >= this.pkT && fa > this.pk * 3;
        const ready = (this.armed && f - this.last >= this.ref) || louder;
        if (ready && fa > this.min && fa > this.floor * this.ratio) {
          this.armed = false;
          this.last = f;
          this.pend = { o: f, p: fa };
          this.pk = fa;
        }
      }
    }
    if ((this.lvN += 128) >= sampleRate * 0.03) {
      this.port.postMessage({ l: this.lv });
      this.lv = 0;
      this.lvN = 0;
    }
    return true;
  }
}
registerProcessor("onset", Onset);
