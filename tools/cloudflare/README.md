# Members and FA1A on Cloudflare Pages

This prepares two self-contained browser applications from the existing `demopages` repository. The public website remains on GitHub Pages. Both applications continue using the existing Supabase project, accounts, MFA factors, roles, and data.

| Application | Intended public address | Build command | Build output directory |
| --- | --- | --- | --- |
| Members | `https://members.danschaupner.com/` | `python3 scripts/build-cloudflare-apps.py --app members` | `dist/cloudflare/members` |
| FA1A | `https://fa1a.danschaupner.com/` | `python3 scripts/build-cloudflare-apps.py --app fa1a` | `dist/cloudflare/fa1a` |

## What this change prepares

- Bundles allowlisted app files, icons and the vendored Supabase client. FA1A gets its own configuration and SDK copy instead of importing executable code from the Members or public-site origin.
- Sets app-specific canonical/Open Graph/Twitter metadata, retaining the approved shared preview image at `https://danschaupner.com/assets/images/previews/home-sharp-v4.png`.
- Adds browser security headers and a local bootstrap that starts sign-in only on the application's exact HTTPS hostname. A `pages.dev`, preview, or other hostname displays a link to the official address without loading the sign-in application. It does not forward URL credentials.
- Prepares the exact FA1A hostname in the login function's CORS allowlist, preserving existing origins during the transition. The function change still needs an explicit Supabase deployment.
- Adds a validation workflow that runs on pull requests without deployment permissions or provider secrets.

This is an additive preparation step. It does not configure Cloudflare, DNS, Supabase Auth settings, or live Edge Functions, and it does not retire the old `/members/` and `/FA1A/` applications. The browser isolation migration is not complete until those old applications and sessions are retired.

## 1. Review and merge the preparation

Run the checks:

```sh
python3 -m unittest discover -s tests -p 'test_cloudflare_apps.py'
node --test tests/fa1a-login-origins.test.mjs
python3 scripts/build-cloudflare-apps.py --app all
```

Merge the preparation through a pull request into `main` before configuring production builds from `main`. Do not make the existing post-merge publishing job a required PR check. Once this new validation workflow has run successfully, its `Cloudflare app validation` check can be made required in the `main` ruleset.

No dependencies or private build-time environment variables are needed for these static bundles. The Supabase URL and publishable key remain public client configuration. Never enter a service-role key, Supabase secret key, provider API secret, or OneSignal sending key into these frontend builds.

## 2. Connect GitHub and create two Pages projects

In Cloudflare, open **Workers & Pages → Create application**, then choose **Continue to Pages / Get started** near the bottom and **Import an existing Git repository**. The primary create-application path may offer Workers; this configuration is specifically for Pages.

Authorize access only to `danazzesci/demopages`. Create two projects from that same repository; two additional GitHub repositories are not necessary.

For each project:

- Suggested names: `danschaupner-members` and `danschaupner-fa1a`. Names must be available; use the actual project name Cloudflare accepts.
- Production branch: **main**.
- Framework preset: **None**.
- Root directory: leave blank / repository root. Both builds use `scripts/`, and FA1A also packages selected `members/` dependencies.
- Build command and output directory: use the table above.
- Build environment: use Pages V3 and set `PYTHON_VERSION=3.13`. Optionally set `SKIP_DEPENDENCY_INSTALL=1`; the builder uses only Python's standard library.
- After creation, set **Settings → Build → Branch control → Preview branch: None** unless an explicit staging policy is established. Preview sites do not receive authentication redirect/CORS exceptions.

Recommended build watch paths:

| Project | Included paths |
| --- | --- |
| Members | `members/*`, `members/**`, `assets/icons/*`, `favicon.ico`, `scripts/build-cloudflare-apps.py` |
| FA1A | `FA1A/*`, `FA1A/**`, `members/config.js`, `members/vendor/*`, `members/vendor/**`, `assets/icons/*`, `favicon.ico`, `scripts/build-cloudflare-apps.py` |

Cloudflare otherwise rebuilds both projects for every repository change. Confirm the patterns in the current dashboard before saving.

The initial `pages.dev` deployment is a packaging/hosting check. Its hostname guard intentionally prevents sign-in. Test the actual application using the intended custom hostname after the following configuration.

## 3. Bind the two hostnames, then configure DNS

For each project, open **Custom domains → Set up a custom domain** and add its intended hostname. Do this before changing DNS.

At the existing authoritative DNS provider, add two CNAME records using the actual targets shown by Cloudflare:

| Type | Name | Target |
| --- | --- | --- |
| CNAME | `members` | `<actual-members-project>.pages.dev` |
| CNAME | `fa1a` | `<actual-fa1a-project>.pages.dev` |

Do not guess project targets and do not point these records at the public `danschaupner.com` host. The apex, `www`, and domain nameservers can stay as they are; hosting these subdomains on Pages does not require moving the whole domain to Cloudflare DNS. Keep the existing GitHub domain-verification TXT record. If a record for either subdomain already exists, inspect it before replacing it.

Wait for each custom domain and HTTPS certificate to become active. Verify HTTP is redirected to HTTPS. No DNS change has been made by this code change.

## 4. Configure Supabase for the new origins

Keep the existing project. No user/database migration or paid Supabase API custom-domain add-on is required.

- Deploy the reviewed `fa1a-login` function update that adds exactly `https://fa1a.danschaupner.com`. Do not add `*.pages.dev`, sibling domains, arbitrary origins, or a wildcard origin.
- Add the exact Members sign-in destination `https://members.danschaupner.com/` to Supabase's allowed application redirect URLs. Review the Site URL fallback and confirmation, invitation, resend and password-reset templates so new links use Members.
- Keep the existing Supabase Auth provider callback (`https://mmxihcwpywptlazzpglg.supabase.co/auth/v1/callback`) for providers using this project. The app's post-login destination and the provider's callback are different settings. Review provider-specific authorized JavaScript origins where applicable.
- Preserve backend role, entitlement, MFA and database-policy enforcement. A hostname guard and CORS do not replace authorization.
- The frontend references an `invite-member` function that was not present in the previously inspected deployed-function listing. Confirm its deployment/configuration before declaring invitations tested; do not create or replace it as an incidental part of this migration.

## 5. Verify the new applications before retiring the old routes

Check both custom hosts:

- Initial HTML returns 200 and has the app's correct title/canonical/OG URL, exactly one approved `og:image`, and complete Twitter/preview metadata. The shared preview image must be publicly accessible.
- The intended standalone layout works on desktop and mobile. Local modules and assets load from the app's own host; no authentication SDK is imported from the public demos' origin.
- Real production responses contain the generated CSP (including `frame-ancestors 'none'`), no-referrer policy, nosniff, anti-framing and host-scoped HSTS headers. Locally simulating `_headers` is not proof Cloudflare served them.
- Members: sign-in, existing MFA, sign-up confirmation where enabled, invitations, resend, recovery, Google/Microsoft/provider flows actually offered, role restrictions, logout and reload behavior.
- FA1A: username/password, MFA, approved administrator access, rejection of non-admin accounts, inactivity/lock behavior, logout and refresh.
- Sessions created on one application are not accessible from another origin or a public demo. Do not copy tokens into redirect URLs or parent-domain cookies.
- Test the exact sharing URLs in LinkedIn Post Inspector and report source, browser, and observed platform-preview results separately. Until seen, social cards remain unverified.

## 6. Perform a separate controlled cutover

Only after both custom hosts pass the above checks:

1. Retire the old authenticated implementations at `/members/` and `/FA1A/` and replace them with fixed-destination migration pages/redirects. Preserve navigation to the intended new host, not authentication query strings or fragments.
2. Sign out/clean old-origin browser storage using each original client and storage adapter. The new subdomains cannot erase storage on `danschaupner.com`. A redirect alone does not clear it. Users should sign in afresh on the new hosts.
3. Choose any server-side session-revocation policy explicitly. In this shared Supabase project, global sign-out affects that user's sessions across applications/devices; it cannot be assumed to target only sessions created on the old website. Existing access tokens may remain valid until expiry. Browsers that never return cannot be cleaned by a retirement page.
4. Handle in-flight old email/OAuth links by restarting sign-in or issuing fresh links. Do not transfer old-origin PKCE verifiers or bearer tokens between domains.
5. Remove old production origins and obsolete application redirect URLs after the transition has been verified. Keep only intentionally supported development entries.
6. Review Members' existing delegated administration panel: moving the FA1A superadmin app does not move every administration feature out of Members. Preserve the intended role boundaries, or make a separately reviewed move.

Record the deployment revisions and previous Auth/DNS values for rollback. Do not weaken authentication, add wildcard redirects, or send announcements as part of this preparation.

## Current provider references

- [Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/)
- [Multiple Pages projects from one repository](https://developers.cloudflare.com/pages/configuration/monorepos/)
- [Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)
- [Pages custom domains and external DNS](https://developers.cloudflare.com/pages/configuration/custom-domains/)
- [Static security headers](https://developers.cloudflare.com/pages/configuration/headers/)
- [Supabase application redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
- [Supabase sign-out behavior](https://supabase.com/docs/guides/auth/signout)
