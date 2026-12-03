import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MapRef } from 'react-map-gl/maplibre';
import type { LngLatBoundsLike, PaddingOptions } from 'maplibre-gl';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronUp, ListChecks } from 'lucide-react';
import schoolsData from './data/schools.json';
import { SchoolMap, INTRO_SECONDS } from './map/SchoolMap';
import { TitleBlock } from './components/TitleBlock';
import { IndexPanel, type SectorFilter } from './components/IndexPanel';
import { GulfPanel } from './components/GulfPanel';
import { ScopeSwitch } from './components/ScopeSwitch';
import { LanguageToggle, MapControls } from './components/MapControls';
import { HoverCard } from './components/HoverCard';
import { DetailPanel } from './components/DetailPanel';
import { SearchButton, SearchPalette } from './components/SearchPalette';
import { PresentationOverlay, type Slide } from './components/PresentationOverlay';
import { SchoolManager } from './components/SchoolManager';
import { CoveragePanel } from './components/CoveragePanel';
import { HexCard } from './components/HexCard';
import { analyseCoverage, type HexStat, type Lens } from './lib/coverage';
import { Toast, type ToastMessage } from './components/Toast';
import { loadHidden, saveHidden, selectionLink } from './lib/selection';
import { useWords } from './lib/i18n';
import { GOVERNORATES, KIND_ORDER } from './lib/meta';
import { COUNTRIES, COUNTRY_ORDER, GULF_BOUNDS, NEXT_COUNTRIES, SUMMARY, boundsOfCountry, toBounds, type Place } from './lib/countries';
import { useGulfSchools } from './lib/gulf';
import { buildNetwork, distanceKm } from './lib/network';
import { coreBoundsOf } from './lib/geo';
import { prefersReducedMotion, useMediaQuery } from './lib/hooks';
import type { CountryCode, Kind, MapTheme, School, Sector } from './lib/types';

// Kuwait's schools ship with the site; the next-phase countries are fetched when first needed.
const KUWAIT = (schoolsData as Omit<School, 'country'>[]).map((s): School => ({ ...s, country: 'kw' }));
const KUWAIT_BOUNDS = coreBoundsOf(KUWAIT);
const TOUR_ORDER = ['Al Asimah', 'Hawalli', 'Mubarak Al-Kabeer', 'Ahmadi', 'Farwaniya', 'Jahra'];
const HOME_PITCH = 38;
const HOME_BEARING = -8;
// How many of a country's cities the side panel lists.
const CITIES_LISTED = 8;

const countKinds = (list: School[]) =>
  Object.fromEntries(KIND_ORDER.map((k) => [k, list.filter((s) => s.kind === k).length])) as Record<Kind, number>;
const countSectors = (list: School[]): Record<Sector, number> => {
  const government = list.filter((s) => s.sector === 'government').length;
  return { government, private: list.length - government };
};

// Which countries are switched on, kept on this device.
const COUNTRIES_KEY = 'early-years-gulf:countries';
function loadEnabled(): Set<CountryCode> {
  try {
    const saved = JSON.parse(localStorage.getItem(COUNTRIES_KEY) ?? 'null') as CountryCode[] | null;
    if (Array.isArray(saved)) return new Set(saved.filter((cc) => cc in COUNTRIES));
  } catch {
    // Storage unavailable: start with every country on.
  }
  return new Set(COUNTRY_ORDER);
}
// ?place=gulf (or a country code) opens the map there.
function initialPlace(): Place {
  const asked = new URLSearchParams(location.search).get('place');
  return asked === 'gulf' || (asked && asked in COUNTRIES) ? (asked as Place) : 'kw';
}
const regionKindOf = (country: CountryCode) => (country === 'kw' ? 'governorates' : country === 'ae' ? 'emirates' : 'cities');
// Every governorate and listed city, for the search.
const ALL_REGIONS = [
  ...Object.keys(GOVERNORATES).map((key) => ({ key, country: 'kw' as CountryCode })),
  ...NEXT_COUNTRIES.flatMap((cc) => SUMMARY[cc].regions.map((r) => ({ key: r.key, country: cc }))),
];

export function App() {
  const mapRef = useRef<MapRef | null>(null);
  const isPhone = useMediaQuery('(max-width: 720px)');
  const canHover = useMediaQuery('(hover: hover) and (pointer: fine)');
  const skipIntro = useMemo(() => new URLSearchParams(location.search).has('nointro') || prefersReducedMotion(), []);
  const { lang, t, name: schoolName, countryIn } = useWords();
  const rtl = lang === 'ar';

  const [theme, setTheme] = useState<MapTheme>('dusk');
  // Kuwait (today), one of the next-phase countries, or the whole Gulf.
  const [place, setPlace] = useState<Place>(initialPlace);
  // Countries switched on for the Gulf overview and its totals.
  const [enabled, setEnabled] = useState<Set<CountryCode>>(loadEnabled);
  const [hoveredCountry, setHoveredCountry] = useState<CountryCode | null>(null);
  const [revealAt, setRevealAt] = useState<number | null>(null);
  const [showWeave, setShowWeave] = useState(true);
  const [showPulses, setShowPulses] = useState(true);
  const [kinds, setKinds] = useState<Set<Kind>>(() => new Set(KIND_ORDER));
  const [sector, setSector] = useState<SectorFilter>('all');
  const [governorate, setGovernorate] = useState<string | null>(null);
  const [hover, setHover] = useState<{ school: School; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<School | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [slideIndex, setSlideIndex] = useState<number | null>(null);
  const [introStartedAt, setIntroStartedAt] = useState<number | null>(null);
  const [introDone, setIntroDone] = useState(skipIntro);
  // Schools switched off by the user (kept on this device, shareable by link).
  const [hidden, setHidden] = useState<Set<string>>(() => loadHidden(KUWAIT));
  const [managerOpen, setManagerOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Coverage view: where children under five live relative to the schools on the map.
  const [coverageOn, setCoverageOn] = useState(false);
  const [lens, setLens] = useState<Lens>('perSchool');
  const [hexHover, setHexHover] = useState<{ hex: HexStat; x: number; y: number } | null>(null);
  const timers = useRef<number[]>([]);
  const presenting = slideIndex !== null;
  const { schools: gulf, load: loadCountry } = useGulfSchools(introDone);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => saveHidden(hidden), [hidden]);
  useEffect(() => {
    try {
      localStorage.setItem(COUNTRIES_KEY, JSON.stringify([...enabled]));
    } catch {
      // Storage unavailable: the choice lasts for this visit.
    }
  }, [enabled]);
  // The address follows the place, so a link opens the map where it was copied.
  useEffect(() => {
    const url = new URL(location.href);
    if (place === 'kw') url.searchParams.delete('place');
    else url.searchParams.set('place', place);
    history.replaceState(null, '', url);
  }, [place]);
  // A country opened straight from a link doesn't wait for the background loading.
  useEffect(() => {
    if (place !== 'gulf') loadCountry(place);
  }, [loadCountry, place]);

  const byCountry = useMemo<Partial<Record<CountryCode, School[]>>>(() => ({ ...gulf, kw: KUWAIT }), [gulf]);
  const loaded = useMemo(() => new Set(Object.keys(byCountry) as CountryCode[]), [byCountry]);
  const everySchool = useMemo(() => COUNTRY_ORDER.flatMap((cc) => byCountry[cc] ?? []), [byCountry]);
  const country = place === 'gulf' ? null : place;
  const placeLoaded = country === null || loaded.has(country);

  const inPlace = useMemo(
    () => (place === 'gulf' ? COUNTRY_ORDER.filter((cc) => enabled.has(cc)).flatMap((cc) => byCountry[cc] ?? []) : byCountry[place] ?? []),
    [byCountry, enabled, place],
  );
  const shown = useMemo(() => inPlace.filter((s) => !hidden.has(s.id)), [hidden, inPlace]);
  // Government or private is only known for Kuwait.
  const inSector = useCallback((s: School) => place !== 'kw' || sector === 'all' || s.sector === sector, [place, sector]);
  const visible = useMemo(() => shown.filter((s) => kinds.has(s.kind) && inSector(s)), [shown, kinds, inSector]);
  const network = useMemo(() => buildNetwork(visible), [visible]);
  const coverage = useMemo(() => (coverageOn && place === 'kw' ? analyseCoverage(visible) : null), [coverageOn, place, visible]);
  const inGovernorate = useMemo(() => (governorate ? shown.filter((s) => s.governorate === governorate) : shown), [governorate, shown]);
  const kindCounts = useMemo(
    () => (country && !placeLoaded ? SUMMARY[country].kinds : countKinds(inGovernorate.filter(inSector))),
    [country, inGovernorate, inSector, placeLoaded],
  );
  const sectorCounts = useMemo(() => {
    const base = inGovernorate.filter((s) => kinds.has(s.kind));
    return { all: base.length, ...countSectors(base) };
  }, [inGovernorate, kinds]);

  // The side panel's places: Kuwait's governorates, or a next-phase country's largest cities.
  const regions = useMemo(
    () => (country === 'kw' ? Object.keys(GOVERNORATES) : country ? SUMMARY[country].regions.slice(0, CITIES_LISTED).map((r) => r.key) : []),
    [country],
  );
  const governorateCounts = useMemo(() => {
    // Until a country's schools arrive, the survey's own totals stand in.
    if (country && !placeLoaded) return Object.fromEntries(SUMMARY[country].regions.map((r) => [r.key, r.count]));
    const counts: Record<string, number> = {};
    for (const s of visible) if (s.governorate) counts[s.governorate] = (counts[s.governorate] ?? 0) + 1;
    return counts;
  }, [country, placeLoaded, visible]);
  const governorateBounds = useMemo(() => {
    const out: Record<string, LngLatBoundsLike> = {};
    for (const key of Object.keys(GOVERNORATES)) {
      const list = KUWAIT.filter((s) => s.governorate === key);
      if (list.length) out[key] = coreBoundsOf(list, 0.04, 0.02);
    }
    for (const cc of NEXT_COUNTRIES) for (const r of SUMMARY[cc].regions) out[r.key] = toBounds(r.bounds);
    return out;
  }, []);

  // Schools per country as they stand now: the survey's total, less any switched off by hand.
  const countryCounts = useMemo(
    () =>
      Object.fromEntries(
        COUNTRY_ORDER.map((cc) => [cc, byCountry[cc] ? byCountry[cc].reduce((n, s) => n + (hidden.has(s.id) ? 0 : 1), 0) : SUMMARY[cc].count]),
      ) as Record<CountryCode, number>,
    [byCountry, hidden],
  );
  const gulfTotal = COUNTRY_ORDER.reduce((sum, cc) => sum + (enabled.has(cc) ? countryCounts[cc] : 0), 0);
  const hiddenHere = useMemo(() => inPlace.reduce((n, s) => n + (hidden.has(s.id) ? 1 : 0), 0), [hidden, inPlace]);
  const visibleCount =
    place === 'gulf' ? gulfTotal : !placeLoaded ? SUMMARY[place].count : governorate ? visible.filter((s) => s.governorate === governorate).length : visible.length;

  // ---- Camera ------------------------------------------------------------

  const padding = useCallback(
    (): PaddingOptions =>
      isPhone
        ? { top: 110, bottom: 190, left: rtl ? 72 : 28, right: rtl ? 28 : 72 }
        : { top: 150, bottom: 70, left: rtl ? 130 : 380, right: rtl ? 380 : 130 }, // the index panel's side
    [isPhone, rtl],
  );

  const flyToBounds = useCallback(
    (bounds: LngLatBoundsLike, opts: { pitch?: number; bearing?: number; duration?: number; zoomBy?: number } = {}) => {
      const map = mapRef.current?.getMap();
      if (!map) return;
      const { pitch = HOME_PITCH, bearing = HOME_BEARING, duration = 1800, zoomBy = 0 } = opts;
      const camera = map.cameraForBounds(bounds, { padding: padding(), bearing });
      if (!camera) return;
      const zoom = (camera.zoom ?? map.getZoom()) + zoomBy;
      map.flyTo({ ...camera, zoom, pitch, bearing, duration, padding: { top: 0, bottom: 0, left: 0, right: 0 }, essential: true });
    },
    [padding],
  );

  /** Frame a place: Kuwait, another country, or the six together on the globe. */
  const flyToPlace = useCallback(
    (to: Place, duration = 1800) => {
      // The tilt pushes the near edge down the screen, so the overview sits a little further back.
      if (to === 'gulf') flyToBounds(GULF_BOUNDS, { pitch: 32, bearing: 0, duration, zoomBy: -0.18 });
      else flyToBounds(to === 'kw' ? KUWAIT_BOUNDS : boundsOfCountry(to), { duration });
    },
    [flyToBounds],
  );
  const flyHome = useCallback((duration = 1800) => flyToPlace(place, duration), [flyToPlace, place]);

  /** Move the map (and everything that depends on it) to another country or to the overview. */
  const enter = useCallback(
    (to: Place) => {
      setPlace(to);
      setGovernorate(null);
      setSelected(null);
      setHover(null);
      setHoveredCountry(null);
      setRevealAt(null);
      setCoverageOn(false);
      setManagerOpen(false);
      // Filters belong to the country they were set in.
      setKinds(new Set(KIND_ORDER));
      setSector('all');
      // Opening a country that was switched off switches it back on.
      if (to !== 'gulf') setEnabled((prev) => (prev.has(to) ? prev : new Set([...prev, to])));
    },
    [],
  );

  const goTo = useCallback(
    (to: Place, duration = 2600) => {
      enter(to);
      setSearchOpen(false);
      flyToPlace(to, duration);
    },
    [enter, flyToPlace],
  );

  const toggleCountry = useCallback((cc: CountryCode) => {
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(cc)) next.delete(cc);
      else next.add(cc);
      return next;
    });
  }, []);

  const selectSchool = useCallback(
    (school: School | null) => {
      setSelected(school);
      setHover(null);
      setSearchOpen(false);
      if (!school) return;
      // A school found by search may be in another country than the one in view.
      if (place !== 'gulf' && school.country !== place) enter(school.country);
      setSelected(school);
      const map = mapRef.current?.getMap();
      map?.flyTo({
        center: [school.lng, school.lat],
        zoom: Math.max(map.getZoom(), 14.6),
        pitch: 52,
        duration: 1900,
        padding: isPhone
          ? { top: 40, bottom: innerHeight * 0.55, left: 0, right: 0 }
          : { top: 0, bottom: 0, left: rtl ? 400 : 0, right: rtl ? 0 : 400 }, // the detail panel's side
        essential: true,
      });
    },
    [enter, isPhone, place, rtl],
  );

  const selectGovernorate = useCallback(
    (key: string | null, inCountry?: CountryCode) => {
      if (inCountry && inCountry !== place) enter(inCountry);
      setGovernorate(key);
      setSelected(null);
      setSearchOpen(false);
      if (key && governorateBounds[key]) flyToBounds(governorateBounds[key], { pitch: 46 });
      else flyToPlace(inCountry ?? place);
    },
    [enter, flyToBounds, flyToPlace, governorateBounds, place],
  );

  // ---- Intro: come down from the globe, then let the schools and the grid appear ----

  const finishIntro = useCallback(() => {
    timers.current.forEach(clearTimeout);
    setIntroStartedAt((t) => t ?? performance.now() / 1000 - INTRO_SECONDS);
    setIntroDone(true);
  }, []);

  const onMapLoad = useCallback(() => {
    if (skipIntro) {
      flyHome(0);
      return;
    }
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    // From the whole Earth down to the place the visit starts in.
    at(700, () => flyHome(6400));
    at(4700, () => setIntroStartedAt(performance.now() / 1000));
    at(4700 + INTRO_SECONDS * 1000 - 1200, () => setIntroDone(true));
  }, [flyHome, skipIntro]);

  const skipIntroNow = useCallback(() => {
    if (introDone) return;
    mapRef.current?.getMap().stop();
    flyHome(0);
    finishIntro();
  }, [finishIntro, flyHome, introDone]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // ---- Presentation ------------------------------------------------------

  const slides = useMemo<Slide[]>(() => {
    // Today: Kuwait, governorate by governorate.
    const kuwait = KUWAIT.filter((s) => !hidden.has(s.id));
    const total = kuwait.length;
    const all = { phase: 'now' as const, count: total, share: 1, threads: 0, kinds: countKinds(kuwait), sectors: countSectors(kuwait) };
    const list: Slide[] = [{ id: 'overview', ...all }];
    for (const key of TOUR_ORDER) {
      const inGov = kuwait.filter((s) => s.governorate === key);
      if (inGov.length) {
        list.push({ id: key, phase: 'now', count: inGov.length, share: inGov.length / total, threads: 0, kinds: countKinds(inGov), sectors: countSectors(inGov) });
      }
    }
    list.push({ id: 'grid', ...all, threads: buildNetwork(kuwait).edges.length });
    const gaps = analyseCoverage(kuwait);
    list.push({ id: 'gaps', ...all, children: gaps.children, farChildren: gaps.farChildren });

    // Next: the countries switched on, one by one, then all together.
    const next = NEXT_COUNTRIES.filter((cc) => enabled.has(cc));
    if (next.length) {
      const counted = (codes: CountryCode[]) => codes.map((code) => ({ code, count: countryCounts[code] }));
      const more = next.reduce((sum, cc) => sum + countryCounts[cc], 0);
      const blank = { phase: 'next' as const, share: 1, threads: 0, kinds: all.kinds };
      list.push({ id: 'next', ...blank, count: more, countries: counted(['kw', ...next]) });
      for (const cc of next) {
        const schools = byCountry[cc]?.filter((s) => !hidden.has(s.id));
        list.push({
          id: cc,
          ...blank,
          country: cc,
          count: countryCounts[cc],
          kinds: schools ? countKinds(schools) : SUMMARY[cc].kinds,
          cities: SUMMARY[cc].regions.slice(0, 4).map((r) => ({ key: r.key, count: r.count })),
        });
      }
      list.push({ id: 'gulf', ...blank, count: total + more, countries: counted(['kw', ...next]) });
    }
    return list;
  }, [byCountry, countryCounts, enabled, hidden]);

  const showSlide = useCallback(
    (index: number) => {
      const slide = slides[index];
      setSlideIndex(index);
      const to: Place = slide.country ?? (slide.phase === 'next' ? 'gulf' : 'kw');
      enter(to);
      const isGov = slide.id in GOVERNORATES;
      setGovernorate(isGov ? slide.id : null);
      setCoverageOn(slide.id === 'gaps');
      if (slide.id === 'gaps') setLens('perSchool');
      if (isGov) flyToBounds(governorateBounds[slide.id], { pitch: 52, bearing: index % 2 ? -22 : 16, duration: 3200 });
      else if (slide.id === 'grid') flyToBounds(KUWAIT_BOUNDS, { pitch: 55, bearing: 18, duration: 3600 });
      // Close enough on the populated band for the 3D columns to read.
      else if (slide.id === 'gaps') {
        mapRef.current?.getMap().flyTo({ center: [47.93, 29.2], zoom: 10.25, pitch: 60, bearing: -24, duration: 3600, essential: true });
      }
      // The map pulls back to the globe, and the countries rise one after another.
      else if (slide.id === 'next') {
        setRevealAt(performance.now() / 1000 + 2.2);
        flyToBounds(GULF_BOUNDS, { pitch: 40, bearing: 0, duration: 4600, zoomBy: -0.1 });
      } else if (slide.id === 'gulf') flyToBounds(GULF_BOUNDS, { pitch: 44, bearing: -10, duration: 4200, zoomBy: 0.05 });
      else if (slide.country) flyToBounds(boundsOfCountry(slide.country), { pitch: 44, bearing: index % 2 ? -12 : 10, duration: 3800 });
      else flyToPlace('kw', 3000);
    },
    [enter, flyToBounds, flyToPlace, governorateBounds, slides],
  );

  const startPresenting = useCallback(() => {
    setShowWeave(true);
    setShowPulses(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
    showSlide(0);
  }, [showSlide]);

  const stopPresenting = useCallback(() => {
    setSlideIndex(null);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    goTo('kw', 1800);
  }, [goTo]);

  // ---- Keyboard ----------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!introDone) return skipIntroNow();
      if (presenting || managerOpen) return;
      const typing = (e.target as HTMLElement)?.closest('input, textarea');
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'Escape' && !searchOpen) {
        if (selected) setSelected(null);
        else if (governorate) selectGovernorate(null);
        else if (place !== 'kw' && place !== 'gulf') goTo('gulf');
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [goTo, governorate, introDone, managerOpen, place, presenting, searchOpen, selectGovernorate, selected, skipIntroNow]);

  // ---- Derived detail data -------------------------------------------------

  const connected = useMemo(() => {
    if (!selected) return [];
    const index = visible.findIndex((s) => s.id === selected.id);
    if (index < 0) return [];
    return network.neighbours[index]
      .map((i) => ({ school: visible[i], km: distanceKm([selected.lng, selected.lat], [visible[i].lng, visible[i].lat]) }))
      .sort((a, b) => a.km - b.km)
      .slice(0, 8);
  }, [network, selected, visible]);

  const toggleKind = (kind: Kind) =>
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind) && next.size > 1) next.delete(kind);
      else next.add(kind);
      return next;
    });

  // ---- Switching schools on and off ---------------------------------------

  const notify = useCallback((text: string, action?: ToastMessage['action']) => setToast({ id: Date.now(), text, action }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  const setSchoolsHidden = useCallback((ids: string[], hide: boolean) => {
    setHidden((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (hide) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  // Bulk changes from the list get an undo, since they can touch hundreds of schools at once.
  const setManyHidden = useCallback(
    (ids: string[], hide: boolean) => {
      const changed = ids.filter((id) => hidden.has(id) !== hide);
      if (!changed.length) return;
      setSchoolsHidden(changed, hide);
      if (changed.length > 1) {
        notify(hide ? t.toastHidMany(changed.length) : t.toastShowedMany(changed.length), {
          label: t.undo,
          run: () => setSchoolsHidden(changed, !hide),
        });
      }
    },
    [hidden, notify, setSchoolsHidden, t],
  );

  const hideSchool = useCallback(
    (school: School) => {
      setSchoolsHidden([school.id], true);
      setSelected(null);
      notify(t.toastHidden(schoolName(school)), { label: t.undo, run: () => setSchoolsHidden([school.id], false) });
    },
    [notify, schoolName, setSchoolsHidden, t],
  );

  const copySelectionLink = useCallback(() => {
    const link = selectionLink(KUWAIT, hidden);
    navigator.clipboard
      ?.writeText(link)
      .then(() => notify(t.toastLinkCopied(shown.length)))
      .catch(() => notify(t.toastCopyBlocked));
  }, [hidden, notify, shown.length, t]);

  // ---- Coverage view ---------------------------------------------------------

  const toggleCoverage = useCallback(
    (on: boolean) => {
      setCoverageOn(on);
      setHexHover(null);
      setManagerOpen(false);
      // Tilt further to show the 3D columns; back to the usual angle afterwards.
      mapRef.current?.getMap().easeTo({ pitch: on ? 54 : HOME_PITCH, bearing: on ? -16 : HOME_BEARING, duration: 1400, essential: true });
    },
    [],
  );

  const locateHex = useCallback(
    (hex: HexStat) => {
      const map = mapRef.current?.getMap();
      map?.flyTo({
        center: [hex.lng, hex.lat],
        zoom: Math.max(map.getZoom(), 12.6),
        pitch: 56,
        duration: 1800,
        padding: isPhone
          ? { top: 40, bottom: innerHeight * 0.5, left: 0, right: 0 }
          : { top: 0, bottom: 0, left: rtl ? 0 : 340, right: rtl ? 340 : 0 },
        essential: true,
      });
    },
    [isPhone, rtl],
  );

  // A school switched off while its details are open closes the panel.
  useEffect(() => {
    if (selected && hidden.has(selected.id)) setSelected(null);
  }, [hidden, selected]);

  const reveal = (delay: number) => ({
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 10 },
    transition: { duration: 0.6, delay, ease: [0.2, 0.7, 0.2, 1] as const },
  });

  const chrome = introDone && !presenting;
  const wide = useMediaQuery('(min-width: 1240px)');
  const panelNote = place === 'gulf' ? t.sourcesGulf : place === 'kw' ? t.sources : t.previewNote;
  const homeLabel = place === 'gulf' ? t.homeGulf : t.homeOf(countryIn(place));

  const gulfPanel = (
    <GulfPanel
      enabled={enabled}
      counts={countryCounts}
      total={gulfTotal}
      hovered={hoveredCountry}
      onToggle={toggleCountry}
      onOpen={(cc) => {
        setSheetOpen(false);
        goTo(cc);
      }}
      onHover={setHoveredCountry}
    />
  );
  const indexPanel = (onRegion: (key: string | null) => void, onManage: () => void) =>
    country && (
      <IndexPanel
        country={country}
        regions={regions}
        regionKind={regionKindOf(country)}
        onBack={country === 'kw' ? undefined : () => goTo('gulf')}
        loading={!placeLoaded}
        sector={sector}
        sectorCounts={sectorCounts}
        onSector={setSector}
        kindCounts={kindCounts}
        kinds={kinds}
        onToggleKind={toggleKind}
        governorateCounts={governorateCounts}
        total={placeLoaded ? visible.length : SUMMARY[country].count}
        governorate={governorate}
        onGovernorate={onRegion}
        hiddenCount={hiddenHere}
        onManage={onManage}
      />
    );

  return (
    <div className="relative h-full w-full overflow-hidden" onPointerDown={introDone ? undefined : skipIntroNow}>
      <SchoolMap
        ref={mapRef}
        schools={visible}
        network={network}
        theme={theme}
        lang={lang}
        showWeave={showWeave}
        showPulses={showPulses}
        governorate={governorate}
        hoveredId={canHover ? hover?.school.id ?? null : null}
        selectedId={selected?.id ?? null}
        introStartedAt={introStartedAt}
        skipIntro={skipIntro}
        onHover={(school, x, y) => setHover(school && canHover ? { school, x, y } : null)}
        onSelect={(school) => (school ? selectSchool(school) : setSelected(null))}
        onLoad={onMapLoad}
        coverage={coverage}
        lens={lens}
        onHexHover={(hex, x, y) => setHexHover(hex && canHover ? { hex, x, y } : null)}
        place={place}
        enabled={enabled}
        loaded={loaded}
        countryCounts={countryCounts}
        hoveredCountry={hoveredCountry}
        onCountryHover={setHoveredCountry}
        onCountry={(cc) => goTo(cc)}
        revealAt={revealAt}
        compact={isPhone}
      />

      {/* Soft fade behind the title so map labels never fight with it. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-44"
        style={{ background: 'linear-gradient(to bottom, color-mix(in srgb, var(--page) 78%, transparent), transparent)' }}
      />
      {/* Far out, the title sits over other countries' city names: a darker corner keeps it clear. */}
      {!presenting && place !== 'kw' && (
        <div
          aria-hidden
          className="pointer-events-none absolute start-0 top-0 z-[5] h-[300px] w-[760px] max-w-full"
          style={{
            background: `radial-gradient(ellipse at top ${rtl ? 'right' : 'left'}, color-mix(in srgb, var(--page) 94%, transparent) 0%, color-mix(in srgb, var(--page) 70%, transparent) 38%, transparent 70%)`,
          }}
        />
      )}
      {!presenting && (
        <TitleBlock
          place={place}
          countries={enabled.size}
          count={visibleCount}
          governorate={governorate}
          sector={place === 'kw' ? sector : 'all'}
          compact={isPhone}
          counting={introStartedAt !== null || skipIntro}
        />
      )}

      <AnimatePresence>
        {chrome && (
          <motion.div key="search" {...reveal(0.1)} className="absolute end-4 top-4 z-20 flex gap-2 sm:end-6 sm:top-6">
            {!isPhone && <ScopeSwitch place={place} onPlace={goTo} compact={false} />}
            <LanguageToggle compact={isPhone} />
            <SearchButton count={place === 'kw' ? KUWAIT.length : everySchool.length} compact={!wide} onClick={() => setSearchOpen(true)} />
          </motion.div>
        )}

        {/* On phones the today/next switch gets its own row under the title. */}
        {chrome && isPhone && !selected && !managerOpen && (
          <motion.div key="scope" {...reveal(0.15)} className="absolute inset-x-3 top-[112px] z-20 flex">
            <ScopeSwitch place={place} onPlace={goTo} compact />
          </motion.div>
        )}

        {chrome && !isPhone && coverageOn && coverage && (
          <motion.div
            key="coverage"
            {...reveal(0)}
            className="glass scroll-thin absolute bottom-6 start-6 top-[150px] z-20 w-[320px] overflow-y-auto rounded-3xl p-3"
          >
            <CoveragePanel
              coverage={coverage}
              lens={lens}
              onLens={setLens}
              governmentOnly={sector === 'government'}
              dark={theme !== 'day'}
              onLocate={locateHex}
              onClose={() => toggleCoverage(false)}
            />
          </motion.div>
        )}

        {chrome && !isPhone && !managerOpen && !coverageOn && (
          <motion.div
            key={place === 'gulf' ? 'countries' : 'index'}
            {...reveal(place === 'gulf' || place !== 'kw' ? 0.05 : 0.2)}
            className={`glass scroll-thin absolute bottom-6 start-6 z-20 max-h-[calc(100%-190px)] overflow-y-auto rounded-3xl p-3 ${place === 'gulf' ? 'w-[324px]' : 'w-[300px]'}`}
          >
            {place === 'gulf' ? gulfPanel : indexPanel(selectGovernorate, () => setManagerOpen(true))}
            <p className="mt-2 px-2 text-[11px] leading-snug text-ink-faint">{panelNote}</p>
          </motion.div>
        )}

        {chrome && (
          <motion.div
            key="controls"
            {...reveal(0.3)}
            // On desktop the controls slide left to make room for the detail panel.
            style={isPhone ? undefined : { insetInlineEnd: selected ? 412 : 24 }}
            className={`absolute z-20 transition-[inset-inline-end] duration-500 ease-out ${isPhone ? 'end-3 top-[164px]' : 'bottom-6'}`}
          >
            <MapControls
              compact={isPhone}
              showWeave={showWeave}
              onWeave={setShowWeave}
              showPulses={showPulses}
              onPulses={setShowPulses}
              theme={theme}
              onTheme={setTheme}
              onZoom={(d) => (d > 0 ? mapRef.current?.zoomIn() : mapRef.current?.zoomOut())}
              onHome={() => selectGovernorate(null)}
              onPresent={startPresenting}
              coverage={coverageOn}
              onCoverage={toggleCoverage}
              coverageAvailable={place === 'kw'}
              homeLabel={homeLabel}
            />
          </motion.div>
        )}

        {chrome && isPhone && !selected && !managerOpen && (
          <motion.div
            key="sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 36, delay: 0.2 }}
            className="glass fixed inset-x-0 bottom-0 z-20 rounded-t-3xl px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2"
          >
            <button
              type="button"
              onClick={() => setSheetOpen(!sheetOpen)}
              aria-expanded={sheetOpen}
              className="flex w-full items-center justify-center gap-1.5 py-1 text-[12px] text-ink-muted"
            >
              <span className="h-1 w-10 rounded-full bg-line-strong" />
            </button>
            {coverageOn && coverage ? (
              <div className={sheetOpen ? 'scroll-thin max-h-[62vh] overflow-y-auto' : 'max-h-[190px] overflow-hidden'}>
                <CoveragePanel
                  coverage={coverage}
                  lens={lens}
                  onLens={setLens}
                  governmentOnly={sector === 'government'}
                  dark={theme !== 'day'}
                  onLocate={(h) => {
                    setSheetOpen(false);
                    locateHex(h);
                  }}
                  onClose={() => toggleCoverage(false)}
                />
              </div>
            ) : (
              <div className={sheetOpen ? 'scroll-thin max-h-[60vh] overflow-y-auto' : `${place === 'gulf' ? 'max-h-[214px]' : 'max-h-[176px]'} overflow-hidden`}>
                {place === 'gulf'
                  ? gulfPanel
                  : indexPanel(
                      (key) => {
                        setSheetOpen(false);
                        selectGovernorate(key);
                      },
                      () => {
                        setSheetOpen(false);
                        setManagerOpen(true);
                      },
                    )}
              </div>
            )}
            {!sheetOpen && coverageOn && (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[12.5px] text-ink-muted hover:bg-line"
              >
                <ChevronUp size={14} /> {t.hotspotsTitle[lens]}
              </button>
            )}
            {!sheetOpen && !coverageOn && place === 'gulf' && (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[12.5px] text-ink-muted hover:bg-line"
              >
                <ChevronUp size={14} /> {t.countries}
              </button>
            )}
            {!sheetOpen && !coverageOn && country && (
              <div className="mt-1 grid grid-cols-2 gap-1 text-[12.5px] text-ink-muted">
                <button type="button" onClick={() => setSheetOpen(true)} className="flex items-center justify-center gap-1 rounded-lg py-1.5 hover:bg-line">
                  <ChevronUp size={14} /> {t.regions[regionKindOf(country)]}
                </button>
                <button type="button" onClick={() => setManagerOpen(true)} className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 hover:bg-line">
                  <ListChecks size={14} /> {t.chooseSchools}
                  {hiddenHere > 0 && <span className="tabular text-ink">({hiddenHere})</span>}
                </button>
              </div>
            )}
          </motion.div>
        )}

        {!introDone && (
          <motion.button
            key="skip"
            type="button"
            onClick={skipIntroNow}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { delay: 1.2 } }}
            exit={{ opacity: 0 }}
            className="absolute bottom-8 left-1/2 z-20 -translate-x-1/2 rounded-full px-4 py-2 text-[12.5px] text-ink-faint transition-colors hover:text-ink"
          >
            {t.skipIntro}
          </motion.button>
        )}
      </AnimatePresence>

      {canHover && !presenting && <HoverCard hover={hover && hover.school.id !== selected?.id ? hover : null} />}
      {canHover && coverageOn && !hover && <HexCard hover={hexHover} lens={lens} governmentOnly={sector === 'government'} />}

      <DetailPanel
        school={presenting ? null : selected}
        connected={connected}
        sheet={isPhone}
        onClose={() => setSelected(null)}
        onSelect={selectSchool}
        onHide={hideSchool}
      />

      <SchoolManager
        open={managerOpen && chrome && country !== null}
        sheet={isPhone}
        schools={inPlace}
        regions={regions}
        regionKind={regionKindOf(country ?? 'kw')}
        hidden={hidden}
        onSetHidden={setManyHidden}
        onLocate={(s) => {
          if (isPhone) setManagerOpen(false);
          if (!kinds.has(s.kind)) setKinds((prev) => new Set([...prev, s.kind]));
          selectSchool(s);
        }}
        onCopyLink={copySelectionLink}
        onClose={() => setManagerOpen(false)}
      />

      <SearchPalette
        open={searchOpen}
        schools={everySchool}
        hidden={hidden}
        onOpenChange={setSearchOpen}
        onSchool={(s) => {
          if (hidden.has(s.id)) {
            setSchoolsHidden([s.id], false);
            notify(t.toastBack(schoolName(s)));
          }
          selectSchool(s);
          if (!kinds.has(s.kind)) setKinds((prev) => new Set([...prev, s.kind]));
        }}
        regions={ALL_REGIONS}
        onGovernorate={selectGovernorate}
        onCountry={(cc) => goTo(cc)}
      />

      {presenting && <PresentationOverlay slides={slides} index={slideIndex} onIndex={showSlide} onExit={stopPresenting} />}

      <Toast
        toast={toast}
        onDismiss={dismissToast}
        placement={!isPhone || managerOpen ? 'top' : chrome && !selected ? 'bottom-raised' : 'bottom'}
      />
    </div>
  );
}
