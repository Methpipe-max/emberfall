// End-to-end smoke test: boots the server with fast timers and plays the
// core loop over HTTP. Run: npm test
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3456;
const BASE = `http://localhost:${PORT}`;
const dbPath = path.join(os.tmpdir(), 'emberfall-test-' + Date.now() + '.db');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; console.log('FAIL  ' + name + ' ' + extra); }
}
function client() {
  let cookie = '';
  return async (method, p, body) => {
    const res = await fetch(BASE + p, {
      method, headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

async function main() {
  const server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: Object.assign({}, process.env, {
      PORT: String(PORT), TIMER_SCALE: '0.01', SQLITE_PATH: dbPath,
      OWNER_EMAIL: 'owner@test.com', DATABASE_URL: '',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', d => process.stderr.write('[server] ' + d));
  try {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(BASE + '/'); if (r.ok) break; } catch {}
      await sleep(200);
    }
    const jason = client(), friend = client();

    // Signup: owner + friend
    let r = await jason('POST', '/api/signup', { email: 'owner@test.com', password: 'secret1', name: 'Jason' });
    check('owner signup', r.status === 200, JSON.stringify(r.data));
    r = await jason('GET', '/api/state');
    check('owner flag set from OWNER_EMAIL', r.data.state.isOwner === true);
    check('starter kit in bag, hands empty', r.data.state.inv['wooden-axe'] === 1 && r.data.state.held === null);
    r = await friend('POST', '/api/signup', { email: 'friend@test.com', password: 'secret1', name: 'Friend' });
    check('friend signup', r.status === 200);
    r = await friend('POST', '/api/signup', { email: 'friend@test.com', password: 'secret1', name: 'Other' });
    check('duplicate email rejected', r.status === 400);

    // Equip swap: one held item at a time
    r = await friend('POST', '/api/equip', { item: 'wooden-gloves' });
    check('equip gloves', r.data.state.held === 'wooden-gloves');
    r = await friend('POST', '/api/equip', { item: 'wooden-blade' });
    check('equip blade swaps gloves back to bag', r.data.state.held === 'wooden-blade' && r.data.state.inv['wooden-gloves'] === 1);
    r = await friend('POST', '/api/equip', { item: 'wooden-gloves' });

    // Thieving action resolves on server timer (~1s at test scale)
    r = await friend('POST', '/api/action', { spotId: 'pickpocket-farmer', count: 3 });
    check('start thieving + queue', !!r.data.state.action && r.data.state.queue.length === 2, JSON.stringify(r.data.state.queue));
    await sleep(4500);
    r = await friend('GET', '/api/state');
    const afterThieve = r.data.state;
    check('queued actions resolved (xp gained or jailed)', afterThieve.skills.Thieving.xp > 0 || afterThieve.jailUntil > Date.now(),
      'xp=' + afterThieve.skills.Thieving.xp);
    check('action finished', !afterThieve.action || afterThieve.jailUntil > Date.now());

    // Sanctum lockout for non-member
    r = await friend('POST', '/api/travel', { to: 'sanctum' });
    check('non-member cannot enter Sanctum', r.status === 400, JSON.stringify(r.data));

    // Owner grants membership -> welcome package + sanctum opens
    r = await jason('GET', '/api/owner/players');
    const friendRow = r.data.players.find(p => p.name === 'Friend');
    check('owner sees player list', !!friendRow);
    const goldBefore = friendRow.gold;
    r = await jason('POST', '/api/owner/membership', { userId: friendRow.id, action: 'on' });
    check('owner grants membership', r.status === 200);
    r = await friend('GET', '/api/state');
    check('member active + welcome gold', r.data.state.member === true && r.data.state.gold >= goldBefore + 2500,
      `gold ${goldBefore} -> ${r.data.state.gold}`);
    if (r.data.state.jailUntil > Date.now()) await friend('POST', '/api/bail', {});
    r = await friend('POST', '/api/travel', { to: 'sanctum' });
    check('member can travel to Sanctum', r.status === 200 && !!r.data.state.travel, JSON.stringify(r.data));
    await sleep(1500);
    r = await friend('GET', '/api/state');
    check('arrived in Sanctum, all skills listed', r.data.state.location === 'sanctum' &&
      new Set(r.data.state.spotsHere.map(s => s.skill)).size >= 8,
      r.data.state.location + ' skills=' + [...new Set(r.data.state.spotsHere.map(s => s.skill))].join(','));

    // Owner revokes -> sent home, member gear locked but kept
    r = await jason('POST', '/api/owner/membership', { userId: friendRow.id, action: 'off' });
    check('owner revokes membership', r.status === 200);
    r = await friend('GET', '/api/state');
    check('lapsed member sent home from Sanctum', r.data.state.location === 'emberfall' && r.data.state.member === false);
    check('keeps welcome tonics but cannot drink', r.data.state.inv['minor-tonic'] >= 5);
    r = await friend('POST', '/api/eat', { item: 'minor-tonic' });
    check('member tonic locked when lapsed', r.status === 400);

    // Travel + woodcutting loop
    r = await friend('POST', '/api/travel', { to: 'oakmere' });
    check('travel to Oakmere starts', r.status === 200);
    await sleep(2500);
    r = await friend('GET', '/api/state');
    check('arrived Oakmere', r.data.state.location === 'oakmere');
    r = await friend('POST', '/api/action', { spotId: 'chop-pine', count: 1 });
    check('cannot chop holding gloves', r.status === 400);
    await friend('POST', '/api/equip', { item: 'wooden-axe' });
    r = await friend('POST', '/api/action', { spotId: 'chop-pine', count: 2 });
    check('chop started', r.status === 200 && !!r.data.state.action);
    await sleep(3500);
    r = await friend('GET', '/api/state');
    check('logs gathered + woodcutting xp', (r.data.state.inv['logs'] || 0) >= 2 && r.data.state.skills.Woodcutting.xp > 0,
      JSON.stringify(r.data.state.inv));

    // Chat + listings
    r = await friend('POST', '/api/chat', { channel: 'World', text: 'hello emberfall' });
    check('chat post', r.status === 200);
    r = await jason('GET', '/api/chat?channel=World&since=0');
    check('chat visible to other player', r.data.messages.some(m => m.text === 'hello emberfall'));
    r = await friend('POST', '/api/listings', { item: 'logs', qty: 2, price: 30 });
    check('list logs for sale', r.status === 200);
    r = await jason('GET', '/api/listings');
    const listing = r.data.listings[0];
    check('listing visible', !!listing && listing.item === 'logs');
    const jasonGold = r.data.state.gold;
    r = await jason('POST', '/api/listings/buy', { id: listing.id });
    check('buy listing', r.status === 200 && r.data.state.gold === jasonGold - 30 && (r.data.state.inv['logs'] || 0) >= 2);

    // Login/logout
    const anon = client();
    r = await anon('GET', '/api/state');
    check('logged-out state rejected', r.status === 401);
    r = await anon('POST', '/api/login', { email: 'friend@test.com', password: 'wrong-pass' });
    check('wrong password rejected', r.status === 400);
    r = await anon('POST', '/api/login', { email: 'friend@test.com', password: 'secret1' });
    check('login works', r.status === 200);

    // Unlimited levels math
    const G = require('./game-data');
    check('level curve uncapped (1M xp = high level)', G.levelForXp(1000000) > 100, 'level=' + G.levelForXp(1000000));
    check('mastery tier generates past top spot', G.masterySpot('Woodcutting', 200).level > 40);
  } finally {
    server.kill();
    try { fs.unlinkSync(dbPath); } catch {}
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
