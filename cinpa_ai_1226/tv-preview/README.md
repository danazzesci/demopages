# CiNPA vintage television — local preview

Open http://127.0.0.1:8766/cinpa_ai_1226/tv-preview/ while the repository-root server is running:

    python3 -m http.server 8766 --bind 127.0.0.1

DanTV is now integrated immediately after slide 5 as slide 6, with the existing shared navigation bar. The standalone preview remains available. No commit or publication is part of this work.

The PNG, GIF and MP3 assets are byte-for-byte copies from `cinpa-tv-local-preview.zip`. The ZIP names the original television PNG `retro-tv.png`; it has not been regenerated or edited. The original image remains fully visible when off. The curved CRT mask and transparent knob hit areas use percentages of its original 1536 × 1024 dimensions.

Both knobs support pointer, touch, Enter and Space. The AudioContext is resumed from the knob gesture; decoded sounds run consecutively using their actual ended events. Missing/blocked audio falls back to short delays. Native YouTube controls remain available if autoplay is blocked, with an explanatory message below the TV. Network/embedding errors show a YouTube link. Internet access is required.

A 50 ms end watcher requests a pause 0.65 seconds before the reported duration. YouTube's cross-origin event/command latency means an exact final frame is not guaranteed. If an ended event arrives first, the player seeks just before the end and pauses. The visible result depends on YouTube's native overlays, captions and the video's own letterboxing.

Deactivating the slide, hiding the browser tab, or leaving the page cancels audio and resets playback. The deck calls `window.retroTVSlideChanged(visible)` on navigation. Returning stays switched off.

Validation performed:

- All four media assets compared byte-for-byte with ZIP contents; JavaScript syntax checked.
- State harness checks ended-event sound ordering, start-from-zero seek, hold, both knobs, repeat, leave/hidden reset and cancellation: run `node cinpa_ai_1226/tv-preview/check-state.cjs` from the repository root.
- Browser: original off appearance, curved player alignment, real YouTube playback (initial version started at 0:39; revised to start at 0:00), both knobs, repeat, and leave/return reset (original test control removed after validation).
- Revised end hold observed paused at 170.379 seconds of 170.501, with the last broadcast image still visible.
- Narrow 390 × 844 layout inspected; television proportions and knob placement retained.
- Audible quality and the brief GIF transition need user confirmation; system audio capture was unavailable. Autoplay succeeded in the test browser, so a blocked-autoplay case has not been manually reproduced.

This preview has no public deployment or social-platform verification. Share-preview requirements apply when publication is separately authorized.

Revision: play the full video from 0:00 and enlarge the TV approximately 12% within the frame.

Integration validation: browser confirmed DanTV at 06 / 21, shared navigation visible below the instruction, playback from 0:00, next-slide reset, and return in the off state. Fullscreen-specific spacing is included; the test browser did not enter native fullscreen.
