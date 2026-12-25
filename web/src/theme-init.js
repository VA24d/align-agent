// Runs in <head>, before the first paint. va:theme is shared with the rest of the site.
(() => {
  const root = document.documentElement;
  root.dataset.js = '';
  const follow = () => {
    try {
      const theme = localStorage.getItem('va:theme');
      if (theme === 'light' || theme === 'dark' || theme === 'neon') root.dataset.theme = theme;
      else delete root.dataset.theme;
    } catch {
      // Storage is blocked: the page follows the system.
    }
  };
  follow();
  // On the site's own page the demo stands in a frame, without its own header and footer, and follows the site's theme.
  if (new URLSearchParams(location.search).has('embed')) {
    root.dataset.embed = '';
    addEventListener('storage', ({ key }) => key === 'va:theme' && follow());
  }
})();
