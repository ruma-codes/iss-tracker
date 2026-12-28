# ISS Live Telemetry Tracker · v2.2

Track the International Space Station on Esri World Imagery and find its next predicted ground-track crossing over a country or territory.

## Quick start

Keep the thirteen files together. Serve the folder over HTTP or HTTPS, for example on GitHub Pages. To test alongside an existing site, upload the entire `ISS-Tracker-v2.2` directory under the published root and visit `/ISS-Tracker-v2.2/` relative to the site's base URL. Direct file access can block 3D web workers.

For a local preview with Python 3, run `python3 -m http.server 8000 --bind 127.0.0.1` inside the project directory and open [localhost](http://127.0.0.1:8000/). The separate preview helper in the ZIP automates this on a free port. Live data and the 2D map require internet. Full 3D uses WebGL 2. Opening index.html directly starts 3D Lite when you select 3D.

## Using the tracker

1. Select **Find next pass**. Enter a name in English or Spanish, or a country code. Use the suggestions or the arrow keys and Enter.
2. Check the estimated local and UTC entry and exit, duration and countdown. An ongoing pass counts as the current result. The prediction refreshes when it ends.
3. Follow the dashed blue line across the green outline. **Zoom to pass** restores this view. **Return to ISS** removes the prediction and centers the station. The yellow line shows the live track since opening the page or the last antimeridian crossing.
4. Choose **3D** to load the globe. Select **2D** at any time to return. The selection, countdown and telemetry are shared.
5. Drag, pinch or scroll to explore. Manual movement pauses camera tracking. **Follow ISS** locks the camera onto the station again. **Day / night** toggles sunlight based on current UTC, independent of the predicted pass time.

## Version 2.2

The globe temporarily reduces detail during rotation and zoom, then restores full resolution when the gesture ends. The 3D Lite renderer caches the star field, projected surface and border coordinates, and supports two-finger pinch zoom. The full Cesium renderer adjusts its resolution and tile detail during interaction.

## Time display and fallback

The main times use the time zone of the device, with UTC below. The countdown uses absolute timestamps and handles midnight and daylight saving automatically.

The 3D Lite fallback uses localGlobe.js and earthTiles.js to project Natural Earth II imagery (public domain, distributed with CesiumJS 1.124) onto a sphere. It supports dragging, pinch and wheel zoom and a simplified station icon. It approximates sunlight and uses lower resolution than full 3D. It also starts if Cesium fails to initialize.

## How it works

- `viewManager.js` loads [CesiumJS 1.124](https://cesium.com/platform/cesiumjs/) and its assets through jsDelivr only on request. The map stays available during loading and after initialization errors. The 3D render loop pauses in 2D mode.
- `globe.js` draws Esri satellite imagery over Natural Earth, country outlines, crossing markers, a blue projected ground track and a yellow live trail at observed altitude. The 3D trail uses up to 93 minutes of samples collected while the page is open. A gap longer than 30 seconds resets it.
- `station.js` builds an original simplified glTF model in memory. Its location uses live coordinates and altitude. Its orientation is illustrative and its minimum screen size is exaggerated for readability.

- `index.html` and `style.css` define the map, telemetry and responsive controls.
- `app.js` requests telemetry from [Where the ISS at?](https://www.wheretheiss.at/w/developer) roughly every two seconds, without overlapping requests.
- `search.js` handles autocomplete, the in-memory orbital data cache, countdown and Leaflet overlays.
- `predictor.js` converts orbital elements into ground positions with SGP4. It scans up to seven days, refines candidate segments to two-second spacing and intersects them with polygon boundaries, including holes and islands. The path splits at the antimeridian.
- `countries.js` contains 242 GeoJSON features from [Natural Earth Admin 0 Countries, 1:50m](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson), with a reduced set of properties. [Public domain](https://www.naturalearthdata.com/about/terms-of-use/). The JavaScript wrapper allows use from a local file.
- `satellite.min.js` contains [satellite.js 5.0.0](https://github.com/shashwatak/satellite-js) with its MIT license.

The browser also loads [Leaflet 1.9.4](https://leafletjs.com/), Esri World Imagery and the original [ISS icon](https://commons.wikimedia.org/wiki/File:International_Space_Station.svg).

## Interpretation and limitations

A crossing is one continuous interval over mapped land. Leaving and re-entering the same country creates separate intervals. Territories follow the dataset's grouping. Ocean areas and territorial waters are not added. The ISS may be visible from outside its ground track. This app does not predict visibility.

Times are estimates. Orbital changes and generalized borders can shift times or cause missed crossings, particularly for very small islands and near a border. The app rejects orbital elements older than 72 hours and refreshes the cache after one hour when needed. A seven-day search without a match is distinct from a country entirely beyond the orbit's latitude range.

## Manual checks

- Confirm the page starts in 2D. Switch to 3D and back during an active search. Check that the selected country, entry time and countdown remain consistent.
- Drag the globe, select **Follow ISS** and toggle **Day / night**. Check the station stays in view.
- Block Cesium on a fresh page and verify the 2D tracker and search still work.


- Search for España and Spain. Both should select the same feature. Compare the countdown after a few seconds.
- Search for Iceland. The app should explain the latitude limit and remove the previous track.
- Switch countries while calculating. Only the last selection should remain.
- Return to the ISS. Live coordinates should continue updating.
