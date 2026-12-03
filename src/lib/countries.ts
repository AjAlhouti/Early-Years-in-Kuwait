import type { LngLatBoundsLike } from 'maplibre-gl';
import summaryData from '../data/gulf.json';
import type { CountryCode, Kind } from './types';

type RGB = [number, number, number];

export interface Region {
  key: string;
  ar: string | null;
  count: number;
  bounds: [number, number, number, number];
}

interface Summary {
  count: number;
  kinds: Record<Kind, number>;
  /** West, south, east, north of where the schools are. */
  bounds: [number, number, number, number];
  /** The largest cities (emirates in the UAE); Kuwait uses its governorates instead. */
  regions: Region[];
  /** Hexagons of the overview grid: [lng, lat, schools]. */
  bins: [number, number, number][];
  /** The country's silhouette as an SVG path in a 32 × 32 box. */
  shape: string;
}

export const SUMMARY = summaryData as unknown as Record<CountryCode, Summary>;

export interface Country {
  code: CountryCode;
  en: string;
  ar: string;
  /** A shorter name for tight spots, where the full one differs. */
  short?: string;
  /** As it reads after "Early years in …". */
  inEn: string;
  inAr: string;
  /** Kuwait is on the map today; the rest are the next phase. */
  phase: 'now' | 'next';
  /** Warm pearl for today, a cool blue-to-violet family for what comes next. */
  color: { dark: RGB; light: RGB };
  css: string;
  /** Where the country's label sits on the overview, and which way it hangs from that point. */
  label: { at: [number, number]; anchor: 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' };
}

// West to east along the Gulf after Kuwait, which leads.
export const COUNTRY_ORDER: CountryCode[] = ['kw', 'sa', 'bh', 'qa', 'ae', 'om'];
export const NEXT_COUNTRIES = COUNTRY_ORDER.filter((c) => c !== 'kw');

export const COUNTRIES: Record<CountryCode, Country> = {
  kw: {
    code: 'kw', en: 'Kuwait', ar: 'الكويت', inEn: 'Kuwait', inAr: 'الكويت', phase: 'now',
    color: { dark: [243, 237, 226], light: [43, 37, 31] }, css: 'var(--c-kw)',
    label: { at: [46.25, 29.7], anchor: 'right' },
  },
  sa: {
    code: 'sa', en: 'Saudi Arabia', ar: 'السعودية', inEn: 'Saudi Arabia', inAr: 'السعودية', phase: 'next',
    color: { dark: [108, 157, 255], light: [42, 92, 214] }, css: 'var(--c-sa)',
    label: { at: [45.4, 22.4], anchor: 'top' },
  },
  bh: {
    code: 'bh', en: 'Bahrain', ar: 'البحرين', inEn: 'Bahrain', inAr: 'البحرين', phase: 'next',
    color: { dark: [196, 140, 245], light: [132, 62, 196] }, css: 'var(--c-bh)',
    label: { at: [50.5, 25.72], anchor: 'top-right' },
  },
  qa: {
    code: 'qa', en: 'Qatar', ar: 'قطر', inEn: 'Qatar', inAr: 'قطر', phase: 'next',
    color: { dark: [165, 139, 255], light: [102, 66, 209] }, css: 'var(--c-qa)',
    label: { at: [51.85, 24.95], anchor: 'top-left' },
  },
  ae: {
    code: 'ae', en: 'United Arab Emirates', short: 'UAE', ar: 'الإمارات', inEn: 'the Emirates', inAr: 'الإمارات', phase: 'next',
    color: { dark: [134, 146, 255], light: [70, 78, 212] }, css: 'var(--c-ae)',
    label: { at: [54.2, 22.95], anchor: 'top' },
  },
  om: {
    code: 'om', en: 'Oman', ar: 'عُمان', inEn: 'Oman', inAr: 'عُمان', phase: 'next',
    color: { dark: [91, 188, 242], light: [22, 126, 188] }, css: 'var(--c-om)',
    label: { at: [56.9, 21.2], anchor: 'top' },
  },
};

/** What the map is showing: one country, or the whole Gulf. */
export type Place = CountryCode | 'gulf';

export const boundsOfCountry = (cc: CountryCode): LngLatBoundsLike => {
  const [w, s, e, n] = SUMMARY[cc].bounds;
  return [[w, s], [e, n]];
};
export const toBounds = ([w, s, e, n]: [number, number, number, number]): LngLatBoundsLike => [[w, s], [e, n]];

// The six countries together, framed for the overview.
export const GULF_BOUNDS: LngLatBoundsLike = [[35.2, 15.2], [60.2, 31.6]];

export const totalOf = (codes: Iterable<CountryCode>) => [...codes].reduce((sum, cc) => sum + SUMMARY[cc].count, 0);
