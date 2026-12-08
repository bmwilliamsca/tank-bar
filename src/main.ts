import { device } from "@shared/device";
import manifest from "./appmeta/manifest.json";

// Tank-Bar: best-of-3 turn-based artillery for the 72x16 front display.
// Controls: wheel = angle, OK = lock angle / fire, Start = next weapon,
// Start (hold) = switch CPU / 2P, OK (hold) = CPU difficulty, Back = quit.

declare const localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };

const APP = manifest.id;
const TICK_MS = 70;
const W = 72;
const G = 0.16; // gravity, px per tick^2
const V_MAX = 3.2; // px per tick at power 100
const WIND_K = 0.004;

const WHITE = "#FFFFFFFF";
const GOLD = "#FFD54FFF";
const CYAN = "#00E5FFFF";
const CORAL = "#FF5252FF";
const LIME = "#76FF03FF";
const MAGENTA = "#FF4081FF";
const SKY = "#80D8FFFF";
const GRASS = "#2E7D32FF";
const ORANGE = "#FF9100FF";
const CORE = "#FFF59DFF";
const GREY = "#9E9E9EFF";
const DEAD = "#616161FF";
const RED_NUKE = "#FF1744FF";
const AMBER = "#FFAB40FF";
const PURPLE = "#B388FFFF";
const BROWN = "#A1887FFF";
const TEAL = "#1DE9B6FF";

type Mode = "CPU" | "2P";
type Phase = "AIM" | "POWER" | "CPU" | "FLY" | "ROLL" | "BOOM" | "ROUND_OVER" | "OVER";
type SoundName = "tick" | "select" | "fire" | "boom" | "hit" | "win";

interface Settings {
  mode: Mode;
  diff: number;
}

const SETTINGS_VERSION = 1;
const DEFAULTS: Settings = { mode: "CPU", diff: 1 };

interface Tank {
  x: number;
  hp: number;
  angle: number;
  weapon: number;
  ammo: number[]; // per weapon, -1 = unlimited
}

interface Weapon {
  radius: number;
  dmg: number;
  speed: number; // launch speed multiplier
  windK: number; // wind multiplier
  dirt: boolean;
  ammo: number; // shots per round, -1 = unlimited (max 3 shown as pips)
  bounce: number; // times the shell hops off the ground before exploding
  spread: number; // 1 = three small blasts side by side
  deep: number; // extra depth dug in a 3-wide shaft
  roll: number; // max columns rolled along ground before exploding
  color: string;
  icon: number[][]; // [dx, dy, w, h, white?] inside a 5x5 box
}

interface Proj {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface Crate {
  x: number;
  kind: "HP" | "AMMO";
}

// One thing on screen. Rectangles use w/h, text uses t.
interface Item {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  c: string;
  z: number;
  t?: string;
  font?: string;
  mid?: boolean;
}

const WEAPONS: Weapon[] = [
  // 0 SHELL: the reliable default
  { radius: 3, dmg: 30, speed: 1, windK: 1, dirt: false, ammo: -1, bounce: 0, spread: 0, deep: 0, roll: 0, color: GOLD, icon: [[1, 1, 3, 3, 0], [2, 2, 1, 1, 1]] },
  // 1 BIG: bigger blast, heavier (less wind)
  { radius: 5, dmg: 45, speed: 0.95, windK: 0.7, dirt: false, ammo: 3, bounce: 0, spread: 0, deep: 0, roll: 0, color: MAGENTA, icon: [[0, 1, 5, 3, 0], [1, 0, 3, 5, 0], [2, 2, 1, 1, 1]] },
  // 2 DIRT: piles up cover
  { radius: 4, dmg: 8, speed: 1, windK: 1, dirt: true, ammo: 3, bounce: 0, spread: 0, deep: 0, roll: 0, color: LIME, icon: [[0, 3, 5, 2, 0], [1, 2, 3, 1, 0], [2, 1, 1, 1, 0]] },
  // 3 SNIPER: tiny blast, big damage, ignores wind
  { radius: 2, dmg: 55, speed: 1.1, windK: 0, dirt: false, ammo: 3, bounce: 0, spread: 0, deep: 0, roll: 0, color: SKY, icon: [[0, 2, 4, 1, 0], [4, 2, 1, 1, 1], [0, 1, 1, 3, 0]] },
  // 4 NUKE: huge blast, one per round
  { radius: 7, dmg: 70, speed: 0.92, windK: 0.5, dirt: false, ammo: 1, bounce: 0, spread: 0, deep: 0, roll: 0, color: RED_NUKE, icon: [[0, 0, 5, 3, 0], [2, 3, 1, 2, 0], [1, 1, 3, 1, 1]] },
  // 5 SCATTER: three small blasts, 5 px apart
  { radius: 2, dmg: 22, speed: 1, windK: 1, dirt: false, ammo: 3, bounce: 0, spread: 1, deep: 0, roll: 0, color: AMBER, icon: [[0, 3, 1, 1, 0], [2, 0, 1, 1, 0], [4, 3, 1, 1, 0]] },
  // 6 BOUNCER: hops once off the ground, good for hitting behind hills
  { radius: 3, dmg: 28, speed: 1, windK: 1, dirt: false, ammo: 3, bounce: 1, spread: 0, deep: 0, roll: 0, color: PURPLE, icon: [[0, 1, 1, 3, 0], [1, 0, 3, 1, 0], [4, 1, 1, 3, 0]] },
  // 7 DIGGER: drills a shaft into the ground
  { radius: 3, dmg: 12, speed: 1, windK: 1, dirt: false, ammo: 3, bounce: 0, spread: 0, deep: 3, roll: 0, color: BROWN, icon: [[2, 0, 1, 3, 0], [1, 3, 3, 1, 0], [2, 4, 1, 1, 0]] },
  // 8 ROLLER: rolls along the terrain contour until hitting a tank or steep wall
  { radius: 3, dmg: 36, speed: 0.98, windK: 0.8, dirt: false, ammo: 3, bounce: 0, spread: 0, deep: 0, roll: 14, color: TEAL, icon: [[1, 1, 3, 3, 0], [0, 4, 5, 1, 1]] },
];

const HUD_IDS = ["hud", "wi0", "wi1", "wi2", "am0", "am1", "am2", "aim0", "aim1", "pwr"];
const DIFF_NAMES = ["EASY", "NORMAL", "HARD"];
const DIFF_NOISE = [9, 4, 1]; // CPU aim error in pixels
const BOOM_SCALE = [0.5, 0.9, 1, 0.6];
const TANK_X = [10, 61];

// ---------- sound ----------

let audioWarned = false;
let sndPrefix = "sounds/";
let sndOk = false;
let lastSndAt = 0;
let winTimer: ReturnType<typeof setTimeout> | null = null;

type AudioArg = { application_name: string; path: string };

function triggerSndNow(name: SoundName): void {
  const now = Date.now();
  if (now - lastSndAt < 110) return;
  lastSndAt = now;
  const audioFn = (device as unknown as { AudioPlay?: (a: AudioArg) => unknown }).AudioPlay;
  if (typeof audioFn !== "function") {
    if (!audioWarned) {
      audioWarned = true;
      console.error(APP + ": device.AudioPlay is missing");
    }
    return;
  }
  const attempt = (prefix: string, retry: boolean): void => {
    const fail = (err: unknown) => {
      if (retry && !sndOk) {
        attempt(prefix === "sounds/" ? "" : "sounds/", false);
        return;
      }
      if (audioWarned) return;
      audioWarned = true;
      console.error(APP + ": AudioPlay failed: " + (err instanceof Error ? err.message : String(err)));
    };
    try {
      void Promise.resolve(audioFn.call(device, { application_name: APP, path: prefix + name + ".snd" }))
        .then(() => {
          sndOk = true;
          sndPrefix = prefix;
        })
        .catch(fail);
    } catch (err) {
      fail(err);
    }
  };
  attempt(sndPrefix, true);
}

function playSnd(name: SoundName): void {
  if (stopped) return;
  if (name === "win") {
    if (winTimer !== null) clearTimeout(winTimer);
    winTimer = setTimeout(() => {
      winTimer = null;
      if (!stopped) triggerSndNow("win");
    }, 180);
    return;
  }
  triggerSndNow(name);
}

// ---------- display queue: only changed elements are sent, one request at a time ----------

const sig = new Map<string, string>();
const sent = new Set<string>();
const inflight = new Set<string>();
const pendDraw = new Map<string, Item>();
const pendClear = new Set<string>();
let busy = false;
let stopped = false;

const report = (err: unknown) =>
  console.error(APP + ": " + (err instanceof Error ? err.message : String(err)));

function R(id: string, x: number, y: number, w: number, h: number, c: string, z: number): Item {
  return { id, x, y, w, h, c, z };
}

function T(id: string, x: number, y: number, t: string, c: string, z: number, font: string, mid: boolean): Item {
  return { id, x, y, w: 0, h: 0, c, z, t, font, mid };
}

function sigOf(i: Item): string {
  return i.x + "," + i.y + "," + i.w + "," + i.h + "," + i.c + "," + i.z + "," + (i.t === undefined ? "" : i.t);
}

function toEl(i: Item): Record<string, unknown> {
  if (i.t !== undefined) {
    return {
      id: i.id,
      type: "text",
      text: i.t,
      font: i.font || "tiny",
      color: i.c,
      x: i.x,
      y: i.y,
      align: i.mid ? "center" : "top_left",
      z_index: i.z,
    };
  }
  return {
    id: i.id,
    type: "rectangle",
    x: i.x,
    y: i.y,
    width: i.w,
    height: i.h,
    fill: "solid",
    fill_colors: [i.c],
    border_width: 0,
    align: "top_left",
    z_index: i.z,
  };
}

function put(i: Item): void {
  const s = sigOf(i);
  if (sig.get(i.id) === s) return;
  sig.set(i.id, s);
  pendDraw.set(i.id, i);
  pendClear.delete(i.id);
}

function drop(id: string): void {
  if (!sig.has(id)) return;
  sig.delete(id);
  pendDraw.delete(id);
  if (sent.has(id) || inflight.has(id)) pendClear.add(id);
}

function dropAll(): void {
  const ids: string[] = [];
  sig.forEach((_v, k) => {
    ids.push(k);
  });
  ids.forEach((id) => drop(id));
}

async function flush(): Promise<void> {
  if (busy || stopped) return;
  if (pendDraw.size === 0 && pendClear.size === 0) return;
  busy = true;
  const draws: Item[] = [];
  const clears: string[] = [];
  pendDraw.forEach((it) => {
    draws.push(it);
    inflight.add(it.id);
  });
  pendClear.forEach((id) => {
    clears.push(id);
  });
  pendDraw.clear();
  pendClear.clear();
  try {
    if (clears.length > 0) {
      await device.DisplayClear({ application_name: APP, element_ids: clears } as never);
      clears.forEach((id) => sent.delete(id));
    }
    if (draws.length > 0) {
      await device.DisplayDraw({ application_name: APP, priority: 50, elements: draws.map(toEl) } as never);
      draws.forEach((it) => sent.add(it.id));
    }
  } catch (err) {
    report(err);
  } finally {
    inflight.clear();
    busy = false;
    if (!stopped && (pendDraw.size > 0 || pendClear.size > 0)) void flush();
  }
}

// ---------- game state ----------

let mode: Mode = "CPU";
let pendingModeConfirm: Mode | null = null;
let pendingModeTimer: ReturnType<typeof setTimeout> | null = null;

function clearPendingModeConfirm(): void {
  pendingModeConfirm = null;
  if (pendingModeTimer !== null) {
    clearTimeout(pendingModeTimer);
    pendingModeTimer = null;
  }
}

function requestModeSwitch(): void {
  const current = normalizeMode(mode, "CPU");
  const target: Mode = current === "CPU" ? "2P" : "CPU";
  clearPendingModeConfirm();
  pendingModeConfirm = target;
  playSnd("select");
  showToast((target === "2P" ? "VS 2P?" : "VS CPU?") + " OK=YES");
  pendingModeTimer = setTimeout(() => {
    if (pendingModeConfirm !== null) {
      clearPendingModeConfirm();
      showToast("KEPT " + (normalizeMode(mode, "CPU") === "2P" ? "VS 2P" : "VS CPU"));
      void flush();
    }
  }, 4000);
}

function confirmModeSwitch(): boolean {
  if (pendingModeConfirm === null) return false;
  const target = normalizeMode(pendingModeConfirm, mode);
  clearPendingModeConfirm();
  setModeSafe(target);
  playSnd("select");
  resetSeries();
  showToast(modeLabel(mode) + " BO3");
  return true;
}
let diff = 1; // 0 easy, 1 normal, 2 hard
let bounces = 0;
let phase: Phase = "AIM";
let terrain: number[] = [];
let spanN = 0;
const tanks: [Tank, Tank] = [mkTank(0), mkTank(1)];
let wins: [number, number] = [0, 0];
let roundNum = 1;
let turnCount = 0;
let crate: Crate | null = null;
let turn: 0 | 1 = 0;
let wind = 0;
let power = 10;
let powerDir = 1;
let cpuPower = 60;
let cpuTicks = 0;
let proj: Proj = { x: 0, y: 0, vx: 0, vy: 0 };
let rollDir = 1;
let rollSteps = 0;
let prevC = -1;
let prevR = -1;
let boomF = 0;
let boomX = 0;
let boomRow = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let lastTickSfx = 0;

function mkTank(i: number): Tank {
  return { x: TANK_X[i], hp: 100, angle: 45, weapon: 0, ammo: WEAPONS.map((w) => w.ammo) };
}

function normalizeMode(raw: unknown, fallback: Mode = "CPU"): Mode {
  const fb: Mode = fallback === "2P" ? "2P" : "CPU";
  if (raw === "2P" || raw === "P" || raw === 2 || raw === "2") return "2P";
  if (raw === "CPU" || raw === "C" || raw === 1 || raw === "1") return "CPU";
  if (typeof raw === "string") {
    const trimmed = raw.trim().toUpperCase();
    if (trimmed === "2P" || trimmed === "P" || trimmed === "VS 2 PLAYER" || trimmed === "TWO") return "2P";
    if (trimmed === "CPU" || trimmed === "C" || trimmed === "VS CPU" || trimmed === "AI") return "CPU";
  }
  return fb;
}

function modeLabel(m: unknown): string {
  return normalizeMode(m, "CPU") === "2P" ? "VS 2 PLAYER" : "VS CPU";
}

function setModeSafe(nextMode: unknown): Mode {
  mode = normalizeMode(nextMode, mode);
  savePrefs();
  return mode;
}

function normalizeDiff(raw: unknown, fallback = 1): number {
  const fb = fallback === 0 || fallback === 1 || fallback === 2 ? fallback : 1;
  if (typeof raw === "number") {
    if (!isFinite(raw)) return fb;
    const rounded = Math.round(raw);
    return rounded >= 0 && rounded <= 2 ? rounded : fb;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toUpperCase();
    if (trimmed === "0" || trimmed === "EASY") return 0;
    if (trimmed === "1" || trimmed === "NORMAL" || trimmed === "MED" || trimmed === "MEDIUM") return 1;
    if (trimmed === "2" || trimmed === "HARD") return 2;
  }
  return fb;
}

function diffLabel(idx: unknown): string {
  const safeIdx = normalizeDiff(idx, 1);
  return DIFF_NAMES[safeIdx] || "NORMAL";
}

function setDifficultySafe(nextDiff: unknown): number {
  diff = normalizeDiff(nextDiff, diff);
  savePrefs();
  return diff;
}

async function loadSettings(): Promise<Settings> {
  try {
    const devAny = device as unknown as {
      AppsSettingsGet?: (args: { app_id: string }) => Promise<{ version?: unknown; values?: Record<string, unknown> }>;
    };
    if (typeof devAny.AppsSettingsGet !== "function") return { mode, diff };
    const res = await devAny.AppsSettingsGet({ app_id: APP });
    if (!res || typeof res !== "object") return { mode, diff };
    if (typeof res.version === "number" && res.version !== SETTINGS_VERSION) return DEFAULTS;
    const values = res.values && typeof res.values === "object" ? res.values : null;
    if (!values) return { mode, diff };
    return {
      mode: typeof values.mode === "string" ? normalizeMode(values.mode, mode) : mode,
      diff:
        typeof values.difficulty === "string" || typeof values.difficulty === "number"
          ? normalizeDiff(values.difficulty, diff)
          : diff,
    };
  } catch (err) {
    report(err);
    return { mode, diff };
  }
}

function loadPrefs(): void {
  mode = "CPU";
  diff = 1;
  try {
    if (typeof localStorage === "undefined" || !localStorage || typeof localStorage.getItem !== "function") return;
    const v = localStorage.getItem("tb");
    if (typeof v !== "string" || v.length === 0) return;
    mode = normalizeMode(v.charAt(0), "CPU");
    if (v.length >= 2) {
      diff = normalizeDiff(v.charAt(1), 1);
    }
  } catch (err) {
    report(err);
    mode = "CPU";
    diff = 1;
  }
}

function savePrefs(): void {
  try {
    if (typeof localStorage === "undefined" || !localStorage || typeof localStorage.setItem !== "function") return;
    const safeM = normalizeMode(mode, "CPU");
    const safeD = normalizeDiff(diff, 1);
    localStorage.setItem("tb", (safeM === "2P" ? "P" : "C") + String(safeD));
  } catch (err) {
    report(err);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// Four landscapes: rolling hills, valley, big hill, flat.
function makeTerrain(): number[] {
  const style = Math.floor(Math.random() * 4);
  const p1 = Math.random() * 6.28;
  const p2 = Math.random() * 6.28;
  const out: number[] = [];
  for (let x = 0; x < W; x++) {
    let h = 3 + Math.sin(x * 0.09 + p1) * 1.2 + Math.cos(x * 0.21 + p2) * 0.7;
    if (style === 1) h = 2 + 3 * Math.abs(Math.cos((Math.PI * x) / W)) + Math.sin(x * 0.3 + p1) * 0.5;
    else if (style === 2) h = 2 + 3.5 * Math.sin((Math.PI * x) / W) + Math.cos(x * 0.3 + p2) * 0.5;
    else if (style === 3) h = 3 + Math.sin(x * 0.2 + p1) * 0.6;
    out.push(clamp(Math.round(h), 2, 6));
  }
  for (let i = 0; i < 2; i++) {
    const tx = TANK_X[i];
    for (let dx = -2; dx <= 2; dx++) out[tx + dx] = out[tx];
  }
  return out;
}

// Mostly -3..+3, with an occasional strong gust of 4 or 5.
function newWind(): number {
  const w = Math.floor(Math.random() * 7) - 3;
  if (Math.random() < 0.15) return (w < 0 ? -1 : 1) * (4 + Math.floor(Math.random() * 2));
  return w;
}

// A tank rests on the highest of the three columns under it.
function baseOf(x: number): number {
  const a = terrain[Math.max(0, x - 1)];
  const b = terrain[x];
  const c = terrain[Math.min(W - 1, x + 1)];
  return Math.max(a, b, c);
}

function maybeSpawnCrate(): void {
  if (crate !== null) return;
  if (turnCount < 2 || Math.random() >= 0.35) return;
  const lo = Math.min(TANK_X[0], TANK_X[1]) + 7;
  const hi = Math.max(TANK_X[0], TANK_X[1]) - 7;
  if (hi <= lo) return;
  const cx = lo + Math.floor(Math.random() * (hi - lo + 1));
  crate = { x: cx, kind: Math.random() < 0.55 ? "HP" : "AMMO" };
}

function claimCrate(recipientIdx: 0 | 1): void {
  if (!crate) return;
  const recipient = tanks[recipientIdx];
  const kind = crate.kind;
  crate = null;
  drop("cr0");
  drop("cr1");
  if (kind === "HP") {
    recipient.hp = clamp(recipient.hp + 25, 0, 100);
    showToast("REPAIR +25");
  } else {
    const wIdx = 1 + Math.floor(Math.random() * (WEAPONS.length - 1));
    recipient.ammo[wIdx] = Math.min(3, recipient.ammo[wIdx] + 1);
    showToast("+1 AMMO");
  }
}

// ---------- physics ----------

function launch(t: Tank, idx: number, angle: number, pw: number): Proj {
  const spec = WEAPONS[t.weapon];
  const dir = idx === 0 ? 1 : -1;
  const rad = (angle * Math.PI) / 180;
  const sp = (pw / 100) * V_MAX * spec.speed;
  return { x: t.x + dir * 2, y: baseOf(t.x) + 3, vx: dir * Math.cos(rad) * sp, vy: Math.sin(rad) * sp };
}

// One tick of flight in sub-steps of at most half a pixel, so nothing is skipped.
// Returns 0 flying, 1 hit ground, 2/3 hit tank 0/1, 4 left the screen, 5 hit crate.
function advance(p: Proj, wk: number, entitiesOn: boolean): number {
  const sp = Math.max(Math.abs(p.vx), Math.abs(p.vy));
  const n = Math.max(1, Math.ceil(sp / 0.5));
  const dt = 1 / n;
  for (let k = 0; k < n; k++) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx += wk * dt;
    p.vy -= G * dt;
    const col = Math.round(p.x);
    if (col < 0 || col >= W) return 4;
    if (p.y < terrain[col]) return 1;
    if (entitiesOn) {
      if (crate && Math.abs(col - crate.x) <= 1) {
        const cb = terrain[crate.x];
        if (p.y >= cb && p.y < cb + 2) return 5;
      }
      for (let i = 0; i < 2; i++) {
        const t = tanks[i];
        if (t.hp > 0 && Math.abs(col - t.x) <= 1) {
          const b = baseOf(t.x);
          if (p.y >= b && p.y < b + 3) return 2 + i;
        }
      }
    }
  }
  return 0;
}

function carve(bx: number, by: number, spec: Weapon): void {
  const r = spec.radius;
  for (let c = Math.max(0, bx - r); c <= Math.min(W - 1, bx + r); c++) {
    const d = c - bx;
    const dy = Math.sqrt(Math.max(0, r * r - d * d));
    if (spec.dirt) {
      terrain[c] = Math.min(7, terrain[c] + Math.round(dy * 0.55));
    } else {
      const lo = by - dy;
      const hi = by + dy;
      if (hi >= terrain[c] && lo < terrain[c]) terrain[c] = Math.max(1, Math.floor(lo));
      if (spec.deep > 0 && Math.abs(d) <= 1) terrain[c] = Math.max(1, terrain[c] - spec.deep);
    }
  }
}

// CPU: pick angle and weapon, then search for the power that lands near the player.
function planCpu(): void {
  const cpu = tanks[1];
  const foe = tanks[0];
  const r = Math.random();
  const pool: number[] = [0, 0];
  for (let i = 1; i < WEAPONS.length; i++) {
    if (i !== 2 && i !== 6 && cpu.ammo[i] > 0) pool.push(i);
  }
  cpu.weapon = pool[Math.floor(r * pool.length)];
  cpu.angle = 28 + Math.floor(Math.random() * 35);
  const n = DIFF_NOISE[normalizeDiff(diff, 1)];
  const target = Math.abs(foe.x - cpu.x) + Math.floor(Math.random() * (2 * n + 1)) - n;
  const wk = wind * WIND_K * WEAPONS[cpu.weapon].windK;
  let lo = 10;
  let hi = 100;
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    const p = launch(cpu, 1, cpu.angle, mid);
    let guard = 0;
    while (guard < 120 && advance(p, wk, false) === 0) guard++;
    if (Math.abs(p.x - cpu.x) < target) lo = mid;
    else hi = mid;
  }
  cpuPower = Math.round((lo + hi) / 2);
}

// ---------- drawing (each function only queues what changed) ----------

function drawTerrain(): void {
  let n = 0;
  let x = 0;
  while (x < W) {
    const h = terrain[x];
    let e = x;
    while (e + 1 < W && terrain[e + 1] === h) e++;
    put(R("t" + n, x, 16 - h, e - x + 1, h, GRASS, 0));
    n++;
    x = e + 1;
  }
  for (let i = n; i < spanN; i++) drop("t" + i);
  spanN = n;
}

function drawCrate(): void {
  if (!crate) {
    drop("cr0");
    drop("cr1");
    return;
  }
  const h = terrain[crate.x];
  const topY = clamp(16 - h - 2, 0, 14);
  put(R("cr0", crate.x, topY, 2, 2, crate.kind === "HP" ? LIME : GOLD, 2));
  put(R("cr1", crate.x, topY, 1, 1, WHITE, 3));
}

function aiming(): boolean {
  return phase === "AIM" || phase === "POWER" || phase === "CPU";
}

function drawTanks(): void {
  for (let i = 0; i < 2; i++) {
    const t = tanks[i];
    const b = baseOf(t.x);
    const dead = t.hp <= 0;
    put(R("tk" + i, t.x - 1, 14 - b, 3, 2, dead ? DEAD : i === 0 ? CYAN : CORAL, 2));
    if (dead) {
      drop("tu" + i);
    } else {
      const active = i === turn && aiming();
      put(R("tu" + i, t.x, 13 - b, 1, 1, active ? WEAPONS[t.weapon].color : WHITE, 3));
    }
  }
}

function drawHp(): void {
  for (let i = 0; i < 2; i++) {
    const w = Math.ceil(tanks[i].hp * 0.28);
    if (w > 0) put(R("hp" + i, i === 0 ? 1 : 71 - w, 15, w, 1, i === 0 ? CYAN : CORAL, 1));
    else drop("hp" + i);
  }
  // Best-of-3 round win pips centered on row 15
  for (let p = 0; p < 2; p++) {
    for (let k = 0; k < 2; k++) {
      const id = "w" + p + k;
      if (wins[p] > k) {
        const px = p === 0 ? 32 + k * 2 : 39 - k * 2;
        put(R(id, px, 15, 1, 1, p === 0 ? CYAN : CORAL, 2));
      } else {
        drop(id);
      }
    }
  }
}

function drawHud(): void {
  if (!aiming()) {
    HUD_IDS.forEach((id) => drop(id));
    return;
  }
  const t = tanks[turn];
  const spec = WEAPONS[t.weapon];
  put(T("hud", turn === 0 ? 34 : 1, 2, "A" + t.angle + " W" + (wind > 0 ? "+" : "") + wind, turn === 0 ? CYAN : CORAL, 4, "tiny", false));

  for (let k = 0; k < 3; k++) {
    if (k < spec.icon.length) {
      const ic = spec.icon[k];
      put(R("wi" + k, 66 + ic[0], 3 + ic[1], ic[2], ic[3], ic[4] ? WHITE : spec.color, 4));
    } else {
      drop("wi" + k);
    }
  }

  const left = t.ammo[t.weapon];
  for (let k = 0; k < 3; k++) {
    if (k < left) put(R("am" + k, 66 + k * 2, 9, 1, 1, WHITE, 4));
    else drop("am" + k);
  }

  const dir = turn === 0 ? 1 : -1;
  const rad = (t.angle * Math.PI) / 180;
  const oy = baseOf(t.x) + 2.5;
  for (let k = 0; k < 2; k++) {
    const d = 4 + 3 * k;
    const col = Math.round(t.x + dir * Math.cos(rad) * d);
    const row = 15 - Math.floor(oy + Math.sin(rad) * d);
    if (col >= 0 && col < W && row >= 0 && row < 16) put(R("aim" + k, col, row, 1, 1, k === 0 ? spec.color : WHITE, 3));
    else drop("aim" + k);
  }

  if (phase === "POWER") {
    put(R("pwr", 0, 0, Math.max(1, Math.round((power * W) / 100)), 2, power < 40 ? LIME : power < 75 ? GOLD : CORAL, 4));
  } else {
    drop("pwr");
  }
}

function roundWinnerLabel(): string {
  if (tanks[0].hp <= 0 && tanks[1].hp <= 0) return "DRAW";
  if (tanks[0].hp > 0) return "P1";
  return mode === "CPU" ? "CPU" : "P2";
}

function winText(): string {
  const who = roundWinnerLabel();
  if (who === "DRAW") return "DRAW";
  return phase === "ROUND_OVER" ? who + " ROUND" : who + " WINS";
}

function drawWin(): void {
  if (phase === "OVER" || phase === "ROUND_OVER") put(T("win", 36, 6, winText(), GOLD, 7, "small", true));
  else drop("win");
}

function redraw(): void {
  drawTerrain();
  drawCrate();
  drawTanks();
  drawHp();
  drawHud();
  drawWin();
  void flush();
}

function showToast(text: string): void {
  put(T("toast", 36, 6, text, WHITE, 8, "small", true));
  if (toastTimer !== null) clearTimeout(toastTimer); if (winTimer !== null) clearTimeout(winTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    drop("toast");
    void flush();
  }, 1200);
}

function drawShell(): void {
  const spec = WEAPONS[tanks[turn].weapon];
  const col = Math.round(proj.x);
  const row = 15 - Math.floor(proj.y);
  if (prevR >= 0) put(R("sh1", prevC, prevR, 1, 1, spec.color.slice(0, 7) + "66", 4));
  else drop("sh1");
  if (row < 0) {
    put(R("sh0", clamp(col, 0, W - 1), 0, 1, 1, GREY, 5));
    prevR = -1;
  } else {
    put(R("sh0", col, row, 1, 1, spec.color, 5));
    prevC = col;
    prevR = row;
  }
}

function box(id: string, cx: number, cy: number, rr: number, color: string, z: number): void {
  const x0 = Math.max(0, cx - rr);
  const y0 = Math.max(0, cy - rr);
  const x1 = Math.min(W - 1, cx + rr);
  const y1 = Math.min(15, cy + rr);
  put(R(id, x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1), color, z));
}

// ---------- flow ----------

function startTick(): void {
  if (timer === null) timer = setInterval(tick, TICK_MS);
}

function stopTick(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function setPhase(p: Phase): void {
  phase = p;
  if (p === "AIM" || p === "OVER" || p === "ROUND_OVER") stopTick();
  else startTick();
}

function startRound(): void {
  dropAll();
  spanN = 0;
  crate = null;
  turnCount = 0;
  TANK_X[0] = 6 + Math.floor(Math.random() * 11);
  TANK_X[1] = 55 + Math.floor(Math.random() * 10);
  terrain = makeTerrain();
  tanks[0] = mkTank(0);
  tanks[1] = mkTank(1);
  turn = (roundNum - 1) % 2 === 0 ? 0 : 1;
  wind = newWind();
  if (turn === 1 && mode === "CPU") {
    planCpu();
    cpuTicks = 9;
    setPhase("CPU");
  } else {
    setPhase("AIM");
  }
  redraw();
}

function resetSeries(): void {
  wins = [0, 0];
  roundNum = 1;
  startRound();
}

function fire(pw: number): void {
  const t = tanks[turn];
  proj = launch(t, turn, t.angle, pw);
  if (t.ammo[t.weapon] > 0) t.ammo[t.weapon] -= 1;
  bounces = 0;
  rollSteps = 0;
  prevR = -1;
  playSnd("fire");
  setPhase("FLY");
  drawHud();
  drawTanks();
  void flush();
}

// One explosion: check crate pickup, damage tanks in range, then carve terrain.
function blast(bx: number, by: number, spec: Weapon): boolean {
  let hit = false;
  if (crate && Math.abs(crate.x - bx) <= spec.radius + 1) {
    claimCrate(turn);
    hit = true;
  }
  for (let i = 0; i < 2; i++) {
    const t = tanks[i];
    if (t.hp <= 0) continue;
    const d = Math.hypot(t.x - bx, baseOf(t.x) + 1 - by);
    if (d <= spec.radius + 2) {
      t.hp = Math.max(0, t.hp - Math.max(4, Math.round(spec.dmg * (1 - d / (spec.radius + 3)))));
      hit = true;
    }
  }
  carve(bx, by, spec);
  return hit;
}

function impact(): void {
  const spec = WEAPONS[tanks[turn].weapon];
  const bx = clamp(Math.round(proj.x), 0, W - 1);
  const by = Math.max(0, proj.y);
  const offs = spec.spread > 0 ? [-5, 0, 5] : [0];
  let hit = false;
  for (let k = 0; k < offs.length; k++) {
    const ox = clamp(bx + offs[k], 0, W - 1);
    const oy = offs[k] === 0 ? by : Math.max(0, terrain[ox] - 0.5);
    if (blast(ox, oy, spec)) hit = true;
  }
  boomF = 0;
  boomX = bx;
  boomRow = clamp(15 - Math.floor(by), 0, 15);
  setPhase("BOOM");
  playSnd(hit ? "hit" : "boom");
  drawTerrain();
  drawCrate();
  drawTanks();
  drawHp();
  stepBoom();
}

function stepBoom(): void {
  if (boomF >= BOOM_SCALE.length) {
    drop("bm0");
    drop("bm1");
    nextTurn();
    return;
  }
  const spec = WEAPONS[tanks[turn].weapon];
  const rr = Math.max(1, Math.round(spec.radius * BOOM_SCALE[boomF]));
  boomF++;
  box("bm0", boomX, boomRow, rr, ORANGE, 6);
  box("bm1", boomX, boomRow, rr - 1, CORE, 7);
}

function stepFlight(): void {
  const spec = WEAPONS[tanks[turn].weapon];
  const res = advance(proj, wind * WIND_K * spec.windK, true);
  if (res === 0) {
    drawShell();
    return;
  }
  if (res === 1 && spec.bounce > 0 && bounces < spec.bounce) {
    bounces++;
    const col = clamp(Math.round(proj.x), 0, W - 1);
    proj.y = terrain[col] + 0.2;
    proj.vy = Math.abs(proj.vy) * 0.6;
    proj.vx *= 0.8;
    playSnd("tick");
    drawShell();
    return;
  }
  if (res === 1 && spec.roll > 0) {
    const col = clamp(Math.round(proj.x), 0, W - 1);
    rollDir = proj.vx >= 0 ? 1 : -1;
    rollSteps = spec.roll;
    proj.x = col;
    proj.y = terrain[col] + 0.5;
    setPhase("ROLL");
    playSnd("tick");
    drawShell();
    return;
  }
  drop("sh0");
  drop("sh1");
  if (res === 4) {
    nextTurn();
    return;
  }
  impact();
}

function stepRoll(): void {
  const curCol = clamp(Math.round(proj.x), 0, W - 1);
  const nextCol = curCol + rollDir;
  if (rollSteps <= 0 || nextCol < 0 || nextCol >= W) {
    drop("sh0");
    drop("sh1");
    impact();
    return;
  }
  // Stop and explode if hitting a steep uphill wall (> 1 px climb)
  if (terrain[nextCol] - terrain[curCol] > 1) {
    drop("sh0");
    drop("sh1");
    impact();
    return;
  }
  proj.x = nextCol;
  proj.y = terrain[nextCol] + 0.5;
  rollSteps -= 1;
  sfxTick();
  drawShell();

  if (crate && Math.abs(nextCol - crate.x) <= 1) {
    drop("sh0");
    drop("sh1");
    impact();
    return;
  }
  for (let i = 0; i < 2; i++) {
    const t = tanks[i];
    if (t.hp > 0 && Math.abs(nextCol - t.x) <= 1) {
      drop("sh0");
      drop("sh1");
      impact();
      return;
    }
  }
}

function nextTurn(): void {
  const cur = tanks[turn];
  if (cur.ammo[cur.weapon] === 0) cur.weapon = 0;
  if (tanks[0].hp <= 0 || tanks[1].hp <= 0) {
    if (tanks[0].hp > 0) wins[0] += 1;
    else if (tanks[1].hp > 0) wins[1] += 1;
    if (wins[0] >= 2 || wins[1] >= 2) {
      setPhase("OVER");
    } else {
      setPhase("ROUND_OVER");
    }
    playSnd("win");
    redraw();
    return;
  }
  turnCount += 1;
  maybeSpawnCrate();
  turn = turn === 0 ? 1 : 0;
  wind = newWind();
  if (turn === 1 && mode === "CPU") {
    planCpu();
    cpuTicks = 9;
    setPhase("CPU");
  } else {
    setPhase("AIM");
  }
  redraw();
}

function tick(): void {
  if (stopped) return;
  if (phase === "POWER") {
    power += powerDir * 4;
    if (power >= 100) {
      power = 100;
      powerDir = -1;
    } else if (power <= 10) {
      power = 10;
      powerDir = 1;
    }
    drawHud();
  } else if (phase === "CPU") {
    cpuTicks -= 1;
    if (cpuTicks <= 0) {
      fire(cpuPower);
      return;
    }
  } else if (phase === "FLY") {
    stepFlight();
  } else if (phase === "ROLL") {
    stepRoll();
  } else if (phase === "BOOM") {
    stepBoom();
  }
  void flush();
}

function sfxTick(): void {
  const now = Date.now();
  if (now - lastTickSfx > 90) {
    lastTickSfx = now;
    playSnd("tick");
  }
}

// ---------- main ----------

function main(): void {
  const unbind = listen("input", (event) => {
    if (stopped) return;
    const e = event as unknown as { key: string; action: string; delta?: number };

    if (e.key === "back" && e.action === "short") {
      stopped = true;
      stopTick();
      if (toastTimer !== null) clearTimeout(toastTimer); if (winTimer !== null) clearTimeout(winTimer);
      setTimeout(unbind, 0);
      return;
    }

    if (e.key === "start" && e.action === "long") {
      if (pendingModeConfirm !== null && e.action !== "long") { clearPendingModeConfirm(); showToast("CANCELED"); void flush(); return; }
      requestModeSwitch();
      savePrefs();
      playSnd("select");
      resetSeries();
      showToast(modeLabel(mode));
      void flush();
      return;
    }

    if (e.key === "ok" && e.action === "long" && (phase === "AIM" || phase === "OVER" || phase === "ROUND_OVER")) {
      if (pendingModeConfirm !== null && e.action !== "long") { if (confirmModeSwitch()) { void flush(); return; } }
      setDifficultySafe((diff + 1) % DIFF_NAMES.length);
      savePrefs();
      playSnd("select");
      showToast(diffLabel(diff));
      void flush();
      return;
    }

    if (phase === "ROUND_OVER") {
      if (e.action === "short" && (e.key === "ok" || e.key === "start")) {
        playSnd("select");
        roundNum += 1;
        startRound();
        showToast("ROUND " + roundNum);
        void flush();
      }
      return;
    }

    if (phase === "OVER") {
      if (e.action === "short" && (e.key === "ok" || e.key === "start")) {
        playSnd("select");
        resetSeries();
        showToast("ROUND 1");
        void flush();
      }
      return;
    }

    if (phase === "AIM") {
      if (e.key === "encoder") {
        const d = e.action === "clockwise" ? 1 : e.action === "counterclockwise" ? -1 : 0;
        if (d === 0) return;
        const t = tanks[turn];
        const na = clamp(t.angle + d * 3, 10, 80);
        if (na !== t.angle) {
          t.angle = na;
          sfxTick();
          drawHud();
          void flush();
        }
      } else if (e.key === "ok" && e.action === "short") {
        power = 10;
        powerDir = 1;
        playSnd("select");
        setPhase("POWER");
        drawHud();
        void flush();
      } else if (e.key === "start" && e.action === "short" ) {
        const t = tanks[turn];
        let w = t.weapon;
        for (let i = 0; i < WEAPONS.length; i++) {
          w = (w + 1) % WEAPONS.length;
          if (t.ammo[w] !== 0) break;
        }
        t.weapon = w;
        playSnd("select");
        drawHud();
        drawTanks();
        void flush();
      }
      return;
    }

    if (phase === "POWER") {
      if (e.key === "ok" && e.action === "short") {
        fire(power);
      } else if (e.key === "start" && e.action === "short" ) {
        playSnd("select");
        setPhase("AIM");
        drawHud();
        void flush();
      }
    }
  });

  loadPrefs();
  resetSeries();
  showToast(modeLabel(mode) + " BO3");
  void flush();
  void loadSettings().then((s) => {
    if (stopped) return;
    const nextMode = normalizeMode(s.mode, mode);
    const nextDiff = normalizeDiff(s.diff, diff);
    const changed = nextMode !== mode || nextDiff !== diff;
    mode = nextMode;
    diff = nextDiff;
    savePrefs();
    if (changed) {
      resetSeries();
      showToast(modeLabel(mode) + " " + diffLabel(diff));
      void flush();
    }
  });
  void loadSettings().then((s) => {
    if (stopped) return;
    const nextMode = normalizeMode(s.mode, mode);
    const nextDiff = normalizeDiff(s.diff, diff);
    const changed = nextMode !== mode || nextDiff !== diff;
    mode = nextMode;
    diff = nextDiff;
    savePrefs();
    if (changed) {
      resetSeries();
      showToast(modeLabel(mode) + " " + diffLabel(diff));
      void flush();
    }
  });
}

main();
