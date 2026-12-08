// Runs the learned Best guess model in the browser. No dependencies, and no request leaves the site:
// model.json and weights.bin are served from this app's own folder. The network is a small
// character-level seq2seq (bidirectional GRU encoder, GRU decoder with attention) trained by
// scripts/ml/train.py on the library. The math here must match that script exactly.
const sigmoid = x => 1 / (1 + Math.exp(-x));
// Letters kept as themselves, because the accent changes the sound (Ágústa is not Augusta, ł is w, š is sh).
// Anything else is reduced to a plain letter. Must match ACCENTED, EXTRA_FOLD and IN_CHARS in train.py.
const ACCENTED = 'áéöíüóčšäłñıžçßćńãøğúşèřýåàěăőżīāđæūņòð';
const EXTRA_FOLD = { 'œ': 'oe', 'þ': 'th' };
const IN_CHARS = "abcdefghijklmnopqrstuvwxyz-'." + ACCENTED;
const PAD = 0, BOS = 1, EOS = 2;

// Lowercase, normalize, keep the letters the model knows and reduce the rest to plain letters. Mirrors fold() in train.py.
export function fold(text) {
  const s = text.toLowerCase().replace(/\u0307/g, '').normalize('NFC').replace(/\u2019/g, "'");
  let out = '';
  for (let c of s) {
    if (IN_CHARS.includes(c)) { out += c; continue; }
    c = (EXTRA_FOLD[c] ?? c).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const d of c) if (IN_CHARS.includes(d)) out += d;
  }
  return out;
}

// y = W x + b, W row-major [rows x cols].
function linear(W, rows, cols, x, b) {
  const y = new Float32Array(rows);
  for (let r = 0, o = 0; r < rows; r++, o += cols) {
    let sum = b ? b[r] : 0;
    for (let c = 0; c < cols; c++) sum += W[o + c] * x[c];
    y[r] = sum;
  }
  return y;
}

// PyTorch GRU gate order: reset, update, new.
function gru(p, x, h, H) {
  const gi = linear(p.wih, 3 * H, p.inSize, x, p.bih), gh = linear(p.whh, 3 * H, H, h, p.bhh);
  const next = new Float32Array(H);
  for (let i = 0; i < H; i++) {
    const r = sigmoid(gi[i] + gh[i]), z = sigmoid(gi[H + i] + gh[H + i]);
    const n = Math.tanh(gi[2 * H + i] + r * gh[2 * H + i]);
    next[i] = (1 - z) * n + z * h[i];
  }
  return next;
}

export class Transliterator {
  constructor(manifest, weights) {
    this.H = manifest.hidden;
    this.inIndex = Object.fromEntries(manifest.inVocab.map((c, i) => [c, i]));
    this.outVocab = manifest.outVocab;
    this.langTags = manifest.langTags;
    const bytes = new Int8Array(weights);
    this.t = {};
    for (const { name, shape, scale, offset } of manifest.tensors) {
      const size = shape.reduce((a, b) => a * b, 1), out = new Float32Array(size);
      for (let i = 0; i < size; i++) out[i] = bytes[offset + i] * scale;
      this.t[name] = out;
    }
    const t = this.t, H = this.H, E = t['enc_emb.weight'].length / manifest.inVocab.length;
    this.E = E;
    this.fwd = { wih: t['enc.weight_ih_l0'], whh: t['enc.weight_hh_l0'], bih: t['enc.bias_ih_l0'], bhh: t['enc.bias_hh_l0'], inSize: E };
    this.bwd = { wih: t['enc.weight_ih_l0_reverse'], whh: t['enc.weight_hh_l0_reverse'], bih: t['enc.bias_ih_l0_reverse'], bhh: t['enc.bias_hh_l0_reverse'], inSize: E };
    this.dec = { wih: t['dec.weight_ih'], whh: t['dec.weight_hh'], bih: t['dec.bias_ih'], bhh: t['dec.bias_hh'], inSize: E + 2 * H };
  }

  encode(ids) {
    const { H, E, t } = this, n = ids.length, emb = ids.map(i => t['enc_emb.weight'].subarray(i * E, (i + 1) * E));
    const f = [], b = new Array(n);
    let h = new Float32Array(H);
    for (let i = 0; i < n; i++) { h = gru(this.fwd, emb[i], h, H); f.push(h); }
    h = new Float32Array(H);
    for (let i = n - 1; i >= 0; i--) { h = gru(this.bwd, emb[i], h, H); b[i] = h; }
    const states = f.map((x, i) => { const s = new Float32Array(2 * H); s.set(x); s.set(b[i], H); return s; });
    const last = new Float32Array(2 * H); last.set(f[n - 1]); last.set(b[0], H);
    const h0 = linear(t['init.weight'], H, 2 * H, last, t['init.bias']).map(Math.tanh);
    return { states, h0 };
  }

  context(h, states) {
    const { H, t } = this, q = linear(t['attn.weight'], 2 * H, H, h), scores = states.map(s => {
      let d = 0; for (let i = 0; i < 2 * H; i++) d += s[i] * q[i]; return d;
    });
    const max = Math.max(...scores), exp = scores.map(s => Math.exp(s - max)), sum = exp.reduce((a, b) => a + b, 0);
    const ctx = new Float32Array(2 * H);
    states.forEach((s, j) => { const w = exp[j] / sum; for (let i = 0; i < 2 * H; i++) ctx[i] += w * s[i]; });
    return ctx;
  }

  step(prev, h, states) {
    const { H, E, t } = this, e = t['dec_emb.weight'].subarray(prev * E, (prev + 1) * E);
    const c1 = this.context(h, states), x = new Float32Array(E + 2 * H);
    x.set(e); x.set(c1, E);
    const next = gru(this.dec, x, h, H);
    const c2 = this.context(next, states), cat = new Float32Array(3 * H);
    cat.set(next); cat.set(c2, H);
    const o = linear(t['comb.weight'], H, 3 * H, cat, t['comb.bias']).map(Math.tanh);
    const logits = linear(t['out.weight'], this.outVocab.length, H, o, t['out.bias']);
    let max = -Infinity; for (const v of logits) if (v > max) max = v;
    let sum = 0; for (const v of logits) sum += Math.exp(v - max);
    const logZ = max + Math.log(sum), logp = logits.map(v => v - logZ);
    logp[PAD] = logp[BOS] = -1e9;
    return { logp, h: next };
  }

  // Beam search. Returns [{ kana, score }] best first, or [] when the name has no usable letters.
  transliterate(name, tag = 'none', { width = 5, maxLength = 24 } = {}) {
    const text = fold(name);
    if (!text) return [];
    const ids = [this.inIndex[`<${this.langTags.includes(tag) ? tag : 'none'}>`], ...[...text].map(c => this.inIndex[c])];
    const { states, h0 } = this.encode(ids);
    let beams = [{ toks: [BOS], score: 0, h: h0 }];
    const done = [];
    for (let step = 0; step < maxLength; step++) {
      const cand = [];
      for (const b of beams) {
        const { logp, h } = this.step(b.toks[b.toks.length - 1], b.h, states);
        const top = [...logp.keys()].sort((x, y) => logp[y] - logp[x]).slice(0, width);
        for (const i of top) cand.push({ toks: [...b.toks, i], score: b.score + logp[i], h });
      }
      cand.sort((x, y) => y.score - x.score);
      beams = [];
      for (const c of cand.slice(0, width)) (c.toks[c.toks.length - 1] === EOS ? done : beams).push(c);
      if (!beams.length || (done.length >= width && Math.max(...done.map(d => d.score)) > beams[0].score)) break;
    }
    const seen = new Set(), results = [];
    for (const c of [...done, ...beams].sort((x, y) => y.score - x.score)) {
      const kana = c.toks.slice(1).filter(i => i > EOS).map(i => this.outVocab[i]).join('');
      if (kana && !seen.has(kana)) { seen.add(kana); results.push({ kana, score: c.score }); }
    }
    return results.slice(0, width);
  }
}

let loading = null;
// Fetches the model once from this site. Rejects if it cannot be loaded; callers fall back to the rules.
export function loadTransliterator(fetchImpl = fetch, base = new URL('./model/', import.meta.url)) {
  loading ??= (async () => {
    // The weights URL carries their hash, so a cached manifest can never be paired with newer weights.
    const m = await fetchImpl(new URL('model.json', base));
    if (!m.ok) throw new Error('Model request failed.');
    const manifest = await m.json(), w = await fetchImpl(new URL(`weights.bin?v=${manifest.hash}`, base));
    if (!w.ok) throw new Error('Model request failed.');
    return new Transliterator(manifest, await w.arrayBuffer());
  })().catch(error => { loading = null; throw error; });
  return loading;
}
