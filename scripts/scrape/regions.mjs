// Where to search in each Gulf country: map views (1280×900 px at zoom 12) that contain settled
// population, from WorldPop's 2020 1 km grid (data/population/<iso3>_ppp_2020_1km.tif).
// Searching only these skips the empty desert, which is most of the peninsula.
import { fromFile } from 'geotiff';
import path from 'node:path';
import { ROOT, VIEWPORT } from './lib.mjs';

export const COUNTRIES = {
  bh: { iso3: 'bhr', name: 'Bahrain', gl: 'bh' },
  qa: { iso3: 'qat', name: 'Qatar', gl: 'qa' },
  ae: { iso3: 'are', name: 'United Arab Emirates', gl: 'ae' },
  om: { iso3: 'omn', name: 'Oman', gl: 'om' },
  sa: { iso3: 'sau', name: 'Saudi Arabia', gl: 'sa' },
};

export const ROOT_ZOOM = 12;
// A 1 km cell counts as settled above this many people; a view is searched when its settled
// cells hold at least MIN_SETTLED people (a village big enough to have a nursery or kindergarten).
const SETTLED_PER_CELL = 40;
const MIN_SETTLED = 1500;

// Size of one map view in degrees at a zoom level (Web Mercator, 256 px tiles).
export function viewSpan(lat, zoom) {
  const degPerPx = 360 / (256 * 2 ** zoom);
  return { dLng: VIEWPORT.width * degPerPx, dLat: VIEWPORT.height * degPerPx * Math.cos((lat * Math.PI) / 180) };
}

/** Root views for a country, most populated first, each with its settled population. */
export async function rootViews(cc) {
  const { iso3 } = COUNTRIES[cc];
  const image = await (await fromFile(path.join(ROOT, `data/population/${iso3}_ppp_2020_1km.tif`))).getImage();
  const [values] = await image.readRasters();
  const nodata = image.getGDALNoData();
  const [x0, y0] = image.getOrigin();
  const [dx, dy] = image.getResolution();
  const width = image.getWidth();
  const height = image.getHeight();
  const south = y0 + height * dy;
  const midLat = (y0 + south) / 2;
  // One fixed grid per country; rows use the mid-latitude span so views tile without gaps
  // (views further south are slightly taller than needed, which only adds overlap).
  const { dLat, dLng } = viewSpan(Math.max(Math.abs(y0), Math.abs(south)), ROOT_ZOOM);
  const cells = new Map();
  const settledCells = []; // [lng, lat, people] for every settled 1 km cell
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!(v > 0) || v === nodata) continue;
    total += v;
    if (v < SETTLED_PER_CELL) continue;
    const lng = x0 + ((i % width) + 0.5) * dx;
    const lat = y0 + (Math.floor(i / width) + 0.5) * dy;
    settledCells.push([lng, lat, v]);
    const col = Math.floor((lng - x0) / dLng);
    const row = Math.floor((y0 - lat) / dLat);
    const key = `${row},${col}`;
    cells.set(key, (cells.get(key) ?? 0) + v);
  }
  const views = [...cells.entries()]
    .filter(([, pop]) => pop >= MIN_SETTLED)
    .map(([key, pop]) => {
      const [row, col] = key.split(',').map(Number);
      return { lat: y0 - (row + 0.5) * dLat, lng: x0 + (col + 0.5) * dLng, zoom: ROOT_ZOOM, pop: Math.round(pop) };
    })
    .sort((a, b) => b.pop - a.pop);
  /** Settled people inside a map view, used to skip sub-views over sea or empty desert. */
  const settledIn = (view) => {
    const span = viewSpan(view.lat, view.zoom);
    let sum = 0;
    for (const [lng, lat, v] of settledCells) {
      if (Math.abs(lng - view.lng) <= span.dLng / 2 && Math.abs(lat - view.lat) <= span.dLat / 2) sum += v;
    }
    return sum;
  };
  return { views, settledIn, total: Math.round(total), settled: Math.round([...cells.values()].reduce((a, b) => a + b, 0)), midLat };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const cc of Object.keys(COUNTRIES)) {
    const { views, total, settled } = await rootViews(cc);
    const covered = views.reduce((a, v) => a + v.pop, 0);
    console.log(
      `${COUNTRIES[cc].name.padEnd(22)} population ${total.toLocaleString().padStart(11)} | settled ${settled.toLocaleString().padStart(11)} | ` +
        `${String(views.length).padStart(4)} views cover ${((covered / settled) * 100).toFixed(1)}% of settled people | smallest view ${views.at(-1)?.pop}`,
    );
  }
}
