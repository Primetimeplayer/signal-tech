/* Guide discovery uses the published cards already in the document. */
(() => {
  const toolbar = document.querySelector('[data-guide-filters]');
  if (!toolbar) return;
  const cards = [...document.querySelectorAll('[data-guide-topic]')];
  const pills = [...toolbar.querySelectorAll('[data-topic-filter]')];
  const input = toolbar.querySelector('[data-guide-query]');
  const clear = toolbar.querySelector('[data-guide-clear]');
  const status = toolbar.querySelector('[data-guide-status]');
  const empty = document.querySelector('[data-guide-empty]');
  const bookmarks = useBookmarks('guide');
  const savedPill = toolbar.querySelector('[data-topic-filter="saved"]');
  let saved = bookmarks.read();
  let topic = 'all';

  for (const card of cards) {
    const link = card.querySelector('h2 a');
    const url = link.pathname;
    const title = link.textContent;
    card.dataset.guideUrl = url;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'guide-bookmark';
    button.innerHTML = bookmarks.icon;
    button.addEventListener('click', () => {
      if (saved[url]) delete saved[url];
      else saved[url] = { title, savedAt: new Date().toISOString() };
      bookmarks.write(saved);
      filterGuides();
      if (card.hidden) savedPill.focus({ preventScroll: true });
    });
    const read = card.querySelector('.guide-read');
    const actions = document.createElement('div');
    actions.className = 'guide-actions';
    read.replaceWith(actions);
    actions.append(read, button);
  }

  function filterGuides() {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let count = 0;
    let savedCount = 0;
    for (const card of cards) {
      const marked = !!saved[card.dataset.guideUrl];
      if (marked) savedCount++;
      const button = card.querySelector('.guide-bookmark');
      button.setAttribute('aria-pressed', String(marked));
      button.setAttribute('aria-label', (marked ? 'Unsave guide: ' : 'Save guide: ') + card.querySelector('h2').textContent);
      const match = (topic === 'all' || card.dataset.guideTopic === topic || (topic === 'saved' && marked))
        && words.every((word) => card.dataset.guideSearch.toLowerCase().includes(word));
      card.hidden = !match;
      if (match) count += 1;
    }
    savedPill.textContent = `Saved (${savedCount})`;
    empty.hidden = count > 0;
    empty.textContent = topic === 'saved' && !savedCount ? 'Bookmark a guide to find it here.' : 'No guides match your search.';
    clear.hidden = input.value.length === 0;
    status.textContent = `${count} ${count === 1 ? 'guide' : 'guides'}`;
  }

  bookmarks.subscribe(rows => { saved = rows; filterGuides(); });
  filterGuides();
  input.disabled = false;
  input.addEventListener('input', filterGuides);
  clear.addEventListener('click', () => {
    input.value = '';
    input.focus();
    filterGuides();
  });
  for (const pill of pills) {
    pill.disabled = false;
    pill.addEventListener('click', () => {
      topic = pill.dataset.topicFilter;
      for (const option of pills) option.setAttribute('aria-pressed', String(option === pill));
      filterGuides();
    });
  }
})();
