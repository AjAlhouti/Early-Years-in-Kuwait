import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, ListChecks } from 'lucide-react';
import { regionNames, useWords } from '../lib/i18n';
import { KINDS, KIND_ORDER } from '../lib/meta';
import type { CountryCode, Kind, Sector } from '../lib/types';
import { CountryMark } from './CountryMark';

export type SectorFilter = 'all' | Sector;

interface Props {
  /** The country in view. Government/private is known for Kuwait only. */
  country: CountryCode;
  /** Its governorates (Kuwait) or largest cities, by key. */
  regions: string[];
  regionKind: 'governorates' | 'cities' | 'emirates';
  /** Next-phase countries lead back to the overview of all six. */
  onBack?: () => void;
  /** True while the country's schools are still on their way. */
  loading?: boolean;
  sector: SectorFilter;
  sectorCounts: Record<SectorFilter, number>;
  onSector: (sector: SectorFilter) => void;
  kindCounts: Record<Kind, number>;
  kinds: Set<Kind>;
  onToggleKind: (kind: Kind) => void;
  governorateCounts: Record<string, number>;
  total: number;
  governorate: string | null;
  onGovernorate: (key: string | null) => void;
  hiddenCount: number;
  onManage: () => void;
}

const SECTOR_ORDER: SectorFilter[] = ['all', 'government', 'private'];

export function IndexPanel(props: Props) {
  const { country, regions, regionKind, onBack, loading, sector, sectorCounts, onSector, kindCounts, kinds, onToggleKind, governorateCounts, total, governorate, onGovernorate, hiddenCount, onManage } = props;
  const { lang, t, countryIn } = useWords();
  const max = Math.max(1, ...regions.map((key) => governorateCounts[key] ?? 0));

  return (
    <div className="flex flex-col gap-3">
      {onBack && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 flex-1 items-center gap-2 rounded-xl px-2 text-[13px] text-ink-muted transition-colors hover:bg-line hover:text-ink"
          >
            <ChevronLeft size={15} strokeWidth={1.7} className="rtl:rotate-180" />
            {t.backToGulf}
          </button>
          <span className="flex items-center gap-1.5 pe-1 text-[10.5px] font-normal uppercase tracking-[0.1em]" style={{ color: 'var(--next)' }}>
            <CountryMark country={country} size={18} />
            {t.nextPhase}
          </span>
        </div>
      )}
      {country === 'kw' && (
      <div className="grid grid-cols-3 gap-0.5 rounded-xl bg-line p-0.5" role="radiogroup" aria-label={t.groups.sector}>
        {SECTOR_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={sector === s}
            onClick={() => onSector(s)}
            className={`flex flex-col items-center rounded-[10px] px-1 py-1.5 transition-colors ${sector === s ? 'bg-line-strong text-ink' : 'text-ink-muted hover:text-ink'}`}
          >
            <span className="text-[12.5px] leading-tight">{s === 'all' ? t.allSectors : t.sector[s]}</span>
            <span className="tabular text-[11.5px] leading-tight text-ink-faint">{sectorCounts[s].toLocaleString('en-US')}</span>
          </button>
        ))}
      </div>
      )}

      <div className="flex flex-col gap-0.5" role="group" aria-label={t.groups.kinds}>
        {KIND_ORDER.map((kind) => {
          const on = kinds.has(kind);
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={on}
              onClick={() => onToggleKind(kind)}
              className="group flex items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-line"
            >
              <span
                className="size-2.5 shrink-0 rounded-full transition-all"
                style={on ? { background: KINDS[kind].css, boxShadow: `0 0 10px ${KINDS[kind].css}` } : { boxShadow: `inset 0 0 0 1.5px ${KINDS[kind].css}` }}
              />
              <span className={`flex-1 text-[14px] transition-colors ${on ? 'text-ink' : 'text-ink-faint line-through decoration-line-strong'}`}>
                {t.kinds[kind]}
              </span>
              <span className={`tabular text-[13px] ${on ? 'text-ink-muted' : 'text-ink-faint'}`}>{kindCounts[kind].toLocaleString('en-US')}</span>
            </button>
          );
        })}
      </div>

      <div className="h-px bg-line" />

      <div className="flex flex-col" role="group" aria-label={t.regions[regionKind]}>
        <GovernorateRow label={t.allOf(countryIn(country))} count={total} share={1} active={governorate === null} onClick={() => onGovernorate(null)} />
        {regions.map((key) => {
          const names = regionNames(key);
          const other = lang === 'ar' ? 'en' : 'ar';
          return (
            <GovernorateRow
              key={key}
              label={names[lang]}
              secondary={names[other] !== names[lang] ? { text: names[other], lang: other } : undefined}
              count={governorateCounts[key] ?? 0}
              share={(governorateCounts[key] ?? 0) / max}
              active={governorate === key}
              onClick={() => onGovernorate(governorate === key ? null : key)}
            />
          );
        })}
        {loading && <p className="px-2 pt-1.5 text-[11.5px] text-ink-faint">{t.loadingSchools}</p>}
      </div>

      <div className="h-px bg-line" />

      <button
        type="button"
        onClick={onManage}
        className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-start text-ink-muted transition-colors hover:bg-line hover:text-ink"
      >
        <ListChecks size={16} strokeWidth={1.6} className="shrink-0" />
        <span className="flex-1 text-[13.5px]">{t.chooseSchools}</span>
        {hiddenCount > 0 && <span className="tabular rounded-full bg-line-strong px-2 py-0.5 text-[11.5px] text-ink">{t.hiddenCount(hiddenCount)}</span>}
        <ChevronRight size={15} strokeWidth={1.6} className="shrink-0 text-ink-faint rtl:rotate-180" />
      </button>
    </div>
  );
}

function GovernorateRow(props: {
  label: string;
  secondary?: { text: string; lang: 'en' | 'ar' };
  count: number;
  share: number;
  active: boolean;
  onClick: () => void;
}) {
  const { label, secondary, count, share, active, onClick } = props;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`relative flex items-baseline gap-2 rounded-lg px-2 pb-2 pt-1.5 text-start transition-colors hover:bg-line ${active ? 'bg-line' : ''}`}
    >
      <span className={`text-[13.5px] ${active ? 'text-ink' : 'text-ink-muted'}`}>{label}</span>
      {secondary && (
        <span dir={secondary.lang === 'ar' ? 'rtl' : 'ltr'} lang={secondary.lang} className="text-[12px] text-ink-faint">
          {secondary.text}
        </span>
      )}
      <span className={`tabular ms-auto text-[13px] ${active ? 'text-ink' : 'text-ink-muted'}`}>{count.toLocaleString('en-US')}</span>
      {/* A thread whose length is the governorate's share of schools. */}
      <motion.span
        className="absolute bottom-1 start-2 h-px ltr:origin-left rtl:origin-right"
        style={{ width: 'calc(100% - 16px)', background: active ? 'var(--ink)' : 'var(--line-strong)' }}
        initial={false}
        animate={{ scaleX: share }}
        transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
      />
    </button>
  );
}
