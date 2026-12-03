// Overnight scrape of the other Gulf countries, one after another: for each country, sweep
// Google Maps for early-years places (discover), then open each place for its details.
// Everything is saved as it goes in data/raw/<country>/, so the run can be stopped and restarted.
//
//   node scripts/scrape/gulf.mjs                         # bh, qa, ae, om, sa in that order
//   node scripts/scrape/gulf.mjs --countries=bh,qa       # only these
//   options: --workers=3 (starting number of tabs)  --no-vpn  --headed
//
// When Google rate-limits the current address, the run switches address through the NordVPN
// app (scripts/vpn/nord.applescript) and carries on: home line → an obfuscated server →
// another one → back home once it has rested.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  RAW_DIR, RESULT_CAP, ROOT, BlockedError, arg, jitter, launch, placeDetails, readJson, searchArea, sleep, writeJson,
} from './lib.mjs';
import { COUNTRIES, rootViews, viewSpan } from './regions.mjs';

const run = promisify(execFile);
const KEYWORDS = ['حضانة', 'روضة', 'nursery', 'preschool', 'kindergarten'];
const ORDER = String(arg('countries', 'bh,qa,ae,om,sa')).split(',').filter((c) => COUNTRIES[c]);
const USE_VPN = arg('no-vpn') !== true;

// Same splitting rule as the Kuwait sweep (see discover.mjs).
const FULL = RESULT_CAP - 5;
const SPLIT_IF_FULL_AND_INSIDE = 30;
const SPLIT_IF_INSIDE = 80;
const MAX_ZOOM = 16;
const MIN_SETTLED_IN_SUBVIEW = 100; // sub-views with fewer settled people are sea or empty desert

const log = (...parts) => console.log(new Date().toLocaleTimeString('en-GB'), ...parts);
const STATUS_FILE = path.join(RAW_DIR, 'gulf-status.json');
const status = readJson(STATUS_FILE, { countries: {} });
const saveStatus = (patch = {}) => writeJson(STATUS_FILE, Object.assign(status, patch, { updatedAt: new Date().toISOString() }));

// ---- Address switching ---------------------------------------------------------------------

async function whereAmI() {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(7000) });
      const d = await res.json();
      if (d.ip) return { ip: d.ip, country: d.country, city: d.city };
    } catch {
      await sleep(1500);
    }
  }
  try {
    const ip = (await (await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(7000) })).text()).trim();
    if (/^[\d.]+$/.test(ip)) return { ip, country: null, city: null };
  } catch {
    // No connection at all.
  }
  return null;
}

async function nord(...args) {
  try {
    await run('open', ['-a', 'NordVPN']);
    const { stdout } = await run('osascript', [path.join(ROOT, 'scripts/vpn/nord.applescript'), ...args], { timeout: 60000 });
    return stdout.trim();
  } catch (err) {
    return `error: ${err.message.split('\n')[0]}`;
  }
}

// The home line leaves through more than one public address, so "home" means "VPN off, address
// in Pakistan" rather than one fixed IP.
let onVpn = false;
let homeBlockedAt = 0;
const blockedAt = new Map(); // VPN address → when Google last blocked it
const HOME_REST_MS = 15 * 60000;
const IP_REST_MS = 25 * 60000;

async function waitForAddress(accept, seconds = 45) {
  for (let i = 0; i < seconds / 3; i++) {
    await sleep(3000);
    const now = await whereAmI();
    if (now && accept(now)) return now;
  }
  return null;
}

// With the screen locked the NordVPN window cannot be reached, so no switching is possible.
async function screenLocked() {
  try {
    const { stdout } = await run('ioreg', ['-n', 'Root', '-d1', '-a'], { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
    return /CGSSessionScreenIsLocked<\/key>\s*<true\/>/.test(stdout);
  } catch {
    return false;
  }
}

/** Move to an address Google hasn't just blocked. Returns a description of where we ended up. */
async function switchAddress(reason) {
  const before = await whereAmI();
  log(`[address] ${reason} on ${onVpn ? 'VPN' : 'the home line'} ${before ? `${before.ip} (${before.city ?? '?'})` : '(address unknown)'}`);
  if (!USE_VPN) {
    log('[address] VPN switching is off; waiting 10 minutes');
    await sleep(10 * 60000);
    return 'waited';
  }
  if (before?.country) onVpn = before.country !== 'PK';
  if (onVpn && before) blockedAt.set(before.ip, Date.now());
  if (!onVpn) homeBlockedAt = Date.now();
  if (await screenLocked()) {
    log('[address] SCREEN LOCKED: the NordVPN window cannot be reached; waiting for the screen to be unlocked (this address is tried again every 10 minutes)');
    const until = Date.now() + 10 * 60000;
    while (Date.now() < until && (await screenLocked())) await sleep(20000);
    if (await screenLocked()) return 'waited';
    log('[address] screen unlocked, switching address now');
    await sleep(3000);
  }
  const rested = (ip) => Date.now() - (blockedAt.get(ip) ?? 0) > IP_REST_MS;

  // Home is the most trusted line: go back to it whenever it has rested.
  if (onVpn && Date.now() - homeBlockedAt > HOME_REST_MS) {
    const pressed = await nord('disconnect');
    const now = await waitForAddress((a) => a.country === 'PK', 40);
    if (now) {
      onVpn = false;
      log(`[address] back on the home line ${now.ip} after ${pressed}`);
      return `home ${now.ip}`;
    }
  }
  // Otherwise an obfuscated server: the two left-most "Recents" cards are obfuscated Canadian
  // cities, and pressing one again gives a new server in that city.
  for (let attempt = 0; attempt < 8; attempt++) {
    const pressed = await nord('card', attempt % 2 === 0 ? '2' : '1');
    const now = await waitForAddress((a) => a.country !== 'PK' && a.ip !== before?.ip && rested(a.ip), 36);
    if (now) {
      onVpn = true;
      log(`[address] now on VPN ${now.ip} (${now.city ?? '?'}, ${now.country ?? '?'}) after ${pressed}`);
      return `vpn ${now.ip}`;
    }
    log(`[address] attempt ${attempt + 1}: ${pressed}, no usable new address yet`);
  }
  log('[address] could not get a fresh address; waiting 10 minutes on the current one');
  await sleep(10 * 60000);
  return 'waited';
}

// ---- Browser session and worker pool -----------------------------------------------------

let session = null;
let generation = 0;
async function openSession(photos) {
  if (session) await session.browser.close().catch(() => {});
  session = await launch({ photos });
  generation++;
}

/**
 * Run tasks from `next()` on several tabs. A Google block pauses every tab, switches address,
 * reopens the browser and carries on; other failures are retried a few times.
 */
async function pool({ name, start, max, min = 2, failLimit = 8, pace, photos, maxTries, next, work, requeue, retryLater, giveUp, done }) {
  let limit = start;
  let busy = 0;
  let gate = Promise.resolve();
  let switching = false;
  let lastBlock = 0;
  let cleanSince = Date.now();
  let failuresInARow = 0;
  await openSession(photos);

  const recover = (reason) => {
    if (!switching) {
      switching = true;
      gate = (async () => {
        if (reason !== 'browser') {
          if (Date.now() - lastBlock < 15 * 60000 && limit > min) limit--;
          lastBlock = Date.now();
          cleanSince = Date.now();
          // No fresh address to move to: go gently on the one we have.
          if ((await switchAddress(reason)) === 'waited') limit = Math.min(limit, 2);
          else limit = Math.max(limit, Math.min(start, max));
        }
        await openSession(photos);
        failuresInARow = 0;
        log(`[${name}] carrying on with ${limit} tabs`);
        switching = false;
      })();
    }
    return gate;
  };

  async function worker(id) {
    let page = null;
    let mine = -1;
    for (;;) {
      await gate;
      if (id > limit) {
        if (done()) return;
        await sleep(4000);
        continue;
      }
      const task = next();
      if (!task) {
        if (busy === 0 && done()) return;
        await sleep(1000);
        continue;
      }
      busy++;
      try {
        if (mine !== generation || !page || page.isClosed()) {
          page = await session.context.newPage();
          mine = generation;
        }
        await work(page, task);
        failuresInARow = 0;
        // A long clean stretch earns one more tab.
        if (limit < max && Date.now() - cleanSince > 40 * 60000) {
          limit++;
          cleanSince = Date.now();
          log(`[${name}] 40 clean minutes: now ${limit} tabs`);
        }
      } catch (err) {
        const message = err.message.split('\n')[0];
        task.tries = (task.tries ?? 0) + 1;
        if (err instanceof BlockedError) {
          requeue(task);
          await recover('Google rate limit');
        } else if (/closed|crash|disconnected/i.test(message)) {
          requeue(task);
          await recover('browser');
        } else if (++failuresInARow >= failLimit) {
          requeue(task);
          await recover(`repeated failures (${message})`);
        } else if (task.tries >= maxTries) {
          giveUp(task, message);
        } else {
          retryLater(task); // at the back of the queue, so one bad page doesn't look like an outage
          await sleep(jitter(3000));
        }
      } finally {
        busy--;
      }
      await sleep(jitter(pace));
    }
  }
  await Promise.all(Array.from({ length: max }, (_, i) => worker(i + 1)));
  await session.browser.close().catch(() => {});
  session = null;
}

// ---- Country outline ------------------------------------------------------------------------

function countryTest(iso3) {
  const geometry = readJson(path.join(ROOT, `data/geo/${iso3}-outline.geojson`), null).features[0].geometry;
  const rings = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((p) => p[0]);
  const insideRing = ([x, y], ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  // Inside the outline, or within about 2 km of it (simplified coastlines cut off waterfront places).
  return (lng, lat) =>
    rings.some((ring) => insideRing([lng, lat], ring)) ||
    rings.some((ring) => ring.some(([x, y]) => Math.abs(x - lng) < 0.02 && Math.abs(y - lat) < 0.02));
}

// ---- One country ----------------------------------------------------------------------------

async function discover(cc, dir) {
  const { gl, iso3, name } = COUNTRIES[cc];
  const file = path.join(dir, 'discovered.json');
  const state = readJson(file, { tasks: {}, places: {}, complete: false });
  if (state.complete) return state;
  // A search that could not be loaded in an earlier run is tried again, never counted as finished.
  for (const [k, t] of Object.entries(state.tasks)) if (t.error) delete state.tasks[k];
  const inCountry = countryTest(iso3);
  const { views, settledIn } = await rootViews(cc);
  let lastSave = 0;
  const save = (force) => {
    if (force || Date.now() - lastSave > 15000) {
      writeJson(file, state);
      lastSave = Date.now();
    }
  };

  const key = (t) => `${t.kw}|${t.zoom}|${t.lat.toFixed(5)}|${t.lng.toFixed(5)}`;
  const children = (t) => {
    const { dLat, dLng } = viewSpan(t.lat, t.zoom);
    return [-1, 1]
      .flatMap((sy) => [-1, 1].map((sx) => ({ kw: t.kw, lat: t.lat + (sy * dLat) / 4, lng: t.lng + (sx * dLng) / 4, zoom: t.zoom + 1 })))
      .filter((c) => settledIn(c) >= MIN_SETTLED_IN_SUBVIEW);
  };
  // Biggest towns first, all keywords for each.
  const queue = views.flatMap((v) => KEYWORDS.map((kw) => ({ kw, lat: v.lat, lng: v.lng, zoom: v.zoom })));
  let finished = 0;
  let searches = 0;
  const started = Date.now();

  const next = () => {
    while (queue.length) {
      const task = queue.shift();
      const saved = state.tasks[key(task)];
      if (!saved) return task;
      finished++;
      if (saved.split) queue.push(...children(task));
    }
    return null;
  };

  const gaveUp = [];
  const sweep = () => pool({
    name: `${cc} discover`,
    start: Number(arg('workers', 4)),
    max: 5,
    pace: 1200,
    photos: false,
    maxTries: 3,
    next,
    requeue: (task) => queue.unshift(task),
    retryLater: (task) => queue.push(task),
    giveUp: (task, message) => {
      gaveUp.push({ ...task, error: message });
      log(`[${cc} discover] will retry at the end: ${task.kw} z${task.zoom} ${task.lat.toFixed(3)},${task.lng.toFixed(3)}: ${message}`);
    },
    done: () => queue.length === 0,
    work: async (page, task) => {
      const { results, ended } = await searchArea(page, task.kw, task.lat, task.lng, task.zoom, gl);
      // A list that stops short without Google's "end of the list" line didn't finish loading.
      if (!ended && results.length >= 20 && results.length < FULL && (task.tries ?? 0) < 2) throw new Error('result list stopped loading early');
      const { dLat, dLng } = viewSpan(task.lat, task.zoom);
      const inside = results.filter((r) => Math.abs(r.lat - task.lat) <= dLat / 2 && Math.abs(r.lng - task.lng) <= dLng / 2).length;
      const split = task.zoom < MAX_ZOOM && ((results.length >= FULL && inside >= SPLIT_IF_FULL_AND_INSIDE) || inside >= SPLIT_IF_INSIDE);
      let fresh = 0;
      for (const r of results) {
        if (!r.fid || !Number.isFinite(r.lat)) continue;
        const known = state.places[r.fid];
        if (known) {
          if (!known.keywords.includes(task.kw)) known.keywords.push(task.kw);
          continue;
        }
        fresh++;
        state.places[r.fid] = {
          fid: r.fid, name: r.name, lat: r.lat, lng: r.lng, placeId: r.placeId, mid: r.mid, href: r.href,
          cardText: r.text, keywords: [task.kw], inCountry: inCountry(r.lng, r.lat),
        };
      }
      state.tasks[key(task)] = { n: results.length, inside, split };
      if (split) queue.push(...children(task));
      finished++;
      searches++;
      save(false);
      const all = Object.values(state.places);
      log(
        `[${cc}] ${task.kw.padEnd(12)} z${task.zoom} ${task.lat.toFixed(3)},${task.lng.toFixed(3)} → ${String(results.length).padStart(3)} results, ` +
          `${String(inside).padStart(3)} inside${split ? ' (split)' : ''}, +${fresh} | ${all.filter((p) => p.inCountry).length} in ${name} | ` +
          `done ${finished}, queued ${queue.length} | ${((Date.now() - started) / 60000).toFixed(0)} min`,
      );
    },
  });
  await sweep();
  // Searches that kept failing (usually a network outage) get up to three more passes.
  for (let pass = 1; gaveUp.length && pass <= 3; pass++) {
    log(`[${cc} discover] retry pass ${pass}: ${gaveUp.length} searches that failed earlier`);
    queue.push(...gaveUp.splice(0).map(({ kw, lat, lng, zoom }) => ({ kw, lat, lng, zoom })));
    await sweep();
  }
  for (const t of gaveUp) {
    state.tasks[key(t)] = { n: 0, inside: 0, split: false, error: t.error };
    log(`[${cc} discover] STILL FAILED after retries: ${t.kw} z${t.zoom} ${t.lat.toFixed(3)},${t.lng.toFixed(3)}: ${t.error}`);
  }
  state.complete = true;
  save(true);
  log(`[${cc}] DISCOVERY DONE: ${searches} searches this run, ${Object.values(state.places).filter((p) => p.inCountry).length} places in ${name}`);
  return state;
}

// The category printed on a search-result card (the line after the rating).
function cardCategory(place) {
  const lines = (place.cardText ?? '').split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    if (/^\d\.\d(\(\d[\d,]*\))?$/.test(line) || line.startsWith('No reviews')) return lines[i + 1].split(' · ')[0].trim();
  }
  return '';
}

const EDU_CATEGORY = /school|preschool|kindergarten|day ?care|child ?care|children|educat|montessori|learning|tutor|academy|حضان|رياض|روض|مدرس|مدارس|تعليم|رعاية|ضيافة|أطفال|اطفال|تربية|تربوي|أكاديمي|اكاديمي|طفل/i;
const PLANT = /plant|arboretum|garden|florist|farm|agricultur|landscap|مشتل|مشاتل|حديقة|متنزه|مزرعة|زراع|نبات|زهور|ورد/i;
const SCHOOL_NAME = /nursery|kinder|pre-?school|day ?care|kids|child|baby|montessori|school|academy|kg\b|حضان|روض|رياض|مدرس|مدارس|أطفال|اطفال|طفل|براعم|تمهيدي|ضيافة/i;

/**
 * 0 = the card says it is a school or childcare place, 1 = unclear, 2 = the card says it is
 * something else (plant nursery, park, shop…). Details are fetched in that order, so the places
 * that matter are finished first; nothing is skipped.
 */
function detailTier(place) {
  const category = cardCategory(place);
  const name = place.name ?? '';
  if (category && PLANT.test(category)) return 2;
  if (category && EDU_CATEGORY.test(category)) return 0;
  if (!category) return 1;
  return SCHOOL_NAME.test(name) && !PLANT.test(name) ? 1 : 2;
}

async function fetchDetails(cc, dir, places) {
  const file = path.join(dir, 'details.json');
  const details = readJson(file, {});
  const todo = Object.values(places)
    .filter((p) => p.inCountry && (!details[p.fid] || details[p.fid].error))
    .map((p) => ({ ...p, tier: detailTier(p) }))
    .sort((a, b) => a.tier - b.tier);
  const total = todo.length;
  let likelyLeft = todo.filter((p) => p.tier < 2).length;
  const likelyTotal = likelyLeft;
  const tick = (place) => {
    if (place.tier < 2 && --likelyLeft === 0 && likelyTotal < total) {
      save(true);
      log(`[${cc}] LIKELY SCHOOLS DONE: ${likelyTotal} places opened; ${total - likelyTotal} left that do not look like schools (plant nurseries, parks, shops)`);
    }
  };
  if (!total) return details;
  let fetched = 0;
  let lastSave = 0;
  const started = Date.now();
  const save = (force) => {
    if (force || Date.now() - lastSave > 10000) {
      writeJson(file, details);
      lastSave = Date.now();
    }
  };
  log(`[${cc}] details: ${total} places to open (${likelyTotal} likely schools first, then ${total - likelyTotal} others)`);

  await pool({
    name: `${cc} details`,
    start: Number(arg('workers', 6)),
    max: 6,
    min: 3,
    failLimit: 3, // place pages almost never fail, so three in a row means the address has gone dead
    pace: 900,
    photos: true,
    maxTries: 2,
    next: () => todo.shift() ?? null,
    requeue: (place) => todo.unshift(place),
    // A likely school that failed once is retried before the non-schools start, not after them.
    retryLater: (place) => {
      const at = place.tier < 2 ? todo.findIndex((p) => p.tier === 2) : -1;
      if (at >= 0) todo.splice(at, 0, place);
      else todo.push(place);
    },
    giveUp: (place, message) => {
      details[place.fid] = { error: message, fetchedAt: new Date().toISOString() };
      fetched++;
      tick(place);
    },
    done: () => todo.length === 0,
    work: async (page, place) => {
      details[place.fid] = { ...(await placeDetails(page, place.href)), fetchedAt: new Date().toISOString() };
      fetched++;
      tick(place);
      save(false);
      if (fetched % 25 === 0 || fetched === total) {
        const perMin = fetched / ((Date.now() - started) / 60000);
        log(`[${cc}] details ${fetched}/${total} (${perMin.toFixed(0)}/min, ~${((total - fetched) / perMin).toFixed(0)} min left) — ${details[place.fid].name}`);
      }
    },
  });
  save(true);
  const errors = Object.values(details).filter((d) => d.error).length;
  log(`[${cc}] DETAILS DONE: ${Object.keys(details).length} places saved, ${errors} could not be opened`);
  return details;
}

// ---- Run ------------------------------------------------------------------------------------

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    log(`stopped (${signal}); progress is saved up to the last few seconds`);
    process.exit(130);
  });
}

if (USE_VPN) {
  // Carry on from whatever the NordVPN app is doing now.
  // The address decides (Pakistan = home line); the app is asked only when the address is unknown,
  // because its window cannot be read while the screen is locked.
  const here = await whereAmI();
  onVpn = here?.country ? here.country !== 'PK' : (await nord('status')).startsWith('connected');
  log(`starting on ${onVpn ? 'VPN' : 'the home line'} ${here?.ip ?? '?'} (${here?.city ?? '?'})`);
}

for (const cc of ORDER) {
  const dir = path.join(RAW_DIR, cc);
  fs.mkdirSync(dir, { recursive: true });
  const entry = (status.countries[cc] ??= { name: COUNTRIES[cc].name });
  if (entry.phase === 'done') continue;
  log(`===== ${COUNTRIES[cc].name} =====`);
  entry.phase = 'discover';
  entry.startedAt ??= new Date().toISOString();
  saveStatus();
  const { places } = await discover(cc, dir);
  entry.places = Object.values(places).filter((p) => p.inCountry).length;
  entry.phase = 'details';
  saveStatus();
  const details = await fetchDetails(cc, dir, places);
  entry.details = Object.values(details).filter((d) => !d.error).length;
  entry.phase = 'done';
  entry.finishedAt = new Date().toISOString();
  saveStatus();
}
if (USE_VPN && onVpn) await nord('disconnect');
log('ALL COUNTRIES DONE');
saveStatus({ finished: true });
