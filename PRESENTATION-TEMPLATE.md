# Web Presentation Template

A reusable pattern for building practitioner-facing presentations on danschaupner.com. The CiNPA presentation at `/cinpa_ai_1226/` is the current working example. This template covers the deck itself—content, layout, responsive sizing, navigation, and the optional homepage expansion launcher.

## Presentation goals

- Make the main point of each slide understandable at a glance.
- Keep text and diagrams inside the presentation frame and above the navigation controls at every supported viewport size.
- Let the audience follow the presenter with visible slide count and familiar navigation.
- Preserve a stable standalone URL; make the homepage expansion a convenient second way to open the same deck.
- Use motion and audio only when they serve the presentation. The default launcher is silent.

## Deck structure and visual system

Start with a single HTML document at a stable path, such as `/your-talk/index.html`. Keep the slide markup, presentation controls, and deck navigation together so the count and controls derive from the actual slide collection.

Use the established palette and typography as a starting point:

- Plum photographic background, cream foreground, muted cream for supporting text, and gold as the accent.
- Helvetica Neue / Helvetica / Arial sans-serif typography.
- Light body weight; stronger medium-weight slide titles and section headings.
- Consistent border, corner radius, spacing, and footer signature.
- A title slide, section or agenda slides where useful, argument/evidence slides, practitioner response, conclusion, and sources as the story requires. Treat this as a narrative sequence, not a fixed slide count.

Give each slide one primary claim or task. Prefer a short declarative title, a concise subtitle when it adds context, and a diagram, comparison, short list, or a few evidence points. Use prose paragraphs only when a practitioner needs their detail to interpret the claim. Put supporting presenter narration in speaker notes instead of shrinking it into the slide.

Keep visual alignment deliberate:

- Use a common left edge for titles and their content on text-led slides.
- Center diagrams when their relationships are the focus; keep labels close to the objects they describe.
- Use columns for real comparisons or parallel work, with equal gutters and aligned headings.
- Keep diagrams and tables within the same content bounds as the title.
- Avoid all-caps section headers as a substitute for hierarchy, decorative frames around every item, and unrelated alignment changes from slide to slide.

## Authoring a slide

Use one section per slide. Give every section a unique label and connect its heading with `aria-labelledby`. A practical starting point:

```html
<section class="slide" data-label="Evidence and impact" aria-labelledby="slide-evidence">
  <h1 id="slide-evidence">State the slide’s main point</h1>
  <p class="lead">Add context only if the title needs it.</p>
  <div class="slide-content">
    <!-- Diagram, comparison, short list, or evidence -->
  </div>
  <aside class="notes">
    <strong>Speaker note:</strong> Add detail for the spoken explanation.
  </aside>
</section>
```

Use semantic headings, lists, tables, buttons, and links. Give diagrams accessible labels or a concise adjacent explanation. Add citations close to the claim they support and use descriptive link text. Keep source lists readable; if the list is long, make the list region scroll internally rather than force the entire slide past its safe area.

## Frame, scaling, and resizing

The current deck uses a fixed outer stage, an aspect-ratio constraint on landscape displays, CSS container units, and fluid `clamp()` values. Reuse the principles, then tune the actual slide content:

- Treat the framed stage as the available layout container (`container-type: size`). Size type and spacing relative to it with `cqw`, `cqh`, and `clamp(min, preferred, max)`.
- On landscape desktop displays, keep the presentation near 16:9, centered, and bounded by the viewport. Preserve visible space around the frame.
- Set `box-sizing: border-box`, `min-width: 0`, and `max-width: 100%` on slide content. For grids use `minmax(0, 1fr)`; prevent long words, URLs, or tables from forcing horizontal expansion.
- Hide horizontal overflow at the slide viewport. Allow vertical scrolling within a slide when its content is taller than the available safe area.
- Keep consistent top padding for the frame and enough bottom padding for the navigation bar. Use `justify-content: safe center` for slides that can fit vertically; use start alignment for dense slides so their heading is not pushed above the visible area.
- Add a short-height layout adjustment for laptop viewports. The current deck uses a height breakpoint near 740px to reduce excess spacing on desktop.
- At widths of 760px and below, switch to a page-flow layout: make the stage relative, stack columns, allow page/slide vertical scrolling, use readable mobile font clamps, and keep navigation fixed above the bottom edge.
- Keep fullscreen spacing consistent with framed mode. Do not depend on fullscreen being available; the deck should work inside the browser window.

Avoid fixing a whole slide to one pixel width or scaling its text with a transform. Let the stage and its contents resize together. Keep images and SVGs fluid, with intrinsic proportions and a maximum width of 100%. For content that must retain a diagram's geometry, use an SVG viewBox and scale the SVG within the content bounds.

## Typography and content density

Use fluid font sizes with minimum and maximum limits so projection remains legible without letting headings overwhelm the frame. The current deck's general scale is approximately:

- Main titles: `clamp(34px, 4.1cqw, 68px)`; reduce for longer titles.
- Secondary headings: `clamp(21px, 2cqw, 34px)`.
- Body text: `clamp(16px, 1.5cqw, 25px)` with a comfortable line height.
- Lead/subtitle: `clamp(20px, 2cqw, 33px)`.
- Source notes and labels: smaller, but not below a readable projection size.

These are reference values, not mandates. Titles should usually fit in one or two lines. Use shorter phrases, not smaller type, when a title becomes crowded. Keep each slide to a few short blocks; move nuance and qualifications into visible citations or speaker notes. Check the longest title and densest slide at both wide and short viewport sizes.

## Navigation and presentation controls

The current controls include Previous, progress, slide count, speaker notes, Fullscreen, and Next. Keep controls visible and outside the content's safe area. Give buttons descriptive accessible labels even when their visible symbol is an arrow or icon.

Retain the interaction model unless the new deck has a clear reason to change it:

- Previous / Next buttons move one slide and stop at the first and last slides.
- Left/Right arrows, Up/Down arrows, Page Up/Down, and Space move through slides.
- Home and End go to the first and last slides.
- N toggles speaker notes; F toggles fullscreen.
- Touch swipe changes slides with a clear gesture threshold.
- Ignore slide shortcuts while a link, button, or editable control has focus.
- Update the visible slide count, progress bar, notes, and browser title whenever the current slide changes.

Respect `prefers-reduced-motion` by disabling or minimizing transitions and animations. Keep essential meaning visible without animation.

## Homepage grow-and-expand launcher (optional)

The standalone deck is the source of truth. A homepage shortcut can open that same URL in an iframe and animate from the homepage canvas into the viewport.

For each deck, choose:

| Setting | Current CiNPA example | New deck |
| --- | --- | --- |
| Standalone URL | `/cinpa_ai_1226/` | `/your-talk/` |
| Homepage trigger | `#cinpa-ai` | `#your-talk` |
| Feature card | Defeating Cybersecurity Constraints with AI — Practitioner Presentation | Your title |
| Iframe URL | `/cinpa_ai_1226/?embedded=1` | `/your-talk/?embedded=1` |

Integration steps:

1. Add a feature card and modal iframe launcher in `lance/features.js`.
2. Animate the modal surface from the homepage `#canvas` bounds to the viewport; reverse on close. Use the site's established easing and duration, plus the reduced-motion setting.
3. Provide a visible Exit control and Escape support. When opened, move keyboard focus into the deck; when closed, return to the Features panel and restore focus.
4. Add the homepage hash to both route-exclusion lists in `lance/home.js` and map that hash to the deck's standalone URL in `sharingURL()`.
5. Bump the cache versions for `home.js` and `features.js` in all shell pages that load them: `index.html`, `share/index.html`, `about-this-page/index.html`, and `presentation/index.html`.
6. Keep `/presentation/` and its existing sound-enabled intro separate. This launcher does not use audio or require a sound prompt.

The homepage hash is only an in-page launcher. Use the standalone URL for sharing, canonical metadata, copied links, and documentation.

## Metadata and sources

The initial HTML for the standalone path must include one correct title, description, canonical URL, Open Graph metadata, Twitter card metadata, and the approved preview image. Keep the page-specific title and description. Do not rely on JavaScript to replace metadata after load. Keep the source register and each source hyperlink functional in the standalone deck and in the iframe.

## Review at realistic sizes

Before shipping a new deck, inspect it at:

- 16:9 desktop, around 1440 × 810.
- Short laptop viewport, around 1366 × 700.
- A narrow viewport at 760px or less.
- Fullscreen and browser-window mode.
- A viewport resize while a dense slide and a diagram slide are active.

Check that titles stay inside the top border, body content stays above navigation, no element creates horizontal scrolling, diagrams retain legible labels, source links work, navigation does not wrap at either end, keyboard focus and Escape work in the launcher, and no audio starts unexpectedly.

## Current implementation reference

- `cinpa_ai_1226/index.html` — complete slide markup, visual system, responsive rules, controls, navigation, speaker notes, and source register.
- `lance/features.js` — homepage feature card and optional silent grow-and-expand launcher.
- `lance/home.js` — homepage hash routing and stable share-path mapping.
- `PRESENTATION-TEMPLATE.md` — this reusable template.
