#!/usr/bin/env python3
"""Build allowlisted Members and FA1A sites without changing their public sources."""
from __future__ import annotations

import argparse
from html import escape
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
import re
import sys
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
SUPABASE_ORIGIN = "https://mmxihcwpywptlazzpglg.supabase.co"
PUBLIC_ORIGIN = "https://danschaupner.com"
PREVIEW = PUBLIC_ORIGIN + "/assets/images/previews/home-sharp-v4.png"
PREVIEW_ALT = "Dan Schaupner — A site about AI, work, & digital transformation."
APPS = {
    "members": {
        "directory": "members",
        "origin": "https://members.danschaupner.com",
        "title": "Members · Dan Schaupner",
        "description": "Sign in to your Dan Schaupner member account and access approved resources and programs.",
        "entry": "portal.mjs",
        "files": ("style.css", "portal.mjs", "admin-panel.mjs", "auth-service.mjs", "page-utils.mjs"),
    },
    "fa1a": {
        "directory": "FA1A",
        "origin": "https://fa1a.danschaupner.com",
        "title": "FA1A · Superadmin · Dan Schaupner",
        "description": "Reserved administrative area for managing program access on danschaupner.com.",
        "entry": "admin.mjs",
        "files": ("style.css", "activity.css", "admin.mjs"),
    },
}
SHARED_FILES = {
    "config.js": "members/config.js",
    "vendor/supabase.mjs": "members/vendor/supabase.mjs",
    "vendor/SUPABASE-LICENSE": "members/vendor/SUPABASE-LICENSE",
    "vendor/THIRD-PARTY-NOTICES.txt": "members/vendor/THIRD-PARTY-NOTICES.txt",
    "assets/icons/dan-speaking-16.png": "assets/icons/dan-speaking-16.png",
    "assets/icons/dan-speaking-32.png": "assets/icons/dan-speaking-32.png",
    "favicon.ico": "favicon.ico",
}
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    f"connect-src {SUPABASE_ORIGIN}; font-src 'self'; object-src 'none'; "
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
)
# frame-ancestors is an HTTP-header directive; keep it out of the HTML meta policy.
META_CSP = CSP.replace("; frame-ancestors 'none'", "")
MODULE_IMPORT = re.compile(r"(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)[\"']([^\"']+)[\"']")
SECRET_LITERAL = re.compile(
    r"\b(?:sb_secret_[A-Za-z0-9_-]+|os_v2_app_[A-Za-z0-9_-]+|"
    r"sk-(?:proj-|ant-|svcacct-)?[A-Za-z0-9_-]{20,}|"
    r"(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16})\b"
    r"|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"
)


class BuildError(ValueError):
    """A source assumption or output boundary needs review before publication."""


class Tags(HTMLParser):
    def __init__(self, html: str):
        super().__init__(convert_charrefs=True)
        self.tags: list[tuple[str, dict[str, str | None]]] = []
        self.inline_script = False
        self.in_script = False
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        self.tags.append((tag, values))
        if tag == "script":
            self.in_script = True

    def handle_endtag(self, tag):
        if tag == "script":
            self.in_script = False

    def handle_data(self, data):
        if self.in_script and data.strip():
            self.inline_script = True


def require(condition: bool, message: str) -> None:
    if not condition:
        raise BuildError(message)


def source_bytes(root: Path, relative: str) -> bytes:
    source = root / relative
    require(source.is_file(), f"Missing allowlisted source: {relative}")
    require(not any(p.is_symlink() for p in (source, *source.parents)), f"Symlink source is not allowed: {relative}")
    require(source.resolve().is_relative_to(root.resolve()), f"Source leaves repository: {relative}")
    content = source.read_bytes()
    if source.suffix in {".html", ".js", ".mjs", ".css"}:
        require(not SECRET_LITERAL.search(content.decode("utf-8")), f"Possible private credential in allowlisted source: {relative}")
    return content


def validate_public_config(config: str) -> None:
    urls = re.findall(r"\bsupabaseUrl\s*:\s*['\"]([^'\"]+)['\"]", config)
    keys = re.findall(r"\bsupabasePublishableKey\s*:\s*['\"]([^'\"]+)['\"]", config)
    require(urls == [SUPABASE_ORIGIN], "members/config.js: Supabase origin changed; review the CSP and backend before building")
    require(len(keys) == 1 and re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", keys[0]) is not None,
            "members/config.js must contain one public sb_publishable_ key; private/service-role keys are forbidden")


def replace_once(text: str, old: str, new: str, label: str) -> str:
    require(text.count(old) == 1, f"{label}: expected one {old!r}; source changed")
    return text.replace(old, new, 1)


def metadata(app: dict) -> str:
    url = app["origin"] + "/"
    attributes = [
        ("name", "description", app["description"]),
        ("name", "referrer", "no-referrer"),
        ("name", "robots", "noindex,nofollow,noarchive"),
        ("http-equiv", "Content-Security-Policy", META_CSP),
        ("property", "og:type", "website"),
        ("property", "og:title", app["title"]),
        ("property", "og:description", app["description"]),
        ("property", "og:url", url),
        ("property", "og:image", PREVIEW),
        ("property", "og:image:type", "image/png"),
        ("property", "og:image:width", "1731"),
        ("property", "og:image:height", "909"),
        ("property", "og:image:alt", PREVIEW_ALT),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:title", app["title"]),
        ("name", "twitter:description", app["description"]),
        ("name", "twitter:url", url),
        ("name", "twitter:image", PREVIEW),
        ("name", "twitter:image:alt", PREVIEW_ALT),
    ]
    lines = [f'<title>{escape(app["title"])}</title>', f'<link rel="canonical" href="{url}">']
    lines.extend(f'<meta {kind}="{key}" content="{escape(value, quote=True)}">' for kind, key, value in attributes)
    return "\n".join(lines)


def rewrite_html(html: str, name: str) -> str:
    app = APPS[name]
    require(len(re.findall(r"<head\b", html, re.I)) == 1 and html.count("</head>") == 1,
            f"{app['directory']}/index.html: expected one head")
    require(len(re.findall(r"<title\b[^>]*>.*?</title>", html, re.I | re.S)) == 1,
            f"{app['directory']}/index.html: expected one title")
    tags = Tags(html)
    scripts = [attrs for tag, attrs in tags.tags if tag == "script"]
    require(len(scripts) == 1 and scripts[0].get("type") == "module"
            and re.fullmatch(re.escape(app["entry"]) + r"(?:\?[A-Za-z0-9_=&.%-]+)?", scripts[0].get("src") or "") is not None
            and not tags.inline_script,
            f"{app['directory']}/index.html: expected only the local {app['entry']} module")
    before, after = html.split("</head>", 1)
    before = re.sub(r"<title\b[^>]*>.*?</title>\s*", "", before, flags=re.I | re.S)

    def remove_metadata(match):
        tag, attrs = Tags(match.group()).tags[0]
        if tag == "link" and attrs.get("rel") == "canonical":
            return ""
        if tag == "meta":
            key = (attrs.get("name") or attrs.get("property") or "").lower()
            if key in {"description", "robots", "referrer"} or key.startswith(("og:", "twitter:")):
                return ""
            if (attrs.get("http-equiv") or "").lower() == "content-security-policy":
                return ""
        return match.group()

    before = re.sub(r"<(?:meta|link)\b[^>]*>", remove_metadata, before, flags=re.I)
    if name == "members":
        after = replace_once(after, 'href="/privacy/"', f'href="{PUBLIC_ORIGIN}/privacy/"', "Members privacy link")
        # Mobile CSS hides these breaks; keep word boundaries when they disappear.
        after = replace_once(after, "<h1>Ideas.<br>Connection.<br>Possibility.</h1>",
                             "<h1>Ideas. <br>Connection. <br>Possibility.</h1>", "Members responsive heading")
        for path in ("/assets/icons/dan-speaking-32.png?v=1", "/assets/icons/dan-speaking-16.png?v=1", "/favicon.ico?v=1"):
            require(before.count(f'href="{path}"') == 1, f"Members icon changed: {path}")
    else:
        require(after.count('href="/members/"') == 4, "FA1A member links changed; review cross-host navigation")
        after = after.replace('href="/members/"', 'href="https://members.danschaupner.com/"')
        before += '\n<link rel="icon" type="image/png" sizes="32x32" href="/assets/icons/dan-speaking-32.png?v=1">\n'
        before += '<link rel="icon" type="image/png" sizes="16x16" href="/assets/icons/dan-speaking-16.png?v=1">\n'
        before += '<link rel="shortcut icon" href="/favicon.ico?v=1">\n'
    entry = scripts[0]["src"]
    before = replace_once(before, f'src="{entry}"', 'src="bootstrap.mjs"', f"{name} bootstrap entry")
    after = replace_once(after, "<body>", "<body hidden>", f"{name} initial body")
    return before.rstrip() + "\n" + metadata(app) + "\n</head>" + after


def bootstrap(name: str, entry: str) -> bytes:
    app = APPS[name]
    # No SDK or application import is evaluated on preview, HTTP, or unrelated hosts.
    return f'''// Generated origin boundary; never transfer callback query strings or tokens.
const officialOrigin = '{app["origin"]}';
function officialAddress(message) {{
  const main = document.createElement('main');
  const title = document.createElement('h1');
  title.textContent = '{app["title"]}';
  const note = document.createElement('p');
  note.textContent = message;
  const link = document.createElement('a');
  link.href = officialOrigin + '/';
  link.textContent = officialOrigin + '/';
  main.append(title, note, link);
  document.body.replaceChildren(main);
  document.body.hidden = false;
}}
if (location.origin === officialOrigin) {{
  try {{
    await import('./{entry}');
    document.body.hidden = false;
  }} catch {{
    officialAddress('Sign-in is temporarily unavailable. Open the official address to try again.');
  }}
}} else {{
  officialAddress('Open this secure area at its official address.');
}}
'''.encode()


def not_found(name: str) -> bytes:
    app = APPS[name]
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
{metadata(app)}
</head><body><main><h1>Page not found</h1><p>Open the official address to continue.</p>
<a href="{app["origin"]}/">{app["origin"]}/</a></main></body></html>
'''.encode()


def local_path(reference: str, owner: str) -> str:
    url = urlsplit(reference)
    require(not url.scheme and not url.netloc, f"External executable/asset dependency in {owner}: {reference}")
    path = unquote(url.path)
    require("\\" not in path, f"Invalid asset path in {owner}: {reference}")
    parts = (PurePosixPath(owner).parent / path).parts if not path.startswith("/") else PurePosixPath(path.lstrip("/")).parts
    clean: list[str] = []
    for part in parts:
        if part == "..":
            require(bool(clean), f"Dependency leaves app bundle in {owner}: {reference}")
            clean.pop()
        elif part not in {".", ""}:
            clean.append(part)
    return "/".join(clean)


def validate_dependencies(files: dict[str, bytes]) -> None:
    for tag, attrs in Tags(files["index.html"].decode()).tags:
        resource = attrs.get("src") if tag in {"script", "img", "iframe", "source", "audio", "video"} else None
        if tag == "link" and attrs.get("rel") in {"stylesheet", "icon", "shortcut icon"}:
            resource = attrs.get("href")
        if resource:
            require(local_path(resource, "index.html") in files, f"Missing HTML dependency: {resource}")
    for path, content in files.items():
        if path.endswith((".mjs", ".js")) and not path.startswith("vendor/"):
            for reference in MODULE_IMPORT.findall(content.decode()):
                require(local_path(reference, path) in files, f"Missing module dependency in {path}: {reference}")
        if path.endswith(".css"):
            for reference in re.findall(r"url\(\s*['\"]?([^)'\"\s]+)", content.decode(), re.I):
                require(local_path(reference, path) in files, f"Missing CSS dependency in {path}: {reference}")


def headers(files: dict[str, bytes]) -> bytes:
    lines = [
        "/*", f"  Content-Security-Policy: {CSP}", "  Referrer-Policy: no-referrer",
        "  X-Content-Type-Options: nosniff", "  X-Frame-Options: DENY",
        "  Strict-Transport-Security: max-age=31536000",
        "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
        "  X-Robots-Tag: noindex, nofollow, noarchive", "", "/", "  Cache-Control: no-store",
        "", "/index.html", "  Cache-Control: no-store", "", "/404.html", "  Cache-Control: no-store",
    ]
    # Explicit asset paths avoid overlapping Cache-Control header rules.
    for path in sorted(set(files) - {"index.html", "404.html", "_headers"}):
        lines.extend(["", "/" + path, "  Cache-Control: no-cache, max-age=0, must-revalidate"])
    return ("\n".join(lines) + "\n").encode()


def bundle(name: str, root: Path = ROOT) -> dict[str, bytes]:
    app = APPS[name]
    files = {dest: source_bytes(root, source) for dest, source in SHARED_FILES.items()}
    validate_public_config(files["config.js"].decode())
    for path in app["files"]:
        files[path] = source_bytes(root, f"{app['directory']}/{path}")
    if name == "fa1a":
        script = files["admin.mjs"].decode()
        script = replace_once(script, "'../members/config.js'", "'./config.js'", "FA1A config import")
        script = replace_once(script, "'../members/vendor/supabase.mjs'", "'./vendor/supabase.mjs'", "FA1A SDK import")
        require("../members/" not in script, "Unexpected remaining cross-app FA1A dependency")
        files["admin.mjs"] = script.encode()
    original_html = source_bytes(root, f"{app['directory']}/index.html").decode()
    files["index.html"] = rewrite_html(original_html, name).encode()
    entry = next(attrs["src"] for tag, attrs in Tags(original_html).tags if tag == "script")
    files["bootstrap.mjs"] = bootstrap(name, entry)
    files["404.html"] = not_found(name)
    files["robots.txt"] = b"User-agent: *\nDisallow: /\n"
    validate_dependencies(files)
    files["_headers"] = headers(files)
    return files


def validate_destination(destination: Path, files: dict[str, bytes], root: Path) -> None:
    # There is deliberately no recursive deletion. Only known generated files may be overwritten.
    root = root.resolve()
    resolved = destination.resolve()
    if resolved.is_relative_to(root):
        require(resolved.is_relative_to(root / "dist"), "Output inside the repository must be under dist/")
    require(not root.is_relative_to(resolved), "Output cannot contain the source repository")
    require(not any(p.is_symlink() for p in (destination, *destination.parents)), f"Symlink output is not allowed: {destination}")
    if not destination.exists():
        return
    require(destination.is_dir(), f"Output is not a directory: {destination}")
    directories = {str(PurePosixPath(path).parent) for path in files}
    directories |= {str(parent) for path in files for parent in PurePosixPath(path).parents if str(parent) != "."}
    for path in destination.rglob("*"):
        relative = path.relative_to(destination).as_posix()
        require(not path.is_symlink(), f"Symlink output is not allowed: {path}")
        require((path.is_file() and relative in files) or (path.is_dir() and relative in directories),
                f"Refusing to overwrite output containing an unmanaged path: {path}")


def build(app: str = "all", output_dir: Path | None = None, root: Path = ROOT) -> list[Path]:
    require(app == "all" or app in APPS, f"Unknown app: {app}")
    output_dir = output_dir if output_dir is not None else root / "dist/cloudflare"
    output_dir = Path(output_dir).absolute()
    names = tuple(APPS) if app == "all" else (app,)
    generated = {name: bundle(name, root) for name in names}
    for name, files in generated.items():
        validate_destination(output_dir / name, files, root)
    destinations = []
    for name, files in generated.items():
        destination = output_dir / name
        for relative, content in sorted(files.items()):
            path = destination / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        destinations.append(destination)
    return destinations


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", choices=("members", "fa1a", "all"), default="all")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "dist/cloudflare",
                        help="Parent directory for the members/ and fa1a/ bundles (default: dist/cloudflare)")
    args = parser.parse_args()
    try:
        for destination in build(args.app, args.output_dir):
            print(f"Built {destination.name}: {destination}")
    except (BuildError, OSError, UnicodeError) as error:
        print(f"Cloudflare app build failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
