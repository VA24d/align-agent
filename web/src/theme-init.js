// Runs in <head>, before the first paint. va:theme is shared with the rest of the site.
document.documentElement.dataset.js = '';
try {
  const theme = localStorage.getItem('va:theme');
  if (theme === 'light' || theme === 'dark' || theme === 'neon') document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked: the page follows the system.
}
