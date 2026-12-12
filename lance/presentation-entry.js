/* Link-only presentation entry: /presentation/ expands the homepage palette. */
(() => {
  if (location.pathname !== '/presentation/' && location.pathname !== '/presentation') return;
  const canvas = document.querySelector('#canvas');
  const stage = document.createElement('dialog');
  stage.id = 'presentation-stage';
  stage.setAttribute('aria-label', 'Dan Schaupner presentation');
  stage.innerHTML = '<div class="presentation-surface"><div class="presentation-ident" role="img" aria-label="A Dan Schaupner Presentation"><img class="presentation-swirl" alt="" aria-hidden="true"><svg class="presentation-title" viewBox="0 0 450 329" aria-hidden="true"><defs><filter id="ident-glow" x="-30%" y="-40%" width="160%" height="180%"><feGaussianBlur stdDeviation="4"/></filter></defs><g font-family="Arial, Helvetica, sans-serif" font-weight="300" text-anchor="middle"><g fill="#fff"><text x="225" y="80" font-size="46">A</text><text x="225" y="122" font-size="46" textLength="88" lengthAdjust="spacingAndGlyphs">DAN</text></g><text x="225" y="197" font-size="76" textLength="306" lengthAdjust="spacingAndGlyphs" fill="#ff00df" filter="url(#ident-glow)">SCHAUPNER</text><text x="225" y="197" font-size="76" textLength="306" lengthAdjust="spacingAndGlyphs" fill="#ff86f0">SCHAUPNER</text><text x="225" y="243" font-size="43" textLength="278" lengthAdjust="spacingAndGlyphs" fill="#fff">PRESENTATION</text></g></svg><img class="presentation-portrait" src="/lance/assets/presentation/dan-headshot.png" alt="Dan Schaupner"></div></div><span class="presentation-signature">danschaupner.com</span><button class="presentation-exit" type="button" aria-label="Exit presentation mode (Escape)">Exit presentation <span aria-hidden="true">Esc</span></button>';
  document.body.append(stage);
  const surface = stage.querySelector('.presentation-surface');
  const ident = stage.querySelector('.presentation-ident');
  const swirl = stage.querySelector('.presentation-swirl');
  const portrait = stage.querySelector('.presentation-portrait');
  const exit = stage.querySelector('.presentation-exit');
  let busy = false;
  let portraitFrame;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function origin() {
    const box = canvas.getBoundingClientRect();
    const frame = surface.getBoundingClientRect();
    return { transform: 'translate(' + (box.left - frame.left) + 'px,' + (box.top - frame.top) + 'px) scale(' + (box.width / frame.width) + ',' + (box.height / frame.height) + ')', borderRadius: '28px' };
  }
  const expanded = { transform: 'translate(0, 0) scale(1, 1)', borderRadius: '22px' };
  async function animate(frames) {
    const animation = surface.animate(frames, { duration: reducedMotion.matches ? 0 : (stage.classList.contains('presentation-entering') ? 3080 : 950), easing: 'cubic-bezier(.76, 0, .18, 1)', fill: 'both' });
    await animation.finished;
    animation.cancel();
  }
  function cuePortrait(startTime) {
    cancelAnimationFrame(portraitFrame);
    const tick = () => {
      if (!stage.open) return;
      if ((performance.now() - startTime) / 1000 >= 3.44) portrait.classList.add('portrait-visible');
      else portraitFrame = requestAnimationFrame(tick);
    };
    portraitFrame = requestAnimationFrame(tick);
  }
  async function start() {
    if (busy || stage.open) return;
    busy = true;
    try {
      swirl.src = '/lance/assets/presentation/special-intro-timed.gif';
      await Promise.all([portrait.decode().catch(() => {}), swirl.decode().catch(() => {})]);
      stage.showModal();
      stage.classList.add('presentation-entering');
      const start = origin();
      void ident.offsetWidth;
      ident.classList.add('ident-playing');
      cuePortrait(performance.now());
      document.body.classList.add('presentation-mode');
      await animate([start, expanded]);
      stage.classList.remove('presentation-entering');
      exit.focus({ preventScroll: true });
    } finally { busy = false; }
  }
  async function close() {
    if (busy || !stage.open) return;
    busy = true;
    cancelAnimationFrame(portraitFrame);
    await animate([expanded, origin()]);
    stage.close();
    ident.classList.remove('ident-playing');
    swirl.removeAttribute('src');
    portrait.classList.remove('portrait-visible');
    document.body.classList.remove('presentation-mode');
    busy = false;
    document.querySelector('#content h1')?.focus({ preventScroll: true });
  }
  exit.addEventListener('click', close);
  stage.addEventListener('cancel', event => { event.preventDefault(); close(); });
  function launchWhenReady() {
    if (!document.body.classList.contains('palette-ready')) { requestAnimationFrame(launchWhenReady); return; }
    requestAnimationFrame(() => requestAnimationFrame(start));
  }
  launchWhenReady();
})();