import NumberFlow from '@number-flow/react';
import { motion } from 'motion/react';
import { AnimatePresence } from 'motion/react';
import { COUNTRIES, type Place } from '../lib/countries';
import { useWords } from '../lib/i18n';
import type { Sector } from '../lib/types';

interface Props {
  /** Kuwait, another country, or the whole Gulf. */
  place: Place;
  /** Countries counted when the whole Gulf is in view. */
  countries: number;
  count: number;
  governorate: string | null;
  sector: Sector | 'all';
  compact: boolean;
  /** False until the schools start appearing; the count then rolls up from zero. */
  counting: boolean;
}

const titleOf = (place: Place, lang: 'en' | 'ar') => {
  const where = place === 'gulf' ? (lang === 'ar' ? 'الخليج' : 'the Gulf') : lang === 'ar' ? COUNTRIES[place].inAr : COUNTRIES[place].inEn;
  return lang === 'ar' ? `الطفولة المبكرة في ${where}` : `Early years in ${where}`;
};

// The title in the interface language, with the other language beneath it aligned to the opposite
// edge; a single thread with a knot ties the two lines together.
export function TitleBlock({ place, countries, count, governorate, sector, compact, counting }: Props) {
  const { lang, t, governorate: governorateName } = useWords();
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <motion.header
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }}
      className="pointer-events-none absolute start-4 top-4 z-10 sm:start-6 sm:top-6"
      style={{ textShadow: '0 1px 12px var(--page)' }}
    >
      <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={place}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4, transition: { duration: 0.18 } }}
        transition={{ duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
        className="inline-flex flex-col"
      >
        <h1
          className={`leading-none text-ink ${lang === 'ar' ? 'font-light' : 'font-extralight tracking-[-0.02em]'} ${compact ? 'text-[22px]' : 'text-[34px]'}`}
        >
          {titleOf(place, lang)}
        </h1>
        <div className={`flex items-center gap-2 ${compact ? 'my-1.5' : 'my-2.5'}`} aria-hidden>
          <span className="h-px flex-1 bg-line-strong" />
          <span className="size-1.5 rotate-45 bg-ink-muted" />
          <span className="h-px w-6 bg-line-strong" />
        </div>
        <p
          dir={other === 'ar' ? 'rtl' : 'ltr'}
          lang={other}
          className={`self-end font-light leading-none text-ink-muted ${compact ? 'text-[15px]' : 'text-[20px]'}`}
        >
          {titleOf(place, other)}
        </p>
      </motion.div>
      </AnimatePresence>
      <motion.p
        initial={false}
        animate={{ opacity: counting ? 1 : 0 }}
        transition={{ duration: 0.6 }}
        className={`tabular text-ink-muted ${compact ? 'mt-2 text-[12px]' : 'mt-4 text-[14px]'}`}
      >
        <NumberFlow value={counting ? count : 0} className="text-ink" transformTiming={{ duration: 1400, easing: 'ease-out' }} />{' '}
        {place === 'gulf' ? t.countRestGulf(countries) : t.countRest(count, governorateName(governorate), sector)}
      </motion.p>
      {/* (Phones say this in the panel below, where there is room.) */}
      {!compact && place !== 'gulf' && COUNTRIES[place].phase === 'next' && (
        <motion.p
          key={place}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.3 }}
          className={`flex items-center gap-2 font-normal uppercase ${lang === 'ar' ? '' : 'tracking-[0.1em]'} ${compact ? 'mt-1.5 text-[10px]' : 'mt-2.5 text-[10.5px]'}`}
          style={{ color: 'var(--next)' }}
        >
          <span className="size-[7px] rounded-full border border-dashed" style={{ borderColor: 'var(--next)' }} aria-hidden />
          {t.previewTag}
        </motion.p>
      )}
    </motion.header>
  );
}
