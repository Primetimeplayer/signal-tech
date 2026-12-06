/* Interactions for the static Signal Weekly editions. */
(() => {
  const edition = document.getElementById('digestContent');
  if (!edition) return;
  const id = edition.dataset.digestId;
  const params = new URLSearchParams(location.search);
  const legacyEdition = [...edition.querySelectorAll('[data-edition-id]')]
    .find((link) => link.dataset.editionId === params.get('d'));
  if (legacyEdition) {
    params.delete('d');
    const url = new URL(legacyEdition.href);
    url.search = params;
    url.hash = location.hash;
    location.replace(url.href);
    return;
  }

  const share = document.getElementById('digestShare');
  const status = document.getElementById('digestShareStatus');
  const url = new URL(`/digests/${id}`, location.origin).href;
  const title = 'Signal Weekly · ' + edition.querySelector('time').textContent;
  share.hidden = false;
  share.addEventListener('click', async () => {
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Link copied';
      }
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Copy this link: ' + url;
    }
  });

  const dialog = document.getElementById('digestBrief');
  if (typeof dialog?.showModal === 'function') {
    let opener;
    dialog.addEventListener('close', () => opener?.focus());
    for (const trigger of edition.querySelectorAll('[data-open-brief]')) {
      trigger.hidden = false;
      trigger.addEventListener('click', () => {
        const card = trigger.closest('.edition-story');
        dialog.querySelector('#digestBriefTitle').textContent = card.querySelector('[data-brief-title]').textContent;
        dialog.querySelector('#digestBriefSource').textContent = card.querySelector('[data-brief-source]').textContent;
        dialog.querySelector('#digestBriefSummary').textContent = card.querySelector('[data-brief-summary]').textContent;
        dialog.querySelector('#digestBriefLink').href = card.querySelector('[data-brief-link]').href;
        opener = trigger;
        dialog.showModal();
      });
    }
  }

  if (params.has('tools')) {
    fetch(`/digests/${id}.json`)
      .then((response) => {
        if (!response.ok) throw new Error('Edition data unavailable');
        return response.json();
      })
      .then(({ markdown, thread }) => {
        const tools = document.createElement('details');
        tools.className = 'edition-tools';
        const label = document.createElement('summary');
        label.textContent = 'Publishing tools';
        const copy = (text, name) => {
          const button = document.createElement('button');
          button.className = 'publication-link';
          button.type = 'button';
          button.textContent = name;
          button.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(text);
              status.textContent = 'Copied';
            } catch {
              status.textContent = 'Copy unavailable in this browser';
            }
          });
          return button;
        };
        const items = (Array.isArray(thread) ? thread : []).map((item, index) => `${index + 1}/ ${item}`);
        const preview = document.createElement('pre');
        preview.textContent = items.join('\n\n');
        tools.append(label, copy(markdown, 'Copy as Markdown'), copy(preview.textContent, 'Copy thread'), preview);
        edition.querySelector('.edition-switcher').after(tools);
      })
      .catch(() => { status.textContent = 'Publishing tools unavailable'; });
  }
})();
