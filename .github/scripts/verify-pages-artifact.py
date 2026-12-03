#!/usr/bin/env python3
"""Verifies the GitHub Pages artifact built by build-pages-artifact.sh.

Checks (any failure exits non-zero):
  1. No internal file is published (Markdown, _redirects, dot-files, .github/).
  2. Every published file is byte-identical to the tracked repository file.
  3. Every tracked public file is published (nothing silently dropped).
  4. Required files exist: CNAME (custom domain), robots.txt, sitemap, custom 404,
     Search Console verification file, favicons, shared CSS/JS, fonts and licences.
  5. Every sitemap URL resolves to a page in the artifact.
  6. Every legacy redirect stub (root *.html and stub folders) is present.
  7. Every same-site reference (href, src, srcset, CSS url()) in HTML resolves to a
     file in the artifact.

Usage: python3 .github/scripts/verify-pages-artifact.py [artifact-dir]   (default: _site)
"""
import filecmp
import os
import re
import subprocess
import sys
from urllib.parse import unquote, urlparse

SITE = sys.argv[1] if len(sys.argv) > 1 else "_site"
DOMAIN = "mmernaguide.info"
REQUIRED = [
    "CNAME", "robots.txt", "sitemap_index.xml", "404.html", "index.html",
    "googlef86a829b05d516d4.html", "favicon.ico", "favicon-32x32.png", "favicon-16x16.png",
    "apple-touch-icon.png", "typography.css", "cookie-consent.js", "copyright-year.js",
    "fonts/playfair-display-700-latin-v40.woff2", "fonts/poppins-400-latin-v24.woff2",
    "fonts/poppins-500-latin-v24.woff2", "fonts/poppins-600-latin-v24.woff2",
    "fonts/poppins-700-latin-v24.woff2", "fonts/OFL-PlayfairDisplay.txt", "fonts/OFL-Poppins.txt",
    "whatsapp-icon.svg",
]
errors = []

root = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=True).stdout.strip()
os.chdir(root)
tracked = subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout.decode().split("\0")
tracked = [t for t in tracked if t]

published = []
for dirpath, _, files in os.walk(SITE):
    for name in files:
        published.append(os.path.relpath(os.path.join(dirpath, name), SITE).replace(os.sep, "/"))
pub = set(published)


def internal(path):
    base = path.rsplit("/", 1)[-1]
    return path.endswith(".md") or path == "_redirects" or path.startswith(".github/") or base.startswith(".")


# 1. internal files absent
for p in published:
    if internal(p):
        errors.append(f"internal file published: {p}")

# 2. byte-identical
for p in published:
    if p not in tracked:
        errors.append(f"file not in the repository: {p}")
    elif not filecmp.cmp(os.path.join(SITE, p), p, shallow=False):
        errors.append(f"content differs from repository: {p}")

# 3. nothing public dropped
public_tracked = [t for t in tracked if not internal(t)]
for t in public_tracked:
    if t not in pub:
        errors.append(f"public file missing from artifact: {t}")

# 4. required files
for r in REQUIRED:
    if r not in pub:
        errors.append(f"required file missing: {r}")
if "CNAME" in pub and open(os.path.join(SITE, "CNAME")).read().strip() != DOMAIN:
    errors.append("CNAME does not contain the custom domain")


def resolve(path):
    """Maps a URL path to an artifact file the way GitHub Pages serves it."""
    path = unquote(path.split("#")[0].split("?")[0])
    if not path or path == "/":
        return "index.html" if "index.html" in pub else None
    rel = path.lstrip("/")
    if rel in pub:
        return rel
    if path.endswith("/") and rel + "index.html" in pub:
        return rel + "index.html"
    if rel + "/index.html" in pub:
        return rel + "/index.html"
    if rel + ".html" in pub:
        return rel + ".html"
    return None


# 5. sitemap URLs
sitemap = open(os.path.join(SITE, "sitemap_index.xml"), encoding="utf-8").read() if "sitemap_index.xml" in pub else ""
locs = re.findall(r"<loc>([^<]+)</loc>", sitemap)
for loc in locs:
    if not resolve(urlparse(loc).path):
        errors.append(f"sitemap URL has no page: {loc}")

# 6. legacy stubs
stubs = [t for t in tracked if re.fullmatch(r"[^/]+\.html", t)]
stub_dirs = [t for t in tracked if t.endswith("/index.html") and "http-equiv=\"refresh\"" in open(t, encoding="utf-8", errors="ignore").read()]
for s in stubs + stub_dirs:
    if s not in pub:
        errors.append(f"legacy page missing: {s}")

# 7. same-site references
ref_re = re.compile(r'''(?:href|src)\s*=\s*"([^"]+)"|srcset\s*=\s*"([^"]+)"|url\(\s*['"]?([^'")]+)['"]?\s*\)''', re.I)
missing_refs = {}
for p in published:
    if not p.endswith(".html"):
        continue
    html = open(os.path.join(SITE, p), encoding="utf-8", errors="ignore").read()
    html = re.sub(r"<script type=\"application/ld\+json\">.*?</script>", "", html, flags=re.S)
    for m in ref_re.finditer(html):
        values = [m.group(1)] if m.group(1) else [m.group(3)] if m.group(3) else [c.strip().split(" ")[0] for c in m.group(2).split(",")]
        for v in values:
            if not v or v.startswith(("#", "mailto:", "tel:", "data:", "javascript:")):
                continue
            u = urlparse(v)
            if u.scheme in ("http", "https") and u.netloc not in (DOMAIN, "www." + DOMAIN):
                continue
            if u.scheme and u.scheme not in ("http", "https"):
                continue
            path = u.path if (u.scheme or v.startswith("/")) else "/" + os.path.normpath(os.path.join(os.path.dirname(p), u.path)).replace(os.sep, "/")
            if not resolve(path):
                missing_refs.setdefault(path, set()).add(p)
for path, pages in sorted(missing_refs.items()):
    errors.append(f"unresolved same-site reference {path} (in {len(pages)} page(s), e.g. {sorted(pages)[0]})")

print(f"artifact files: {len(published)}; tracked public files: {len(public_tracked)}; "
      f"sitemap URLs: {len(locs)}; legacy root pages: {len(stubs)}; legacy stub folders: {len(stub_dirs)}")
if errors:
    print(f"{len(errors)} problem(s):")
    for e in errors:
        print("  - " + e)
    sys.exit(1)
print("All artifact checks passed.")
