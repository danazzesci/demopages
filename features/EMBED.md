# Embed the Features feed

Add this HTML where you want the latest Features to appear. The embed stays in sync with the main Features list and opens feature links in a new tab.

```html
<iframe
  src="https://danschaupner.com/features/embed/?limit=5"
  title="Dan Schaupner — Latest Features"
  width="100%"
  height="560"
  loading="lazy"
  style="display:block;border:0;border-radius:8px"
></iframe>
```

Or use the script widget to insert the same iframe:

```html
<script
  src="https://danschaupner.com/features/widget.js"
  data-limit="5"
  data-height="560"
  defer
></script>
```

`limit` selects 1–20 entries (default 5). Adjust the iframe height or `data-height` to fit your page; longer feeds scroll within the embed. The widget accepts heights of 240–1600 pixels.

Visitors use **Subscribe** in the embed to open [Features](https://danschaupner.com/features/), where they can enable browser notifications. Subscription prompts run on danschaupner.com, outside the iframe.

Feed readers and other integrations can use:

- [RSS feed](https://danschaupner.com/features/feed.xml)
- [JSON Feed](https://danschaupner.com/features/feed.json)
- [Embeddable feed page](https://danschaupner.com/features/embed/)

Sites with a Content Security Policy must allow `https://danschaupner.com` in `frame-src`; using the script option also requires it in `script-src`.
