import NumberFlow from '@number-flow/react';
import { motion } from 'motion/react';
import { COUNTRIES, COUNTRY_ORDER } from '../lib/countries';
import { useWords } from '../lib/i18n';
import type { CountryCode } from '../lib/types';
import { CountryMark } from './CountryMark';

interface Props {
  enabled: Set<CountryCode>;
  counts: Record<CountryCode, number>;
  total: number;
  hovered: CountryCode | null;
  onToggle: (country: CountryCode) => void;
  onOpen: (country: CountryCode) => void;
  onHover: (country: CountryCode | null) => void;
}

/** The six countries: what is live today and what comes next, each with its own on/off switch. */
export function GulfPanel({ enabled, counts, total, hovered, onToggle, onOpen, onHover }: Props) {
  const { lang, t } = useWords();
  const max = Math.max(1, ...COUNTRY_ORDER.map((cc) => counts[cc]));
  const groups = [
    { phase: 'now' as const, label: t.liveToday, list: COUNTRY_ORDER.filter((cc) => COUNTRIES[cc].phase === 'now') },
    { phase: 'next' as const, label: t.nextPhase, list: COUNTRY_ORDER.filter((cc) => COUNTRIES[cc].phase === 'next') },
  ];

  return (
    <div className="flex flex-col gap-2.5" role="group" aria-label={t.countries}>
      {groups.map((group) => (
        <section key={group.phase}>
          <h3 className="flex items-center gap-2 px-2 pb-1 text-[10.5px] font-normal uppercase tracking-[0.12em] text-ink-faint">
            {group.phase === 'now' ? (
              <span className="live-dot" style={{ color: 'var(--c-kw)' }} aria-hidden />
            ) : (
              <span className="size-[7px] rounded-full border border-dashed" style={{ borderColor: 'var(--next)' }} aria-hidden />
            )}
            <span style={{ color: group.phase === 'now' ? 'var(--ink-muted)' : 'var(--next)' }}>{group.label}</span>
            <span className="h-px flex-1 bg-line" />
          </h3>
          <ul className="flex flex-col">
            {group.list.map((cc) => {
              const country = COUNTRIES[cc];
              const on = enabled.has(cc);
              const name = lang === 'ar' ? country.ar : country.en;
              return (
                <li
                  key={cc}
                  onMouseEnter={() => onHover(cc)}
                  onMouseLeave={() => onHover(null)}
                  className={`relative flex items-center gap-1 rounded-xl transition-colors ${hovered === cc ? 'bg-line' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(cc)}
                    title={t.openCountry(name)}
                    className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 ps-2 text-start"
                  >
                    <CountryMark country={cc} on={on} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[14px] transition-colors ${on ? 'text-ink' : 'text-ink-faint'}`}>{name}</span>
                      {/* A thread whose length is the country's share of schools. */}
                      <span className="mt-1.5 block h-px w-full bg-line">
                        <motion.span
                          className="block h-px ltr:origin-left rtl:origin-right"
                          style={{ background: country.css }}
                          initial={false}
                          animate={{ scaleX: on ? Math.max(0.03, counts[cc] / max) : 0 }}
                          transition={{ duration: 0.7, ease: [0.2, 0.7, 0.2, 1] }}
                        />
                      </span>
                    </span>
                    <span className={`tabular text-[13px] transition-colors ${on ? 'text-ink-muted' : 'text-ink-faint line-through decoration-line-strong'}`}>
                      {counts[cc].toLocaleString('en-US')}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={t.toggleCountry(on, name)}
                    title={t.toggleCountry(on, name)}
                    onClick={() => onToggle(cc)}
                    className="grid h-9 w-11 shrink-0 place-items-center rounded-xl"
                  >
                    <span className="relative h-[20px] w-[34px] rounded-full transition-colors" style={{ background: on ? country.css : 'var(--line-strong)' }}>
                      <span
                        className={`absolute top-[3px] size-[14px] rounded-full transition-all duration-200 ${on ? 'start-[17px] bg-[var(--page)]' : 'start-[3px] bg-ink-muted'}`}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="h-px bg-line" />
      <div className="flex items-baseline justify-between px-2">
        <span className="text-[13px] text-ink-muted">{t.countriesOn(enabled.size, COUNTRY_ORDER.length)}</span>
        <span className="tabular text-[20px] font-extralight text-ink">
          <NumberFlow value={total} transformTiming={{ duration: 700, easing: 'ease-out' }} />
        </span>
      </div>
      <p className="px-2 text-[11px] leading-snug text-ink-faint">{t.countriesHint}</p>
    </div>
  );
}
