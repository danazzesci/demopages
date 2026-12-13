# Homepage-to-presentation expansion template

Use this pattern when a presentation should open at presentation scale from the website while retaining its own standalone public URL. The current example is the CiNPA deck, **Defeating Cybersecurity Constraints with AI**.

## URL behavior

Keep two destinations for two purposes:

- **Homepage launch shortcut:** `https://danschaupner.com/#cinpa-ai` keeps the homepage loaded and opens the deck through the grow-and-expand transition.
- **Standalone presentation URL:** `https://danschaupner.com/cinpa_ai_1226/` opens the deck directly and remains its canonical, shareable URL.

The hash is an in-page launch trigger. Map it to the standalone path in the site's share-link code so copied links use the presentation's stable public URL.

## Interaction pattern

1. Add a feature entry in `lance/features.js` with a link to a unique homepage hash, such as `#new-talk`.
2. When that entry is selected, open a modal stage containing an iframe pointed at the standalone deck route. The homepage remains underneath.
3. Animate the stage from the homepage canvas bounds (`#canvas`) to the viewport using a transform and the existing easing curve. Reverse the animation on close.
4. Provide an on-screen Exit control and support Escape. Return the user to the Features panel after closing.
5. Respect reduced-motion preferences by disabling the transition.
6. Keep the launcher silent by default. It does not create an audio context, fetch a soundtrack, or require a sound-enabled launch button. If a future presentation intentionally needs audio, treat that as an explicit, separate interaction.

## Values to replace for the next presentation

| Setting | CiNPA example | Next presentation |
| --- | --- | --- |
| Standalone path | `/cinpa_ai_1226/` | `/your-deck/` |
| Homepage hash | `#cinpa-ai` | `#your-talk` |
| Feature title | Defeating Cybersecurity Constraints with AI — Practitioner Presentation | Your title |
| Iframe URL | `/cinpa_ai_1226/?embedded=1` | `/your-deck/?embedded=1` |
| Return destination | `#features` | `#features` |

## Integration checklist

- Create the standalone deck at its stable public path. Keep its title, description, canonical URL, Open Graph metadata, and preview image in the initial HTML. Do not make the homepage hash its canonical or distributed share URL.
- Add the feature card and launch handler in `lance/features.js`. Reuse the existing `cinpa-stage` / `cinpa-surface` expansion behavior, including its reverse transition, keyboard exit, iframe focus, and reduced-motion handling. Change the IDs/classes or factor the implementation into a helper if multiple presentations need to launch independently.
- In `lance/home.js`, map the new hash to the standalone public path in `sharingURL()` and add the hash to both route-exclusion lists so it is not interpreted as a slide number.
- Bump the `features.js` and `home.js` cache versions in each homepage shell that loads those files: `index.html`, `share/index.html`, `about-this-page/index.html`, and `presentation/index.html`.
- Leave `/presentation/` and its existing sound-enabled intro unchanged unless the request specifically includes that experience.
- Preserve the standalone deck's own navigation, sizing, accessibility, and direct-link behavior. The launcher is a presentation shell around the deck, not a replacement for it.

## Verification checklist

- Open the homepage hash in a fresh browser tab and confirm the deck expands from the canvas into presentation view.
- Select the Features card and confirm it launches the same presentation.
- Use Exit and Escape; confirm the page returns to Features and the launch can be repeated.
- Confirm the standalone URL still opens the deck directly and has the correct initial metadata.
- Check arrow-key navigation, viewport resizing, and the reduced-motion preference.
- Confirm that opening and using the deck produces no audio unless a future presentation explicitly adds a user-initiated audio path.

## Current implementation reference

The live CiNPA implementation is in:

- `lance/features.js` — feature card, modal iframe, grow/return animation, and silent launch.
- `lance/home.js` — hash routing and stable share-path mapping.
- `cinpa_ai_1226/index.html` — standalone presentation and page metadata.
