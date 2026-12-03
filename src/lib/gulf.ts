import { useCallback, useEffect, useRef, useState } from 'react';
import type { CountryCode, Kind, School } from './types';

/** A school as stored in public/data/<cc>.json: empty fields are left out to keep the files small. */
interface StoredSchool {
  id: string;
  name: string;
  nameAr?: string;
  kind: Kind;
  category?: string;
  lat: number;
  lng: number;
  city?: string;
  area?: string;
  address?: string;
  phone?: string;
  website?: string;
  rating?: number;
  photo?: string;
  placeId?: string;
  href?: string;
  status?: string;
}

const inflate = (s: StoredSchool, country: CountryCode): School => ({
  id: s.id,
  country,
  name: s.name,
  nameAr: s.nameAr ?? null,
  kind: s.kind,
  category: s.category ?? null,
  lat: s.lat,
  lng: s.lng,
  governorate: s.city ?? null,
  area: s.area ?? null,
  address: s.address ?? null,
  phone: s.phone ?? null,
  website: s.website ?? null,
  rating: s.rating ?? null,
  photo: s.photo ?? null,
  mapsUrl: s.placeId
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.name)}&query_place_id=${s.placeId}`
    : s.href ?? `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`,
  status: s.status ?? null,
  sector: null,
  founded: null,
});

export type GulfSchools = Partial<Record<CountryCode, School[]>>;

/**
 * The next-phase countries' schools, fetched once each. The small ones load first; `want` moves
 * a country to the front (the one the visitor just opened).
 */
export function useGulfSchools(start: boolean) {
  const [schools, setSchools] = useState<GulfSchools>({});
  const requested = useRef(new Set<CountryCode>());

  const load = useCallback((cc: CountryCode) => {
    if (cc === 'kw' || requested.current.has(cc)) return;
    requested.current.add(cc);
    fetch(`/data/${cc}.json`)
      .then((res) => (res.ok ? (res.json() as Promise<StoredSchool[]>) : Promise.reject(new Error(String(res.status)))))
      .then((list) => setSchools((prev) => ({ ...prev, [cc]: list.map((s) => inflate(s, cc)) })))
      .catch(() => requested.current.delete(cc)); // offline or interrupted: the next visit to the country retries
  }, []);

  useEffect(() => {
    if (!start) return;
    // Smallest first, so the first countries are ready almost at once.
    const order: CountryCode[] = ['bh', 'qa', 'om', 'ae', 'sa'];
    const timers = order.map((cc, i) => window.setTimeout(() => load(cc), i * 350));
    return () => timers.forEach(clearTimeout);
  }, [load, start]);

  return { schools, load };
}
