/**
 * Public-API surface extraction for FF-API-01 (P5 M6 P0-1).
 *
 * ## Why this replaced the regex snapshot
 *
 * `lib.mjs#exportedNames` reads a barrel with a regular expression. That was cheap and it was wrong
 * in two ways that mattered:
 *
 * 1. **`export * from "./x"` was recorded as the literal token `*:./x`.** The symbols inside `./x`
 *    were never in the baseline, so any of them could be deleted without FF-API-01 noticing. Several
 *    packages re-export exclusively through stars.
 * 2. **No signatures.** Changing `deliver(a: string)` to `deliver(a: string, b: number)` — a
 *    breaking change by the Constitution's own definition — was invisible, because the *name* was
 *    still exported.
 *
 * Both holes are closed by asking the TypeScript compiler what a module actually exports and what
 * type each export has. TypeScript is already a root devDependency and already required by
 * `pnpm typecheck`, so this adds no entry to the FF-DEP-01 dependency freeze.
 *
 * ## Stability of the emitted signature
 *
 * A baseline is only useful if identical source produces an identical string on every machine. Two
 * things threaten that and are handled explicitly:
 *
 * - **Absolute paths.** `typeToString` emits `import("C:/…/packages/foo/src/bar").Baz` for types it
 *   cannot name in scope. Those are rewritten to repo-relative POSIX form, so a baseline generated
 *   on Windows matches one generated in CI on Linux.
 * - **Member order.** Object members are enumerated in declaration order, which moves when someone
 *   reorders a interface for readability. Members are sorted by name, so a pure reordering is not
 *   reported as a breaking change — it is not one.
 *
 * The signature is deliberately *not* fully qualified. Fully-qualified output embeds module
 * identity in every reference and turns any file move into a repo-wide API break. The tradeoff is
 * that two distinct types sharing a short name render identically; that is a far rarer and far less
 * damaging failure than a gate that cries wolf on every refactor.
 */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { REPO_ROOT, declaredEntry, workspacePackages } from "./lib.mjs";

const require = createRequire(import.meta.url);
/** Resolved from the repo root — the same compiler `pnpm typecheck` uses. */
const ts = require("typescript");

/** Repo-relative POSIX path, so baselines are identical across operating systems. */
function normalizePath(absolute) {
  return relative(REPO_ROOT, absolute).split("\\").join("/");
}

/**
 * Rewrites machine-specific fragments out of a rendered type.
 *
 * `import("<abs>")` is the only construct TypeScript emits that carries the filesystem into the
 * string. Everything else it prints is source-derived and already portable.
 */
function normalizeType(text) {
  // TypeScript prints these paths with *escaped* separators, so a naive split on a single backslash
  // leaves empty segments (`C:\\Users` becomes `C://Users`) and the repo-root prefix no longer
  // matches. Collapsing any run of separators to one handles escaped and unescaped forms alike.
  const toPosix = (path) => path.replace(/[\\/]+/g, "/");
  const rootPosix = toPosix(REPO_ROOT);

  return text
    .replace(/import\("([^"]+)"\)/g, (_match, path) => {
      const asPosix = toPosix(path);
      // Case-insensitive prefix test: Windows reports the drive letter inconsistently between the
      // compiler and `process.cwd()`, and a case mismatch would silently leak the absolute path.
      // Strip the leading separator afterwards rather than slicing `length + 1`: `REPO_ROOT` may or
      // may not carry a trailing separator, and assuming it does not swallows the first character of
      // the relative path (`packages/…` became `ackages/…`).
      const rel = asPosix.toLowerCase().startsWith(rootPosix.toLowerCase())
        ? asPosix.slice(rootPosix.length).replace(/^\/+/, "")
        : asPosix;
      // Reduce a pnpm realpath to the package specifier a human would write. The leading segment is
      // optional because a repo-relative path *starts* at `node_modules`, and requiring one left
      // every external type carrying its store hash —
      // `@prisma+client@6.19.3_prism_1d040ab…/node_modules/@prisma/client/runtime/library`. That
      // hash is derived from the whole dependency graph, so any unrelated lockfile change would
      // rewrite it and FF-API-01 would report a public-API break that never happened.
      return `import("${rel.replace(/^(?:.*\/)?node_modules\/\.pnpm\/[^/]+\/node_modules\//, "")}")`;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Compiler options good enough to resolve types; this never emits, so `noEmit` is the whole point. */
const COMPILER_OPTIONS = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  resolveJsonModule: true,
};

/**
 * A stable, comparable rendering of one exported symbol.
 *
 * Different symbol kinds need different renderings: the *type of* an interface symbol is not what a
 * consumer depends on — its members are. Getting this wrong in either direction produces a gate that
 * is either blind (everything renders as `any`) or noisy (every internal change looks breaking).
 */
function signatureOf(checker, symbol) {
  const resolved =
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const declaration = resolved.declarations?.[0];
  if (declaration === undefined) return "unknown";

  const flags = resolved.flags;
  const render = (type) => normalizeType(checker.typeToString(type, declaration, ts.TypeFormatFlags.NoTruncation));

  // Interfaces and classes: the contract is the member list, sorted so a reorder is not a "break".
  if (flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.Class)) {
    const declared = checker.getDeclaredTypeOfSymbol(resolved);
    const members = checker
      .getPropertiesOfType(declared)
      .map((member) => {
        const memberDecl = member.declarations?.[0] ?? declaration;
        const type = checker.getTypeOfSymbolAtLocation(member, memberDecl);
        const optional = (member.flags & ts.SymbolFlags.Optional) !== 0 ? "?" : "";
        return `${member.getName()}${optional}: ${render(type)}`;
      })
      .sort();
    const kind = flags & ts.SymbolFlags.Class ? "class" : "interface";
    return `${kind} { ${members.join("; ")} }`;
  }

  if (flags & ts.SymbolFlags.TypeAlias) {
    return `type ${render(checker.getDeclaredTypeOfSymbol(resolved))}`;
  }

  if (flags & ts.SymbolFlags.Enum) {
    const declared = checker.getDeclaredTypeOfSymbol(resolved);
    const members = checker.getPropertiesOfType(declared).map((m) => m.getName()).sort();
    return `enum { ${members.join("; ")} }`;
  }

  // Functions, consts, namespaces: the type of the value is the contract.
  return `value ${render(checker.getTypeOfSymbolAtLocation(resolved, declaration))}`;
}

/**
 * Builds the surface for every workspace package that declares a public entry.
 *
 * One `Program` across all barrels rather than one per package: module resolution and lib parsing
 * dominate the cost, and sharing them turns ~75 compilations into one. Returns
 * `{ "<area>/<name>": { "<export>": "<signature>" } }`.
 */
export function apiSurface() {
  const entries = [];
  for (const { dir, name, pkg } of workspacePackages()) {
    const declared = declaredEntry(pkg);
    if (declared === null) continue;
    const abs = resolve(dir, declared);
    if (!existsSync(abs)) continue;
    entries.push({ name, abs });
  }

  // Workspace specifiers (`@platform/tracking`) are mapped straight to the declaring package's
  // entry file, looked up from the workspace manifest rather than guessed from the specifier —
  // `@platform/analytics` lives under `services/`, not `packages/`, so a name-to-directory guess
  // silently fails to resolve exactly the packages with the largest surfaces.
  const entryByPackageName = new Map();
  for (const { dir, pkg } of workspacePackages()) {
    const declared = declaredEntry(pkg);
    if (declared === null || typeof pkg.name !== "string") continue;
    const abs = resolve(dir, declared);
    if (existsSync(abs)) entryByPackageName.set(pkg.name, abs);
  }

  const host = ts.createCompilerHost(COMPILER_OPTIONS, true);
  // Without this every cross-package import resolves to nothing, every aliased symbol loses its
  // declaration, and every signature renders as `unknown` — a baseline that appears complete and
  // protects nothing. Relative specifiers fall through to the compiler's own resolver.
  host.resolveModuleNames = (moduleNames, containingFile) =>
    moduleNames.map((moduleName) => {
      const mapped = entryByPackageName.get(moduleName);
      if (mapped !== undefined) {
        return { resolvedFileName: mapped, extension: ts.Extension.Ts, isExternalLibraryImport: false };
      }
      return ts.resolveModuleName(moduleName, containingFile, COMPILER_OPTIONS, host)
        .resolvedModule;
    });

  const program = ts.createProgram(entries.map((e) => e.abs), COMPILER_OPTIONS, host);
  const checker = program.getTypeChecker();

  const surface = {};
  for (const { name, abs } of entries) {
    const source = program.getSourceFile(abs);
    if (source === undefined) {
      surface[name] = {};
      continue;
    }
    const moduleSymbol = checker.getSymbolAtLocation(source);
    if (moduleSymbol === undefined) {
      // A module with no exports at all is a legitimate state (an app entry, a config-only package).
      surface[name] = {};
      continue;
    }

    const exports = {};
    for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
      exports[symbol.getName()] = signatureOf(checker, symbol);
    }
    surface[name] = Object.fromEntries(Object.entries(exports).sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  return surface;
}

/** Total exported symbols across the surface — reported so coverage is visible, not assumed. */
export function surfaceSize(surface) {
  return Object.values(surface).reduce((total, exports) => total + Object.keys(exports).length, 0);
}

/**
 * The FF-API-01 comparison, as a pure function of two surfaces.
 *
 * Kept separate from `checkApiStability` so the rule can be tested exhaustively without invoking the
 * TypeScript compiler: the regression suite asserts that removing *each of* the ~2000 real baseline
 * exports produces a breach, which is only affordable when the diff is this cheap.
 *
 * Returns `{ pkg, name, kind, was, now }[]`; `kind` is `removed`, `signature_changed` or
 * `legacy_format`. An export present in `current` but absent from `baseline` is deliberately not
 * reported — that is an addition, and the contract is additive-only.
 */
export function diffApiSurface(baseline, current) {
  const breaches = [];

  for (const [pkg, exports] of Object.entries(baseline)) {
    if (Array.isArray(exports)) {
      breaches.push({ pkg, name: "*", kind: "legacy_format" });
      continue;
    }

    const now = current[pkg] ?? {};
    for (const [name, signature] of Object.entries(exports)) {
      if (!(name in now)) {
        breaches.push({ pkg, name, kind: "removed", was: signature });
      } else if (now[name] !== signature) {
        breaches.push({ pkg, name, kind: "signature_changed", was: signature, now: now[name] });
      }
    }
  }

  return breaches;
}

void dirname;
