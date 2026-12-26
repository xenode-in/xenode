# Xenode Labs

The public homepage at `https://labs.xenode.in` is a separate Next.js workspace.
It has no login, cookies for authentication, database, or storage credentials.
Keep Labs outside the product, OAuth, realtime, and key handoff allowlists.

## Product pages

The homepage features one product. Change its name, price and demo scripts in
[app/voice/product.ts](app/voice/product.ts). The name feeds the page title,
metadata and visible copy. Keep price null until pricing is confirmed.
The demos simulate commands and responses in the browser without microphone access.

Each product can use its own component and CSS module like
[Showcase](app/voice/Showcase.tsx). Keep shared navigation in the Labs shell.

## Preview and verify

From the repository root after `npm ci`, run `npm run dev:labs` and visit
[localhost:3003](http://localhost:3003). The Visit Xenode link uses the
configured `DRIVE_ORIGIN` or local Drive on port 3000 in development.

```powershell
npm run test -w @xenode/labs
npm run lint -w @xenode/labs
npm run typecheck
$env:DRIVE_ORIGIN = "https://xenode.in"
npm run build -w @xenode/labs
npm run start -w @xenode/labs
```

## Deploy

The shared Compose stack includes the `labs` service on port 3003.
With the stack environment configured, run `docker compose up -d --build labs`.
Alternatively build the image separately from the repository root.

```powershell
docker build -f deploy/app.Dockerfile --build-arg APP=labs --build-arg DRIVE_ORIGIN=https://xenode.in -t xenode-labs .
```

Point DNS for `labs.xenode.in` at the deployment ingress and route HTTPS for
that hostname to Labs on port 3003. Verify the certificate, homepage,
demo playback and section links. The canonical URL is fixed in
[app/layout.tsx](app/layout.tsx). Rebuild for product edits or changes to the Drive URL.
