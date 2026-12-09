# Deployment

`pnpm build` produces a static site in `dist/`. Any static host works. The build uses relative paths, so it runs from a domain root or a subfolder without configuration.

Location needs HTTPS. Every host below provides it.

## GitHub Pages (set up in this repo)

`.github/workflows/deploy.yml` builds and deploys on every push to `main`, once a day, and on manual run.

One-time setup: repository Settings, Pages, set Source to "GitHub Actions".

The daily run exists to refresh events: it runs `scripts/fetch_events.py` before building. If the events feed is down the previous `events.json` is deployed again.

## Other hosts

| Host | Build command | Output folder |
| --- | --- | --- |
| Vercel | `pnpm build` | `dist` |
| Netlify | `pnpm build` | `dist` |
| Cloudflare Pages | `pnpm build` | `dist` |
| AWS S3 + CloudFront | run `pnpm build`, upload `dist/` | n/a |

On these hosts the events file only refreshes when a build runs. Trigger a daily build with the host's deploy hook, or keep the GitHub workflow for that.

## Outside services the site calls

- `tiles.openfreemap.org` for the basemap and label fonts. Free, no key. If it is unreachable the campus still renders on a plain background, without labels

- `s3.amazonaws.com/elevation-tiles-prod` (AWS Terrain Tiles, public, no key) for hill heights, only while terrain is switched on

Nothing else. No analytics, no backend.

## Offline and updates

The site installs a service worker (`public/sw.js`) that keeps a copy of the app and the campus basemap on the device. It needs HTTPS, which all the hosts above provide. A new deploy reaches returning users on their next online visit because the page itself is always fetched from the network first. Details are in [architecture.md](architecture.md#offline).

## Do we need a database?

Not yet. A campus is about 600 KB of JSON, served from a CDN and cached by the browser, and routing runs on the phone. A database would add cost and a server to keep running without making anything faster.

Add PostGIS (self-hosted, or on Amazon RDS, which supports the PostGIS extension) when one of these becomes true:

- Many campuses, so that loading a whole campus file is wasteful and data should be queried by area
- Data that users create: saved places, reports of closed paths, crowd-sourced corrections
- Data edited by staff through an admin screen rather than through scripts
- Indoor maps or room-level search, where the data gets large

The path there keeps the app unchanged: load the campus pack files into PostGIS tables (`buildings`, `paths`, `entrances`, `pois`, `events`, each with a `campus_id` and a geometry column), and put a small API in front that returns the same JSON shapes described in [data.md](data.md). `src/lib/campus.js` is the only file that fetches data, so it is the only file that would change.
