"""Offline publication-boundary checks for the generated Cloudflare applications."""
from html.parser import HTMLParser
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("cloudflare_apps", ROOT / "scripts/build-cloudflare-apps.py")
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)
COMMON = {
    "config.js", "vendor/supabase.mjs", "vendor/SUPABASE-LICENSE", "vendor/THIRD-PARTY-NOTICES.txt",
    "assets/icons/dan-speaking-16.png", "assets/icons/dan-speaking-32.png", "favicon.ico",
    "index.html", "404.html", "bootstrap.mjs", "_headers", "robots.txt",
}
EXPECTED = {
    "members": COMMON | {"style.css", "portal.mjs", "admin-panel.mjs", "auth-service.mjs", "page-utils.mjs"},
    "fa1a": COMMON | {"style.css", "activity.css", "admin.mjs"},
}


class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.tags = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


def snapshot(directory):
    return {p.relative_to(directory).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in directory.rglob("*") if p.is_file()}


def header_rules(text):
    rules = {}
    current = None
    for line in text.splitlines():
        if not line.strip():
            continue
        if not line.startswith(" "):
            current = line
            rules[current] = {}
        else:
            name, value = line.strip().split(":", 1)
            rules[current][name.lower()] = value.strip()
    return rules


class CloudflareAppsTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="cloudflare-app-test-")
        self.base = Path(self.temporary.name).resolve()
        self.output = self.base / "output"
        self.addCleanup(self.temporary.cleanup)

    def build(self, app="all"):
        return builder.build(app, self.output)

    def fixture(self):
        root = self.base / "source"
        sources = set(builder.SHARED_FILES.values())
        for app in builder.APPS.values():
            sources |= {f"{app['directory']}/{p}" for p in (*app["files"], "index.html")}
        for source in sources:
            path = root / source
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / source, path)
        return root

    def test_exact_artifact_boundary_and_original_sources_unchanged(self):
        before = {name: snapshot(ROOT / name) for name in ("members", "FA1A", "assets/icons")}
        self.build()
        for app, expected in EXPECTED.items():
            actual = set(snapshot(self.output / app))
            self.assertEqual(actual, expected)
            self.assertFalse(any(Path(p).suffix in {".sql", ".env", ".ts", ".py"} for p in actual))
            self.assertNotIn("app.mjs", actual)
            self.assertNotIn("OneSignalSDKWorker.js", actual)
        self.assertEqual(before, {name: snapshot(ROOT / name) for name in before})

    def test_unallowlisted_files_are_never_copied(self):
        root = self.fixture()
        for relative in ("members/.env", "members/not-public.sql", "FA1A/not-public.json", "index.html"):
            (root / relative).write_text("private fixture content")
        builder.build(output_dir=self.output, root=root)
        for app, expected in EXPECTED.items():
            self.assertEqual(set(snapshot(self.output / app)), expected)

    def test_metadata_is_exact_and_standalone_forms_are_preserved(self):
        self.build()
        for name, title in (("members", "Members · Dan Schaupner"), ("fa1a", "FA1A · Superadmin · Dan Schaupner")):
            directory = self.output / name
            html = (directory / "index.html").read_text()
            tags = Document(html).tags
            values = {}
            for tag, attrs in tags:
                if tag == "meta":
                    key = attrs.get("name") or attrs.get("property") or attrs.get("http-equiv")
                    values.setdefault(key, []).append(attrs.get("content"))
            url = f"https://{name}.danschaupner.com/"
            canonicals = [attrs["href"] for tag, attrs in tags if tag == "link" and attrs.get("rel") == "canonical"]
            self.assertEqual(canonicals, [url])
            self.assertIn(f"<title>{title}</title>", html)
            for key, value in {
                "og:url": url, "twitter:url": url, "og:title": title, "twitter:title": title,
                "og:image": builder.PREVIEW, "twitter:image": builder.PREVIEW,
                "og:image:type": "image/png", "og:image:width": "1731", "og:image:height": "909",
                "og:image:alt": builder.PREVIEW_ALT, "twitter:image:alt": builder.PREVIEW_ALT,
                "twitter:card": "summary_large_image", "robots": "noindex,nofollow,noarchive",
                "referrer": "no-referrer", "Content-Security-Policy": builder.META_CSP,
            }.items():
                self.assertEqual(values.get(key), [value], key)
            self.assertEqual(values["description"], values["og:description"])
            self.assertEqual(values["description"], values["twitter:description"])
            source = (ROOT / ("members" if name == "members" else "FA1A") / "index.html").read_text()
            # Preserve all controls and element identities; the app keeps its existing standalone UI.
            controls = lambda text: [(tag, attrs) for tag, attrs in Document(text).tags if tag in {"input", "select", "textarea", "button", "form"}]
            self.assertEqual(controls(html), controls(source))
            self.assertIn("<body hidden>", html)

    def test_executable_and_asset_dependencies_are_local_and_present(self):
        self.build()
        for app in EXPECTED:
            directory = self.output / app
            for tag, attrs in Document((directory / "index.html").read_text()).tags:
                reference = attrs.get("src")
                if tag == "link" and attrs.get("rel") in {"stylesheet", "icon", "shortcut icon"}:
                    reference = attrs.get("href")
                if not reference:
                    continue
                url = urlsplit(reference)
                self.assertFalse(url.scheme or url.netloc, reference)
                self.assertTrue((directory / unquote(url.path).lstrip("/")).is_file(), reference)
            for module in directory.glob("*.mjs"):
                imports = re.findall(r"(?:\bfrom\s+|\bimport\s*\(\s*)['\"]([^'\"]+)['\"]", module.read_text())
                for reference in imports:
                    url = urlsplit(reference)
                    self.assertFalse(url.scheme or url.netloc, reference)
                    resolved = (module.parent / unquote(url.path)).resolve()
                    self.assertTrue(resolved.is_relative_to(directory.resolve()), reference)
                    self.assertTrue(resolved.is_file(), reference)
            scripts = [attrs for tag, attrs in Document((directory / "index.html").read_text()).tags if tag == "script"]
            self.assertEqual(scripts, [{"type": "module", "src": "bootstrap.mjs"}])

    def test_fa1a_imports_and_cross_host_links_are_rewritten(self):
        self.build()
        generated = (self.output / "fa1a/admin.mjs").read_text()
        source = (ROOT / "FA1A/admin.mjs").read_text()
        self.assertEqual(generated, source.replace("'../members/config.js'", "'./config.js'")
                         .replace("'../members/vendor/supabase.mjs'", "'./vendor/supabase.mjs'"))
        self.assertNotIn("../members/", generated)
        links = [attrs.get("href") for tag, attrs in Document((self.output / "fa1a/index.html").read_text()).tags if tag == "a"]
        self.assertEqual(links, ["https://members.danschaupner.com/"] * 4)
        members = (self.output / "members/index.html").read_text()
        self.assertIn('href="https://danschaupner.com/privacy/"', members)
        self.assertNotIn('href="/privacy/"', members)
        for app in EXPECTED:
            self.assertEqual((self.output / app / "config.js").read_bytes(), (ROOT / "members/config.js").read_bytes())
            self.assertEqual((self.output / app / "vendor/supabase.mjs").read_bytes(), (ROOT / "members/vendor/supabase.mjs").read_bytes())

    def test_headers_apply_security_and_separate_html_asset_caching(self):
        self.build()
        for app in EXPECTED:
            rules = header_rules((self.output / app / "_headers").read_text())
            security = rules["/*"]
            policy = {part.strip().split(" ", 1)[0]: part.strip().split(" ", 1)[1:]
                      for part in security["content-security-policy"].split(";")}
            self.assertEqual(policy["script-src"], ["'self'"])
            self.assertEqual(policy["style-src"], ["'self'"])
            self.assertEqual(policy["connect-src"], [builder.SUPABASE_ORIGIN])
            for directive in ("default-src", "object-src", "base-uri", "frame-ancestors"):
                self.assertEqual(policy[directive], ["'none'"])
            self.assertNotIn("unsafe-", security["content-security-policy"])
            self.assertEqual(security["referrer-policy"], "no-referrer")
            self.assertEqual(security["x-content-type-options"], "nosniff")
            self.assertEqual(security["x-frame-options"], "DENY")
            self.assertEqual(security["strict-transport-security"], "max-age=31536000")
            self.assertIn("noindex", security["x-robots-tag"])
            for path in ("/", "/index.html", "/404.html"):
                self.assertEqual(rules[path]["cache-control"], "no-store")
            for path in EXPECTED[app] - {"index.html", "404.html", "_headers"}:
                self.assertEqual(rules["/" + path]["cache-control"], "no-cache, max-age=0, must-revalidate")
            self.assertEqual((self.output / app / "robots.txt").read_text(), "User-agent: *\nDisallow: /\n")

    def test_real_404_has_no_app_import_or_credential_form(self):
        self.build()
        for app in EXPECTED:
            html = (self.output / app / "404.html").read_text()
            tags = Document(html).tags
            self.assertIn("Page not found", html)
            self.assertFalse(any(tag in {"script", "input", "form", "iframe"} for tag, _ in tags))
            self.assertIn(f'href="https://{app}.danschaupner.com/"', html)

    @unittest.skipUnless(shutil.which("node"), "Node is needed only for executing the generated JavaScript origin guard")
    def test_origin_guard_executes_app_only_on_its_official_https_origin(self):
        self.build()
        runner = r'''
const fs = require('node:fs'); const vm = require('node:vm');
(async () => {
 const results=[];
 const source=fs.readFileSync(process.argv[1],'utf8');
 for(const origin of JSON.parse(process.argv[2])) {
  const imports=[]; let replaced=[];
  const document={body:{hidden:true,replaceChildren(...children){replaced=children;}},createElement(tag){return {tag,children:[],append(...children){this.children.push(...children);}};}};
  const context=vm.createContext({document,location:{origin,search:'?code=private-marker',hash:'#access_token=private-marker'}});
  const module=new vm.SourceTextModule(source,{context,importModuleDynamically:async specifier=>{
   imports.push(specifier); const stub=new vm.SyntheticModule([],function(){},{context});
   await stub.link(()=>{}); await stub.evaluate(); return stub;
  }});
  await module.link(()=>{throw Error('No static imports allowed');}); await module.evaluate();
  results.push({origin,imports,hidden:document.body.hidden,replaced});
 }
 process.stdout.write(JSON.stringify(results));
})().catch(error=>{console.error(error);process.exitCode=1;});
'''
        for app, entry in (("members", "portal.mjs"), ("fa1a", "admin.mjs")):
            official = f"https://{app}.danschaupner.com"
            origins = [official, "https://example.pages.dev", "https://preview.example.pages.dev", "http://" + urlsplit(official).netloc,
                       "https://danschaupner.com", "https://other.danschaupner.com", official + ".example"]
            result = subprocess.run(["node", "--experimental-vm-modules", "-e", runner,
                                     str(self.output / app / "bootstrap.mjs"), json.dumps(origins)],
                                    capture_output=True, text=True, check=True)
            outputs = json.loads(result.stdout)
            self.assertEqual(len(outputs[0]["imports"]), 1)
            self.assertTrue(outputs[0]["imports"][0].startswith("./" + entry))
            self.assertEqual(outputs[0]["replaced"], [])
            for blocked in outputs[1:]:
                self.assertEqual(blocked["imports"], [], blocked["origin"])
                self.assertFalse(blocked["hidden"])
                serialized = json.dumps(blocked["replaced"])
                self.assertNotIn("private-marker", serialized)
                self.assertNotIn("pages.dev", serialized)
                self.assertNotIn("input", serialized)
                link = blocked["replaced"][0]["children"][-1]
                self.assertEqual(link["href"], official + "/")

    def test_build_is_deterministic_and_app_selection_is_isolated(self):
        self.build("members")
        self.assertFalse((self.output / "fa1a").exists())
        before = snapshot(self.output)
        self.build("members")
        self.assertEqual(snapshot(self.output), before)
        self.build("fa1a")
        self.assertEqual(snapshot(self.output / "members"), {p.removeprefix("members/"): v for p, v in before.items()})
        both = snapshot(self.output)
        self.build()
        self.assertEqual(snapshot(self.output), both)

    def test_cli_selection_and_default_output_location(self):
        subprocess.run(["python3", str(ROOT / "scripts/build-cloudflare-apps.py"), "--app", "fa1a", "--output-dir", str(self.output)],
                       capture_output=True, text=True, check=True)
        self.assertTrue((self.output / "fa1a/index.html").is_file())
        self.assertFalse((self.output / "members").exists())
        root = self.fixture()
        self.assertEqual(builder.build(root=root), [root / "dist/cloudflare/members", root / "dist/cloudflare/fa1a"])

    def test_changed_source_entry_or_cross_host_dependency_fails_before_writes(self):
        root = self.fixture()
        path = root / "members/index.html"
        path.write_text(path.read_text().replace("</head>", '<script src="https://example.com/remote.js"></script></head>'))
        with self.assertRaisesRegex(builder.BuildError, "expected only the local"):
            builder.build(output_dir=self.output, root=root)
        self.assertFalse(self.output.exists())

    def test_missing_source_and_private_key_are_rejected_clearly(self):
        root = self.fixture()
        path = root / "members/config.js"
        path.write_text(path.read_text().replace("sb_publishable_", "sb_secret_"))
        with self.assertRaisesRegex(builder.BuildError, "private credential"):
            builder.build(output_dir=self.output, root=root)
        self.assertFalse(self.output.exists())
        path.unlink()
        with self.assertRaisesRegex(builder.BuildError, "Missing allowlisted source: members/config.js"):
            builder.build(output_dir=self.output, root=root)

    def test_output_safety_refuses_source_paths_unmanaged_files_and_symlinks(self):
        root = self.fixture()
        before = snapshot(root)
        with self.assertRaisesRegex(builder.BuildError, "under dist"):
            builder.build(output_dir=root, root=root)
        self.assertEqual(snapshot(root), before)
        self.build()
        personal = self.output / "members/personal.txt"
        personal.write_text("leave this alone")
        outputs = snapshot(self.output)
        with self.assertRaisesRegex(builder.BuildError, "unmanaged path"):
            self.build()
        self.assertEqual(snapshot(self.output), outputs)
        personal.unlink()
        victim = self.base / "outside.txt"
        victim.write_text("leave this alone")
        path = self.output / "members/config.js"
        path.unlink()
        path.symlink_to(victim)
        with self.assertRaisesRegex(builder.BuildError, "Symlink output"):
            self.build()
        self.assertEqual(victim.read_text(), "leave this alone")


if __name__ == "__main__":
    unittest.main()
