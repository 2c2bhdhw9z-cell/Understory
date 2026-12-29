/** Desktop background. mountWallpaper(el, { user }) → cleanup. */
export function mountWallpaper(el) {
  el.innerHTML = `
  <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
    <path d="M0 660C250 590 420 700 700 650s560-90 900 10v240H0Z" fill="var(--surface-2)"/>
    <path d="M0 760c300-80 520 40 820-10s500-60 780 0v150H0Z" fill="var(--surface-3)"/>
  </svg>`;
  return () => { el.innerHTML = ''; };
}
