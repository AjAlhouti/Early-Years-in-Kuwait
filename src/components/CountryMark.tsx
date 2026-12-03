import { COUNTRIES, SUMMARY } from '../lib/countries';
import type { CountryCode } from '../lib/types';

/**
 * The country's silhouette in its colour: filled when it is on the map, a faint outline when
 * switched off. Next-phase countries are drawn dashed, the same code as on the map.
 */
export function CountryMark({ country, on = true, size = 26 }: { country: CountryCode; on?: boolean; size?: number }) {
  const { css, phase } = COUNTRIES[country];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0 overflow-visible transition-opacity duration-300" style={{ opacity: on ? 1 : 0.45 }}>
      <path
        d={SUMMARY[country].shape}
        fill={on ? css : 'none'}
        fillOpacity={phase === 'now' ? 0.9 : 0.28}
        stroke={on ? css : 'var(--ink-faint)'}
        strokeWidth={1.3}
        strokeLinejoin="round"
        strokeDasharray={phase === 'next' ? '2.4 1.8' : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
