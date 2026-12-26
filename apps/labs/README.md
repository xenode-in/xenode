# Xenode Labs

The public homepage at `https://labs.xenode.in` is a separate Next.js workspace.
It has no login, cookies for authentication, database, or storage credentials.
Keep Labs outside the product, OAuth, realtime, and key handoff allowlists.

## Homepage animation

The aurora is drawn locally on canvas. The palette button changes the mode and
color. Labs defaults to dark mode with Xenode Green and remembers each
choice in this browser on the Labs origin. Replay returns to its opening
frame and Pause freezes it. Reduced motion starts on a still frame until
the visitor opts in. Playback suspends when the hero is offscreen, a post
is open or the tab is hidden.

## Write a journal entry

Add an object to `entries` in [app/posts.ts](app/posts.ts). Each paragraph is
plain text. Use a unique slug and keep it stable after publication. The date
controls sorting, not scheduled publication. Every entry goes live on deploy.

```ts
{
  slug: "a-new-experiment",
  title: "A new experiment",
  date: "2026-12-25",
  category: "Engineering",
  artwork: "threads",
  paragraphs: [
    "What question did we start with?",
    "What did we learn?",
  ],
},
```

Choose `threads`, `layers`, or `lens` for the cover. Categories appear automatically.
The newest post comes first. Share the entry at
`https://labs.xenode.in/#a-new-experiment`. Posts and About open on the homepage.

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
journal links and artwork controls. The canonical URL is fixed in
[app/layout.tsx](app/layout.tsx). Rebuild for new posts or changes to the Drive URL.
