import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Map, Source, useControl, type MapRef } from 'react-map-gl/maplibre';
import { MapboxOverlay, type MapboxOverlayProps } from '@deck.gl/mapbox';
import { ColumnLayer, ScatterplotLayer, GeoJsonLayer } from '@deck.gl/layers';
import { TripsLayer } from '@deck.gl/geo-layers';
import type { PickingInfo } from '@deck.gl/core';
import 'maplibre-gl/dist/maplibre-gl.css';
import governoratesRaw from '../../data/geo/kuwait-governorates.geojson?raw';
import { KUWAIT_OUTLINE, buildStyle, outsideMask, themePaint } from './style';
import { CountryLabels } from './CountryLabels';
import { KINDS, ORIGIN } from '../lib/meta';
import { COUNTRIES, COUNTRY_ORDER, GULF_BOUNDS, SUMMARY, boundsOfCountry, type Place } from '../lib/countries';
import { buildPulses, distanceKm, type Network } from '../lib/network';
import type { CountryCode, MapTheme, School } from '../lib/types';
import type { Lang } from '../lib/i18n';
import { type Coverage, type HexStat, type Lens, HEX_RADIUS_M, RAMPS } from '../lib/coverage';

const governorates = JSON.parse(governoratesRaw) as GeoJSON.FeatureCollection;

// Arabic map labels need right-to-left shaping. The plugin (copied from @mapbox/mapbox-gl-rtl-text
// into public/vendor, since the package doesn't export its built file) loads on first use.
// (Imported on demand so MapLibre stays in its own chunk, as react-map-gl loads it.)
import('maplibre-gl')
  .then(({ setRTLTextPlugin }) => setRTLTextPlugin(new URL('/vendor/mapbox-gl-rtl-text.js', location.href).href, true))
  .catch(() => {});

export const KUWAIT_VIEW = { longitude: 47.82, latitude: 29.27, zoom: 9.35, pitch: 38, bearing: -8 };
// The intro opens on the whole Earth and comes down to Kuwait.
export const SPACE_VIEW = { longitude: 8, latitude: 12, zoom: 2.15, pitch: 0, bearing: 0 };
export const INTRO_SECONDS = 4;
// The map is a globe from far out and the usual flat map up close: the globe is switched off
// above the first zoom and back on below the second. (The 3D columns of the coverage view
// flicker on the globe while the camera moves, and up close there is no curve to see anyway.)
const GLOBE_ZOOM: [number, number] = [8.6, 8.2];
// Below this zoom the Gulf overview shows a column per hexagon; above it, every school.
const OVERVIEW_ZOOM: [number, number] = [6.3, 7.4];
// Circumradius of the overview hexagons (scripts/scrape/build-gulf.mjs) and the column height per √school.
const BIN_RADIUS_M = 20000;
const BIN_HEIGHT_M = 15000;

type Outlines = Record<CountryCode, GeoJSON.MultiPolygon>;
// A hexagon with one or two schools is a village; from this far out it would only be noise.
const OVERVIEW_BINS = Object.fromEntries(COUNTRY_ORDER.map((cc) => [cc, SUMMARY[cc].bins.filter((b) => b[2] >= 3)])) as Record<CountryCode, [number, number, number][]>;

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

const shortName = (name: string) => (name.length > 36 ? `${name.slice(0, 34).trimEnd()}…` : name);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number) => {
  const x = clamp01((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
// Overshoots slightly, so each school "pops" into place.
const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;
// Dot radius in pixels for a zoom level: fine grain at country scale, larger in a neighbourhood.
const dotRadius = (zoom: number) => Math.min(8, 2.1 + Math.max(0, zoom - 9) * 0.8);
// Map labels are drawn above the network so place names stay readable.
// (`beforeId` is read by the MapLibre overlay; deck's layer types don't declare it.)
const UNDER_LABELS: object = { beforeId: 'water-names' };
// Overlay layers sit on the ground plane; skipping the depth test stops them flickering against roads.
const NO_DEPTH = { depthWriteEnabled: false, depthCompare: 'always' } as const;

function DeckOverlay(props: MapboxOverlayProps) {
  const overlay = useControl<MapboxOverlay>(() => new MapboxOverlay(props));
  overlay.setProps(props);
  return null;
}

/** Seconds since mount, updated every animation frame while `running`. */
function useClock(running: boolean) {
  const [time, setTime] = useState(0);
  const start = useRef(performance.now());
  useEffect(() => {
    if (!running) return;
    let frame = requestAnimationFrame(function tick(now) {
      setTime((now - start.current) / 1000);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return time;
}

interface Props {
  schools: School[];
  network: Network;
  theme: MapTheme;
  lang: Lang;
  showWeave: boolean;
  showPulses: boolean;
  governorate: string | null;
  hoveredId: string | null;
  selectedId: string | null;
  /** Seconds (from `performance.now()`) when schools start to appear; null while waiting. */
  introStartedAt: number | null;
  skipIntro: boolean;
  onHover: (school: School | null, x: number, y: number) => void;
  onSelect: (school: School | null) => void;
  onLoad: () => void;
  /** Coverage view: hexagons of children under five instead of the woven network. */
  coverage: Coverage | null;
  lens: Lens;
  onHexHover: (hex: HexStat | null, x: number, y: number) => void;
  /** One country, or the whole Gulf. */
  place: Place;
  /** Countries switched on for the Gulf overview. */
  enabled: Set<CountryCode>;
  /** Countries whose schools have arrived; until then their overview columns stand in. */
  loaded: Set<CountryCode>;
  /** Schools per country as currently counted, for the overview labels. */
  countryCounts: Record<CountryCode, number>;
  hoveredCountry: CountryCode | null;
  onCountryHover: (country: CountryCode | null) => void;
  onCountry: (country: CountryCode) => void;
  /** Seconds (from `performance.now()`) from when the overview's countries rise one after another. */
  revealAt: number | null;
  /** Phones: country labels show names only. */
  compact: boolean;
}

const hexToRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const COVERAGE_RAMPS = { dark: RAMPS.dark.map(hexToRgb), light: RAMPS.light.map(hexToRgb) };
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;

export const SchoolMap = forwardRef<MapRef, Props>(function SchoolMap(props, ref) {
  const {
    schools, network, theme, lang, showWeave, showPulses, governorate, hoveredId, selectedId,
    introStartedAt, skipIntro, onHover, onSelect, onLoad, coverage, lens, onHexHover,
    place, enabled, loaded, countryCounts, hoveredCountry, onCountryHover, onCountry, revealAt, compact,
  } = props;
  const mapRef = useRef<MapRef | null>(null);
  const reducedMotion = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const time = useClock(!reducedMotion);
  const [zoom, setZoom] = useState(skipIntro ? KUWAIT_VIEW.zoom : SPACE_VIEW.zoom);
  const [globe, setGlobe] = useState(!(skipIntro && place === 'kw'));
  const mapStyle = useMemo(() => buildStyle(theme, lang), [theme, lang]);
  const paint = themePaint(theme);
  const dark = theme !== 'day';
  const pearl: RGB = dark ? [243, 237, 226] : [59, 51, 42];
  const overview = place === 'gulf';

  // The other countries' outlines are only needed once the map leaves Kuwait: fetched separately.
  const [outlines, setOutlines] = useState<Outlines | null>(null);
  useEffect(() => {
    let alive = true;
    import('../data/gulf-outlines.json').then((mod) => {
      if (!alive) return;
      const collection = mod.default as unknown as GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { cc: CountryCode }>;
      const byCountry = Object.fromEntries(collection.features.map((f) => [f.properties.cc, f.geometry])) as Outlines;
      setOutlines({ ...byCountry, kw: KUWAIT_OUTLINE });
    });
    return () => {
      alive = false;
    };
  }, []);
  const outlineOf = (cc: CountryCode) => (cc === 'kw' ? KUWAIT_OUTLINE : outlines?.[cc] ?? null);
  // Everything beyond the countries in view is dimmed.
  const maskData = useMemo(() => {
    const inside = (overview ? COUNTRY_ORDER.filter((cc) => enabled.has(cc)) : [place as CountryCode])
      .map((cc) => (cc === 'kw' ? KUWAIT_OUTLINE : outlines?.[cc]))
      .filter((g): g is GeoJSON.MultiPolygon => Boolean(g));
    return outsideMask(inside);
  }, [enabled, outlines, overview, place]);

  // Intro clock: schools ripple out from Kuwait City, the weave follows them.
  const now = performance.now() / 1000;
  const intro = skipIntro || reducedMotion ? INTRO_SECONDS : introStartedAt === null ? -1 : now - introStartedAt;
  const introPhase = intro < 0 ? 'before' : intro < INTRO_SECONDS ? 'running' : 'after';
  const fromOrigin = useMemo(() => schools.map((s) => distanceKm([s.lng, s.lat], ORIGIN)), [schools]);
  const farthest = useMemo(() => Math.max(1, ...fromOrigin), [fromOrigin]);
  const appear = (index: number) =>
    introPhase === 'before' ? 0 : introPhase === 'after' ? 1 : easeOutBack(clamp01((intro - (fromOrigin[index] / farthest) * 1.8) / 0.55));
  const weaveTime =
    introPhase === 'before' ? -1 : introPhase === 'after' ? network.maxTime + 1 : ((intro - 0.6) / 2.6) * network.maxTime;

  const indexById = useMemo(() => new globalThis.Map(schools.map((s, i) => [s.id, i])), [schools]);
  const focus = hoveredId ?? selectedId;
  const focusIndex = focus ? indexById.get(focus) ?? -1 : -1;
  const focusNeighbours = useMemo(() => new Set(focusIndex >= 0 ? network.neighbours[focusIndex] : []), [focusIndex, network]);

  const pulses = useMemo(() => {
    const loop = 40;
    const walks = buildPulses(schools, network, Math.min(240, Math.round(schools.length / 12)), loop);
    // Each walk appears twice, one loop apart, so it wraps seamlessly when the clock restarts.
    return { loop, data: walks.flatMap((w) => [w, { ...w, timestamps: w.timestamps.map((t) => t - loop) }]) };
  }, [schools, network]);

  // School names are a MapLibre symbol layer, which handles overlaps, halos and (with the RTL
  // plugin) Arabic shaping itself. Labels follow the interface language.
  const labelData = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: schools.map((s) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { name: shortName(lang === 'ar' ? s.nameAr ?? s.name : s.name), rank: s.rating ?? 0 },
      })),
    }),
    [schools, lang],
  );

  const schoolAlpha = (s: School, i: number) => {
    if (governorate && s.governorate !== governorate) return 45;
    if (focusIndex >= 0 && i !== focusIndex && !focusNeighbours.has(i)) return 120;
    return 255;
  };
  const colorTriggers = [focusIndex, governorate, dark];
  const radiusTrigger = introPhase === 'running' ? intro : introPhase;
  const radius = dotRadius(zoom);
  const wide = zoom < 11;
  const ringPhase = (time * 0.8) % 1;

  // Coverage columns rise out of the ground whenever the view opens or the lens changes.
  const coverageOn = coverage !== null;
  const [coverageSince, setCoverageSince] = useState(0);
  useEffect(() => {
    if (coverageOn) setCoverageSince(performance.now() / 1000);
  }, [coverageOn, lens]);
  const grow = reducedMotion ? 1 : easeOutCubic(clamp01((now - coverageSince) / 1.2));
  const ramp = COVERAGE_RAMPS[dark ? 'dark' : 'light'];
  const extruded = lens === 'perSchool';

  // ---- Gulf overview: a column of light per hexagon, one layer per country ----
  // In the overview, schools give way to the columns when the map is far out. A country opened
  // before its schools have arrived shows its columns until they do.
  const far = 1 - smoothstep(OVERVIEW_ZOOM[0], OVERVIEW_ZOOM[1], zoom);
  const dots = overview ? 1 - far : 1;
  const levels = useRef<Record<CountryCode, number>>({ kw: 0, sa: 0, ae: 0, qa: 0, bh: 0, om: 0 });
  const lastFrame = useRef(now);
  const dt = Math.min(0.1, Math.max(0, now - lastFrame.current));
  lastFrame.current = now;
  COUNTRY_ORDER.forEach((cc, i) => {
    let target = 0;
    if (overview) target = enabled.has(cc) && (revealAt === null || now >= revealAt + i * 0.42) ? (loaded.has(cc) || cc === 'kw' ? far : 1) : 0;
    else if (place === cc && cc !== 'kw' && !loaded.has(cc)) target = 1;
    const current = levels.current[cc];
    levels.current[cc] = reducedMotion ? target : Math.abs(target - current) < 0.002 ? target : current + (target - current) * (1 - Math.exp(-dt * 5));
  });

  // Schools pop in when the map moves to another country or its schools arrive.
  const [dataSince, setDataSince] = useState(0);
  const hasSchools = schools.length > 0;
  useEffect(() => setDataSince(performance.now() / 1000), [place, hasSchools]);
  const pop = reducedMotion || introPhase !== 'after' ? 1 : easeOutBack(clamp01((now - dataSince) / 0.7));

  const skyline = COUNTRY_ORDER.filter((cc) => levels.current[cc] > 0.004).map((cc) => {
    const level = levels.current[cc];
    const color = COUNTRIES[cc].color[dark ? 'dark' : 'light'];
    const lit = hoveredCountry === cc;
    return new ColumnLayer<[number, number, number]>({
      id: `skyline-${cc}`,
      ...UNDER_LABELS,
      data: OVERVIEW_BINS[cc],
      diskResolution: 6,
      radius: BIN_RADIUS_M,
      coverage: 0.74,
      extruded: true,
      getPosition: (b) => [b[0], b[1]],
      getElevation: (b) => Math.sqrt(b[2]),
      elevationScale: BIN_HEIGHT_M * easeOutCubic(level),
      getFillColor: [...color, cc === 'kw' ? 250 : lit ? 245 : 215] as RGBA,
      opacity: Math.min(1, level * 1.6),
      material: { ambient: 0.62, diffuse: 0.5, shininess: 24, specularColor: [70, 70, 70] },
      updateTriggers: { getFillColor: [dark, lit] },
    });
  });

  const layers = [
    place === 'kw' && new GeoJsonLayer({
      id: 'governorates',
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
      data: governorates,
      stroked: true,
      filled: true,
      getFillColor: (f) => (f.properties?.shapeName === governorate ? [...pearl, dark ? 12 : 24] : [0, 0, 0, 0]) as RGBA,
      getLineColor: (f) => [...pearl, f.properties?.shapeName === governorate ? 160 : dark ? 28 : 46] as RGBA,
      getLineWidth: (f) => (f.properties?.shapeName === governorate ? 1.6 : 1),
      lineWidthUnits: 'pixels',
      updateTriggers: { getFillColor: [governorate, dark], getLineColor: [governorate, dark], getLineWidth: governorate },
    }),
    coverage &&
      new ColumnLayer<HexStat>({
        id: 'coverage',
        ...UNDER_LABELS,
        data: coverage.hexes,
        diskResolution: 6,
        radius: HEX_RADIUS_M,
        coverage: 0.9,
        extruded,
        pickable: true,
        autoHighlight: true,
        highlightColor: dark ? [255, 255, 255, 70] : [0, 0, 0, 40],
        getPosition: (h) => [h.lng, h.lat],
        getElevation: (h) => h.children,
        elevationScale: extruded ? 2.4 * grow : 0,
        getFillColor: (h) => [...ramp[h.band[lens]], extruded ? 240 : 200] as RGBA,
        opacity: extruded ? 1 : grow,
        material: { ambient: 0.5, diffuse: 0.65, shininess: 20, specularColor: [50, 50, 50] },
        updateTriggers: { getFillColor: [lens, dark] },
      }),
    ...skyline,
    showWeave &&
      !coverage &&
      dots > 0.02 &&
      new TripsLayer({
        id: 'weave',
        opacity: dots,
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
        data: network.edges,
        getPath: (e) => e.path,
        getTimestamps: (e) => e.timestamps,
        getColor: (e) => {
          if (focusIndex >= 0 && (e.a === focusIndex || e.b === focusIndex)) return [...pearl, 235] as RGBA;
          const outside = governorate && (schools[e.a].governorate !== governorate || schools[e.b].governorate !== governorate);
          if (outside) return [...pearl, dark ? 10 : 16] as RGBA;
          // Threads read stronger at country scale, where they carry the picture.
          const base = theme === 'satellite' ? (wide ? 130 : 100) : dark ? (wide ? 78 : 56) : wide ? 92 : 72;
          return [...pearl, focusIndex >= 0 ? Math.round(base * 0.4) : base] as RGBA;
        },
        getWidth: (e) => (focusIndex >= 0 && (e.a === focusIndex || e.b === focusIndex) ? 2.4 : 1),
        widthUnits: 'pixels',
        currentTime: weaveTime,
        trailLength: 1e6,
        fadeTrail: false,
        capRounded: true,
        updateTriggers: { getColor: [...colorTriggers, wide, theme], getWidth: focusIndex },
      }),
    showWeave &&
      showPulses &&
      !coverage &&
      dots > 0.5 &&
      introPhase === 'after' &&
      !reducedMotion &&
      new TripsLayer({
        id: 'pulses',
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
        data: pulses.data,
        getPath: (d) => d.path,
        getTimestamps: (d) => d.timestamps,
        getColor: dark ? [255, 236, 200] : [128, 84, 24],
        getWidth: 2.2,
        widthUnits: 'pixels',
        currentTime: (time * 1.5) % pulses.loop,
        trailLength: 1.6,
        fadeTrail: true,
        capRounded: true,
        opacity: dark ? 0.85 : 0.7,
      }),
    !coverage &&
      dots > 0.02 &&
      new ScatterplotLayer<School>({
      id: 'schools-glow',
      opacity: dots,
      billboard: true,
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
      data: schools,
      getPosition: (s) => [s.lng, s.lat],
      getRadius: (_, { index }) => appear(index),
      radiusUnits: 'pixels',
      radiusScale: radius * (zoom < 11 ? 1.9 : 2.5) * pop,
      getFillColor: (s, { index }) => [...KINDS[s.kind].color, Math.round(schoolAlpha(s, index) * (dark ? 0.16 : 0.12))] as RGBA,
      updateTriggers: { getRadius: radiusTrigger, getFillColor: colorTriggers },
    }),
    dots > 0.02 && new ScatterplotLayer<School>({
      id: 'schools',
      opacity: dots,
      billboard: true,
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
      data: schools,
      pickable: true,
      getPosition: (s) => [s.lng, s.lat],
      getRadius: (_, { index }) => appear(index) * (index === focusIndex ? 1.5 : 1),
      radiusUnits: 'pixels',
      // In the coverage view schools become small pearl pins so the amber scale reads on its own.
      radiusScale: (coverage ? radius * 0.7 : radius) * pop,
      getFillColor: (s, { index }) => (coverage ? [...pearl, 235] : [...KINDS[s.kind].color, schoolAlpha(s, index)]) as RGBA,
      stroked: true,
      getLineColor: dark ? [20, 18, 15, 210] : [255, 252, 245, 230],
      lineWidthMinPixels: zoom < 11 ? 0.5 : 1,
      updateTriggers: { getRadius: [radiusTrigger, focusIndex], getFillColor: [...colorTriggers, coverageOn] },
    }),
    focusIndex >= 0 &&
      new ScatterplotLayer<School>({
        id: 'focus-ring',
        billboard: true,
        ...UNDER_LABELS,
        parameters: NO_DEPTH,
        data: [schools[focusIndex]],
        getPosition: (s) => [s.lng, s.lat],
        getRadius: reducedMotion ? radius * 2.6 : radius * (1.8 + 1.6 * ringPhase),
        radiusUnits: 'pixels',
        stroked: true,
        filled: false,
        getLineColor: [...KINDS[schools[focusIndex].kind].color, reducedMotion ? 255 : Math.round(255 * (1 - ringPhase))] as RGBA,
        lineWidthMinPixels: 1.6,
        updateTriggers: { getRadius: [ringPhase, radius], getLineColor: ringPhase },
      }),
  ].filter(Boolean);

  const pick = (info: PickingInfo) => (info.layer?.id === 'schools' ? (info.object as School) : null);
  const pickHex = (info: PickingInfo) => (info.layer?.id === 'coverage' ? (info.object as HexStat) : null);

  // Countries can be pointed at and opened from the overview while the map is far out.
  const countriesClickable = overview && far > 0.5;
  const countryAt = (features?: { layer: { id: string } }[]) => {
    const id = features?.[0]?.layer.id;
    return id?.startsWith('country-fill-') ? (id.slice('country-fill-'.length) as CountryCode) : null;
  };

  return (
    <Map
      ref={(instance) => {
        mapRef.current = instance;
        if (typeof ref === 'function') ref(instance);
        else if (ref) ref.current = instance;
      }}
      initialViewState={
        // With no intro the map opens straight on the place asked for (a link to the Gulf or a country).
        !skipIntro ? SPACE_VIEW : place === 'kw' ? KUWAIT_VIEW : { bounds: place === 'gulf' ? GULF_BOUNDS : boundsOfCountry(place), fitBoundsOptions: { padding: 60 } }
      }
      mapStyle={mapStyle}
      minZoom={1.4}
      maxZoom={18.5}
      maxPitch={70}
      attributionControl={{ compact: true }}
      interactiveLayerIds={countriesClickable ? COUNTRY_ORDER.map((cc) => `country-fill-${cc}`) : []}
      onLoad={(e) => {
        if (import.meta.env.DEV) Object.assign(window, { __map: e.target });
        onLoad();
      }}
      projection={globe ? 'globe' : 'mercator'}
      onMove={(e) => {
        const z = e.viewState.zoom;
        setZoom(z);
        setGlobe((on) => (z > GLOBE_ZOOM[0] ? false : z < GLOBE_ZOOM[1] ? true : on));
      }}
      onMouseMove={(e) => {
        if (!countriesClickable) return;
        const cc = countryAt(e.features);
        if (cc !== hoveredCountry) onCountryHover(cc);
        e.target.getCanvas().style.cursor = cc ? 'pointer' : '';
      }}
      onMouseOut={() => hoveredCountry && onCountryHover(null)}
      onClick={(e) => {
        const cc = countriesClickable ? countryAt(e.features) : null;
        if (cc) onCountry(cc);
      }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Source id="outside" type="geojson" data={maskData}>
        <Layer id="outside" type="fill" beforeId="border" paint={{ 'fill-color': paint.outside, 'fill-opacity': paint.outsideOpacity }} />
      </Source>
      {COUNTRY_ORDER.map((cc) => {
        const geometry = outlineOf(cc);
        if (!geometry) return null;
        const { css, phase } = COUNTRIES[cc];
        const color = COUNTRIES[cc].color[dark ? 'dark' : 'light'];
        const rgb = `rgb(${color.join(' ')})`;
        const on = overview ? enabled.has(cc) : place === cc;
        const lit = hoveredCountry === cc;
        // Kuwait on its own keeps its quiet coastline glow; everywhere else the outline carries the
        // colour code: a solid pearl line for today, a dashed cool line for the next phase.
        const alone = !overview && cc === 'kw';
        const tint = overview && on ? (phase === 'now' ? 0.1 : dark ? 0.13 : 0.16) * (lit ? 1.9 : 1) : 0;
        return (
          <Source key={cc} id={`country-${cc}`} type="geojson" data={{ type: 'Feature', properties: { css }, geometry }}>
            <Layer
              id={`country-fill-${cc}`}
              type="fill"
              beforeId="border"
              paint={{ 'fill-color': rgb, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, tint, 9, tint * 0.3] }}
            />
            <Layer
              id={`country-glow-${cc}`}
              type="line"
              beforeId="water-names"
              paint={{
                'line-color': alone ? paint.coast : rgb,
                'line-opacity': alone ? 0.06 : on ? (lit ? 0.42 : 0.24) : 0,
                'line-width': alone ? 9 : ['interpolate', ['linear'], ['zoom'], 4, 6, 8, 12],
                'line-blur': alone ? 8 : ['interpolate', ['linear'], ['zoom'], 4, 6, 8, 11],
              }}
            />
            <Layer
              id={`country-line-${cc}`}
              type="line"
              beforeId="water-names"
              layout={{ 'line-join': 'round' }}
              paint={{
                'line-color': on ? rgb : paint.coast,
                'line-opacity': alone ? 0 : on ? 0.9 : overview ? 0.16 : 0,
                'line-width': ['interpolate', ['linear'], ['zoom'], 4, lit ? 1.6 : 1.1, 9, 1.8],
                ...(phase === 'next' && { 'line-dasharray': [3, 2.2] }),
              }}
            />
          </Source>
        );
      })}
      <Source id="school-labels" type="geojson" data={labelData}>
        <Layer
          id="school-labels"
          type="symbol"
          minzoom={14.6}
          layout={{
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11.5,
            'text-anchor': 'top',
            'text-offset': [0, 1.1],
            'text-max-width': 9,
            'symbol-sort-key': ['-', 0, ['get', 'rank']],
          }}
          paint={{
            'text-color': dark ? '#f3ede2' : '#2b251f',
            'text-halo-color': dark ? '#1a1814' : '#f3ede2',
            'text-halo-width': 1.4,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], 14.6, 0, 15.1, 1],
          }}
        />
      </Source>
      <DeckOverlay
        interleaved
        layers={layers}
        pickingRadius={10}
        onHover={(info) => {
          const school = pick(info);
          const hex = school ? null : pickHex(info);
          const canvas = mapRef.current?.getCanvas();
          if (canvas && !countriesClickable) canvas.style.cursor = school ? 'pointer' : '';
          onHover(school, info.x, info.y);
          onHexHover(hex, info.x, info.y);
        }}
        onClick={(info) => onSelect(pick(info))}
      />
      {overview && (
        <CountryLabels
          lang={lang}
          visible={far > 0.5}
          enabled={enabled}
          counts={countryCounts}
          hovered={hoveredCountry}
          revealAt={revealAt}
          compact={compact}
          onHover={onCountryHover}
          onOpen={onCountry}
        />
      )}
    </Map>
  );
});
