// Check the built site in _site/: links, anchors, assets and the design system's page contract.
// A small HTML tree parser is enough for the pages build-site.mjs writes. Artwork and
// system assets are compared with the @hugocxl packages in node_modules.
// Run from the repository root after node scripts/build-site.mjs.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { designSystem, icon, vector } from "./site-artwork.mjs";

const site = "_site";
const pages = ["index.html", "docs.html", "changelog.html"];

// ─── A minimal HTML tree ────────────────────────────────────────────────
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let node = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/gi;
  const attributes = (text = "") =>
    Object.fromEntries([...text.matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? ""]));
  for (const m of html.matchAll(re)) {
    if (m[1]) node.children.push({ tag: m[1].toLowerCase(), attrs: attributes(m[2]), children: [{ text: m[3] }], parent: node });
    else if (m[5] && m[4]) {
      const tag = m[5].toLowerCase();
      let open = node;
      while (open && open.tag !== tag) open = open.parent;
      assert.ok(open, `unexpected </${tag}>`);
      node = open.parent;
    } else if (m[5]) {
      const element = { tag: m[5].toLowerCase(), attrs: attributes(m[6]), children: [], parent: node };
      node.children.push(element);
      if (!m[7] && !VOID.has(element.tag)) node = element;
    } else if (m[8]) node.children.push({ text: m[8] });
  }
  assert.equal(node, root, "unclosed elements");
  return root;
}
const elements = (node) => (node.children ?? []).filter((child) => child.tag);
const all = (node) => elements(node).flatMap((child) => [child, ...all(child)]);
const has = (element, name) => (element.attrs?.class ?? "").split(/\s+/).includes(name);
const text = (node) => (node.text !== undefined ? node.text : (node.children ?? []).map(text).join(""));
const find = (node, test) => all(node).filter(test);

// The design system's files are copied verbatim, and its core assets are there.
for (const path of ["ds.css", "ds.js", "theme.js"]) assert.ok(existsSync(join(designSystem, path)), `@hugocxl/design-system: no system/${path}`);
for (const path of readdirSync(designSystem, { recursive: true }).map(String)) {
  if (path.endsWith(".DS_Store") || !statSync(join(designSystem, path)).isFile()) continue;
  assert.ok(readFileSync(join(designSystem, path)).equals(readFileSync(`${site}/system/${path}`)), `system/${path} differs from @hugocxl/design-system`);
}

// Every inlined icon and vector is exactly the package's artwork.
const sources = new Map(pages.map((name) => [name, readFileSync(`${site}/${name}`, "utf8")]));
for (const [name, html] of sources) {
  const artworks = [...html.matchAll(/<svg class="ds-(icon|vector)" data-(?:icon|vector)="([\w-]+)"[\s\S]*?<\/svg>/g)];
  assert.equal(artworks.length, html.match(/<svg\b/g)?.length ?? 0, `${name}: svg that is not an inlined icon or vector`);
  for (const [markup, kind, artwork] of artworks) {
    assert.equal(markup, await (kind === "icon" ? icon : vector)(artwork), `${name}: ${kind} ${artwork} differs from @hugocxl/${kind}s`);
  }
}

const docs = new Map(pages.map((name) => [name, parse(sources.get(name))]));
const ids = (doc) => new Set(all(doc).map((el) => el.attrs.id).filter(Boolean));
const local = (href) => !/^(https?:|mailto:|data:)/.test(href);
let links = 0;

for (const [name, doc] of docs) {
  // Links and anchors resolve, and assets exist.
  for (const a of find(doc, (el) => el.tag === "a")) {
    const href = a.attrs.href;
    assert.ok(href, `${name}: link without href`);
    if (!local(href)) continue;
    links++;
    const [path, hash] = href.split("#");
    const target = !path ? name : path === "./" ? "index.html" : path;
    assert.ok(existsSync(`${site}/${target}`), `${name}: missing ${href}`);
    if (hash) assert.ok(docs.has(target) && ids(docs.get(target)).has(hash), `${name}: missing anchor ${href}`);
  }
  for (const el of find(doc, (el) => el.attrs.src || (el.tag === "link" && el.attrs.href))) {
    const path = (el.attrs.src || el.attrs.href).split(/[?#]/)[0];
    if (local(path)) assert.ok(existsSync(`${site}/${path}`), `${name}: missing asset ${path}`);
  }
  const allIds = all(doc).map((el) => el.attrs.id).filter(Boolean);
  assert.equal(new Set(allIds).size, allIds.length, `${name}: duplicate id`);

  // Every page is a plain design-system page with the shared masthead and footer.
  const head = find(doc, (el) => el.tag === "head")[0];
  const body = find(doc, (el) => el.tag === "body")[0];
  assert.ok(find(head, (el) => el.tag === "link" && el.attrs.rel === "stylesheet" && el.attrs.href === "system/ds.css").length, `${name}: ds.css`);
  assert.ok(find(head, (el) => el.tag === "script" && el.attrs.src === "system/theme.js" && !el.attrs.type).length, `${name}: theme.js`);
  assert.ok(find(head, (el) => el.tag === "script" && el.attrs.src === "system/ds.js" && el.attrs.type === "module").length, `${name}: ds.js`);
  assert.ok(find(head, (el) => el.tag === "title").length === 1, `${name}: title`);
  assert.ok(has(body, "ds"), `${name}: body.ds`);
  assert.equal(body.attrs["data-layout"], "plain", `${name}: plain layout`);
  assert.ok(!find(doc, (el) => el.attrs["data-layout"] && el.attrs["data-layout"] !== "plain").length, `${name}: only the plain layout`);
  const [first, ...rest] = elements(body);
  assert.ok(first.tag === "header" && has(first, "ds-masthead"), `${name}: masthead first`);
  assert.ok(rest.at(-1).tag === "footer" && has(rest.at(-1), "ds-footer"), `${name}: footer last`);
  assert.deepEqual(rest.map((el) => el.tag), ["main", "footer"], `${name}: body is masthead, main, footer`);

  // Masthead: wordmark, a nav of at most three icon items, one page link, the theme button.
  // No sound switch, because the site does not load system/sounds.js.
  const linkList = (root) => find(root, (el) => el.tag === "a").map((a) => `${text(a).trim()} ${a.attrs.href}`);
  assert.deepEqual(elements(first).map((el) => el.tag), ["a", "nav", "a", "button"], `${name}: masthead order`);
  assert.ok(has(elements(first)[0], "ds-wordmark"), `${name}: wordmark`);
  assert.deepEqual(linkList(first), [
    "Quickshot ./",
    "Docs docs.html",
    "Changelog changelog.html",
    "GitHub https://github.com/hugocxl/quickshot",
    "Download https://github.com/hugocxl/quickshot/releases",
  ]);
  const nav = elements(first)[1];
  assert.equal(nav.attrs["aria-label"], "Main", `${name}: nav label`);
  const items = elements(nav).filter((el) => el.tag === "a");
  assert.ok(items.length <= 3 && elements(nav).every((el) => el.tag === "a" || has(el, "ds-menu")), `${name}: at most three nav items`);
  for (const item of items) {
    const [glyph] = elements(item);
    assert.ok(glyph?.tag === "svg" && has(glyph, "ds-icon") && item.children[0] === glyph, `${name}: nav item ${text(item)} starts with an icon`);
  }
  const current = find(first, (el) => el.attrs["aria-current"] === "page").map((el) => el.attrs.href);
  assert.deepEqual(current, name === "index.html" ? [] : [name], `${name}: current nav item`);
  assert.ok(!find(doc, (el) => has(el, "ds-sound") || "data-ds-sound" in el.attrs).length, `${name}: no sound switch without system/sounds.js`);
  assert.ok(!find(doc, (el) => el.tag === "script" && /sounds\.js/.test(el.attrs.src ?? "")).length, `${name}: no sounds.js`);
  const theme = elements(first).at(-1);
  assert.ok(theme.tag === "button" && has(theme, "ds-theme") && "data-ds-theme" in theme.attrs && theme.attrs["aria-label"], `${name}: theme button`);
  assert.equal(elements(theme)[0]?.attrs["data-icon"], "contrast", `${name}: theme icon`);
  assert.ok(!find(doc, (el) => has(el, "ds-statement") || has(el, "ds-subnav")).length, `${name}: no components removed in 0.3`);

  // The generic @hugocxl footer.
  const footerLists = elements(rest.at(-1));
  assert.deepEqual(footerLists.map((ul) => ul.tag), ["ul", "ul"], `${name}: footer lists`);
  assert.equal(text(footerLists[0]).trim(), "© 2026 Hugo Corta", `${name}: footer copyright`);
  assert.deepEqual(linkList(rest.at(-1)), ["GitHub https://github.com/hugocxl", "npm https://www.npmjs.com/~hugocxl"], `${name}: footer links`);

  // Accent budget, one filled button, one column.
  const accents = find(doc, (el) => has(el, "ds-accent") || has(el, "ds-dot"));
  assert.ok(accents.length <= 2, `${name}: accent budget`);
  assert.ok(find(doc, (el) => has(el, "ds-dot")).every((dot) => has(dot.parent, "ds-label") && dot.parent.children.find((c) => c.tag) === dot), `${name}: dot leads a label`);
  assert.ok(find(doc, (el) => has(el, "ds-button")).length <= 1, `${name}: one filled button`);
  const main = rest[0];
  const articles = find(main, (el) => el.tag === "article");
  assert.equal(articles.length, 1, `${name}: one article`);
  assert.ok(has(articles[0], "ds-column") && has(articles[0], "ds-opening"), `${name}: ds-column ds-opening`);

  // Artwork: Stroke icons and vectors only, never in the accent, never glyphs.
  for (const svg of find(body, (el) => el.tag === "svg")) {
    assert.ok(!find(doc, (el) => has(el, "ds-accent")).some((accent) => all(accent).includes(svg)), `${name}: artwork in accent`);
    if (has(svg, "ds-icon")) {
      assert.ok(svg.attrs["data-icon"], `${name}: icon without a name`);
      assert.equal(svg.attrs["aria-hidden"], "true", `${name}: icon aria-hidden`);
      assert.equal(svg.attrs.viewbox, "0 0 16 16", `${name}: icon viewBox`);
    } else {
      assert.ok(has(svg, "ds-vector"), `${name}: svg is neither an icon nor a vector`);
      assert.ok(svg.attrs["data-vector"], `${name}: vector without a name`);
      assert.ok(!("xmlns" in svg.attrs) && !("color" in svg.attrs), `${name}: vector root attributes`);
      assert.equal(svg.attrs.role, "img", `${name}: vector role`);
      assert.ok(elements(svg).some((el) => el.tag === "title" && text(el).trim()), `${name}: vector title`);
    }
  }
  for (const img of find(body, (el) => el.tag === "img")) assert.ok(img.attrs.alt, `${name}: img alt`);
  // The footer's copyright sign is a word, not an icon.
  const words = text(body).replace("© 2026 Hugo Corta", "");
  assert.doesNotMatch(words, /[←-⇿⌀-⏿■-◿☀-➿⬀-⯿]|\p{Extended_Pictographic}/u, `${name}: symbol or emoji used as an icon`);
  for (const button of find(body, (el) => el.tag === "button")) {
    assert.ok(text(button).trim() || button.attrs["aria-label"], `${name}: button without a name`);
  }
  for (const table of find(body, (el) => el.tag === "table")) {
    assert.ok(has(table, "ds-table") && has(table.parent, "ds-table-scroll") && table.parent.attrs.tabindex === "0", `${name}: table wrapper`);
  }
  for (const pre of find(body, (el) => el.tag === "pre")) {
    assert.ok(has(pre.parent, "ds-code") && pre.attrs.tabindex === "0", `${name}: code block`);
  }
}

// ─── Recipe order ───────────────────────────────────────────────────────
const component = (el) =>
  has(el, "ds-hero") ? "hero"
  : has(el, "ds-title") ? "title"
  : has(el, "ds-meta") ? "meta"
  : has(el, "ds-section") ? "section"
  : el.tag === "figure" && has(el, "ds-wide") ? "figure-wide"
  : has(el, "ds-grid") ? "figure-grid"
  : has(el, "ds-index") ? "index"
  : has(el, "ds-table-scroll") ? "table"
  : has(el, "ds-button") ? "button"
  : has(el, "ds-form") ? "form"
  : `?${el.tag}`;
const recipes = {
  "index.html": /^hero (figure-wide|figure-grid)( section| figure-wide| figure-grid)*( form)?$/,
  "docs.html": /^title( meta)? section( section| figure-wide)*$/,
  "changelog.html": /^title( section)? index$/,
};
for (const [name, recipe] of Object.entries(recipes)) {
  const article = find(docs.get(name), (el) => el.tag === "article")[0];
  const sequence = elements(article).map(component).join(" ");
  assert.match(sequence, recipe, `${name} recipe order: ${sequence}`);
  // After a title the lead section has no heading; every other section has one.
  const sections = elements(article).filter((el) => has(el, "ds-section"));
  const lead = elements(article)[0]?.tag === "hgroup" ? 1 : 0;
  if (lead) assert.ok(!elements(sections[0]).some((el) => el.tag === "h2"), `${name}: lead section has no heading`);
  for (const section of sections.slice(lead)) assert.equal(elements(section)[0]?.tag, "h2", `${name}: section heading`);
}

// Home: a hero with the eyebrow, one accent phrase in the headline, the download and the docs;
// the version comes from the changelog.
const home = docs.get("index.html");
const [, latest] = readFileSync("../CHANGELOG.md", "utf8").match(/^## (\d+\.\d+\.\d+) /m);
assert.match(text(find(home, (el) => el.attrs.id === "native")[0]), new RegExp(`Version ${latest.replaceAll(".", "\\.")}`));
const hero = find(home, (el) => has(el, "ds-hero"))[0];
assert.deepEqual(elements(hero).map((el) => el.tag), ["p", "h1", "p", "p"], "home: hero parts");
assert.ok(has(elements(hero)[0], "ds-eyebrow") && has(elements(hero)[3], "ds-actions"), "home: hero eyebrow and actions");
assert.equal(find(home, (el) => has(el, "ds-accent")).length, 1, "home: one accent phrase");
assert.ok(has(elements(elements(hero)[1]).at(-1), "ds-accent"), "home: accent ends the headline");
const [download, more] = elements(elements(hero)[3]);
assert.ok(has(download, "ds-button") && download.attrs.href === "https://github.com/hugocxl/quickshot/releases", "home: download button");
assert.ok(has(more, "ds-more") && more.attrs.href === "docs.html" && elements(more).at(-1)?.attrs["data-icon"] === "arrow-right" && more.children.at(-1).tag === "svg", "home: secondary button");
const grid = find(home, (el) => has(el, "ds-grid"))[0];
assert.equal(String(elements(grid).length), grid.attrs["data-columns"], "home: grid columns");

// Changelog: one row per version in CHANGELOG.md.
const versions = [...readFileSync("../CHANGELOG.md", "utf8").matchAll(/^## (\d+\.\d+\.\d+) - (\d{4}-\d{2}-\d{2})$/gm)];
const rows = elements(find(docs.get("changelog.html"), (el) => has(el, "ds-index"))[0]);
assert.equal(rows.length, versions.length, "changelog: one row per version");
rows.forEach((row, i) => {
  assert.equal(find(row, (el) => el.tag === "time")[0].attrs.datetime, versions[i][2]);
  assert.equal(text(find(row, (el) => el.tag === "h3")[0]), `Version ${versions[i][1]}`);
});

// Site CSS stays inside the design system's tokens.
const css = readFileSync("site.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i, "site.css: literal color");
assert.doesNotMatch(css, /box-shadow|text-shadow|gradient|font-family|font-weight|border-radius:\s*\d|\d+px/i, "site.css: off-token style");
assert.doesNotMatch(css, /mono|menlo|courier|consolas/i, "site.css: monospace");
assert.doesNotMatch(css, /ds-masthead|ds-statement|ds-subnav|site-stack/, "site.css: restyles the masthead or a removed component");
for (const [, property] of css.matchAll(/var\((--[\w-]+)/g)) assert.match(property, /^--ds-/, `site.css: ${property}`);

console.log(`Site verified: ${pages.length} pages, ${links} local links, ${rows.length} changelog versions.`);
