# ISS Tracker

I started with a live map of the International Space Station and a yellow line tracing its path. Then I added a search box so I could pick a country and see when the ISS would fly over it next.

Try typing `España` or `Spain` into **Find next pass**. The dashed blue line shows the predicted crossing. You can switch between the map and the 3D globe without losing the countdown.

## What counts as a pass?

A pass over the Canary Islands counts as a pass over Spain, even if the ISS never crosses the mainland. The tracker checks for crossings over land up to seven days ahead. It doesn’t predict visibility from your town.

## Running it locally

Open `index.html` in a browser with an internet connection. This gives you the 2D map and a lightweight globe. For the full 3D view, run `python3 -m http.server 8000 --bind 127.0.0.1` in the project folder and visit [127.0.0.1:8000](http://127.0.0.1:8000/).

## Built with

The tracker uses plain JavaScript, [Leaflet](https://leafletjs.com/) and [CesiumJS](https://cesium.com/platform/cesiumjs/). [Where the ISS at?](https://www.wheretheiss.at/w/developer) provides live positions and orbital data. [satellite.js](https://github.com/shashwatak/satellite-js) calculates future positions in the browser.

Map imagery by Esri. Country borders and the lightweight globe texture come from [Natural Earth](https://www.naturalearthdata.com/). [ISS icon on Wikimedia Commons](https://commons.wikimedia.org/wiki/File:International_Space_Station.svg).
