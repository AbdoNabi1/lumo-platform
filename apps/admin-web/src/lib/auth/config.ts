import { optionalEnv, requireProdEnv } from "@/lib/env";

/**
 * Ory Hydra/Kratos config for admin-web's login integration (Phase A.32). Server-only — never
 * imported from a Client Component. Defaults match `infrastructure/docker/docker-compose.yml`'s
 * local ports so `pnpm dev` works without any env file, same convention as `lib/api/client.ts`.
 *
 * Phase A.34 (A.33 P0 #3/#7): every value that used to silently fall back to `localhost` or a
 * placeholder secret now fails closed outside `APP_ENV=local|development` — see `lib/env.ts`.
 */
export const authConfig = {
  hydraPublicUrl: requireProdEnv("HYDRA_PUBLIC_URL", "http://localhost:4444"),
  hydraAdminUrl: requireProdEnv("HYDRA_ADMIN_URL", "http://localhost:4445"),
  kratosPublicUrl: requireProdEnv("KRATOS_PUBLIC_URL", "http://localhost:4433"),
  issuerUrl: requireProdEnv("AUTH_ISSUER_URL", "http://localhost:4444/"),
  jwksUrl: requireProdEnv("AUTH_JWKS_URL", "http://localhost:4444/.well-known/jwks.json"),
  audience: optionalEnv("AUTH_AUDIENCE", "lumo-admin"),
  clientId: optionalEnv("AUTH_CLIENT_ID", "lumo-admin-web"),
  // No fallback at all, ever (A.33 P0 #3 — this was the single most important finding in that
  // section: an unset AUTH_CLIENT_SECRET must never silently authenticate against Hydra using a
  // well-known placeholder string). Dev/local also has no default here — `pnpm dev` reads it from
  // `.env.local`, same as `scripts/dev/seed-auth-local.mjs`'s own required-not-defaulted secret.
  clientSecret: requireProdEnv("AUTH_CLIENT_SECRET", "lumo-admin-web-secret-change-me"),
  // Phase A.34 (A.33 P0 #5/#6): unset (host-only cookie) is the correct LOCAL default — that's
  // what makes the localhost port-blindness login bridge work (login/page.tsx's doc comment).
  // Production sets COOKIE_DOMAIN to the parent domain admin-web shares with Kratos/Hydra.
  cookieDomain: process.env["COOKIE_DOMAIN"],
  cookieSameSite: optionalEnv("COOKIE_SAME_SITE", "lax") as "lax" | "strict" | "none",
} as const;

export const SESSION_COOKIE = "lumo_admin_session";
export const OAUTH_STATE_COOKIE = "lumo_oauth_state";
export const RETURN_TO_COOKIE = "lumo_return_to";
