export type Kind = 'kindergarten' | 'nursery' | 'preschool';

/** Government = listed in the Ministry of Education's 2024–25 directory; everything else is private. */
export type Sector = 'government' | 'private';

/** Kuwait is live now; the other five Gulf states are the next phase. */
export type CountryCode = 'kw' | 'sa' | 'ae' | 'qa' | 'bh' | 'om';

export interface School {
  id: string;
  country: CountryCode;
  name: string;
  nameAr: string | null;
  kind: Kind;
  category: string | null;
  lat: number;
  lng: number;
  /** Kuwait: its governorate. Elsewhere: the city (or emirate) the school is in. */
  governorate: string | null;
  area: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  photo: string | null;
  mapsUrl: string;
  status: string | null;
  /** Known for Kuwait only, where the Ministry's directory tells government from private. */
  sector: Sector | null;
  /** Founding year, from the Ministry directory (government kindergartens only). */
  founded: number | null;
}

export type MapTheme = 'dusk' | 'day' | 'satellite';
