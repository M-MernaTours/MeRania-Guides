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
  9. Every canonical page has exactly one language switch (.mr-lang-switch) in the main
     navigation that links to its hreflang partner (or /es/ for unpaired English pages).

Usage: python3 .github/scripts/verify-pages-artifact.py [artifact-dir]   (default: _site)
"""
import filecmp
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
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

# 8. Spanish expansion verification (CL-03: active whenever any Spanish release file is present;
#    preserves English-only baseline behavior cleanly when no Spanish files exist)
ES_REQUIRED = [
    "sitemap-es.xml",
    "es/assets/es-common.js",
    "es/assets/es-overrides.css",
    "es/assets/cookie-consent-es.js",
]
es_pub_files = [p for p in published if p.startswith("es/") or p == "sitemap-es.xml"]
es_html_pages = sorted(p for p in published if p.startswith("es/") and p.endswith("/index.html"))
es_sitemap_urls_count = 0
es_pairs_count = 0

robots_txt = open(os.path.join(SITE, "robots.txt"), encoding="utf-8", errors="ignore").read() if "robots.txt" in pub else ""
declares_es_sitemap = bool(re.search(rf"^[ \t]*Sitemap:[ \t]*https://{re.escape(DOMAIN)}/sitemap-es\.xml[ \t]*(?:#[^\r\n]*)?\r?$", robots_txt, re.I | re.M))
if declares_es_sitemap and "sitemap-es.xml" not in pub:
    errors.append("robots.txt declares sitemap-es.xml but it is not in the artifact")
if es_pub_files and not declares_es_sitemap:
    errors.append("Spanish files are published but robots.txt does not declare sitemap-es.xml")


def _has_noindex(html_str):
    for tag in re.findall(r"<meta\b[^>]*>", html_str, re.I):
        nm = re.search(r'''\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))''', tag, re.I)
        ct = re.search(r'''\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))''', tag, re.I)
        name_v = next((g for g in nm.groups() if g is not None), "").strip().lower() if nm else ""
        cont_v = next((g for g in ct.groups() if g is not None), "").lower() if ct else ""
        if name_v in ("robots", "googlebot") and re.search(r"\bnoindex\b", cont_v):
            return True
    return False


if es_pub_files:
    for req in ES_REQUIRED:
        if req not in pub:
            errors.append(f"required Spanish file missing: {req}")

    if "sitemap-es.xml" in pub:
        sm_ns = {
            "sm": "http://www.sitemaps.org/schemas/sitemap/0.9",
            "xhtml": "http://www.w3.org/1999/xhtml",
        }
        try:
            sm_root = ET.parse(os.path.join(SITE, "sitemap-es.xml")).getroot()
        except ET.ParseError as exc:
            errors.append(f"malformed sitemap-es.xml: {exc}")
            sm_root = None

        if sm_root is not None:
            url_els = sm_root.findall("sm:url", sm_ns)
            es_sitemap_urls_count = len(url_els)
            if not url_els:
                errors.append("sitemap-es.xml contains zero <url> entries")

            seen_locs = set()
            alts_by_loc = {}
            es_locs_in_sm = set()
            en_locs_in_sm = set()
            en_sm_set = set(locs)

            for u_el in url_els:
                loc = (u_el.findtext("sm:loc", default="", namespaces=sm_ns) or "").strip()
                if not loc:
                    errors.append("sitemap-es.xml contains <url> with empty <loc>")
                    continue
                if loc in seen_locs:
                    errors.append(f"duplicate URL in sitemap-es.xml: {loc}")
                    continue
                seen_locs.add(loc)

                parsed_loc = urlparse(loc)
                if parsed_loc.scheme != "https" or parsed_loc.netloc != DOMAIN or not parsed_loc.path.endswith("/"):
                    errors.append(f"invalid sitemap-es.xml <loc> format: {loc}")

                resolved_file = resolve(parsed_loc.path)
                if not resolved_file:
                    errors.append(f"sitemap-es.xml URL has no page in artifact: {loc}")

                if parsed_loc.path.startswith("/es/"):
                    es_locs_in_sm.add(loc)
                else:
                    en_locs_in_sm.add(loc)
                    if en_sm_set and loc not in en_sm_set:
                        errors.append(f"sitemap-es.xml English URL missing from sitemap_index.xml: {loc}")

                links = {}
                for l_el in u_el.findall("xhtml:link", sm_ns):
                    if l_el.attrib.get("rel") != "alternate":
                        continue
                    hl = l_el.attrib.get("hreflang", "")
                    href = l_el.attrib.get("href", "").strip()
                    if hl in links:
                        errors.append(f"duplicate hreflang='{hl}' on {loc}")
                    links[hl] = href
                alts_by_loc[loc] = links

                expected_hl = {"en", "es", "x-default"}
                if set(links.keys()) != expected_hl:
                    errors.append(f"sitemap-es.xml {loc} hreflang set {sorted(links.keys())} != ['en', 'es', 'x-default']")
                else:
                    if links["x-default"] != links["en"]:
                        errors.append(f"sitemap-es.xml {loc} x-default ({links['x-default']}) != en ({links['en']})")
                    expected_lang_key = "es" if parsed_loc.path.startswith("/es/") else "en"
                    if links[expected_lang_key] != loc:
                        errors.append(f"sitemap-es.xml {loc} self hreflang '{expected_lang_key}' mismatch: {links[expected_lang_key]}")
                    # CL-17: each entry must pair one English URL with one distinct Spanish URL
                    if links["en"] == links["es"]:
                        errors.append(f"sitemap-es.xml {loc} en and es alternates are identical: {links['en']}")
                    if not urlparse(links["es"]).path.startswith("/es/"):
                        errors.append(f"sitemap-es.xml {loc} es alternate is not a Spanish URL: {links['es']}")
                    if urlparse(links["en"]).path.startswith("/es/"):
                        errors.append(f"sitemap-es.xml {loc} en alternate is a Spanish URL: {links['en']}")
                    for hl_k, hl_href in links.items():
                        p_alt = urlparse(hl_href)
                        if p_alt.query or p_alt.fragment or not p_alt.path.endswith("/"):
                            errors.append(f"hreflang '{hl_k}' target {hl_href} on {loc} must be a clean trailing-slash URL")
                        if p_alt.scheme != "https" or p_alt.netloc != DOMAIN or not resolve(p_alt.path):
                            errors.append(f"broken hreflang '{hl_k}' target {hl_href} on {loc}")

                # Canonical, indexability and lang check for every page in sitemap-es.xml (EN and ES)
                if resolved_file and resolved_file.endswith(".html"):
                    html_txt = open(os.path.join(SITE, resolved_file), encoding="utf-8", errors="ignore").read()
                    c_m = re.search(r'<link\s+[^>]*rel="canonical"[^>]*href="([^"]+)"', html_txt, re.I)
                    if not c_m or c_m.group(1) != loc:
                        errors.append(f"canonical mismatch in {resolved_file}: expected {loc}, found {c_m.group(1) if c_m else 'NONE'}")
                    if _has_noindex(html_txt):
                        errors.append(f"hreflang page is noindex: {resolved_file}")
                    want_lang = "es" if resolved_file.startswith("es/") else "en"
                    if not re.search(r'<html\s+[^>]*lang="' + want_lang + r'"', html_txt, re.I):
                        errors.append(f"missing lang=\"{want_lang}\" in {resolved_file}")

            # Verify full reciprocity between every EN and ES pair
            for loc, links in alts_by_loc.items():
                if set(links.keys()) != {"en", "es", "x-default"}:
                    continue
                partner = links["en"] if loc == links["es"] else links["es"]
                if partner not in alts_by_loc:
                    errors.append(f"non-reciprocal hreflang: {loc} points to {partner} missing from sitemap-es.xml")
                elif alts_by_loc[partner] != links:
                    errors.append(f"asymmetric hreflang alternates between {loc} and {partner}")
            es_pairs_count = len(es_locs_in_sm)

            # Verify every Spanish HTML page in artifact is included in sitemap-es.xml
            for es_f in es_html_pages:
                expected_url = f"https://{DOMAIN}/" + es_f[:-len("index.html")]
                if expected_url not in es_locs_in_sm:
                    errors.append(f"Spanish page in artifact missing from sitemap-es.xml: {es_f}")

# 9. Language switcher (.mr-lang-switch) on every canonical page (active with sitemap-es.xml).
#    Paired pages must link to their sitemap-es.xml hreflang partner; English pages without a
#    Spanish partner must link to /es/ and must not appear in sitemap-es.xml (no artificial
#    hreflang). Each switch is a plain, crawlable link in the main navigation list, with
#    matching hreflang/lang, an accessible name, and a target that is a published, indexable,
#    non-redirecting page.
lang_switch_count = 0
if "sitemap-es.xml" in pub:
    ls_partner = {}
    try:
        ls_ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9", "xhtml": "http://www.w3.org/1999/xhtml"}
        for u_el in ET.parse(os.path.join(SITE, "sitemap-es.xml")).getroot().findall("sm:url", ls_ns):
            loc_path = urlparse((u_el.findtext("sm:loc", default="", namespaces=ls_ns) or "").strip()).path
            alts = {l.attrib.get("hreflang"): urlparse(l.attrib.get("href", "")).path
                    for l in u_el.findall("xhtml:link", ls_ns)}
            if loc_path and alts.get("en") and alts.get("es"):
                ls_partner[loc_path] = alts["es"] if loc_path == alts["en"] else alts["en"]
    except ET.ParseError:
        pass  # already reported by check 8
    ls_pages = [urlparse(l).path for l in locs] + sorted("/" + f[:-len("index.html")] for f in es_html_pages)
    for page_path in ls_pages:
        page_file = resolve(page_path)
        if not page_file:
            continue  # reported by checks 5/8
        page_lang = "es" if page_path.startswith("/es/") else "en"
        target_lang = "en" if page_lang == "es" else "es"
        html_txt = open(os.path.join(SITE, page_file), encoding="utf-8", errors="ignore").read()
        switches = [m for m in re.finditer(r"<a\b([^>]*)>(.*?)</a>", html_txt, re.S | re.I)
                    if re.search(r'\bclass="[^"]*\bmr-lang-switch\b', m.group(1))]
        if len(switches) != 1:
            errors.append(f"language switch: {page_file} has {len(switches)} .mr-lang-switch links (expected 1)")
            continue
        lang_switch_count += 1
        m = switches[0]
        attrs = dict((k.lower(), v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
        href = attrs.get("href", "")
        if page_path in ls_partner:
            expected = ls_partner[page_path]
        elif page_lang == "en":
            expected = "/es/"
            if f"https://{DOMAIN}{page_path}" in set(l.strip() for l in re.findall(r"<loc>([^<]+)</loc>", open(os.path.join(SITE, "sitemap-es.xml"), encoding="utf-8").read())):
                errors.append(f"language switch: unpaired English page {page_path} appears in sitemap-es.xml")
        else:
            errors.append(f"language switch: Spanish page {page_path} has no hreflang partner in sitemap-es.xml")
            continue
        if href != expected:
            errors.append(f"language switch: {page_file} links to {href!r}, expected {expected!r}")
        if not re.fullmatch(r"/(?:[a-z0-9-]+/)*", href):
            errors.append(f"language switch: {page_file} href {href!r} is not a clean root-relative trailing-slash URL")
        target_file = resolve(href) if href.startswith("/") else None
        if not target_file:
            errors.append(f"language switch: {page_file} target {href!r} does not resolve to a published page")
        else:
            t_html = open(os.path.join(SITE, target_file), encoding="utf-8", errors="ignore").read()
            if re.search(r'http-equiv\s*=\s*"refresh"', t_html, re.I):
                errors.append(f"language switch: {page_file} target {href} is a redirect page")
            if _has_noindex(t_html):
                errors.append(f"language switch: {page_file} target {href} is noindex")
            if not re.search(r'<html\s+[^>]*lang="' + target_lang + r'"', t_html, re.I):
                errors.append(f"language switch: {page_file} target {href} is not a lang=\"{target_lang}\" page")
        if attrs.get("hreflang") != target_lang or attrs.get("lang") != target_lang:
            errors.append(f"language switch: {page_file} hreflang/lang must both be {target_lang!r}")
        if re.sub(r"<[^>]+>", "", m.group(2)).strip() != target_lang.upper():
            errors.append(f"language switch: {page_file} visible text must be {target_lang.upper()!r}")
        if not attrs.get("aria-label", "").startswith(target_lang.upper() + " "):
            errors.append(f"language switch: {page_file} needs an aria-label starting with {target_lang.upper()!r}")
        if any(k.startswith("on") for k in attrs) or "target" in attrs:
            errors.append(f"language switch: {page_file} switch must be a plain link (no inline handlers or target)")
        nav = re.search(r'<ul class="mr-nav-list">(.*?)</ul>', html_txt, re.S)
        if not nav or m.group(0) not in nav.group(1):
            errors.append(f"language switch: {page_file} switch is not inside the main navigation list")

print(f"artifact files: {len(published)}; tracked public files: {len(public_tracked)}; "
      f"sitemap URLs: {len(locs)}; es pages: {len(es_html_pages)}; es sitemap URLs: {es_sitemap_urls_count}; "
      f"es pairs: {es_pairs_count}; lang switches: {lang_switch_count}; legacy root pages: {len(stubs)}; legacy stub folders: {len(stub_dirs)}")
if errors:
    print(f"{len(errors)} problem(s):")
    for e in errors:
        print("  - " + e)
    sys.exit(1)
print("All artifact checks passed.")
