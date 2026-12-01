import { Navigate, useLocation } from 'react-router-dom';

/**
 * Eski manzillar (/money, /reports, /analytics/builder, /analytics/doctors,
 * /analytics/services) → yagona Analitika sahifasining tabi. Davr parametrlari
 * saqlanadi: eski `from`/`to` bo'lsa — "Oraliq", eski `preset` tashlanadi.
 */
export function AnalyticsTabRedirect({ tab }: { tab: string }) {
  const loc = useLocation();
  const sp = new URLSearchParams(loc.search);
  if (sp.get('from') && sp.get('to') && !sp.get('p')) sp.set('p', 'custom');
  sp.delete('preset');
  sp.set('tab', tab);
  return <Navigate to={`/analytics?${sp.toString()}`} replace />;
}
