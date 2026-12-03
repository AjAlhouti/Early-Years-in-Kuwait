import { motion } from 'motion/react';
import { COUNTRIES, type Place } from '../lib/countries';
import { useWords } from '../lib/i18n';

interface Props {
  place: Place;
  onPlace: (place: Place) => void;
  compact: boolean;
}

/**
 * The map's two horizons: Kuwait, which is live today, and the Gulf, which comes next. Any of the
 * other five countries counts as "the Gulf" here.
 */
export function ScopeSwitch({ place, onPlace, compact }: Props) {
  const { t, country } = useWords();
  const options = [
    { id: 'kw' as const, active: place === 'kw', name: country('kw'), tag: t.now, color: COUNTRIES.kw.css },
    { id: 'gulf' as const, active: place !== 'kw', name: t.gulf, tag: t.next, color: 'var(--next)' },
  ];
  return (
    <div role="radiogroup" aria-label={t.scopeLabel} className={`glass flex rounded-2xl p-1 ${compact ? 'h-10' : 'h-11'}`}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.active}
          onClick={() => onPlace(o.id)}
          className={`relative flex items-center gap-2 rounded-xl transition-colors ${compact ? 'flex-1 justify-center px-3' : 'px-3.5'} ${o.active ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
        >
          {o.active && (
            <motion.span layoutId="scope-thumb" className="absolute inset-0 rounded-xl bg-line-strong" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />
          )}
          <span className="relative flex items-center gap-2 whitespace-nowrap">
            {o.id === 'kw' ? (
              <span className="live-dot" style={{ color: o.color }} aria-hidden />
            ) : (
              <span className="size-[7px] rounded-full border border-dashed" style={{ borderColor: o.color }} aria-hidden />
            )}
            <span className="text-[13.5px]">{o.name}</span>
            <span className="text-[10.5px] font-normal uppercase tracking-[0.1em]" style={{ color: o.active ? o.color : undefined }}>
              {o.tag}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
