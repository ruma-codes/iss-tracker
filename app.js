// 1. Initialize Map with Viewport Constraints
const bounds = [
    [-90, -180],
    [90, 180]
];

const map = L.map('map', {
    maxBounds: bounds,
    maxBoundsViscosity: 1.0,
    minZoom: 2
}).setView([0, 0], 2);

// 2. High-Resolution Satellite Map Layer (Esri World Imagery)
// Keep tiles within the map bounds to avoid empty images at the edges.
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri',
    noWrap: true,
    bounds: bounds
}).addTo(map);

// 3. ISS Icon and Live Ground Track
const issIcon = L.icon({
    iconUrl: 'https://upload.wikimedia.org/wikipedia/commons/d/d0/International_Space_Station.svg',
    iconSize: [60, 38],
    iconAnchor: [30, 19],
    className: 'iss-icon-bright' // Applies the CSS neon glow
});

const marker = L.marker([0, 0], { icon: issIcon });

// High-Visibility Yellow Ground Track (Trajectory)
const trajectory = L.polyline([], { color: '#FFFF00', weight: 4 }).addTo(map);

let firstLoad = true;
let browsingPass = false;
let lastFix = 0;
const liveStatus = document.getElementById('live-status');
let previousLongitude = null;

// 4. Asynchronous Telemetry Polling Function
async function getISSData() {
    const started = Date.now();

    try {
        const response = await fetch('https://api.wheretheiss.at/v1/satellites/25544', {
            signal: AbortSignal.timeout(9000)
        });
        if (!response.ok) {
            throw Error('Telemetry unavailable');
        }
        const data = await response.json();
        const { latitude, longitude, altitude, velocity } = data;

        // Reject incomplete positions and timestamps more than one minute from the device clock.
        if (
            ![latitude, longitude, altitude, velocity, data.timestamp].every(Number.isFinite) ||
            Math.abs(Date.now() - data.timestamp * 1000) > 60000
        ) {
            throw Error('Stale telemetry');
        }
        liveStatus.textContent = '';
        if (!map.hasLayer(marker)) {
            marker.addTo(map);
        }

        // Avoid drawing a straight line across a gap in the live data.
        if (Date.now() - lastFix > 30000) {
            trajectory.setLatLngs([]);
        }
        lastFix = Date.now();

        // Update Marker Coordinates
        const currentCoords = [latitude, longitude];
        marker.setLatLng(currentCoords);

        // Antimeridian Cross Detection (Prevents horizontal wrap artifacts)
        if (previousLongitude !== null && Math.abs(longitude - previousLongitude) > 180) {
            trajectory.setLatLngs([]);
        }

        trajectory.addLatLng(currentCoords);
        previousLongitude = longitude;

        // Both views share this fix. The globe also needs the altitude in kilometers.
        window.ViewManager?.telemetry(latitude, longitude, altitude);

        // Keep the selected country in view if telemetry arrives during a search.
        if (firstLoad && !browsingPass) {
            map.setView(currentCoords, 3);
            firstLoad = false;
        }

        // Update DOM Telemetry Elements
        document.getElementById('lat').textContent = latitude.toFixed(4) + '°';
        document.getElementById('lon').textContent = longitude.toFixed(4) + '°';
        document.getElementById('alt').textContent = altitude.toFixed(2);
        document.getElementById('vel').textContent = Math.round(velocity).toLocaleString();
    } catch (error) {
        liveStatus.textContent = 'Live updates paused · Retrying…';
    } finally {
        // Aim for one update every two seconds without overlapping requests.
        setTimeout(getISSData, Math.max(1000, 2000 - (Date.now() - started)));
    }
}

// 5. Start Live Telemetry Updates
getISSData();
