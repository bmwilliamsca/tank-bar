import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SAMPLE_RATE = 16000;
const OUT_DIR = path.join(__dirname, "..", "src", "sounds");
fs.mkdirSync(OUT_DIR, { recursive: true });

function saveSnd(file, samples) {
  const buf = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  fs.writeFileSync(path.join(OUT_DIR, file), buf);
}

function synth(sec, fn, vol = 0.4) {
  const n = Math.floor(SAMPLE_RATE * sec);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const env = Math.sin(Math.PI * Math.min(1, t * 10)) * (1 - t);
    out[i] = fn(t, i, phase) * env * vol;
    phase += (2 * Math.PI * 440) / SAMPLE_RATE;
  }
  return out;
}

saveSnd("tick.snd", synth(0.015, (t) => (Math.sin(2 * Math.PI * (850 - t * 350) * t * 0.015) >= 0 ? 1 : -1), 0.25));
saveSnd("select.snd", synth(0.06, (t) => (Math.sin(2 * Math.PI * (t < 0.5 ? 580 : 880) * (t * 0.06)) >= 0 ? 1 : -1), 0.3));
saveSnd("fire.snd", synth(0.16, (t) => (Math.random() * 2 - 1) * (1 - t * 0.5) + Math.sin(2 * Math.PI * (220 - t * 140) * (t * 0.16)) * 0.4, 0.65));
saveSnd("boom.snd", synth(0.32, () => Math.random() * 2 - 1, 0.8));
saveSnd("hit.snd", synth(0.18, (t) => (Math.sin(2 * Math.PI * (660 + t * 340) * (t * 0.18)) >= 0 ? 1 : -1), 0.45));
saveSnd("win.snd", synth(0.38, (t) => {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  const f = notes[Math.min(notes.length - 1, Math.floor(t * notes.length))];
  return Math.sin(2 * Math.PI * f * (t * 0.38)) >= 0 ? 1 : -1;
}, 0.4));
