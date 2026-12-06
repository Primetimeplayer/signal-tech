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
  let topic = 'all';

  function filterGuides() {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const card of cards) {
      const match = (topic === 'all' || card.dataset.guideTopic === topic)
        && words.every((word) => card.dataset.guideSearch.toLowerCase().includes(word));
      card.hidden = !match;
      if (match) count += 1;
    }
    empty.hidden = count > 0;
    clear.hidden = input.value.length === 0;
    status.textContent = `${count} ${count === 1 ? 'guide' : 'guides'}`;
  }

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
