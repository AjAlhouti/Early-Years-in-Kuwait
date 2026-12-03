// Rules shared by the Kuwait build (build.mjs) and the Gulf build (build-gulf.mjs): which scraped
// places are early-years schools, what kind they are, how their names are tidied, and which pins
// are the same school.

// Google categories (English UI) that are early-years by definition.
export const EARLY_YEARS_CATEGORY = /nursery school|preschool|pre-school|kindergarten|day ?care|child ?care|playgroup|montessori|early childhood/i;
// Generic school categories count only when the name says it is early-years.
const SCHOOL_CATEGORY = /school|academy|education/i;
// "روضة" is a kindergarten, but "الروضة" is usually the Rawda area (its library, park, high school),
// and "رياض" alone also matches "رياضيات" (maths), so it only counts as "رياض الأطفال".
const EARLY_YEARS_NAME = /nursery|pre-?school|kindergarten|\bkg\b|day ?care|montessori|toddler|kids|حضان|(?<!ال)روض|رياض\s*(ال)?[أا]طفال|تمهيدي/i;
const NOT_A_SCHOOL = /plant|garden|florist|landscap|farm|seed|tree|pharmacy|hospital|clinic|doctor|dental|store|shop|supermarket|market|restaurant|caf[eé]|salon|spa|hotel|mosque|church|park|playground|real estate|mall|toy|clothing|furniture|bank|government office|ministry/i;

// Names that leave no doubt. Arabic حضانة is a child nursery (a plant nursery is مشتل),
// so these win even when the business picked a wrong Google category.
const STRONG_NAME = /حا?ضا?ن|(?<!ال)روض|رياض\s*(ال)?أطفال|تعليم المبكر|nursery school|pre-?school|kindergarten|\bkg\b|day ?care|montes+or+i|toddler|early (learning|years|childhood)/i;
const KID_WORDS = /kid|baby|babies|child|little|play|tots|toddler|mini|junior/i;
// Categories that are never a school, whatever the name says.
const HARD_NO = /grocery|supermarket|market|co-?op|restaurant|caf[eé]|pharmacy|hospital|clinic|doctor|dental|medical|health|salon|spa\b|hotel|mosque|church|real estate|bank|car |gas station|mall|clothing|furniture|store|shop|gym|park\b|playground|bus stop|library|farm|photographer|high school|distribution|warehouse/i;

/**
 * 'keep', or the reason a place is left out. The Gulf build sees many more kinds of place than
 * Kuwait did: `extraNo` adds categories that are never a school, `extraStrong` adds names that
 * always are one.
 */
export function schoolVerdict(name, category, { extraNo = null, extraStrong = null } = {}) {
  if (EARLY_YEARS_CATEGORY.test(category)) return 'keep';
  if (HARD_NO.test(category) || extraNo?.test(category)) return `category: ${category}`;
  // A garden or plant nursery is only a school if the name says so in words that can't mean
  // "garden": روضة literally means garden/meadow, so it doesn't count here; حضانة or kids' words do.
  if (/plant nursery|garden|florist|landscap|wholesal|arboretum|park|farm/i.test(category)) {
    return /حا?ضا?ن/.test(name) || KID_WORDS.test(name) ? 'keep' : `category: ${category}`;
  }
  // "… near Blossoms Nursery" is a building next to a school, not the school.
  if (/\bnear\b|بالقرب/i.test(name)) return `category: ${category || '(none)'} (near)`;
  if (STRONG_NAME.test(name) || extraStrong?.test(name)) return 'keep';
  // Plain "nursery" is ambiguous in English (plants), but plant nurseries were handled above.
  if (/nursery|نيرسري/i.test(name)) return 'keep';
  if (SCHOOL_CATEGORY.test(category) && EARLY_YEARS_NAME.test(name)) return 'keep';
  if (NOT_A_SCHOOL.test(category)) return `category: ${category}`;
  return `category: ${category || '(none)'}`;
}

// "KIDSZONE KINDERGARTEN SCHOOL" → "Kidszone Kindergarten School". Short words stay as
// acronyms (KG, IAK) unless they are ordinary joining words. Mixed-case names are untouched.
const JOINING_WORDS = new Set(['and', 'of', 'the', 'for', 'in', 'at', 'al', 'el', 'to']);
function tidyName(name) {
  const letters = name?.match(/[A-Za-z]/g) ?? [];
  const upper = letters.filter((c) => c === c.toUpperCase()).length;
  if (!letters.length || upper / letters.length < 0.5 || !/[A-Z]{4}/.test(name)) return name;
  return name.replace(/[A-Z][A-Z'’]*/g, (word, offset) => {
    const lower = word.toLowerCase();
    if (JOINING_WORDS.has(lower)) return offset === 0 ? word[0] + lower.slice(1) : lower;
    return word.length <= 3 ? word : word[0] + lower.slice(1);
  });
}

// "Five Senses Preschool حضانة الحواس الخمس" → { latin: "Five Senses Preschool", arabic: "حضانة الحواس الخمس" }
const ARABIC_RUN = /[؀-ۿ][؀-ۿ\s\d\-–،.()]*[؀-ۿ)]/;
function splitBilingual(name) {
  const arabic = name?.match(ARABIC_RUN)?.[0]?.trim();
  if (!arabic) return { latin: name, arabic: null };
  const latin = name.replace(arabic, '').replace(/\s*[-–|/]\s*$|^\s*[-–|/]\s*/g, '').replace(/\s{2,}/g, ' ').trim();
  return { latin: /[A-Za-z]{2}/.test(latin) ? latin : null, arabic };
}

// The name is the most reliable signal (روضة = kindergarten, حضانة = nursery); Google's
// category, which owners choose themselves, only decides when the name says nothing.
export function classify(name, altName, category) {
  const names = `${name} ${altName ?? ''}`;
  // "حضانة الروضة" is a nursery in Rawda, so the word that comes first decides.
  const nurseryAt = names.search(/حا?ضا?ن/);
  const kgAt = names.search(/روض|رياض/);
  if (nurseryAt >= 0 && (kgAt < 0 || nurseryAt < kgAt)) return 'nursery';
  if (kgAt >= 0) return 'kindergarten';
  if (/kindergarten|\bkg\b/i.test(names)) return 'kindergarten';
  if (/nursery|day ?care|baby|toddler/i.test(names)) return 'nursery';
  if (/pre-?school|montes+or+i|early (years|childhood|learning)|play ?school/i.test(names)) return 'preschool';
  if (/kindergarten/i.test(category ?? '')) return 'kindergarten';
  if (/preschool|montessori/i.test(category ?? '')) return 'preschool';
  return 'nursery';
}

// Invisible left-to-right / right-to-left marks that some listings carry.
const BIDI_MARKS = /[‎‏‪-‮⁦-⁩]/g;

/** English (or Latin-script) display name plus the Arabic name when Google has one. */
export function names(raw, alt) {
  const main = splitBilingual(raw?.replace(BIDI_MARKS, ''));
  const second = splitBilingual(alt?.replace(BIDI_MARKS, ''));
  const arabic = main.arabic ?? second.arabic;
  // Drop stray punctuation, and treat handles like "_happylandfaiha" or "." as no English name.
  const clean = (v) => v?.replace(/^[\s._\-–|/]+|[\s._\-–|/]+$/g, '') || null;
  const junk = (v) => !v || !/[A-Za-z]{3}/.test(v) || /^[a-z0-9_.]+$/.test(v);
  const latin = [clean(main.latin), clean(second.latin)].find((v) => !junk(v));
  if (!latin && arabic) return { name: arabic, nameAr: arabic };
  const name = tidyName(latin ?? raw).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  return { name, nameAr: arabic };
}

export const normName = (t) =>
  (t ?? '')
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^؀-ۿa-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();

export const quality = (s) => (EARLY_YEARS_CATEGORY.test(s.category ?? '') ? 8 : 0) + (s.photo ? 4 : 0) + (s.phone ? 2 : 0) + (s.rating ? 1 : 0);

/**
 * Many schools have two Google pins a few metres apart (typically one without a category and one
 * marked "Preschool", or "روضة"/"روضه" spellings). Same name within 350 m = same school: keep the
 * best-documented pin and fill its gaps from the others. `kmPerDegLng` depends on the latitude.
 */
export function mergeDuplicates(kept, kmPerDegLng = 97.1) {
  const distanceKm = (a, b) => Math.hypot((a.lat - b.lat) * 110.57, (a.lng - b.lng) * kmPerDegLng);
  const parent = kept.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const keys = kept.map((s) => new Set([normName(s.name), normName(s.nameAr)].filter(Boolean)));
  // Only pins in the same or a neighbouring ~1 km cell can be within 350 m of each other.
  const cells = new Map();
  kept.forEach((s, i) => {
    const key = `${Math.floor(s.lat * 100)},${Math.floor(s.lng * 100)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)).push(i);
  });
  for (let i = 0; i < kept.length; i++) {
    const cy = Math.floor(kept[i].lat * 100);
    const cx = Math.floor(kept[i].lng * 100);
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (const j of cells.get(`${y},${x}`) ?? []) {
          if (j > i && distanceKm(kept[i], kept[j]) <= 0.35 && [...keys[i]].some((k) => keys[j].has(k))) parent[root(j)] = root(i);
        }
      }
    }
  }
  const groups = Object.values(Object.groupBy(kept.map((s, i) => ({ s, i })), ({ i }) => root(i))).map((g) => g.map(({ s }) => s));
  let merged = 0;
  const schools = groups
    .map((group) => {
      if (group.length === 1) return group[0];
      merged += group.length - 1;
      const [best, ...rest] = [...group].sort((a, b) => quality(b) - quality(a));
      const latinName = [best, ...rest].map((s) => s.name).find((n) => /[A-Za-z]{3}/.test(n));
      const out = { ...best, name: latinName ?? best.name };
      for (const key of ['nameAr', 'area', 'address', 'phone', 'website', 'rating', 'photo']) out[key] ??= rest.find((s) => s[key])?.[key] ?? null;
      return out;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { schools, merged };
}
