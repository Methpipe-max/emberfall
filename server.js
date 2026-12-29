// Emberfall — standalone game server. No framework, one dependency (pg) and
// only when DATABASE_URL is set. Run: node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const G = require('./game-data');

const PORT = process.env.PORT || 3000;
const OWNER_EMAIL = (process.env.OWNER_EMAIL || 'jasonknisley0@gmail.com').toLowerCase();
const TIMER_SCALE = Number(process.env.TIMER_SCALE || 1); // dev/testing only; leave unset in production
const MEMBER_MS = 30 * 24 * 3600 * 1000;
const now = () => Date.now();

// ---------- accounts ----------
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await store.q('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)', [token, userId, now() + 30 * 24 * 3600 * 1000]);
  return token;
}
async function userFromRequest(req) {
  const cookie = req.headers.cookie || '';
  const m = /(?:^|;\s*)ef_session=([a-f0-9]+)/.exec(cookie);
  if (!m) return null;
  const rows = await store.q(
    'SELECT u.id, u.email, u.char_name, u.is_owner FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?',
    [m[1], now()]);
  if (!rows.length) return null;
  const u = rows[0];
  u.is_owner = u.is_owner || u.email.toLowerCase() === OWNER_EMAIL ? 1 : 0;
  return u;
}

// ---------- player state ----------
function newPlayerState() {
  const inv = {};
  for (const kind of Object.keys(G.TOOL_KINDS)) inv['wooden-' + kind] = 1;
  inv['cloth-armor'] = 1;
  inv['cooked-shrimp'] = 5;
  const skills = {};
  for (const s of G.SKILLS) skills[s] = 0;
  return {
    gold: 50, hp: 22, location: 'emberfall', held: null, armor: null, mount: null,
    inv, bank: {}, bagUpgrades: 0, bankUpgrades: 0, skills,
    membershipUntil: 0, action: null, queue: [], travel: null,
    jailUntil: 0, lastCombatAt: 0, lastHealAt: 0, log: ['Welcome to Emberfall. Equip a tool from your bag, then pick something to do.'],
  };
}
async function loadState(userId) {
  const rows = await store.q('SELECT state FROM players WHERE user_id = ?', [userId]);
  if (!rows.length) return null;
  return JSON.parse(rows[0].state);
}
async function saveState(userId, state) {
  const json = JSON.stringify(state);
  const rows = await store.q('SELECT user_id FROM players WHERE user_id = ?', [userId]);
  if (rows.length) await store.q('UPDATE players SET state = ? WHERE user_id = ?', [json, userId]);
  else await store.q('INSERT INTO players (user_id, state) VALUES (?, ?)', [userId, json]);
}

const isMember = (st) => st.membershipUntil > now();
const skillLevel = (st, skill) => G.levelForXp(st.skills[skill] || 0);
const maxHp = (st) => 20 + skillLevel(st, 'Combat') * 2;
const countItems = (bag) => Object.values(bag).reduce((a, b) => a + b, 0);
const bagCap = (st) => 100 + st.bagUpgrades * 50 + (isMember(st) ? 200 : 0);
const bankCap = (st) => 100 + st.bankUpgrades * 50 + (isMember(st) ? 200 : 0);
const queueMax = (st) => (isMember(st) ? 25 : 5);
function addLog(st, msg) { st.log.push(msg); if (st.log.length > 40) st.log = st.log.slice(-40); }
function addItem(st, bagName, item, qty) {
  const bag = st[bagName];
  bag[item] = (bag[item] || 0) + qty;
  if (bag[item] <= 0) delete bag[item];
}

function actionDurationSec(st, spot) {
  const level = skillLevel(st, spot.skill);
  const held = st.held ? G.ITEMS[st.held] : null;
  const tier = held && held.tool === spot.tool ? held.tier : 0;
  let sec = G.SKILL_BASE_TIMER[spot.skill] / (1 + (level - 1) * 0.04 + tier * 0.18);
  if (isMember(st)) sec *= 0.75;
  return Math.max(5, Math.round(sec)) * TIMER_SCALE;
}
function travelDurationSec(st, to) {
  const minutes = (G.ROADS[st.location] || {})[to];
  if (!minutes) return null;
  let sec = minutes * 60;
  if (st.mount && G.ITEMS[st.mount]) sec *= G.ITEMS[st.mount].mount || 1;
  if (isMember(st)) sec *= 0.5;
  return Math.max(5, Math.round(sec)) * TIMER_SCALE;
}

// Why can't this spot start right now? Returns null if it can.
function spotBlocker(st, spot) {
  if (st.travel) return 'You are travelling.';
  if (st.jailUntil > now()) return 'You are in jail.';
  if (spot.membersOnly && !isMember(st)) return 'Members only.';
  if (st.location !== spot.town && st.location !== 'sanctum') return 'Not available in this town.';
  if (skillLevel(st, spot.skill) < spot.level) return `Requires ${spot.skill} level ${spot.level}.`;
  const held = st.held ? G.ITEMS[st.held] : null;
  if (!held || held.tool !== spot.tool) return `Hold a ${G.ITEMS['wooden-' + spot.tool].name.replace('Wooden ', '')} first — one thing in your hands at a time.`;
  if (held.tier < spot.minTier) return `Needs a ${G.TIERS[spot.minTier]} or better ${held.name.split(' ').slice(1).join(' ')}.`;
  if (held.membersOnly && !isMember(st)) return 'Members only tool.';
  if (spot.uses && (st.inv[spot.uses[0]] || 0) < spot.uses[1]) return `Needs ${spot.uses[1]}x ${G.ITEMS[spot.uses[0]].name} in your bag.`;
  if (spot.gives && countItems(st.inv) + spot.gives[1] > bagCap(st)) return 'Your bag is full.';
  return null;
}

function startAction(st, spot, startAt) {
  if (spot.uses) addItem(st, 'inv', spot.uses[0], -spot.uses[1]);
  const dur = actionDurationSec(st, spot);
  st.action = { spotId: spot.id, startedAt: startAt, endsAt: startAt + dur * 1000, durationSec: dur };
}

function gainXp(st, skill, xp) {
  if (isMember(st)) xp = Math.round(xp * 1.25);
  const before = skillLevel(st, skill);
  st.skills[skill] = (st.skills[skill] || 0) + xp;
  const after = skillLevel(st, skill);
  if (after > before) addLog(st, `${skill} level up! You are now level ${after}.`);
  return xp;
}

function completeAction(st, spot, atTime) {
  const member = isMember(st);
  if (spot.skill === 'Thieving') {
    const chance = Math.min(0.97, (spot.success || 0.8) + skillLevel(st, 'Thieving') * 0.005 + (member ? 0.05 : 0));
    if (Math.random() > chance) {
      st.jailUntil = atTime + 3 * 60 * 1000 * TIMER_SCALE;
      st.queue = [];
      addLog(st, `Caught! You sit in jail for 3 minutes. Bail is 100 gold.`);
      return;
    }
  }
  if (spot.skill === 'Combat') {
    st.lastCombatAt = atTime;
    const armorVal = st.armor && G.ITEMS[st.armor] ? G.ITEMS[st.armor].armor || 0 : 0;
    let dmg = Math.max(0, (spot.enemyDmg || 0) - armorVal - Math.floor(skillLevel(st, 'Combat') / 5));
    dmg = Math.round(dmg * (0.5 + Math.random() * 0.5) * (member ? 0.8 : 1));
    st.hp -= dmg;
    if (st.hp <= 0) {
      const lost = Math.floor(st.gold * (member ? 0.05 : 0.10));
      st.gold -= lost;
      st.hp = Math.ceil(maxHp(st) / 2);
      st.location = 'emberfall';
      st.queue = [];
      addLog(st, `You died fighting ${spot.name.replace('Fight ', '')}. You wake in Emberfall, ${lost} gold lighter.`);
      return;
    }
    if (dmg > 0) addLog(st, `${spot.name}: you took ${dmg} damage (${st.hp}/${maxHp(st)} HP).`);
  }
  let goldGain = 0;
  if (spot.gold) {
    goldGain = spot.gold[0] + Math.floor(Math.random() * (spot.gold[1] - spot.gold[0] + 1));
    if (member && spot.skill === 'Combat') goldGain = Math.round(goldGain * 1.25);
    st.gold += goldGain;
  }
  let itemMsg = '';
  if (spot.gives) {
    if (countItems(st.inv) + spot.gives[1] <= bagCap(st)) {
      addItem(st, 'inv', spot.gives[0], spot.gives[1]);
      itemMsg = ` +${spot.gives[1]} ${G.ITEMS[spot.gives[0]].name}`;
    } else itemMsg = ' (bag full, loot left behind)';
  }
  const xp = gainXp(st, spot.skill, spot.xp);
  addLog(st, `${spot.name} done.${itemMsg}${goldGain ? ` +${goldGain} gold` : ''} +${xp} ${spot.skill} XP.`);
}

// Resolve everything due by server time: travel, actions (including queued
// ones finished while offline), passive healing, membership expiry rules.
function resolve(st) {
  const t = now();
  // Lapsed members keep everything but can't use member gear/area.
  if (!isMember(st)) {
    for (const slot of ['held', 'armor', 'mount']) {
      if (st[slot] && G.ITEMS[st[slot]] && G.ITEMS[st[slot]].membersOnly) {
        addItem(st, 'inv', st[slot], 1);
        addLog(st, `Membership inactive: your ${G.ITEMS[st[slot]].name} went back in your bag.`);
        st[slot] = null;
      }
    }
    if (st.location === 'sanctum' && !st.travel) {
      st.location = 'emberfall'; st.action = null; st.queue = [];
      addLog(st, 'Your membership ran out, so the Sanctum sent you home to Emberfall.');
    }
  }
  // Passive healing: only after 5 minutes out of combat.
  if (st.hp < maxHp(st) && t - st.lastCombatAt > 5 * 60 * 1000) {
    const tickMs = (isMember(st) ? 30 : 60) * 1000;
    const from = Math.max(st.lastCombatAt + 5 * 60 * 1000, st.lastHealAt || 0);
    const ticks = Math.floor((t - from) / tickMs);
    if (ticks > 0) { st.hp = Math.min(maxHp(st), st.hp + ticks); st.lastHealAt = from + ticks * tickMs; }
  }
  if (st.travel && st.travel.endsAt <= t) {
    const dest = st.travel.to;
    st.travel = null;
    if (dest === 'sanctum' && !isMember(st)) {
      st.location = 'emberfall';
      addLog(st, 'Membership inactive: the Sanctum turned you away. You are back in Emberfall.');
    } else {
      st.location = dest;
      addLog(st, `You arrived in ${G.TOWNS[dest].name}.`);
    }
  }
  let guard = 0;
  while (st.action && st.action.endsAt <= t && guard++ < 500) {
    const spot = G.spotById(st.action.spotId);
    const endsAt = st.action.endsAt;
    st.action = null;
    if (spot) completeAction(st, spot, endsAt);
    if (st.jailUntil > endsAt || st.location === 'emberfall' && spot && spot.skill === 'Combat' && st.hp >= Math.ceil(maxHp(st) / 2) && st.queue.length === 0) {
      // death/jail already cleared the queue inside completeAction
    }
    while (st.queue.length && !st.action) {
      const nextId = st.queue.shift();
      const next = G.spotById(nextId);
      if (!next) continue;
      // Queued actions run back-to-back from when the last one ended.
      const savedNow = st.jailUntil;
      if (spotBlocker(st, next) && !(savedNow > endsAt)) { addLog(st, `Queued ${next.name} skipped: ${spotBlocker(st, next)}`); continue; }
      if (savedNow > endsAt) { st.queue = []; break; }
      startAction(st, next, endsAt);
    }
  }
  return st;
}

function grantMembership(st, days = 30) {
  const base = Math.max(now(), st.membershipUntil || 0);
  st.membershipUntil = base + days * 24 * 3600 * 1000;
  // Welcome package, once per grant/renewal.
  st.gold += 2500;
  addItem(st, 'inv', 'cooked-salmon', 10);
  addItem(st, 'inv', 'minor-tonic', 5);
  addItem(st, 'inv', 'herbs', 10);
  addLog(st, 'Membership active! Welcome package: 2,500 gold, 10 Cooked Salmon, 5 Minor Tonics, 10 Herbs.');
}

// ---------- settings ----------
async function getSetting(key, fallback) {
  const rows = await store.q('SELECT value FROM settings WHERE key = ?', [key]);
  return rows.length ? rows[0].value : fallback;
}
async function setSetting(key, value) {
  const rows = await store.q('SELECT key FROM settings WHERE key = ?', [key]);
  if (rows.length) await store.q('UPDATE settings SET value = ? WHERE key = ?', [value, key]);
  else await store.q('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
}

// ---------- public view of state ----------
async function publicState(user, st) {
  const member = isMember(st);
  const skills = {};
  for (const s of G.SKILLS) {
    const level = skillLevel(st, s);
    skills[s] = { xp: st.skills[s] || 0, level, nextLevelXp: G.xpForLevel(level + 1), thisLevelXp: G.xpForLevel(level) };
  }
  const here = G.TOWNS[st.location];
  const spotsHere = [];
  for (const spot of G.SPOTS) {
    if (st.location === 'sanctum' || spot.town === st.location) {
      spotsHere.push(Object.assign({}, spot, { blocker: spotBlocker(st, spot), durationSec: actionDurationSec(st, spot) }));
    }
  }
  for (const s of here.skills) {
    const m = G.masterySpot(s, skills[s].level);
    if (st.location === 'sanctum' || m.town === st.location) {
      spotsHere.push(Object.assign({}, m, { blocker: spotBlocker(st, m), durationSec: actionDurationSec(st, m) }));
    }
  }
  const roads = Object.entries(G.ROADS[st.location] || {}).map(([to, minutes]) => ({
    to, name: G.TOWNS[to].name, minutes, seconds: travelDurationSec(st, to), membersOnly: !!G.TOWNS[to].membersOnly,
  }));
  return {
    name: user.char_name, email: user.email, isOwner: !!user.is_owner,
    gold: st.gold, hp: st.hp, maxHp: maxHp(st), location: st.location, town: here,
    towns: G.TOWNS, roads, held: st.held, armor: st.armor, mount: st.mount,
    inv: st.inv, bank: st.bank, bagCount: countItems(st.inv), bagCap: bagCap(st),
    bankCount: countItems(st.bank), bankCap: bankCap(st),
    bagUpgrades: st.bagUpgrades, bankUpgrades: st.bankUpgrades,
    skills, spotsHere, items: G.ITEMS, skillList: G.SKILLS,
    action: st.action, queue: st.queue, queueMax: queueMax(st), travel: st.travel,
    jailUntil: st.jailUntil, member, membershipUntil: st.membershipUntil,
    log: st.log.slice(-15), serverNow: now(),
    donationLink: await getSetting('donation_link', ''),
    memberPrice: await getSetting('member_price', '$5 for 30 days'),
  };
}

// ---------- http plumbing ----------
function sendJson(res, code, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, extraHeaders));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 100000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}
const cleanName = (s) => String(s || '').trim().slice(0, 24);

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (p === '/' || p === '/index.html') {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (!p.startsWith('/api/')) { res.writeHead(404); return res.end('Not found'); }

  const body = req.method === 'POST' ? await readBody(req) : {};

  // --- auth ---
  if (p === '/api/signup' && req.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = cleanName(body.name);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'Enter a valid email.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password needs at least 6 characters.' });
    if (name.length < 2) return sendJson(res, 400, { error: 'Pick a character name (2+ characters).' });
    const existing = await store.q('SELECT id FROM users WHERE email = ? OR char_name = ?', [email, name]);
    if (existing.length) return sendJson(res, 400, { error: 'That email or character name is already taken.' });
    const salt = crypto.randomBytes(16).toString('hex');
    const id = await store.insertReturningId(
      'INSERT INTO users (email, pass_hash, salt, char_name, is_owner, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [email, hashPassword(password, salt), salt, name, email === OWNER_EMAIL ? 1 : 0, now()]);
    await saveState(id, newPlayerState());
    const token = await createSession(id);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `ef_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 24 * 3600}; SameSite=Lax` });
  }
  if (p === '/api/login' && req.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const rows = await store.q('SELECT * FROM users WHERE email = ?', [email]);
    if (!rows.length || hashPassword(String(body.password || ''), rows[0].salt) !== rows[0].pass_hash) {
      return sendJson(res, 400, { error: 'Wrong email or password.' });
    }
    const token = await createSession(rows[0].id);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': `ef_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 24 * 3600}; SameSite=Lax` });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'ef_session=; HttpOnly; Path=/; Max-Age=0' });
  }

  const user = await userFromRequest(req);
  if (!user) return sendJson(res, 401, { error: 'Log in first.' });
  let st = await loadState(user.id);
  if (!st) { st = newPlayerState(); }
  resolve(st);

  const done = async (extra = {}) => { await saveState(user.id, st); return sendJson(res, 200, Object.assign({ state: await publicState(user, st) }, extra)); };
  const fail = async (msg) => { await saveState(user.id, st); return sendJson(res, 400, { error: msg, state: await publicState(user, st) }); };

  if (p === '/api/state') return done();

  if (p === '/api/action' && req.method === 'POST') {
    const spot = G.spotById(body.spotId, skillLevel(st, 'Combat'));
    if (!spot) return fail('Unknown spot.');
    const count = Math.max(1, Math.min(25, Number(body.count) || 1));
    const blocker = spotBlocker(st, spot);
    if (blocker) return fail(blocker);
    let added = 0;
    if (!st.action) { startAction(st, spot, now()); added++; }
    while (added < count && st.queue.length < queueMax(st)) { st.queue.push(spot.id); added++; }
    if (!added) return fail(`Queue is full (${queueMax(st)} max${isMember(st) ? '' : ', members get 25'}).`);
    addLog(st, `Started ${spot.name}${count > 1 ? ` x${added}` : ''}.`);
    return done();
  }
  if (p === '/api/cancel' && req.method === 'POST') {
    st.action = null; st.queue = [];
    addLog(st, 'Stopped what you were doing.');
    return done();
  }
  if (p === '/api/travel' && req.method === 'POST') {
    const to = String(body.to || '');
    if (!G.TOWNS[to] || !(G.ROADS[st.location] || {})[to]) return fail('No road there from here.');
    if (G.TOWNS[to].membersOnly && !isMember(st)) return fail('Ember Sanctum is members only.');
    if (st.jailUntil > now()) return fail('You are in jail.');
    const sec = travelDurationSec(st, to);
    st.action = null; st.queue = [];
    st.travel = { to, startedAt: now(), endsAt: now() + sec * 1000, durationSec: sec };
    addLog(st, `Travelling to ${G.TOWNS[to].name}...`);
    return done();
  }
  if (p === '/api/equip' && req.method === 'POST') {
    const item = G.ITEMS[body.item];
    if (!item || !(st.inv[item.id] > 0)) return fail('You do not have that in your bag.');
    if (item.membersOnly && !isMember(st)) return fail('Members only. You keep it, but you cannot use it until you renew.');
    if (item.tool) {
      if (skillLevel(st, item.skill) < G.TIER_LEVEL[item.tier]) return fail(`Requires ${item.skill} level ${G.TIER_LEVEL[item.tier]} to hold.`);
      if (st.action) return fail('Hands are busy — stop your current action first.');
      if (st.held) addItem(st, 'inv', st.held, 1);
      addItem(st, 'inv', item.id, -1);
      st.held = item.id;
      addLog(st, `Now holding ${item.name}.`);
    } else if (item.armor) {
      if (st.armor) addItem(st, 'inv', st.armor, 1);
      addItem(st, 'inv', item.id, -1);
      st.armor = item.id;
      addLog(st, `Wearing ${item.name}.`);
    } else if (item.mount) {
      if (st.mount) addItem(st, 'inv', st.mount, 1);
      addItem(st, 'inv', item.id, -1);
      st.mount = item.id;
      addLog(st, `Your mount is now ${item.name}.`);
    } else return fail('That cannot be equipped. Click it to see what it does.');
    return done();
  }
  if (p === '/api/unequip' && req.method === 'POST') {
    const slot = ['held', 'armor', 'mount'].includes(body.slot) ? body.slot : 'held';
    if (slot === 'held' && st.action) return fail('Hands are busy — stop your current action first.');
    if (st[slot]) { addItem(st, 'inv', st[slot], 1); addLog(st, `Put away ${G.ITEMS[st[slot]].name}.`); st[slot] = null; }
    return done();
  }
  if (p === '/api/eat' && req.method === 'POST') {
    const item = G.ITEMS[body.item];
    if (!item || !item.heal || !(st.inv[item.id] > 0)) return fail('Nothing to eat there.');
    if (item.membersOnly && !isMember(st)) return fail('Members only. You keep it, but you cannot use it until you renew.');
    if (st.hp >= maxHp(st)) return fail('Already at full health.');
    addItem(st, 'inv', item.id, -1);
    st.hp = Math.min(maxHp(st), st.hp + item.heal);
    addLog(st, `Ate ${item.name}, healed ${item.heal} (${st.hp}/${maxHp(st)} HP).`);
    return done();
  }
  if (p === '/api/bail' && req.method === 'POST') {
    if (st.jailUntil <= now()) return fail('You are not in jail.');
    if (st.gold < 100) return fail('Bail is 100 gold.');
    st.gold -= 100; st.jailUntil = 0;
    addLog(st, 'Paid 100 gold bail. Free again.');
    return done();
  }
  // Old Tam: buys at 1/4 value (members 1/2), sells at 3x.
  if (p === '/api/sell' && req.method === 'POST') {
    if (st.location !== 'emberfall' && st.location !== 'sanctum') return fail('Old Tam is in Emberfall.');
    const item = G.ITEMS[body.item];
    const qty = Math.max(1, Math.min(999, Number(body.qty) || 1));
    if (!item || (st.inv[item.id] || 0) < qty) return fail('You do not have that many.');
    const price = Math.max(1, Math.floor(item.value * (isMember(st) ? 0.5 : 0.25))) * qty;
    addItem(st, 'inv', item.id, -qty);
    st.gold += price;
    addLog(st, `Old Tam paid ${price} gold for ${qty}x ${item.name}.`);
    return done();
  }
  if (p === '/api/buy' && req.method === 'POST') {
    if (st.location !== 'emberfall' && st.location !== 'sanctum') return fail('Old Tam is in Emberfall.');
    const item = G.ITEMS[body.item];
    const qty = Math.max(1, Math.min(99, Number(body.qty) || 1));
    if (!item) return fail('Unknown item.');
    if (item.membersOnly && !isMember(st)) return fail('Members only item.');
    const price = item.value * 3 * qty;
    if (st.gold < price) return fail(`That costs ${price} gold.`);
    if (countItems(st.inv) + qty > bagCap(st)) return fail('Your bag is full.');
    st.gold -= price;
    addItem(st, 'inv', item.id, qty);
    addLog(st, `Bought ${qty}x ${item.name} from Old Tam for ${price} gold.`);
    return done();
  }
  if (p === '/api/bank' && req.method === 'POST') {
    const item = G.ITEMS[body.item];
    const qty = Math.max(1, Math.min(999, Number(body.qty) || 1));
    if (!item) return fail('Unknown item.');
    if (body.dir === 'deposit') {
      if ((st.inv[item.id] || 0) < qty) return fail('You do not have that many.');
      if (countItems(st.bank) + qty > bankCap(st)) return fail('Your house storage is full.');
      addItem(st, 'inv', item.id, -qty); addItem(st, 'bank', item.id, qty);
      addLog(st, `Stored ${qty}x ${item.name} at home.`);
    } else {
      if ((st.bank[item.id] || 0) < qty) return fail('Not in storage.');
      if (countItems(st.inv) + qty > bagCap(st)) return fail('Your bag is full.');
      addItem(st, 'bank', item.id, -qty); addItem(st, 'inv', item.id, qty);
      addLog(st, `Took ${qty}x ${item.name} from home storage.`);
    }
    return done();
  }
  if (p === '/api/upgrade' && req.method === 'POST') {
    const kind = body.kind === 'bank' ? 'bankUpgrades' : 'bagUpgrades';
    const cost = 500 * (st[kind] + 1);
    if (st.gold < cost) return fail(`That upgrade costs ${cost} gold.`);
    st.gold -= cost; st[kind]++;
    addLog(st, `${kind === 'bagUpgrades' ? 'Bag' : 'House storage'} upgraded by 50 spaces for ${cost} gold.`);
    return done();
  }
  // --- player market listings ---
  if (p === '/api/listings' && req.method === 'GET') {
    const rows = await store.q('SELECT * FROM listings ORDER BY ts DESC LIMIT 100');
    await saveState(user.id, st);
    return sendJson(res, 200, { listings: rows, state: await publicState(user, st) });
  }
  if (p === '/api/listings' && req.method === 'POST') {
    const item = G.ITEMS[body.item];
    const qty = Math.max(1, Math.min(999, Number(body.qty) || 1));
    const price = Math.max(1, Math.min(10000000, Number(body.price) || 0));
    if (!item || (st.inv[item.id] || 0) < qty) return fail('You do not have that many to list.');
    addItem(st, 'inv', item.id, -qty);
    await store.q('INSERT INTO listings (seller_id, seller_name, item, qty, price, ts) VALUES (?, ?, ?, ?, ?, ?)',
      [user.id, user.char_name, item.id, qty, price, now()]);
    addLog(st, `Listed ${qty}x ${item.name} for ${price} gold.`);
    return done();
  }
  if (p === '/api/listings/buy' && req.method === 'POST') {
    const rows = await store.q('SELECT * FROM listings WHERE id = ?', [Number(body.id) || 0]);
    if (!rows.length) return fail('That listing is gone.');
    const listing = rows[0];
    if (listing.seller_id === user.id) return fail('That is your own listing.');
    if (st.gold < listing.price) return fail(`That costs ${listing.price} gold.`);
    if (countItems(st.inv) + listing.qty > bagCap(st)) return fail('Your bag is full.');
    await store.q('DELETE FROM listings WHERE id = ?', [listing.id]);
    st.gold -= listing.price;
    addItem(st, 'inv', listing.item, listing.qty);
    const sellerState = await loadState(listing.seller_id);
    if (sellerState) {
      sellerState.gold += listing.price;
      addLog(sellerState, `${user.char_name} bought your ${listing.qty}x ${G.ITEMS[listing.item].name} for ${listing.price} gold.`);
      await saveState(listing.seller_id, sellerState);
    }
    addLog(st, `Bought ${listing.qty}x ${G.ITEMS[listing.item].name} from ${listing.seller_name} for ${listing.price} gold.`);
    return done();
  }
  if (p === '/api/listings/cancel' && req.method === 'POST') {
    const rows = await store.q('SELECT * FROM listings WHERE id = ? AND seller_id = ?', [Number(body.id) || 0, user.id]);
    if (!rows.length) return fail('Not your listing.');
    await store.q('DELETE FROM listings WHERE id = ?', [rows[0].id]);
    addItem(st, 'inv', rows[0].item, rows[0].qty);
    addLog(st, `Listing cancelled, ${rows[0].qty}x ${G.ITEMS[rows[0].item].name} back in your bag.`);
    return done();
  }
  // --- chat ---
  if (p === '/api/chat' && req.method === 'GET') {
    const channel = ['World', 'Trade', 'Help'].includes(url.searchParams.get('channel')) ? url.searchParams.get('channel') : 'World';
    const since = Number(url.searchParams.get('since') || 0);
    const rows = await store.q('SELECT * FROM chat WHERE channel = ? AND id > ? ORDER BY id ASC LIMIT 100', [channel, since]);
    await saveState(user.id, st);
    return sendJson(res, 200, { messages: rows });
  }
  if (p === '/api/chat' && req.method === 'POST') {
    const channel = ['World', 'Trade', 'Help'].includes(body.channel) ? body.channel : 'World';
    const text = String(body.text || '').trim().slice(0, 300);
    if (!text) return fail('Say something first.');
    await store.q('INSERT INTO chat (channel, name, text, ts) VALUES (?, ?, ?, ?)', [channel, user.char_name, text, now()]);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }
  // --- owner panel ---
  if (p.startsWith('/api/owner/')) {
    if (!user.is_owner) return fail('Owner only.');
    if (p === '/api/owner/players' && req.method === 'GET') {
      const users = await store.q('SELECT id, email, char_name, is_owner FROM users ORDER BY id ASC');
      const players = [];
      for (const u of users) {
        const ps = u.id === user.id ? st : await loadState(u.id);
        players.push({
          id: u.id, email: u.email, name: u.char_name, isOwner: !!u.is_owner,
          gold: ps ? ps.gold : 0, location: ps ? ps.location : '?',
          member: ps ? isMember(ps) : false, membershipUntil: ps ? ps.membershipUntil : 0,
        });
      }
      await saveState(user.id, st);
      return sendJson(res, 200, { players, donationLink: await getSetting('donation_link', ''), memberPrice: await getSetting('member_price', '$5 for 30 days') });
    }
    if (p === '/api/owner/membership' && req.method === 'POST') {
      const targetId = Number(body.userId);
      const target = targetId === user.id ? st : await loadState(targetId);
      if (!target) return fail('No such player.');
      if (body.action === 'off') {
        target.membershipUntil = 0;
        addLog(target, 'The owner turned your membership off. You keep everything, but member items/skills/area are locked until it is back on.');
        resolve(target);
      } else {
        grantMembership(target, 30);
      }
      if (targetId !== user.id) await saveState(targetId, target);
      return done();
    }
    if (p === '/api/owner/settings' && req.method === 'POST') {
      if (typeof body.donationLink === 'string') await setSetting('donation_link', body.donationLink.trim().slice(0, 500));
      if (typeof body.memberPrice === 'string') await setSetting('member_price', body.memberPrice.trim().slice(0, 60));
      return done();
    }
  }

  return sendJson(res, 404, { error: 'Unknown endpoint.' });
}

store.init().then(() => {
  http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Server error.' });
    });
  }).listen(PORT, () => {
    console.log(`Emberfall running on http://localhost:${PORT} (${store.usePg ? 'Postgres' : 'local SQLite'})`);
  });
});
