// Governance library — zero-dependency filesystem + source scanning helpers (Node ESM, `node:*` only).
// Used by run.mjs to enforce the executable fitness functions from docs/governance/03.

import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Recursively list files under `dir` (absolute), skipping node_modules/dist/.next/.turbo/.git. */
export function walk(dir, predicate = () => true, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (["node_modules", "dist", ".next", ".turbo", ".git", "coverage"].includes(entry)) continue;
    const abs = join(dir, entry);
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, predicate, out);
    else if (predicate(abs)) out.push(abs);
  }
  return out;
}

/** Repo-relative POSIX path (stable across OSes for messages + allowlists). */
export function rel(abs) {
  return relative(REPO_ROOT, abs).split(sep).join("/");
}

export function read(abs) {
  return readFileSync(abs, "utf8");
}

/** TypeScript source files under a context/package `src/`, excluding declaration + (optionally) tests. */
export function tsSources({ includeTests = false } = {}) {
  const roots = ["packages", "services", "apps"].map((d) => join(REPO_ROOT, d));
  const files = [];
  for (const root of roots) {
    walk(
      root,
      (p) =>
        p.endsWith(".ts") &&
        !p.endsWith(".d.ts") &&
        p.split(sep).includes("src") &&
        (includeTests || (!p.endsWith(".test.ts") && !p.endsWith(".integration.test.ts"))),
      files,
    );
  }
  return files;
}

/**
 * Removes block comments, line comments, and string/template literals from TS source so pattern checks
 * match real CODE only (a JSDoc "any" or a string "eslint-disable" is not a violation). Not a full
 * tokenizer — deliberately simple and conservative: it blanks the *contents* while preserving newlines
 * so reported line numbers stay accurate.
 */
export function stripCommentsAndStrings(source) {
  let out = "";
  let i = 0;
  const n = source.length;
  const preserveNewlines = (s) => s.replace(/[^\n]/g, " ");
  while (i < n) {
    const c = source[i];
    const c2 = source[i + 1];
    if (c === "/" && c2 === "/") {
      let j = i + 2;
      while (j < n && source[j] !== "\n") j += 1;
      out += "  " + preserveNewlines(source.slice(i + 2, j));
      i = j;
    } else if (c === "/" && c2 === "*") {
      let j = i + 2;
      while (j < n && !(source[j] === "*" && source[j + 1] === "/")) j += 1;
      out += "  " + preserveNewlines(source.slice(i + 2, Math.min(j, n))) + "  ";
      i = Math.min(j + 2, n);
    } else if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      let j = i + 1;
      while (j < n && source[j] !== quote) {
        if (source[j] === "\\") j += 1;
        j += 1;
      }
      out += quote + preserveNewlines(source.slice(i + 1, j)) + (source[j] ?? quote);
      i = j + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Line number (1-based) of a character offset. */
export function lineAt(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i += 1) if (source[i] === "\n") line += 1;
  return line;
}

/** All (line, matchText) for a global regex over the given text. */
export function findAll(text, regex) {
  const hits = [];
  let m;
  const re = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : regex.flags + "g");
  while ((m = re.exec(text)) !== null) {
    hits.push({ line: lineAt(text, m.index), match: m[0].trim() });
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return hits;
}

export function loadAllowlist() {
  const path = join(REPO_ROOT, "scripts", "governance", "allowlist.json");
  return existsSync(path) ? JSON.parse(read(path)) : {};
}

export function readJson(abs) {
  return JSON.parse(read(abs));
}

/** Every workspace package: { dir, name, pkg }. Skips folders without a package.json. */
export function workspacePackages() {
  const out = [];
  for (const area of ["packages", "services", "apps"]) {
    const base = join(REPO_ROOT, area);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const dir = join(base, name);
      const pj = join(dir, "package.json");
      if (statSync(dir).isDirectory() && existsSync(pj)) out.push({ dir, name: `${area}/${name}`, pkg: readJson(pj) });
    }
  }
  return out;
}

/** Sorted, de-duplicated set of EXTERNAL (non-@platform) dependency names across every workspace package. */
export function externalDependencies() {
  const set = new Set();
  for (const { pkg } of workspacePackages()) {
    for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
      for (const dep of Object.keys(pkg[field] ?? {})) {
        if (!dep.startsWith("@platform/")) set.add(dep);
      }
    }
  }
  for (const dep of Object.keys(readJson(join(REPO_ROOT, "package.json")).devDependencies ?? {})) {
    if (!dep.startsWith("@platform/")) set.add(dep);
  }
  return [...set].sort();
}

/** The declared public-entry path of a package (exports["."]/types/main), or null (a leaf app/frontend). */
export function declaredEntry(pkg) {
  const dot = pkg.exports?.["."];
  const fromExports = typeof dot === "string" ? dot : (dot?.import ?? dot?.default ?? dot?.types);
  return fromExports ?? pkg.types ?? pkg.main ?? null;
}

// `exportedNames` / `publicApiSnapshot` (regex barrel parsing) were removed in P5 M6 P0-1 and
// replaced by `api-surface.mjs`, which asks the TypeScript compiler instead. They are not kept as a
// fallback on purpose: two answers to "what is this package's public API" is precisely the second
// source of truth Art. 2 forbids, and the regex answer was the wrong one — it recorded
// `export * from "./x"` as the token `*:./x` and never saw the symbols behind it.

/** Sorted set of integration-event type literals published by `*event-translator*` files. */
export function publishedEventTypes() {
  const set = new Set();
  const LITERAL = /(?:descriptor\(\s*|type:\s*)["']([^"']+)["']/g;
  for (const file of tsSources().filter((f) => /event-translator|event_translator/i.test(f))) {
    for (const m of read(file).matchAll(LITERAL)) {
      if (m[1].split(".").length === 3) set.add(m[1]);
    }
  }
  return [...set].sort();
}

/** A finding: { rule, file, line, message }. */
export function finding(rule, file, line, message) {
  return { rule, file: rel(file), line, message };
}
