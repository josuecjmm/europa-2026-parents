# Viaje a Europa 2026

This is a static PWA for my parents' Europe trip (27 Nov – 9 Dec 2026). It has a day view like a calendar, a list of the whole trip, a customs (aduanas) screen, and Google Maps links. It works offline once it has been opened.

## Updating the trip

All content lives in **`data/itinerary.json`**:

- `events`: each item has `type` (`flight`, `connection`, `transfer`, `airport`, `hotel`), ISO times with an offset, and the time zone where it starts and ends.
- `places`: Google Maps search text for each place.
- `days`: optional city label and time zone per day. Days without an entry default to `Europe/Madrid`.
- `hotels`: fill this in and they appear on the customs screen.

After changing any file, bump `VERSION` in `sw.js` so installed phones pick up the update.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy (GitHub Pages)

Push to GitHub, then go to Settings → Pages → Deploy from branch `main` / root. There is no build step.
