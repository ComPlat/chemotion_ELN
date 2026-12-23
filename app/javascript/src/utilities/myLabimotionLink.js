const PAGE = 'labimotion';
const FINE_TUNE = 'fine_tune';

export const readMyLabimotionLink = (search) => {
  const params = new URLSearchParams(search);
  const page = params.get(PAGE);
  return page ? { page, fineTune: params.get(FINE_TUNE) || null } : null;
};

export const clearMyLabimotionLink = (loc = window.location, hist = window.history) => {
  const params = new URLSearchParams(loc.search);
  if (!params.has(PAGE)) return;

  params.delete(PAGE);
  params.delete(FINE_TUNE);
  const query = params.toString();
  hist.replaceState(hist.state, '', `${loc.pathname}${query ? `?${query}` : ''}${loc.hash}`);
};
