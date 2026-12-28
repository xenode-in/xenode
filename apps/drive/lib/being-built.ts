import { NextResponse } from "next/server";

/**
 * While BEING_BUILT is "true", nobody can log in, sign up or open Drive: a page
 * says so. The public homepage is served elsewhere (deploy/production.compose.yaml). What Xenode Ease needs goes on to work: its accounts and
 * gateway, payments and scheduled jobs, and what everybody may read about their
 * data. The admin panel has a host of its own.
 */
const OPEN = ["/api/freefall/", "/api/payment/razorpay/webhook", "/api/cron/", "/privacy", "/terms"];
/** The pictures of those two pages. */
const PICTURE = /^\/[\w-]+\.(?:png|svg|webp|ico)$/u;

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Xenode is not open yet</title>
<style>
  :root { color-scheme: light dark; --ground: #fafafa; --ink: #18181b; --quiet: #52525b; }
  @media (prefers-color-scheme: dark) { :root { --ground: #09090b; --ink: #fafafa; --quiet: #a1a1aa; } }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--ground); color: var(--ink);
    font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 32rem; padding: 2rem; }
  p.name { margin: 0 0 2rem; font-weight: 600; letter-spacing: -0.01em; }
  h1 { margin: 0 0 .75rem; font-size: clamp(1.75rem, 5vw, 2.5rem); line-height: 1.15; letter-spacing: -0.025em; }
  p { margin: 0; color: var(--quiet); }
  p.name { color: var(--ink); }
  a.home { display: inline-block; margin-top: 2rem; padding: .625rem 1.125rem; border-radius: .5rem; background: var(--ink); color: var(--ground);
    font-size: .9375rem; font-weight: 500; text-decoration: none; }
  a.home:focus-visible { outline: 2px solid var(--ink); outline-offset: 3px; }
</style>
</head>
<body><main>
<p class="name">Xenode</p>
<h1>Sign-in is not open yet.</h1>
<p>We are still building Xenode Drive and Photos, so nobody can log in or sign up right now. You can already read what Xenode is about.</p>
<a class="home" href="https://xenode.in/">Back to the homepage</a>
</main></body>
</html>`;

/** The answer for a visitor, or null when this request goes on as usual. */
export function beingBuilt(pathname: string): NextResponse | null {
  if (process.env.BEING_BUILT !== "true") return null;
  if (OPEN.some((path) => pathname === path || (path.endsWith("/") && pathname.startsWith(path))) || PICTURE.test(pathname)) return null;
  // 503: search engines and apps understand that it is only for a while
  const headers = { "Cache-Control": "no-store", "Retry-After": "86400", "X-Robots-Tag": "noindex" };
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Xenode is not open yet. Please come back soon.", code: "being_built" }, { status: 503, headers });
  }
  return new NextResponse(PAGE, {
    status: 503,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
