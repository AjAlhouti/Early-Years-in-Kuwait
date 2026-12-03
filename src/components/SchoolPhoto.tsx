import { useEffect, useState, type ReactNode } from 'react';
import type { School } from '../lib/types';

/**
 * A school's photo. Next-phase countries still point at Google's own image links, which can stop
 * working: when one fails, `fallback` is shown instead.
 */
export function SchoolPhoto({ school, className, fallback = null }: { school: School; className?: string; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [school.id]);
  if (!school.photo || failed) return <>{fallback}</>;
  return <img src={school.photo} alt="" className={className} referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} />;
}
