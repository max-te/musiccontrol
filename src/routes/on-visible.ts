/** Calls back whenever the page becomes visible again; returns the function that stops it. */
export function onVisible(win: Window, callback: () => void): () => void {
  const listener = () => {
    if (win.document.visibilityState === 'visible') callback();
  };
  win.document.addEventListener('visibilitychange', listener);
  return () => win.document.removeEventListener('visibilitychange', listener);
}
