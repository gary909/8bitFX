/* 8bitFX — mixes the rendered sections into one buffer.
   Sections are independent renders; the mix is their sum scaled by 1/n so a single
   enabled section is exactly as loud as it was before layering existed. */
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module === "object" && module.exports) { module.exports = api; }
  root.SFX = root.SFX || {};
  root.SFX.mix = api;
}(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  /* renders: render() results (nulls allowed for disabled sections)
     enabled: per-section booleans
     -> { float, frames, peak, duration, count, sampleRate } */
  /* Master ADSR over the finished mix. env = { on, attack, decay, sustain, release }
     in 0..1 slider units; attack/decay/release map to 0..0.5 s with the squared
     curve used elsewhere. Off (or missing) leaves the buffer untouched. */
  function shapeEnvelope(out, frames, rate, env) {
    if (!env || !env.on || !frames) { return; }

    var atk = Math.max(0, Math.min(1, env.attack || 0));
    var dec = Math.max(0, Math.min(1, env.decay || 0));
    var sus = Math.max(0, Math.min(1, env.sustain === undefined ? 1 : env.sustain));
    var rel = Math.max(0, Math.min(1, env.release || 0));

    var aF = Math.round(atk * atk * 0.5 * rate);
    var dF = Math.round(dec * dec * 0.5 * rate);
    var rF = Math.round(rel * rel * 0.5 * rate);

    /* keep the three ramps inside the buffer */
    var span = aF + dF + rF;
    if (span > frames) {
      var k = frames / (span || 1);
      aF = Math.floor(aF * k);
      dF = Math.floor(dF * k);
      rF = Math.max(0, frames - aF - dF);
    }

    var sF = Math.max(0, frames - aF - dF - rF);
    var i, v, t;

    for (i = 0; i < frames; i++) {
      if (i < aF) {
        v = i / aF;
      } else if (i < aF + dF) {
        v = 1 + (sus - 1) * ((i - aF) / dF);
      } else if (i < aF + dF + sF) {
        v = sus;
      } else {
        t = (i - (aF + dF + sF)) / (rF || 1);
        v = sus * (1 - t);
      }
      if (v < 0) { v = 0; }
      out[i] *= v;
    }
  }

  function combine(renders, enabled, options) {
    var i, j, count = 0, frames = 0, rate = 44100;

    for (i = 0; i < renders.length; i++) {
      if (enabled && !enabled[i]) { continue; }
      if (!renders[i] || !renders[i].frames) { continue; }
      count++;
      if (renders[i].frames > frames) { frames = renders[i].frames; }
    }

    if (!count || !frames) {
      return { float: new Float32Array(0), frames: 0, peak: 0, duration: 0, count: 0, sampleRate: rate };
    }

    var out = new Float32Array(frames), v;

    for (i = 0; i < renders.length; i++) {
      if (enabled && !enabled[i]) { continue; }
      if (!renders[i] || !renders[i].frames) { continue; }
      rate = renders[i].sampleRate || rate;
      for (j = 0; j < renders[i].frames; j++) { out[j] += renders[i].float[j]; }
    }

    /* 1/n keeps the level of a single section unchanged and stops three
       full-scale layers from slamming into the quantiser */
    var gain = 1 / count;
    for (j = 0; j < frames; j++) { out[j] *= gain; }

    /* optional master ADSR over the whole mix; off leaves the buffer untouched */
    shapeEnvelope(out, frames, rate, options && options.env);

    var peak = 0;
    for (j = 0; j < frames; j++) {
      v = out[j];
      if (v < 0) { v = -v; }
      if (v > peak) { peak = v; }
    }

    return {
      float: out,
      frames: frames,
      peak: peak,
      duration: frames / rate,
      count: count,
      sampleRate: rate
    };
  }

  return { combine: combine };
}));
