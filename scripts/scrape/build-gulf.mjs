// Clean the Gulf scrape (scripts/scrape/gulf.mjs) into what the website loads:
//
//   public/data/<cc>.json        every school of one country (fetched when the country is opened)
//   src/data/gulf.json           the small summary bundled with the site: counts, cities, bounds and
//                                the density grid drawn on the Gulf overview
//   src/data/gulf-outlines.json  the six country outlines, simplified for the overview
//
//   node scripts/scrape/build-gulf.mjs            # all five countries
//   node scripts/scrape/build-gulf.mjs --report   # also prints what was kept/dropped and why
import fs from 'node:fs';
import path from 'node:path';
import { RAW_DIR, ROOT, arg, readJson } from './lib.mjs';
import { EARLY_YEARS_CATEGORY, classify, mergeDuplicates, names, schoolVerdict } from './clean.mjs';
import { CITY_AR } from './gulf-cities.mjs';

const COUNTRIES = {
  kw: { iso3: 'kuwait', name: 'Kuwait', dial: '+965' },
  sa: { iso3: 'sau', name: 'Saudi Arabia', dial: '+966' },
  ae: { iso3: 'are', name: 'United Arab Emirates', dial: '+971' },
  qa: { iso3: 'qat', name: 'Qatar', dial: '+974' },
  bh: { iso3: 'bhr', name: 'Bahrain', dial: '+973' },
  om: { iso3: 'omn', name: 'Oman', dial: '+968' },
};
const SCRAPED = ['sa', 'ae', 'qa', 'bh', 'om'];
const COUNTRY_NAMES = /saudi arabia|united arab emirates|qatar|bahrain|oman|kuwait|السعودية|الإمارات|قطر|البحرين|عمان|عُمان|الكويت/gi;
const NAME_OF = { sa: /saudi arabia|السعودية/i, ae: /united arab emirates|الإمارات/i, qa: /qatar|قطر/i, bh: /bahrain|البحرين/i, om: /oman|عمان|عُمان/i };

// Categories seen in the Gulf that are never an early-years school, whatever the name says
// (روضة is also "meadow" and a very common place name: farms, rest houses, districts, mosques).
const GULF_NO =
  /apartment|condominium|housing|residential|villa|compound|homestay|hostel|guest house|rest stop|bird|council|agricultur|forestry|cemetery|corporate office|company|plumber|cleaning|laundry|tailor|barber|beauty|car wash|wedding|event venue|banquet|camp|resort|chalet|rest ?house|lodging|tourist|historical|landmark|nature preserve|hiking|mountain|valley|village|locality|neighbou?rhood|bus station|transit|parking|post office|police|fire station|municipal|city hall|government|embassy|court|museum|stadium|sports|club|cinema|theater|insurance|lawyer|contractor|construction|factory|manufactur|supplier|rental|repair|workshop|garage|electronics|printing|travel|airport|bakery|butcher|catering|kitchen|perfume|jewel|veterinar|pet |zoo|stable|equestrian|well|dam\b|religious|quran|intermediate school|secondary school|middle school|university|college|institute|training|driving|language school|music school|dance|art school|hall|association|foundation|charity|orphanage|women|charging|station|road|intersection|bridge|roundabout|square|beach|lake|oasis|desert|island|nursing|elderly|physio|rehabilit|speech|psycholog|counsel/i;

// Names that are certainly not a school when Google's category doesn't say it is one: plant
// nurseries (مشتل), rest houses and farms called "روضة …" (meadow), streets, buildings, shops.
const NAME_NO =
  /مشتل|مشاتل|mangrove|\bplants?\b|landscap|زراعي|للزراع|استراح|مزرع|مجلس|مسجد|جامع |عمار[ةه]|شارع|مخطط|بلدية|صيدلي|فندق|مطعم|سوق |عقار|للتجار|سياح|شقق|منتزه|متنزه|بستان|محطة|ملعب|قاعة|قصر |شاليه|مخيم|مقبرة|مغسلة|بقالة|تموينات|للمقاولات|\bfarm\b|rest ?house|istiraha|mosque|masjid|pharmacy|hotel/i;
// Saudi Arabia: "مركز ضيافة أطفال" is the licensed name for a day-care centre, public kindergartens
// are numbered ("الروضة الرابعة عشر"), and "الطفولة المبكرة" schools are early-childhood schools.
const GULF_STRONG = /ضياف[ةه]\s*(ال)?[أا]طفال|طفول[ةه]\s*(ال)?مبكر|^\s*الروض[ةه]\s+(ال)?([أا]ول|ثاني|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر|حادي|[\d٠-٩])|kinder\s?garten|رياض\s*(ال)?[أا]طفال/i;

const outlineOf = (iso3) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/geo/${iso3}-outline.geojson`), 'utf8')).features[0].geometry;
const polygonsOf = (geometry) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates);

// ---- Names of places ---------------------------------------------------------

const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,4}$/i;
const tidyPlace = (v) =>
  v
    ?.replace(COUNTRY_NAMES, '')
    .replace(/\b\d{3,6}\b/g, '') // postal codes
    .replace(/^[\s,،\-–]+|[\s,،\-–]+$/g, '')
    .replace(/\s{2,}/g, ' ') || null;
const usable = (v) => Boolean(v) && v.length <= 32 && !/\d/.test(v) && !PLUS_CODE.test(v) && !/\b(st|street|rd|road|way|villa|building|block|unnamed)\b/i.test(v);

/** { area, city } from Google's plus code ("HQC3+V8 Al Aziziyah, Riyadh Saudi Arabia"), else from the address. */
function placeOf(d, cc) {
  const fromPlus = d.plusCode?.replace(/^\S+\s+/, '');
  const text = fromPlus ?? d.address ?? '';
  // The Emirates write "Area - Emirate - United Arab Emirates"; the others use commas.
  const parts = (cc === 'ae' ? text.split(/\s+-\s+|,|،/) : text.split(/,|،/)).map((v) => tidyPlace(v.trim())).filter(Boolean);
  const good = parts.filter(usable);
  const city = usable(parts.at(-1)) ? parts.at(-1) : null;
  // Only the plus code's first part is reliably a neighbourhood; addresses start with anything.
  const area = fromPlus && good.length > 1 ? good.at(-2) : null;
  return { city, area };
}

const cityKey = (v) =>
  v
    .toLowerCase()
    .replace(/[-‘’']/g, ' ')
    .replace(/^(emirate of|city of|madinat|مدينة)\s+/, '')
    .replace(/^(al|ar|as|ad|ash|az|an|at|ath|adh)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
// Different spellings of one place.
const SAME_CITY = { makkah: 'mecca', 'makkah al mukarramah': 'mecca', madinah: 'medina', 'madinah al munawwarah': 'medina', jiddah: 'jeddah', riyad: 'riyadh', 'khubar': 'khobar', hufuf: 'hofuf', manamah: 'manama', dawhah: 'doha', masqat: 'muscat', 'dubayy': 'dubai' };
const canonical = (v) => SAME_CITY[cityKey(v)] ?? cityKey(v);

const formatPhone = (p, dial) => {
  if (!p) return null;
  if (!p.startsWith(dial)) return p;
  const rest = p.slice(dial.length);
  if (rest.length === 8) return `${dial} ${rest.slice(0, 4)} ${rest.slice(4)}`;
  if (rest.length === 9) return `${dial} ${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5)}`;
  return `${dial} ${rest}`;
};

const percentile = (sorted, p) => sorted[Math.floor(p * (sorted.length - 1))];
/** Bounds of the bulk of a set of points, ignoring the few outliers in each direction. */
function coreBounds(list, trim = 0.03, pad = 0.03) {
  const lats = list.map((s) => s.lat).sort((a, b) => a - b);
  const lngs = list.map((s) => s.lng).sort((a, b) => a - b);
  const t = list.length < 20 ? 0 : trim;
  const round = (v) => Math.round(v * 1e4) / 1e4;
  return [round(percentile(lngs, t) - pad), round(percentile(lats, t) - pad), round(percentile(lngs, 1 - t) + pad), round(percentile(lats, 1 - t) + pad)];
}

// Listings often wrap their name in quotes or brackets: “smile baby”, (Daisy Daycare), (Childhood Center (Nursery.
function unwrap(name) {
  let out = name?.trim().replace(/^["'“”«»‘’]+|["'“”«»‘’]+$/g, '').replace(/[\s,،\-–]*\(\s*\)?\s*$/, '').trim();
  if (!out) return name;
  if (/^\(/.test(out) && (!out.includes(')') || out.indexOf(')') === out.length - 1)) out = out.replace(/^\(\s*|\s*\)$/g, '');
  const open = (out.match(/\(/g) ?? []).length;
  const close = (out.match(/\)/g) ?? []).length;
  if (open > close) out = `${out})`;
  return out.replace(/\s{2,}/g, ' ').trim() || name;
}
const tidy = ({ name, nameAr }) => ({ name: unwrap(name), nameAr: nameAr ? unwrap(nameAr) : nameAr });

// Early-childhood schools without the word روضة in their name are still kindergartens.
const kindOf = (name, altName, category) =>
  /طفول[ةه]\s*(ال)?مبكر/.test(`${name} ${altName ?? ''}`) && !/حا?ضا?ن|روض|رياض/.test(`${name} ${altName ?? ''}`) ? 'kindergarten' : classify(name, altName, category);

// ---- One country -------------------------------------------------------------

function buildCountry(cc) {
  const { dial } = COUNTRIES[cc];
  const discovered = readJson(path.join(RAW_DIR, cc, 'discovered.json'), { places: {} }).places;
  const details = readJson(path.join(RAW_DIR, cc, 'details.json'), {});
  const kept = [];
  const rejected = {};
  const others = Object.entries(NAME_OF).filter(([k]) => k !== cc);

  for (const p of Object.values(discovered)) {
    const d = details[p.fid];
    const verdict = (() => {
      if (!p.inCountry) return 'outside the country';
      if (!d || d.error) return 'no details';
      if (d.status === 'Permanently closed') return 'permanently closed';
      // Border towns: the simplified outline can include a strip of the neighbour.
      const where = `${d.address ?? ''} ${d.plusCode ?? ''}`;
      if (!NAME_OF[cc].test(where) && others.some(([, re]) => re.test(where))) return 'address in a neighbouring country';
      const name = `${d.name ?? p.name} ${d.altName ?? ''}`;
      const category = d.category ?? '';
      // A listing called "." or ".." can't be shown by name.
      if (!/[A-Za-z\u0621-\u064A]{2}/.test(name)) return 'no usable name';
      if (!EARLY_YEARS_CATEGORY.test(category) && NAME_NO.test(name) && !/حا?ضا?ن|[أا]طفال|الطفل|kinder|pre-?school|day ?care/i.test(name)) return 'name: not a school';
      // حضانة (and Saudi Arabia's ضيافة أطفال) can only mean child care, so a home nursery listed
      // as an "apartment building" still counts.
      const certain = /حا?ضا?ن|ضياف[ةه]\s*(ال)?[أا]طفال/.test(name);
      return schoolVerdict(name, category, { extraNo: certain ? null : GULF_NO, extraStrong: GULF_STRONG });
    })();
    if (verdict !== 'keep') {
      (rejected[verdict] ??= []).push(d?.name ?? p.name);
      continue;
    }
    const lat = Number.isFinite(d.lat) ? d.lat : p.lat;
    const lng = Number.isFinite(d.lng) ? d.lng : p.lng;
    const place = placeOf(d, cc);
    kept.push({
      id: p.fid.split(':')[1],
      ...tidy(names(d.name ?? p.name, d.altName)),
      kind: kindOf(d.name ?? p.name, d.altName, d.category),
      category: d.category,
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      city: place.city,
      area: place.area,
      address: d.address,
      phone: formatPhone(d.phone, dial),
      website: d.website,
      rating: d.rating,
      photo: d.photo?.replace(/=w\d+-h\d+[^=]*$/, '=w480-h320-k-no') ?? null,
      placeId: p.placeId ?? null,
      href: p.placeId ? null : p.href,
      status: d.status,
    });
  }

  const midLat = kept.reduce((sum, s) => sum + s.lat, 0) / Math.max(1, kept.length);
  const kmPerDegLng = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const { schools, merged } = mergeDuplicates(kept, kmPerDegLng);

  // Cities: a name counts as a city once enough schools carry it; every school then belongs to
  // the city it names, or else the nearest city centre within reach (many listings give no city).
  const named = Object.groupBy(schools.filter((s) => s.city), (s) => canonical(s.city));
  const minCount = Math.max(4, Math.round(schools.length * 0.004));
  const cities = Object.entries(named)
    .filter(([, list]) => list.length >= minCount)
    .map(([key, list]) => {
      const spellings = Object.entries(Object.groupBy(list, (s) => s.city)).sort((a, b) => b[1].length - a[1].length);
      const latin = spellings.find(([v]) => /[A-Za-z]/.test(v))?.[0] ?? spellings[0][0];
      const mid = (values) => percentile(values.sort((a, b) => a - b), 0.5);
      return { key, name: latin.replace(/^Emirate of /, ''), lat: mid(list.map((s) => s.lat)), lng: mid(list.map((s) => s.lng)) };
    });
  const cityByKey = new Map(cities.map((c) => [c.key, c]));
  const REACH_KM = cc === 'ae' ? 12 : 25;
  for (const s of schools) {
    let city = s.city ? cityByKey.get(canonical(s.city)) : null;
    if (!city) {
      let best = Infinity;
      for (const c of cities) {
        const km = Math.hypot((c.lat - s.lat) * 110.57, (c.lng - s.lng) * kmPerDegLng);
        if (km < best) [best, city] = [km, c];
      }
      if (best > REACH_KM) city = null;
    }
    // A neighbourhood that is really the city's own name says nothing.
    if (s.area && city && canonical(s.area) === city.key) s.area = null;
    s.city = city?.name ?? null;
  }

  return { schools, merged, rejected, discovered: Object.keys(discovered).length, kmPerDegLng };
}

// ---- Density grid for the overview ------------------------------------------
// Hexagons of HEX_KM circumradius; a column per hexagon shows how many schools stand there.
export const HEX_KM = 20;
const GRID_LAT = 24; // one grid for the whole peninsula
const KM_LNG = 111.32 * Math.cos((GRID_LAT * Math.PI) / 180);
const KM_LAT = 110.57;
function hexBins(schools) {
  const bins = new Map();
  for (const s of schools) {
    const x = s.lng * KM_LNG;
    const y = s.lat * KM_LAT;
    // Pointy-top axial coordinates, then cube rounding.
    const qf = ((Math.sqrt(3) / 3) * x - y / 3) / HEX_KM;
    const rf = ((2 / 3) * y) / HEX_KM;
    let q = Math.round(qf);
    let r = Math.round(rf);
    const z = Math.round(-qf - rf);
    const dq = Math.abs(q - qf);
    const dr = Math.abs(r - rf);
    const dz = Math.abs(z + qf + rf);
    if (dq > dr && dq > dz) q = -r - z;
    else if (dr > dz) r = -q - z;
    const key = `${q},${r}`;
    bins.set(key, (bins.get(key) ?? 0) + 1);
  }
  return [...bins.entries()].map(([key, count]) => {
    const [q, r] = key.split(',').map(Number);
    const x = HEX_KM * Math.sqrt(3) * (q + r / 2);
    const y = HEX_KM * 1.5 * r;
    return [Math.round((x / KM_LNG) * 1e4) / 1e4, Math.round((y / KM_LAT) * 1e4) / 1e4, count];
  });
}

// ---- Outlines ----------------------------------------------------------------
// Douglas–Peucker, in degrees: fine detail of the coast is invisible at country scale.
function simplify(ring, tolerance) {
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const len = Math.hypot(bx - ax, by - ay);
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      // A closed ring starts and ends on the same point: measure from that point instead of a line.
      const d = len ? Math.abs((by - ay) * ring[i][0] - (bx - ax) * ring[i][1] + bx * ay - by * ax) / len : Math.hypot(ring[i][0] - ax, ring[i][1] - ay);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return ring.filter((_, i) => keep[i]).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
}
const ringArea = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0) / 2);

// Kuwait keeps its full outline in the site already; the others are simplified to ~150 m, which
// still follows the coast when the map is zoomed into a city.
function outlines() {
  const features = Object.entries(COUNTRIES).map(([cc, { iso3 }]) => {
    const polygons = polygonsOf(outlineOf(iso3))
      .filter(([outer]) => ringArea(outer) > 0.0002) // islets under ~2 km²
      .map(([outer]) => [simplify(outer, cc === 'sa' || cc === 'om' ? 0.0016 : 0.0008)])
      .filter(([outer]) => outer.length >= 4);
    return { type: 'Feature', properties: { cc }, geometry: { type: 'MultiPolygon', coordinates: polygons } };
  });
  return { type: 'FeatureCollection', features };
}

/** A small silhouette of the country (its mainland) as an SVG path in a 32 × 32 box, for lists. */
function silhouette(cc) {
  const rings = polygonsOf(outlineOf(COUNTRIES[cc].iso3)).map(([outer]) => outer).sort((a, b) => ringArea(b) - ringArea(a));
  const main = rings[0];
  const lats = main.map(([, y]) => y);
  const k = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180);
  const span = Math.max((Math.max(...main.map(([x]) => x)) - Math.min(...main.map(([x]) => x))) * k, Math.max(...lats) - Math.min(...lats));
  // Islands and exclaves big enough to be part of the country's shape.
  const parts = rings.filter((r) => ringArea(r) > ringArea(main) * 0.02).map((r) => simplify(r, span / 70).map(([x, y]) => [x * k, -y]));
  const xs = parts.flat().map(([x]) => x);
  const ys = parts.flat().map(([, y]) => y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const scale = 28 / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  const dx = (32 - (Math.max(...xs) - x0) * scale) / 2;
  const dy = (32 - (Math.max(...ys) - y0) * scale) / 2;
  const n = (v) => Math.round(v * 10) / 10;
  return parts.map((r) => `M${r.map(([x, y]) => `${n((x - x0) * scale + dx)} ${n((y - y0) * scale + dy)}`).join('L')}Z`).join('');
}

// ---- Run ---------------------------------------------------------------------

const report = arg('report') === true;
const summary = {};
const compact = (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null && v !== undefined));
const kindCounts = (list) => ({ kindergarten: 0, nursery: 0, preschool: 0, ...Object.fromEntries(Object.entries(Object.groupBy(list, (s) => s.kind)).map(([k, v]) => [k, v.length])) });

fs.mkdirSync(path.join(ROOT, 'public/data'), { recursive: true });
for (const cc of SCRAPED) {
  const { schools, merged, rejected, discovered } = buildCountry(cc);
  fs.writeFileSync(path.join(ROOT, `public/data/${cc}.json`), JSON.stringify(schools.map(compact)));

  const byCity = Object.entries(Object.groupBy(schools.filter((s) => s.city), (s) => s.city)).sort((a, b) => b[1].length - a[1].length);
  summary[cc] = {
    count: schools.length,
    kinds: kindCounts(schools),
    bounds: coreBounds(schools, 0.02, cc === 'sa' || cc === 'om' ? 0.4 : 0.08),
    regions: byCity.slice(0, 12).map(([name, list]) => ({ key: name, ar: CITY_AR[canonical(name)] ?? null, count: list.length, bounds: coreBounds(list, 0.03, 0.02) })),
    bins: hexBins(schools),
    shape: silhouette(cc),
  };

  console.log(
    `${COUNTRIES[cc].name}: ${discovered} discovered, kept ${schools.length} (${merged} duplicate pins merged) — ` +
      `${Object.entries(summary[cc].kinds).map(([k, v]) => `${k} ${v}`).join(', ')}; phone ${schools.filter((s) => s.phone).length}, ` +
      `photo ${schools.filter((s) => s.photo).length}, Arabic name ${schools.filter((s) => s.nameAr).length}, in a city ${schools.filter((s) => s.city).length}`,
  );
  console.log(`  cities: ${byCity.slice(0, 14).map(([k, v]) => `${k} ${v.length}${CITY_AR[canonical(k)] ? '' : ' (no Arabic)'}`).join(', ')}`);
  if (report) {
    console.log('  Rejected:');
    for (const [reason, list] of Object.entries(rejected).sort((a, b) => b[1].length - a[1].length).slice(0, 45)) {
      console.log(`    ${String(list.length).padStart(5)}  ${reason}  e.g. ${list.slice(0, 3).join(' | ')}`);
    }
    console.log('  Kept categories:');
    for (const [c, list] of Object.entries(Object.groupBy(schools, (s) => s.category ?? '—')).sort((a, b) => b[1].length - a[1].length).slice(0, 45)) {
      console.log(`    ${String(list.length).padStart(5)}  ${c}  e.g. ${list.slice(0, 3).map((s) => s.nameAr ?? s.name).join(' | ')}`);
    }
  }
}

// Kuwait's schools come from its own build; it only needs its place on the overview grid.
const kuwait = readJson(path.join(ROOT, 'src/data/schools.json'), []);
summary.kw = { count: kuwait.length, kinds: kindCounts(kuwait), bounds: coreBounds(kuwait, 0.03, 0.025), regions: [], bins: hexBins(kuwait), shape: silhouette('kw') };

fs.writeFileSync(path.join(ROOT, 'src/data/gulf.json'), JSON.stringify(summary));
fs.writeFileSync(path.join(ROOT, 'src/data/gulf-outlines.json'), JSON.stringify(outlines()));
const kb = (file) => `${Math.round(fs.statSync(path.join(ROOT, file)).size / 1024)} KB`;
console.log(`\nWrote ${SCRAPED.map((cc) => `public/data/${cc}.json (${kb(`public/data/${cc}.json`)})`).join(', ')}`);
console.log(`Wrote src/data/gulf.json (${kb('src/data/gulf.json')}), src/data/gulf-outlines.json (${kb('src/data/gulf-outlines.json')})`);
console.log(`Total: ${Object.values(summary).reduce((sum, c) => sum + c.count, 0)} schools in six countries`);
