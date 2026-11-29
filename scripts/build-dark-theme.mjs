#!/usr/bin/env node
// Erzeugt src/design-2026/dark-theme.generated.css aus allen Portal-Stylesheets.
//
// Dunkel-Modus (Design 2026): Statt hunderte fest eingetragene Weiß-/Schwarz-
// Werte einzeln zu ändern, liest dieses Skript jede Farbangabe der bestehenden
// Stylesheets und schreibt eine passende Dunkel-Regel, die nur greift, wenn
// <html data-theme="dark"> gesetzt ist. Farbton und Sättigung bleiben, nur die
// Helligkeit wird gespiegelt (helle Flächen werden dunkel, dunkler Text hell).
// Kräftige Markenfarben (Lila, Neon-Grün, Rot …) bleiben unverändert.
//
// Nach Änderungen an einem Stylesheet neu erzeugen:
//   node scripts/build-dark-theme.mjs
// Handarbeit (Feinschliff) gehört in src/design-2026/dark-theme.css, nicht hier.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const { transform } = require("lightningcss");
const postcss = require("postcss");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCES = [
  "src/app/globals.css",
  "src/design-2026/design-2026.css",
  "src/design-2026/experience.css",
  "src/design-2026/interactions.css",
  "src/design-2026/sheets.css",
  "src/design-2026/pages.css",
  "src/design-2026/layout.css",
  "src/design-2026/settings.css",
  "src/design-2026/navigation.css",
  "src/design-2026/parent-list.css",
  "src/design-2026/stamp-card-inline.css",
  "src/components/camps/camps.css",
  "src/components/parent-profile-details.css",
  "src/components/products/gift-account.css",
  "src/components/products/gift-status.css",
  "src/components/products/gifts.css",
  "src/components/products/products.css",
  "src/components/products/showcase-embed.css",
  "src/components/trials/trials.css",
];
const OUT = "src/design-2026/dark-theme.generated.css";
// In src/app/layout.tsx geladen (vor dieser Datei).
const LAYOUT = new Set([
  "src/app/globals.css",
  "src/design-2026/design-2026.css",
  "src/design-2026/experience.css",
  "src/design-2026/interactions.css",
  "src/design-2026/sheets.css",
  "src/design-2026/pages.css",
  "src/design-2026/layout.css",
  "src/design-2026/settings.css",
  "src/design-2026/navigation.css",
]);

// ---------- Farben ----------
const NAMED = { white: [255, 255, 255], black: [0, 0, 0] };
const COLOR_RE =
  /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|hsla?\([^()]*\)|(?<![\w-])(?:white|black)(?![\w-])/g;

function parse(tok) {
  const t = tok.toLowerCase();
  if (NAMED[t]) return { rgb: NAMED[t], a: 1 };
  if (t[0] === "#") {
    let h = t.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return {
      rgb: [n(0), n(2), n(4)],
      a: h.length === 8 ? n(6) / 255 : 1,
    };
  }
  const m = t.match(/^(rgba?|hsla?)\((.*)\)$/);
  if (!m) return null;
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.some((p) => p.includes("var(") || p.includes("calc"))) return null;
  const num = (p, max) =>
    p.endsWith("%") ? (parseFloat(p) / 100) * max : parseFloat(p);
  const a = parts[3] === undefined ? 1 : num(parts[3], 1);
  if (m[1].startsWith("rgb"))
    return {
      rgb: [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)],
      a,
    };
  const hsl = {
    h: parseFloat(parts[0]) / 360,
    s: num(parts[1], 1),
    l: num(parts[2], 1),
  };
  return { rgb: fromHsl(hsl), a };
}
function toHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b);
  let h = 0,
    s = 0;
  const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h =
      mx === r
        ? (g - b) / d + (g < b ? 6 : 0)
        : mx === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    h /= 6;
  }
  return { h, s, l };
}
function fromHsl({ h, s, l }) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s,
    p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    return t < 1 / 6
      ? p + (q - p) * 6 * t
      : t < 0.5
        ? q
        : t < 2 / 3
          ? p + (q - p) * (2 / 3 - t) * 6
          : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((x) => x * 255);
}
const fmt = (rgb, a) => {
  const [r, g, b] = rgb.map((x) => Math.round(Math.max(0, Math.min(255, x))));
  const al = Math.round(a * 1000) / 1000;
  return al >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${al})`;
};
/** Helligkeit spiegeln und in [min,max] halten; Sättigung leicht dämpfen. */
function flip(c, min, max, sat = 1) {
  const h = toHsl(c.rgb);
  const l = Math.min(max, Math.max(min, 1 - h.l));
  return fmt(fromHsl({ h: h.h, s: h.s * sat, l }), c.a);
}

// Sekundärfarbe im Dunkel-Modus (Karten, Flächen): #1D0136 = hsl(272°, 96 %, 11 %).
const SECONDARY = { h: 272 / 360, s: 0.96 };

// Je nach Rolle der Farbe unterschiedlich umrechnen. null = unverändert lassen.
const roles = {
  surface(c) {
    const { s, l } = toHsl(c.rgb);
    // Helle Flächen (Weiß, Glas, Pastell-Töne) werden dunkel. Neutrale Flächen
    // (Weiß/Grau) bekommen die Sekundärfarbe #1D0136 als Farbton, getönte
    // Flächen (Pastell-Grün, -Rot …) behalten ihren eigenen.
    if (l > 0.86 || (l > 0.6 && s < 0.35)) {
      if (s < 0.2) {
        const dl = Math.min(0.26, Math.max(0.075, 1 - l));
        return fmt(
          fromHsl({ h: SECONDARY.h, s: dl < 0.16 ? SECONDARY.s : 0.7, l: dl }),
          c.a,
        );
      }
      return flip(c, 0.075, 0.26, 0.8);
    }
    return null; // dunkle Flächen und kräftige Markenfarben bleiben
  },
  ink(c) {
    const { s, l } = toHsl(c.rgb);
    if (l < 0.5) return flip(c, s > 0.3 ? 0.62 : 0.6, 0.96);
    return null;
  },
  line(c) {
    const { l } = toHsl(c.rgb);
    // Linien mit leichtem Lila-Schimmer passend zur Sekundärfarbe.
    if (l > 0.6)
      return `rgba(196, 160, 255, ${Math.round(Math.min(0.18, 0.08 + c.a * 0.08) * 1000) / 1000})`;
    if (l < 0.3)
      return `rgba(196, 160, 255, ${Math.round(Math.min(0.22, c.a * 1.4 + 0.04) * 1000) / 1000})`;
    return null;
  },
  shadow(c) {
    const { l } = toHsl(c.rgb);
    if (l > 0.85)
      return `rgba(255, 255, 255, ${Math.round(Math.min(0.08, c.a * 0.1) * 1000) / 1000})`;
    if (l < 0.3)
      return `rgba(0, 0, 0, ${Math.round(Math.min(0.7, c.a * 2.2 + 0.05) * 1000) / 1000})`;
    return null;
  },
};
const PROPS = {
  background: "surface",
  "background-color": "surface",
  "background-image": "surface",
  color: "ink",
  "-webkit-text-fill-color": "ink",
  caret: "ink",
  "caret-color": "ink",
  fill: "auto",
  stroke: "auto",
  border: "line",
  "border-color": "line",
  "border-top": "line",
  "border-right": "line",
  "border-bottom": "line",
  "border-left": "line",
  "border-top-color": "line",
  "border-right-color": "line",
  "border-bottom-color": "line",
  "border-left-color": "line",
  "border-block": "line",
  "border-inline": "line",
  "border-block-start": "line",
  "border-block-end": "line",
  "border-inline-start": "line",
  "border-inline-end": "line",
  outline: "line",
  "outline-color": "line",
  "column-rule": "line",
  "box-shadow": "shadow",
  "text-shadow": "shadow",
  "accent-color": null,
};

function convert(prop, value) {
  let role = PROPS[prop];
  if (
    role === undefined &&
    prop.startsWith("--") &&
    !/dark|black|night/.test(prop)
  )
    role = "token";
  if (!role) return null;
  let changed = false;
  const out = value.replace(COLOR_RE, (tok) => {
    const c = parse(tok);
    if (!c) return tok;
    let r = role;
    if (role === "auto" || role === "token") {
      // SVG-Füllung / eigene Variablen: helle Werte wie Flächen, dunkle wie Text.
      const { l } = toHsl(c.rgb);
      if (role === "token" && /shadow/.test(prop)) r = "shadow";
      else if (role === "token" && /(line|hair|border|stroke)/.test(prop))
        r = "line";
      else r = l > 0.5 ? "surface" : "ink";
    }
    const res = roles[r](c);
    if (res === null) return tok;
    changed = true;
    return res;
  });
  return changed ? out : null;
}

// ---------- Selektoren ----------
// Die Dunkel-Regel bekommt dieselbe Spezifität wie die helle Regel (Zusatz in
// :where()), steht aber später: sie ersetzt also genau die Farben „ihrer“
// hellen Regel und überstimmt keine spezifischere Regel aus Design 2026.
const WHERE_ALL = ':where(:root[data-design="2026"][data-theme="dark"])';
// Stylesheets, die erst eine Komponente lädt (nach layout.tsx), stehen später als
// diese Datei. Ihre Dunkel-Regeln bekommen deshalb ein Attribut mehr Gewicht.
const LATE = new Set(SOURCES.filter((f) => !LAYOUT.has(f)));
function darkSelector(sel, late) {
  const s = sel.trim();
  const d26 = /^:root\[data-design="?2026"?\]/;
  if (late) {
    if (d26.test(s)) return s.replace(d26, (m) => `${m}[data-theme="dark"]`);
    return `:where(:root[data-design="2026"])[data-theme="dark"] ${s.replace(/^(:root|html)\b/, "")}`.replace(
      /\s+$/,
      "",
    );
  }
  if (d26.test(s))
    return s.replace(d26, (m) => `${m}:where([data-theme="dark"])`);
  if (/^:root\b/.test(s))
    return s.replace(
      /^:root/,
      ':root:where([data-design="2026"][data-theme="dark"])',
    );
  if (/^html\b/.test(s))
    return s.replace(
      /^html/,
      'html:where([data-design="2026"][data-theme="dark"])',
    );
  return `${WHERE_ALL} ${s}`;
}

// ---------- Lauf ----------
function flatten(file) {
  return postcss.parse(
    transform({
      filename: file,
      code: readFileSync(path.join(root, file)),
      minify: false,
      targets: { chrome: 100 << 16, safari: 15 << 16 },
      errorRecovery: true,
    }).code.toString(),
  );
}
// Farb-Variablen (z. B. --lime) kennen, um „helle Farbfläche“ zu erkennen.
const TOKENS = new Map();
for (const file of SOURCES)
  flatten(file).walkDecls((d) => {
    if (d.prop.startsWith("--") && COLOR_RE.test(d.value))
      TOKENS.set(d.prop, d.value);
    COLOR_RE.lastIndex = 0;
  });
const out = [];
let rules = 0;
for (const file of SOURCES) {
  // Verschachtelte Regeln (`& .x`) auflösen, damit jede Regel einen vollen Selektor hat.
  const ast = flatten(file);
  const chunks = [];
  ast.walkRules((rule) => {
    // Keyframes und @font-face nicht anfassen.
    if (
      rule.parent?.type === "atrule" &&
      /keyframes|font-face/.test(rule.parent.name)
    )
      return;
    const decls = [];
    // Hintergrund der Regel ansehen:
    // - Fläche in Text-Farbe (var(--d26-ink)) wird im Dunkeln hell → Schrift schwarz.
    // - Kräftige helle Farbfläche (z. B. Neon-Grün), die hell bleibt → dunkle Schrift behalten.
    let inkSurface = false;
    let keepDarkText = false;
    rule.each((node) => {
      if (node.type !== "decl" || !/^background(-color)?$/.test(node.prop))
        return;
      if (/var\(--(d26-)?ink\)/.test(node.value)) inkSurface = true;
      const resolved = node.value.replace(
        /var\((--[\w-]+)[^)]*\)/g,
        (m, name) => TOKENS.get(name) ?? m,
      );
      const first = resolved.match(COLOR_RE)?.[0];
      const c = first && parse(first);
      if (c && c.a > 0.6 && roles.surface(c) === null && toHsl(c.rgb).l > 0.45)
        keepDarkText = true;
    });
    rule.each((node) => {
      if (node.type !== "decl") return;
      const prop = node.prop.toLowerCase();
      if (prop === "color" && inkSurface) {
        decls.push(
          `  color: rgb(0, 0, 0)${node.important ? " !important" : ""};`,
        );
        return;
      }
      if (
        keepDarkText &&
        (prop === "color" || prop === "fill" || prop === "stroke")
      )
        return;
      const v = convert(prop, node.value);
      if (v !== null)
        decls.push(
          `  ${node.prop}: ${v}${node.important ? " !important" : ""};`,
        );
    });
    if (!decls.length) return;
    const sels = rule.selectors.map((x) => darkSelector(x, LATE.has(file)));
    let block = `${sels.join(",\n")} {\n${decls.join("\n")}\n}`;
    // @media / @supports-Hüllen übernehmen.
    let p = rule.parent;
    while (p && p.type === "atrule") {
      if (!/media|supports|container|layer/.test(p.name)) return;
      block = `@${p.name} ${p.params} {\n${block}\n}`;
      p = p.parent;
    }
    chunks.push(block);
    rules++;
  });
  if (chunks.length) out.push(`/* ---- ${file} ---- */\n${chunks.join("\n")}`);
}
writeFileSync(
  path.join(root, OUT),
  `/* AUTOMATISCH ERZEUGT von scripts/build-dark-theme.mjs. Nicht von Hand ändern.\n` +
    ` * Dunkel-Modus: greift nur mit <html data-theme="dark"> (Design 2026). */\n\n` +
    out.join("\n\n") +
    "\n",
);
console.log(`${OUT}: ${rules} Regeln`);
