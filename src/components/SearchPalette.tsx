import { Command } from 'cmdk';
import Fuse from 'fuse.js';
import { AnimatePresence, motion } from 'motion/react';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { COUNTRIES, COUNTRY_ORDER } from '../lib/countries';
import { AREA_AR, regionNames, useWords } from '../lib/i18n';
import { KINDS } from '../lib/meta';
import type { CountryCode, School } from '../lib/types';
import { CountryMark } from './CountryMark';

interface Props {
  open: boolean;
  schools: School[];
  hidden: Set<string>;
  onOpenChange: (open: boolean) => void;
  onSchool: (school: School) => void;
  /** Governorates of Kuwait and the listed cities of the other countries. */
  regions: { key: string; country: CountryCode }[];
  onGovernorate: (key: string, country: CountryCode) => void;
  onCountry: (country: CountryCode) => void;
}

export function SearchButton({ count, onClick, compact }: { count: number; onClick: () => void; compact: boolean }) {
  const { t } = useWords();
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t.searchLabel}
      className={`glass flex h-11 items-center gap-2.5 rounded-2xl text-ink-muted transition-colors hover:text-ink ${compact ? 'w-11 justify-center' : 'min-w-[300px] px-4'}`}
    >
      <Search size={16} strokeWidth={1.7} />
      {!compact && (
        <>
          <span className="flex-1 whitespace-nowrap text-start text-[13.5px]">{t.searchButton(count)}</span>
          <kbd dir="ltr" className="rounded-md border border-line-strong px-1.5 py-0.5 font-sans text-[11px] text-ink-faint">
            {mac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </>
      )}
    </button>
  );
}

export function SearchPalette({ open, schools, hidden, onOpenChange, onSchool, regions, onGovernorate, onCountry }: Props) {
  const { lang, t, name, otherName, area, governorate, country } = useWords();
  const [query, setQuery] = useState('');
  // Each search starts fresh.
  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  // Areas and governorates are searchable in both languages, whichever the interface uses.
  const fuse = useMemo(
    () =>
      new Fuse(
        schools.map((s) => ({
          school: s,
          name: s.name,
          nameAr: s.nameAr ?? '',
          area: s.area ?? '',
          areaAr: (s.area && AREA_AR[s.area]) ?? '',
          governorate: s.governorate ? `${regionNames(s.governorate).en} ${regionNames(s.governorate).ar}` : '',
        })),
        {
          keys: [
            { name: 'name', weight: 3 },
            { name: 'nameAr', weight: 3 },
            { name: 'area', weight: 1.5 },
            { name: 'areaAr', weight: 1.5 },
            { name: 'governorate', weight: 1 },
          ],
          threshold: 0.32,
          ignoreLocation: true,
        },
      ),
    [schools],
  );

  const q = query.trim();
  const results = q ? fuse.search(q, { limit: 40 }).map((r) => r.item.school) : [];
  const matches = (...names: string[]) => names.some((n) => n.toLowerCase().includes(q.toLowerCase()));
  const countryHits = q.length >= 2 ? COUNTRY_ORDER.filter((cc) => matches(COUNTRIES[cc].en, COUNTRIES[cc].ar, cc === 'ae' ? 'UAE Emirates' : cc === 'sa' ? 'KSA' : '')) : [];
  const governorateHits = q.length >= 2 ? regions.filter((r) => matches(r.key, regionNames(r.key).en, regionNames(r.key).ar)).slice(0, 6) : [];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onOpenChange(false)}
        >
          <motion.div
            initial={{ y: -10, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -6, scale: 0.99 }}
            transition={{ type: 'spring', stiffness: 500, damping: 40 }}
            className="w-full max-w-[560px]"
          >
            <Command
              label={t.searchLabel}
              shouldFilter={false}
              loop
              className="glass overflow-hidden rounded-2xl !bg-[var(--surface-strong)]"
              onKeyDown={(e) => e.key === 'Escape' && onOpenChange(false)}
            >
              <div className="flex items-center gap-3 border-b border-line px-4">
                <Search size={17} strokeWidth={1.7} className="text-ink-muted" />
                <Command.Input
                  autoFocus
                  value={query}
                  onValueChange={setQuery}
                  dir="auto"
                  placeholder={t.searchPlaceholder}
                  className="h-14 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint focus-visible:outline-none"
                />
              </div>
              <Command.List className="scroll-thin max-h-[52vh] overflow-y-auto p-2">
                {q && <Command.Empty className="px-3 py-8 text-center text-[13.5px] text-ink-muted">{t.noMatch(q)}</Command.Empty>}
                {!q && <p className="px-3 py-6 text-center text-[13px] text-ink-faint">{t.startTyping}</p>}
                {countryHits.map((cc) => (
                  <Command.Item
                    key={cc}
                    value={`country-${cc}`}
                    onSelect={() => onCountry(cc)}
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 data-[selected=true]:bg-line"
                  >
                    <CountryMark country={cc} size={18} />
                    <span className="flex-1 text-start text-[14px] text-ink">{country(cc)}</span>
                    <span className="text-[11px] uppercase tracking-[0.1em]" style={{ color: COUNTRIES[cc].phase === 'now' ? 'var(--ink-muted)' : 'var(--next)' }}>
                      {COUNTRIES[cc].phase === 'now' ? t.liveToday : t.nextPhase}
                    </span>
                  </Command.Item>
                ))}
                {governorateHits.map(({ key, country: cc }) => (
                  <Command.Item
                    key={`${cc}-${key}`}
                    value={`gov-${cc}-${key}`}
                    onSelect={() => onGovernorate(key, cc)}
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 data-[selected=true]:bg-line"
                  >
                    <span className="size-2.5 rotate-45 border" style={{ borderColor: cc === 'kw' ? 'var(--ink-muted)' : COUNTRIES[cc].css }} />
                    <span className="flex-1 text-start text-[14px] text-ink">{cc === 'kw' ? t.governorateResult(governorate(key) ?? key) : governorate(key)}</span>
                    <span dir="auto" className="text-[13px] text-ink-faint">
                      {cc === 'kw' ? regionNames(key)[lang === 'ar' ? 'en' : 'ar'] : country(cc)}
                    </span>
                  </Command.Item>
                ))}
                {results.map((s) => {
                  const alt = otherName(s);
                  return (
                    <Command.Item
                      key={s.id}
                      value={s.id}
                      onSelect={() => onSchool(s)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 data-[selected=true]:bg-line"
                    >
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: KINDS[s.kind].css }} />
                      <span className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate text-start text-[14px] text-ink">
                          {name(s)}
                        </span>
                        {alt && (
                          <span dir="auto" className="block truncate text-start text-[12.5px] text-ink-faint">
                            {alt}
                          </span>
                        )}
                      </span>
                      {hidden.has(s.id) ? (
                        <span className="shrink-0 rounded-full border border-line-strong px-2 py-0.5 text-[11px] text-ink-muted" title={t.hiddenHint}>
                          {t.hidden}
                        </span>
                      ) : (
                        <span className="max-w-[45%] shrink-0 truncate text-[12px] text-ink-muted">
                          {[s.country === 'kw' ? area(s.area) ?? governorate(s.governorate) : governorate(s.governorate) ?? area(s.area), s.country !== 'kw' && country(s.country)]
                            .filter(Boolean)
                            .join(lang === 'ar' ? '، ' : ', ')}
                        </span>
                      )}
                    </Command.Item>
                  );
                })}
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
