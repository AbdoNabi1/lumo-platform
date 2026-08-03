/**
 * FF-TRACK-01 regression suite — no direct vendor tracking (ADR-0032, D-082).
 *
 * A governance rule that only ever runs against a clean repository proves nothing: it passes
 * identically whether it is working or completely broken. FF-API-01 spent months in exactly that
 * state. So this suite asserts both directions — every forbidden call **is** caught, and the things
 * that legitimately look like vendor calls are **not**.
 *
 * The false-positive half matters as much as the true-positive half. `@platform/tracking` contains
 * `gclid`, `fbclid`, `graph.facebook.com` and every vendor's name, because that is click-ID
 * vocabulary and endpoint configuration. A rule that fired on those would be fighting the very code
 * that upholds the guarantee, and the first engineer to hit it would disable the rule rather than
 * the code. A gate people route around is worse than no gate, because it still reads as green.
 */

import { describe, expect, it } from "vitest";

import { stripCommentsAndStrings } from "./lib.mjs";
import {
  checkNoDirectVendorTracking,
  isTrackingLayer,
  vendorScanSources,
  vendorTrackerHits,
} from "./run.mjs";

/** Runs the detector the way the check does: strip comments/strings first, then match. */
const scan = (source) => vendorTrackerHits(stripCommentsAndStrings(source));

describe("FF-TRACK-01: every forbidden vendor call is detected", () => {
  const FORBIDDEN = [
    ["Meta Pixel", 'fbq("track", "Purchase");'],
    ["Meta Pixel", 'window.fbq("track", "Purchase");'],
    ["Meta Pixel", '_fbq("track", "Lead");'],
    ["Google gtag.js", 'gtag("event", "purchase");'],
    ["Google gtag.js", 'window.gtag("event", "purchase");'],
    ["Google Tag Manager dataLayer", 'dataLayer.push({ event: "purchase" });'],
    ["TikTok Pixel", 'ttq.track("CompletePayment");'],
    ["TikTok Pixel", "ttq.page();"],
    ["Snapchat Pixel", 'snaptr("track", "PURCHASE");'],
    ["Pinterest Tag", 'pintrk("track", "checkout");'],
    ["LinkedIn Insight Tag", "lintrk('track', { conversion_id: 1 });"],
    ["Microsoft UET", 'uetq.push("event", "purchase", {});'],
    ["Microsoft UET", 'window.uetq.push("event", "purchase", {});'],
    ["X/Twitter Pixel", 'twq("event", "tw-purchase");'],
  ];

  it.each(FORBIDDEN)("detects %s in: %s", (vendor, source) => {
    const hits = scan(source);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.map((h) => h.vendor)).toContain(vendor);
  });

  it("reports the line the call is actually on", () => {
    const source = ["const a = 1;", "const b = 2;", 'fbq("track", "Purchase");'].join("\n");
    expect(scan(source)[0]).toMatchObject({ line: 3, vendor: "Meta Pixel" });
  });

  it("detects a call spread across whitespace", () => {
    // A formatter, or someone hiding from a naive grep, can put the paren on the next line.
    expect(scan('fbq\n  ("track", "Purchase");').length).toBeGreaterThan(0);
  });

  it("detects several distinct vendors in one file", () => {
    const source = ['fbq("track","Purchase");', 'gtag("event","purchase");', 'twq("event","x");'].join("\n");
    expect(new Set(scan(source).map((h) => h.vendor)).size).toBe(3);
  });
});

describe("FF-TRACK-01: legitimate code is not flagged", () => {
  const ALLOWED = [
    // Click-ID vocabulary — the engine's own domain language.
    'const ids = { fbclid, gclid, ttclid, msclkid, twclid };',
    'export const CLICK_ID_KEYS = ["fbclid", "gclid"] as const;',
    // Endpoint configuration — vendor hostnames are data, not calls.
    'const endpoint = "https://graph.facebook.com/v19.0/PIXEL/events";',
    // A vendor's name in an identifier is not an invocation.
    'const metaProfile = profiles.find((p) => p.key === "meta.capi");',
    'function buildGtagPayload(input: Input) { return input; }',
    // Comments and docs, including the canonical failure example from the requirement.
    '// Never write fbq("track", "Purchase") outside the tracking layers.',
    '/** Example of a violation: gtag("event", "purchase"). */',
    // Strings are data. A test fixture or an error message may quote a call.
    'const example = \'fbq("track", "Purchase")\';',
    'throw new Error("do not call gtag() directly");',
    // Substrings of longer identifiers must not trip the word-boundary patterns.
    "const fbqueue = makeQueue();",
    "const twqueue = [];",
  ];

  it.each(ALLOWED)("does not flag: %s", (source) => {
    expect(scan(source)).toEqual([]);
  });
});

describe("FF-TRACK-01: the layer allowlist", () => {
  it("permits exactly the approved tracking layers", () => {
    expect(isTrackingLayer("packages/tracking/src/collector/collector.ts")).toBe(true);
    expect(isTrackingLayer("packages/tracking/src/runtime/delivery-runtime.ts")).toBe(true);
    expect(isTrackingLayer("packages/tracking/src/delivery/adapters.ts")).toBe(true);
    expect(isTrackingLayer("apps/collector/src/index.ts")).toBe(true);
  });

  it("permits nothing else — including the rest of the tracking package", () => {
    // The pipeline stages are not a vendor-facing layer. Only Delivery and its adapters talk to a
    // vendor; a pixel call in `pipeline/` would be a second path from inside the engine itself.
    expect(isTrackingLayer("packages/tracking/src/pipeline/attribution.ts")).toBe(false);
    expect(isTrackingLayer("packages/tracking/src/index.ts")).toBe(false);
    expect(isTrackingLayer("apps/storefront/product/page.tsx")).toBe(false);
    expect(isTrackingLayer("apps/runtime/src/tracking/tracking-ingest.ts")).toBe(false);
    expect(isTrackingLayer("services/orders/src/domain/order.ts")).toBe(false);
    expect(isTrackingLayer("edge/worker.ts")).toBe(false);
  });

  it("the Browser SDK is NOT a vendor-permitted layer (M7) — it is a Collector client only", () => {
    // M6 placeholder-listed `browser/` here as "reserved for M7, decided but not yet built". M7's
    // confirmed architecture is that the SDK talks to exactly one HTTP endpoint (the Collector) and
    // touches no vendor surface, so the placeholder was removed rather than kept "just in case" — an
    // unused permission on the one client-side surface is the easiest place for a pasted pixel
    // snippet to go unnoticed.
    expect(isTrackingLayer("packages/tracking/src/browser/sdk.ts")).toBe(false);
    expect(isTrackingLayer("packages/tracking/src/browser/install.ts")).toBe(false);
  });

  it("is not defeated by a path that merely contains an approved segment", () => {
    expect(isTrackingLayer("apps/storefront/apps/collector/page.tsx")).toBe(false);
    expect(isTrackingLayer("vendor/apps/collector/x.ts")).toBe(false);
  });
});

describe("FF-TRACK-01: scan coverage", () => {
  it("reaches the file types and roots the requirement names", () => {
    const paths = vendorScanSources().map((p) => p.replace(/\\/g, "/"));

    // The canonical violation in the requirement is a Next.js page component, which `tsSources()`
    // would have missed twice over: wrong extension, and not under a `src/` segment.
    expect(paths.some((p) => p.endsWith(".tsx"))).toBe(true);
    expect(paths.some((p) => p.includes("/apps/"))).toBe(true);
    expect(paths.some((p) => p.includes("/packages/"))).toBe(true);
    expect(paths.some((p) => p.includes("/services/"))).toBe(true);
    expect(paths.some((p) => p.includes("/scripts/"))).toBe(true);
  });

  it("scans a meaningful number of files", () => {
    // Guards against a walk that silently returns almost nothing — the failure mode where the rule
    // passes because it looked at four files.
    expect(vendorScanSources().length).toBeGreaterThan(500);
  });
});

describe("FF-TRACK-01: the repository is currently clean", () => {
  it("finds no direct vendor tracking anywhere", () => {
    // This is the invariant ADR-0032 set out to establish rather than retrofit: the platform has
    // never had a direct vendor call, and this asserts it stays that way.
    expect(checkNoDirectVendorTracking()).toEqual([]);
  });
});
