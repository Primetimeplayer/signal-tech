// Use the public permalink even on a preview host or a campaign URL.
(() => {
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  if (!canonical) return;
  const { origin } = new URL(canonical);

  function addCopy(container, path) {
    if (!container) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-link';
    button.title = 'Copy link';
    button.setAttribute('aria-label', 'Copy link');
    button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/></svg><span role="status"></span>';
    const status = button.querySelector('span');
    let timer;
    button.addEventListener('click', async () => {
      const url = new URL(path(), origin).href;
      clearTimeout(timer);
      status.textContent = '';
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Copied';
        timer = setTimeout(() => { status.textContent = ''; }, 2000);
      } catch {
        window.prompt('Copy link', url);
      }
    });
    container.append(button);
  }

  addCopy(document.querySelector('.guide-back-row, .issue-page .page-head .page-actions'), () => canonical);
  for (const link of document.querySelectorAll('.guide-read, .issue-card .card-links a[href^="/issues/"]')) {
    addCopy(link.parentElement, () => link.pathname);
  }
  // Full-card links and their buttons must be siblings.
  for (const link of document.querySelectorAll('.archive-card, .guide-card-home, .guide-related a')) {
    const row = document.createElement('div');
    row.className = 'share-card';
    link.replaceWith(row);
    row.append(link);
    addCopy(row, () => link.pathname);
  }
  const issue = document.getElementById('signalRead');
  if (issue) addCopy(issue.parentElement, () => issue.dataset.permalink || issue.href);
})();
