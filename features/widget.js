(() => {
  'use strict';
  const script = document.currentScript;
  if (!script) return;
  const source = new URL('embed/', script.src);
  const requestedLimit = script.dataset.limit;
  if (requestedLimit && /^\d+$/.test(requestedLimit)) {
    source.searchParams.set('limit', String(Math.min(20, Math.max(1, Number(requestedLimit)))));
  }
  const requestedHeight = Number(script.dataset.height);
  const height = Number.isFinite(requestedHeight) && requestedHeight > 0
    ? Math.min(1600, Math.max(240, Math.round(requestedHeight))) : 560;
  const frame = document.createElement('iframe');
  frame.src = source.href;
  frame.title = 'Dan Schaupner — Latest Features';
  frame.loading = 'lazy';
  frame.width = '100%';
  frame.height = String(height);
  frame.style.display = 'block';
  frame.style.width = '100%';
  frame.style.border = '0';
  frame.style.borderRadius = '8px';
  script.insertAdjacentElement('afterend', frame);
})();
