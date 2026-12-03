const express = require('express'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const KEY = process.env.DEVICE_KEY || 'smartcampus-dev-key';   // kunci yang dikirim ESP32
const SIM = process.env.SIMULATE !== '0';                      // SIMULATE=0 untuk perangkat asli
const UF = path.join(__dirname, 'data', 'users.json');
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Autentikasi (kata sandi disimpan sebagai hash scrypt) ----------
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
const verify = (pw, h) => { const [s, k] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(k, 'hex'), crypto.scryptSync(pw, s, 32)); };
fs.mkdirSync(path.dirname(UF), { recursive: true });
if (!fs.existsSync(UF)) fs.writeFileSync(UF, JSON.stringify([{ username: 'admin', password: hash(process.env.ADMIN_PASSWORD || 'admin123') }]));
const sessions = new Map();
const auth = (req, res, next) => { const t = (req.get('authorization') || '').slice(7); if (!sessions.has(t)) return res.sendStatus(401); req.token = t; next(); };
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = JSON.parse(fs.readFileSync(UF)).find(x => x.username === username);
  if (!u || typeof password !== 'string' || !verify(password, u.password)) return res.status(401).json({ error: 'Username atau password salah' });
  const t = crypto.randomBytes(24).toString('hex'); sessions.set(t, username); res.json({ token: t });
});
app.post('/api/logout', auth, (req, res) => { sessions.delete(req.token); res.json({ ok: 1 }); });

// ---------- Model perangkat (1 entri per subsistem) ----------
const D = {
  parking:     { name: 'Smart Parking',     mode: null,   data: { vehicles: 0, gate: 'CLOSED', stall: false },                        cfg: { capacity: 5, triggerCm: 10, stallSec: 15 } },
  trash:       { name: 'Smart Trash Bin',   mode: null,   data: { fillPct: 20, emptyCm: 32, objectCm: 0, lid: 'CLOSED' },            cfg: { fullPct: 90, binDepthCm: 40, openCm: 20 } },
  irrigation:  { name: 'Smart Irrigation',  mode: 'AUTO', data: { soil: 50, tempC: 28, flowLpm: 0, volumeL: 0, pump: 'OFF' },        cfg: { soilOn: 30, soilOff: 60 } },
  environment: { name: 'Smart Environment', mode: 'AUTO', data: { tempC: 28, hum: 60, presence: false, fan: 'OFF' },                cfg: { fanOnC: 30, fanOffC: 28, idleSec: 60 } },
};
for (const d of Object.values(D)) Object.assign(d, { lastSeen: 0, pending: [], history: [] });
const online = d => Date.now() - d.lastSeen < 15000;

// ---------- Notifikasi kondisi tidak normal ----------
const alerts = [], active = new Set();
const flag = (k, cond, msg, level = 'warn') => {
  if (cond) { if (!active.has(k)) { active.add(k); alerts.unshift({ t: Date.now(), level, msg }); alerts.length = Math.min(alerts.length, 50); } }
  else active.delete(k);
};
function check(id) {
  const d = D[id], x = d.data, c = d.cfg;
  flag(id + 'off', d.lastSeen > 0 && !online(d), `${d.name}: perangkat offline`, 'bad');
  if (id === 'trash') flag('tf', x.fillPct >= c.fullPct, `Tempat sampah penuh (${x.fillPct}%)`);
  if (id === 'parking') { flag('pf', x.vehicles >= c.capacity, 'Parkir penuh'); flag('ps', x.stall, 'Anti-stall: kendaraan menghalangi palang', 'bad'); }
  if (id === 'irrigation') flag('il', x.soil < c.soilOn, `Kelembapan tanah rendah (${x.soil}%)`);
  if (id === 'environment') flag('eh', x.tempC >= c.fanOnC, `Suhu ruangan tinggi (${x.tempC}°C)`);
}
setInterval(() => Object.keys(D).forEach(check), 5000);

// ---------- Data masuk dari ESP32 ----------
function push(d, body) {
  for (const k in d.data) if (['number', 'string', 'boolean'].includes(typeof body[k])) d.data[k] = body[k];
  d.lastSeen = Date.now();
  d.history.push({ t: d.lastSeen, ...d.data });
  if (d.history.length > 5000) d.history.shift();
}
// ESP32: POST JSON ke /api/ingest/<id> dengan header x-device-key. Balasan berisi perintah, mode & ambang batas terbaru.
app.post('/api/ingest/:id', (req, res) => {
  if (req.get('x-device-key') !== KEY) return res.sendStatus(401);
  const d = D[req.params.id]; if (!d) return res.sendStatus(404);
  push(d, req.body || {}); check(req.params.id);
  res.json({ commands: d.pending.splice(0), mode: d.mode, cfg: d.cfg });
});

// ---------- API untuk dashboard ----------
const CMD = { parking: { gate: ['OPEN', 'CLOSED'] }, trash: { lid: ['OPEN', 'CLOSED'] }, irrigation: { pump: ['ON', 'OFF'], mode: ['AUTO', 'MANUAL'] }, environment: { fan: ['ON', 'OFF'], mode: ['AUTO', 'MANUAL'] } };
app.post('/api/command', auth, (req, res) => {
  const { id, key, value } = req.body || {}, d = D[id];
  if (!d || !(CMD[id][key] || []).includes(value)) return res.status(400).json({ error: 'Perintah tidak valid' });
  if (key === 'mode') d.mode = value; else d.pending.push({ key, value });
  res.json({ ok: 1 });
});
app.post('/api/config', auth, (req, res) => {
  const d = D[(req.body || {}).id]; if (!d) return res.sendStatus(400);
  for (const [k, v] of Object.entries(req.body.cfg || {})) if (k in d.cfg && Number.isFinite(+v)) d.cfg[k] = +v;
  res.json(d.cfg);
});
app.get('/api/state', auth, (req, res) => {
  const devices = {};
  for (const [id, d] of Object.entries(D)) devices[id] = { name: d.name, mode: d.mode, online: online(d), lastSeen: d.lastSeen, data: d.data, cfg: d.cfg };
  res.json({ devices, alerts: alerts.slice(0, 50) });
});
app.get('/api/history/:id', auth, (req, res) => res.json(D[req.params.id] ? D[req.params.id].history.filter(x => x.t >= (+req.query.since || 0)) : []));

// ---------- Simulator (demo tanpa perangkat; matikan dengan SIMULATE=0) ----------
const r = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), rd = (v, n = 1) => +v.toFixed(n);
const SIMF = {
  parking(d) { const x = d.data; const v = Math.random() < .3 ? clamp(x.vehicles + (Math.random() < .5 ? 1 : -1), 0, d.cfg.capacity) : x.vehicles; return { vehicles: v, gate: v !== x.vehicles ? 'OPEN' : 'CLOSED', stall: false }; },
  trash(d) { const x = d.data, f = x.fillPct >= 100 ? 5 : clamp(x.fillPct + r(0, 3), 0, 100); return { fillPct: rd(f, 0), emptyCm: rd(d.cfg.binDepthCm * (1 - f / 100)), objectCm: rd(r(5, 80)), lid: x.lid }; },
  irrigation(d) { const x = d.data; let p = x.pump; if (d.mode === 'AUTO') p = x.soil < d.cfg.soilOn ? 'ON' : x.soil >= d.cfg.soilOff ? 'OFF' : p;
    return { pump: p, soil: rd(clamp(x.soil + (p === 'ON' ? 6 : -1.5) + r(-.5, .5), 0, 100)), tempC: rd(r(27, 31)), flowLpm: p === 'ON' ? rd(r(1.2, 1.8), 2) : 0, volumeL: rd(x.volumeL + (p === 'ON' ? .08 : 0), 2) }; },
  environment(d) { const x = d.data, t = rd(clamp(x.tempC + r(-.8, .9), 24, 35)), pr = Math.random() < .6; let f = x.fan;
    if (d.mode === 'AUTO') f = pr && t >= d.cfg.fanOnC ? 'ON' : (t <= d.cfg.fanOffC || !pr) ? 'OFF' : f;
    return { tempC: t, hum: rd(r(55, 75), 0), presence: pr, fan: f }; },
};
if (SIM) setInterval(() => {
  for (const id in D) { const d = D[id], cmds = d.pending.splice(0), out = SIMF[id](d); cmds.forEach(c => out[c.key] = c.value); push(d, out); check(id); }
}, 3000);

app.listen(PORT, () => console.log(`Smart Campus dashboard: http://localhost:${PORT}  (simulator ${SIM ? 'ON' : 'OFF'})`));
