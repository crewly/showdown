# Showdown

A round-based arena shooter for the browser, from 1v1 up to 5v5, uneven teams included. Bots take the empty places. Build cover, then fight. Plays with mouse and keyboard, or by touch in landscape.

## Run it

    npm install
    npm start          # http://localhost:8080, bots and online matches

`npm test` checks types and the fairness rules. `npm run build` writes `dist/showdown.html`, a single page that plays bot matches on its own.

## Put it online

**Game page (GitHub Pages).** Every push to `main` publishes the page. Bot matches need nothing else.

**Online matches.** They need the small Node server, which keeps no files and fits a free plan. On Render, choose New, Blueprint, and pick this repository: `render.yaml` does the rest. Any host that runs Node or the included `Dockerfile` also works. Then:

1. In this repository, under Settings, Secrets and variables, Actions, Variables, add `SHOWDOWN_SERVER` with the server's address, such as `https://showdown.onrender.com`, and run the publish workflow again.
2. To update the server with every push, copy the Deploy Hook from the service's settings on Render into a repository secret named `RENDER_DEPLOY_HOOK`. Otherwise deploy the latest commit by hand there: a page and a server with different rules refuse to play together.
3. On the server, `ALLOWED_ORIGINS` lists the sites that may connect. `render.yaml` sets it for this repository's page.

4. `MAX_SEATS` caps how many players and bots the server hosts at once, 24 unless set. A full 5v5 with ten people sends about 190 MB an hour, a 1v1 far less, so keep an eye on the plan's monthly traffic.

The server also serves the game itself, so its own address works too.

## Where things are

- `shared/` rules that run on both sides: movement, weapons, building checks, gadgets, characters, bots, and the match referee
- `shared/lessons*.ts` the training lessons, `shared/drill.ts` the referee that runs them, `shared/yard.ts` the practice map. A new character, gadget or weapon gets a plain lesson by itself until somebody writes one
- `client/` drawing, sound, input and menus
- `server/` online matches
- `shared/maps-large.ts` the roomier arenas for teams and where everybody starts. `test/teamsim.ts` plays bot team matches and prints how they go
- `shared/skins.ts` lists the skins, their odds and the crate rules. `client/skinart.ts` paints them. `client/inventory.ts` keeps them in the browser, behind an interface that a server could implement instead.
- `shared/config.ts` holds the movement and match numbers. In a bot match, Menu, Tune movement changes them live.
