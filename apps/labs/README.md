# Xenode Labs

The public homepage at `https://labs.xenode.in` is a separate Next.js workspace.
It has no login, cookies for authentication, database, or storage credentials.
Keep Labs outside the product, OAuth, realtime, and key handoff allowlists.

## Appearance

The public wordmark is Xenode. The portfolio uses the shared appearance menu and defaults to dark mode with Xenode Green. Freefall uses the same mode preference and its own coral, rose and violet palette, independent of the homepage accent.

The original aurora leads into the product grid at `/#products`. Its playback pauses offscreen and in hidden tabs. Reduced motion starts on a still frame. The palette also changes the aurora.

## Product pages

The portfolio at / lists products in [app/page.tsx](app/page.tsx). Add a route per custom page or use a configured app origin. The voice assistant opens at /freefall. Change its name, price and demo scripts in
[app/voice/product.ts](app/voice/product.ts). The name feeds the page title,
metadata and visible copy. Keep price null until pricing is confirmed.
The demos simulate commands and responses in the browser without microphone access.

Each product can use its own component and CSS module like
[Showcase](app/voice/Showcase.tsx). Keep shared navigation in the Labs shell.

## Preview and verify

From the repository root after `npm ci`, run `npm run dev:labs` and visit
[localhost:3003](http://localhost:3003). The Visit Xenode link uses the
configured `DRIVE_ORIGIN`. Photos uses `PHOTOS_ORIGIN`. Local defaults use ports 3000 and 3002.

```powershell
npm run test -w @xenode/labs
npm run lint -w @xenode/labs
npm run typecheck
$env:DRIVE_ORIGIN = "https://xenode.in"
$env:PHOTOS_ORIGIN = "https://photos.xenode.in"
npm run build -w @xenode/labs
npm run start -w @xenode/labs
```

## Deploy

The shared Compose stack includes the `labs` service on port 3003.
With the stack environment configured, run `docker compose up -d --build labs`.
Alternatively build the image separately from the repository root.

```powershell
docker build -f deploy/app.Dockerfile --build-arg APP=labs --build-arg DRIVE_ORIGIN=https://xenode.in --build-arg PHOTOS_ORIGIN=https://photos.xenode.in -t xenode-labs .
```

Point DNS for `labs.xenode.in` at the deployment ingress and route HTTPS for
that hostname to Labs on port 3003. Verify the certificate, homepage,
demo playback and section links. Canonical URLs use the Labs origin in
[app/Shell.tsx](app/Shell.tsx). Rebuild for product edits or changes to either app URL.
