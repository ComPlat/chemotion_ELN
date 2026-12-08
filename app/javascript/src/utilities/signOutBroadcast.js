// A sign out in one tab ends the sign in in every tab of this browser. The tab that signs
// out writes a localStorage key; the browser fires a 'storage' event for that change in
// the other tabs only, never in the tab that wrote it, so a tab never answers its own
// sign out. The receiving tabs drop their login token and reload, without writing the key
// again.

export const SIGN_OUT_KEY = 'chemotion-sign-out';

// Tells the other tabs of this browser that the user signed out.
export const broadcastSignOut = () => {
  try {
    // a new value each time: writing the same value again fires no event
    localStorage.setItem(SIGN_OUT_KEY, `${Date.now()}-${Math.random()}`);
  } catch (e) {
    // storage unavailable (private mode quota, disabled storage): nothing to tell
  }
};

// Calls onSignOut when another tab of this browser signs out.
//
// @return {Function} removes the listener
export const listenForSignOut = (onSignOut) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }

  const listener = (event) => {
    if (event.key === SIGN_OUT_KEY && event.newValue) { onSignOut(); }
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
};
