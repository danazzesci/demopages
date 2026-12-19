(() => {
  'use strict';
  const list = document.querySelector('#feed-items');
  const status = document.querySelector('#feed-status');
  const requestedLimit = new URLSearchParams(location.search).get('limit');
  const limit = requestedLimit && /^\d+$/.test(requestedLimit)
    ? Math.min(20, Math.max(1, Number(requestedLimit))) : 5;
  const formatter = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });

  function featureUrl(value) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      return url.origin === 'https://danschaupner.com' ? url.href : null;
    } catch {
      return null;
    }
  }

  function renderItem(item) {
    const row = document.createElement('li');
    row.className = 'feature-entry';
    const copy = document.createElement('div');
    copy.className = 'feature-copy';
    const heading = document.createElement('h2');
    const link = document.createElement('a');
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.title;
    heading.append(link);
    const summary = document.createElement('p');
    summary.textContent = item.summary || item.content_text || '';
    copy.append(heading, summary);
    const date = document.createElement('time');
    date.dateTime = item.date_published;
    date.textContent = formatter.format(new Date(item.date_published));
    row.append(copy, date);
    return row;
  }

  async function load() {
    try {
      const response = await fetch(new URL('../feed.json', location.href), {
        headers: { Accept: 'application/feed+json, application/json' }, cache: 'no-cache'
      });
      if (!response.ok) throw new Error('Feed unavailable');
      const feed = await response.json();
      if (!Array.isArray(feed.items)) throw new Error('Invalid feed');
      const items = feed.items
        .filter(item => item && typeof item.title === 'string' && featureUrl(item.url)
          && Number.isFinite(Date.parse(item.date_published)))
        .sort((a, b) => Date.parse(b.date_published) - Date.parse(a.date_published))
        .slice(0, limit);
      list.replaceChildren(...items.map(renderItem));
      list.hidden = false;
      status.textContent = items.length ? '' : 'New features will appear here when they are posted.';
      status.hidden = items.length > 0;
    } catch {
      status.replaceChildren('The feed is temporarily unavailable. ');
      const link = document.createElement('a');
      link.href = 'https://danschaupner.com/features/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Read all Features';
      status.append(link, '.');
    }
  }
  load();
})();
