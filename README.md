# demopages

## Presentation template

The reusable web presentation approach—including slide layout, responsive scaling, navigation, typography, metadata, and the optional homepage expansion launcher—is documented in [PRESENTATION-TEMPLATE.md](PRESENTATION-TEMPLATE.md).

## Browser notifications and link previews

Public content uses stable sharing paths with Open Graph and Twitter metadata in the initial HTML. The default preview is `/assets/images/previews/home-sharp-v4.png`; Wed Not Wet retains its lesson screenshot. Share `/features/` for the Features feed. Social services may cache older previews.

OneSignal Web SDK v16 is installed on the homepage, /lance/, /about/, /who-is-dan/, /speaking-topics/, /shared-articles/, and /reference-materials/. App ID: `a058ed41-75da-4806-9e43-73f90883f9a8`. Permission prompt timing and welcome messages are configured in OneSignal’s Typical Site dashboard. The root `OneSignalSDKWorker.js` must remain available for subscribed browsers. No API secret belongs in this repository.

After deploying, verify https://danschaupner.com/OneSignalSDKWorker.js, subscribe from a normal browser window, and send a test push to your own subscription in OneSignal. Production subscriptions cannot be validated on a local server against this production-domain app configuration. The web manifest supports adding the site to the Home Screen; iPhone/iPad visitors must open it from there to subscribe.

## Features feed

Edit `features/items.json` to add a feature. Give it a unique, permanent `id`, a bold-title-worthy `title`, a short `description`, its stable public `path`, and a `published` date in `YYYY-MM-DD` format. Dates are when the feature was posted to this list, which can differ from the destination's original publication date. The seven migrated entries retain their existing announcement dates.

Run `python3 scripts/build-features.py` to refresh the homepage data, sharing shells, RSS, and JSON Feed. The publishing workflow runs it automatically, so future additions need only change the source list and their content pages. It orders entries newest first and changes the data script's cache version when the list changes. Don't edit generated `lance/features-data.js`, `features/feed.json`, or `features/feed.xml` directly.

- Main view and browser subscription button: [Features](https://danschaupner.com/features/)
- [RSS](https://danschaupner.com/features/feed.xml) and [JSON Feed](https://danschaupner.com/features/feed.json)
- [Embeddable feed](https://danschaupner.com/features/embed/) and [iframe/script instructions](features/EMBED.md)

The homepage palette is shared by Features, `/share/`, the lesson and other homepage sharing routes. The builder synchronizes their bodies while retaining each page's metadata, including the Wed Not Wet preview exception. Celebrate's public path opens its entry and sound warning without playing automatically.

## Activate automatic browser updates

1. In the OneSignal app's **Settings → Keys & IDs**, obtain the app's API key. See [OneSignal keys and IDs](https://documentation.onesignal.com/docs/keys-and-ids).
2. In this repository's [Actions secrets settings](https://github.com/danazzesci/demopages/settings/secrets/actions), choose **New repository secret**. Name it `ONESIGNAL_REST_API_KEY` and save the key as its value. Keep it out of frontend files, commits, and chat.
3. After the first successful deployment establishes the baseline, adding a new feature ID and publishing on `main` creates its OneSignal browser update automatically. Existing entries, edits, reorderings, and hourly headline refreshes don't create announcements. The notification uses the feature title, description, and stable content path.
4. If the key is absent or a send fails, new updates remain pending. After fixing configuration, manually run **Publish homepage and refresh headlines** from Actions to retry. This sends pending new entries; review the pending list first if several have accumulated.

The `feature-notification-state` branch stores the durable baseline and delivery status. Preserve that branch and `tools/features/notification-baseline.json` to prevent duplicate announcements. Stable OneSignal idempotency keys also protect workflow retries. The workflow verifies the live feed, content's initial sharing metadata, and public preview image before sending. A OneSignal notification ID confirms creation, not receipt by every subscriber.

Check notification logic with `node --test tools/features/notify.test.mjs`. Preview pending messages without sending or changing state with `node tools/features/notify.mjs`. The migration itself sends no announcement. Only future new IDs are eligible under this automatic publishing integration; other announcements still require authorization.

Before declaring a deployment complete, verify the sharing paths and preview image return HTTP 200; inspect the initial metadata; check desktop/mobile palette and embed behavior in a browser; and test the exact public paths in LinkedIn Post Inspector. Source checks, browser checks, actual subscription delivery, and social preview verification are separate results.
