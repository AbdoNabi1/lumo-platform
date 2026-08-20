import { NextResponse, type NextRequest } from "next/server";
import {
  authConfig,
  OAUTH_STATE_COOKIE,
  RETURN_TO_COOKIE,
  SESSION_COOKIE,
} from "@/lib/auth/config";
import { fetchWithTimeout } from "@/lib/fetch-with-timeout";

/**
 * OAuth2 authorization_code callback (Phase A.32) — the `redirect_uri` registered on the
 * `lumo-admin-web` Hydra client. Exchanges the code for a real RS256 JWT at Hydra's token
 * endpoint and stores it as an httpOnly session cookie; nothing else in the app ever sees a
 * client secret or talks to Hydra's token endpoint directly.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = request.nextUrl;
  const error = searchParams.get("error");
  if (error !== null) {
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error)}`, origin));
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (code === null || state === null || expectedState === undefined || state !== expectedState) {
    return NextResponse.redirect(new URL("/login?error=invalid_state", origin));
  }

  const tokenResponse = await fetchWithTimeout(`${authConfig.hydraPublicUrl}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: new URL("/auth/callback", origin).toString(),
      client_id: authConfig.clientId,
      client_secret: authConfig.clientSecret,
    }),
  });
  if (!tokenResponse.ok) {
    return NextResponse.redirect(new URL("/login?error=token_exchange_failed", origin));
  }
  const tokens = (await tokenResponse.json()) as { access_token: string; expires_in: number };

  const returnTo = request.cookies.get(RETURN_TO_COOKIE)?.value ?? "/";
  const response = NextResponse.redirect(new URL(returnTo, origin));
  response.cookies.set(SESSION_COOKIE, tokens.access_token, {
    httpOnly: true,
    secure: true,
    sameSite: authConfig.cookieSameSite,
    domain: authConfig.cookieDomain,
    path: "/",
    maxAge: tokens.expires_in,
  });
  // Same domain/path the state/return-to cookies were set with (middleware.ts) — delete() with
  // mismatched attributes silently no-ops instead of clearing them.
  response.cookies.set(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: authConfig.cookieSameSite,
    domain: authConfig.cookieDomain,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(RETURN_TO_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: authConfig.cookieSameSite,
    domain: authConfig.cookieDomain,
    path: "/",
    maxAge: 0,
  });
  return response;
}
