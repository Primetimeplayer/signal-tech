// Keep legacy story keys and notes intact. Guide saves stay local to this browser.
function useBookmarks(type) {
  const key = type === 'feed' ? 'signal-saved' : 'signal-saved-guides';
  const browser = typeof window !== 'undefined' ? window : null;
  let memory = {};
  function read() {
    try {
      const rows = JSON.parse(browser.localStorage.getItem(key) || '{}');
      if (rows && typeof rows === 'object' && !Array.isArray(rows)) {
        memory = Object.fromEntries(Object.entries(rows).filter(([url, row]) =>
          row && typeof row === 'object' && (type === 'feed' ? /^https?:\/\//i.test(url) : /^\/blog\/[\w-]+$/.test(url))));
      }
    } catch { /* Storage can be blocked or unavailable during server rendering. */ }
    return memory;
  }
  function write(rows) {
    memory = Object.fromEntries(Object.entries(rows).map(([url, row]) =>
      [url, { ...row, id: url, type, url }]));
    try { browser.localStorage.setItem(key, JSON.stringify(memory)); }
    catch { /* Keep this tab usable when storage is disabled. */ }
  }
  function subscribe(refresh) {
    browser?.addEventListener('storage', event => {
      if (event.key === key || event.key === null) refresh(read());
    });
    browser?.addEventListener('pageshow', event => {
      if (event.persisted) refresh(read());
    });
  }
  const icon = '<svg class="save-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>';
  return { read, write, subscribe, icon };
}
