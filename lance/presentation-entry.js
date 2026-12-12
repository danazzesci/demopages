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
  let audioContext;
  let audioBuffer;
  let audioSource;
  const audioOffset = 1.10;
  const portraitCue = 3.44;
  const soundtrack = fetch('/lance/assets/presentation/special-intro.mp3').then(response => { if (!response.ok) throw new Error('The intro soundtrack could not be loaded.'); return response.arrayBuffer(); });
  const launch = document.createElement('button');
  launch.id = 'presentation-start';
  launch.type = 'button';
  launch.textContent = 'Start presentation with sound';
  launch.setAttribute('aria-describedby', 'presentation-start-status');
  launch.disabled = true;
  launch.style.cssText = 'position:fixed;z-index:3000;left:50%;top:50%;transform:translate(-50%,-50%);padding:14px 20px;border:1px solid #fff8e4aa;border-radius:8px;background:#30283e;color:#fff8e4;font:600 16px/1.3 Arial,sans-serif;box-shadow:0 5px 24px #0008;cursor:pointer';
  document.body.append(launch);
  const launchStatus = document.createElement('p');
  launchStatus.id = 'presentation-start-status';
  launchStatus.setAttribute('role', 'status');
  launchStatus.style.cssText = 'position:fixed;z-index:3000;left:50%;top:calc(50% + 42px);transform:translateX(-50%);margin:0;max-width:min(90vw,600px);color:#fff8e4;font:14px/1.4 Arial,sans-serif;text-align:center';
  document.body.append(launchStatus);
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
      if (audioContext.currentTime - startTime >= portraitCue) portrait.classList.add('portrait-visible');
      else portraitFrame = requestAnimationFrame(tick);
    };
    portraitFrame = requestAnimationFrame(tick);
  }
  async function start() {
    if (busy || stage.open) return;
    busy = true;
    launch.disabled = true;
    launchStatus.textContent = 'Enabling sound and loading the intro…';
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const resumed = audioContext.resume();
      const [bytes] = await Promise.all([soundtrack, resumed, portrait.decode().catch(() => {})]);
      if (!audioBuffer) audioBuffer = await audioContext.decodeAudioData(bytes.slice(0));
      if (audioContext.state !== 'running') throw new Error('The browser did not enable audio. Click to retry.');
      swirl.src = '/lance/assets/presentation/special-intro-timed.gif';
      await swirl.decode().catch(() => {});
      stage.showModal();
      stage.classList.add('presentation-entering');
      const start = origin();
      void ident.offsetWidth;
      ident.classList.add('ident-playing');
      audioSource = audioContext.createBufferSource();
      audioSource.buffer = audioBuffer;
      audioSource.connect(audioContext.destination);
      const startedAt = audioContext.currentTime;
      audioSource.start(startedAt, audioOffset);
      cuePortrait(startedAt);
      document.body.classList.add('presentation-mode');
      launchStatus.textContent = '';
      launch.textContent = 'Replay presentation with sound';
      await animate([start, expanded]);
      stage.classList.remove('presentation-entering');
      exit.focus({ preventScroll: true });
    } catch (error) {
      launchStatus.textContent = error.message || 'The intro sound could not start.';
      launch.textContent = 'Retry presentation with sound';
      launch.disabled = false;
    } finally { busy = false; }
  }
  async function close() {
    if (busy || !stage.open) return;
    busy = true;
    cancelAnimationFrame(portraitFrame);
    audioSource?.stop();
    audioSource = null;
    await animate([expanded, origin()]);
    stage.close();
    ident.classList.remove('ident-playing');
    swirl.removeAttribute('src');
    portrait.classList.remove('portrait-visible');
    document.body.classList.remove('presentation-mode');
    busy = false;
    launch.disabled = false;
    launch.focus({ preventScroll: true });
  }
  launch.addEventListener('click', start);
  exit.addEventListener('click', close);
  stage.addEventListener('cancel', event => { event.preventDefault(); close(); });
  function enableLaunchWhenReady() {
    if (!document.body.classList.contains('palette-ready')) { requestAnimationFrame(enableLaunchWhenReady); return; }
    launch.disabled = false;
  }
  enableLaunchWhenReady();
})();;