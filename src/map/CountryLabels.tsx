import NumberFlow from '@number-flow/react';
import { Marker } from 'react-map-gl/maplibre';
import { motion } from 'motion/react';
import { COUNTRIES, COUNTRY_ORDER } from '../lib/countries';
import type { CountryCode } from '../lib/types';
import type { Lang } from '../lib/i18n';

interface Props {
  lang: Lang;
  /** Labels step aside once the map is close enough to show the schools themselves. */
  visible: boolean;
  enabled: Set<CountryCode>;
  counts: Record<CountryCode, number>;
  hovered: CountryCode | null;
  /** When set, labels arrive one country after another (the presentation's "next" slide). */
  revealAt: number | null;
  /** Phones: names only, as the numbers would run into each other. */
  compact: boolean;
  onHover: (country: CountryCode | null) => void;
  onOpen: (country: CountryCode) => void;
}

/** Each country's name and number of schools, set on the overview like annotations on an atlas. */
export function CountryLabels({ lang, visible, enabled, counts, hovered, revealAt, compact, onHover, onOpen }: Props) {
  const stagger = revealAt === null ? 0 : Math.max(0, revealAt - performance.now() / 1000);
  return (
    <>
      {COUNTRY_ORDER.map((cc, i) => {
        const country = COUNTRIES[cc];
        const on = enabled.has(cc);
        const end = country.label.anchor.includes('right') ? 'items-end text-end' : country.label.anchor.includes('left') ? 'items-start text-start' : 'items-center text-center';
        return (
          <Marker key={cc} longitude={country.label.at[0]} latitude={country.label.at[1]} anchor={country.label.anchor} style={{ zIndex: hovered === cc ? 2 : 1 }}>
            <motion.button
              type="button"
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: visible ? (on ? 1 : 0.42) : 0, y: 0 }}
              transition={{ duration: 0.6, delay: visible ? stagger + i * 0.42 * (revealAt === null ? 0.15 : 1) : 0, ease: [0.2, 0.7, 0.2, 1] }}
              onMouseEnter={() => onHover(cc)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onOpen(cc)}
              tabIndex={visible ? 0 : -1}
              className={`country-label flex flex-col ${end} ${visible ? '' : 'pointer-events-none'}`}
              style={{ ['--c' as string]: country.css }}
            >
              <span
                className={`flex items-center gap-1.5 font-normal uppercase leading-none ${compact ? 'text-[9.5px]' : 'text-[11px]'} ${lang === 'ar' ? (compact ? 'text-[11px]' : 'text-[13px]') : compact ? 'tracking-[0.08em]' : 'tracking-[0.14em]'}`}
                style={{ color: on ? 'var(--c)' : 'var(--ink-faint)' }}
              >
                {country.phase === 'now' && on && <span className="live-dot" aria-hidden />}
                {lang === 'ar' ? country.ar : country.short ?? country.en}
              </span>
              {!compact && (
                <span className={`tabular mt-1 text-[22px] font-extralight leading-none ${on ? 'text-ink' : 'text-ink-faint line-through decoration-1'}`}>
                  <NumberFlow value={visible ? counts[cc] : 0} transformTiming={{ duration: 1100, easing: 'ease-out' }} />
                </span>
              )}
            </motion.button>
          </Marker>
        );
      })}
    </>
  );
}
