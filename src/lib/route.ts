/** Hash routes for the three dashboard views. Default (no or unknown hash) is Overview. */
import { useEffect, useState } from 'react';

export type View = 'overview' | 'market' | 'swing';

export function viewFromHash(hash: string): View {
  const h = hash.replace(/^#\/?/, '').toLowerCase();
  return h === 'market' || h === 'swing' ? h : 'overview';
}

/** Current view, following browser back/forward. Links use plain `#overview` / `#market` / `#swing` hrefs. */
export function useHashView(): View {
  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));
  useEffect(() => {
    const on = () => setView(viewFromHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return view;
}
