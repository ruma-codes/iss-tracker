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
// Added 'bounds' property to stop Esri from rendering "Data not available" tiles at the edges
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri',
    noWrap: true,
    bounds: bounds 
}).addTo(map);

// 3. Original ISS Icon Setup with Bright Styling
const issIcon = L.icon({
    iconUrl: 'https://upload.wikimedia.org/wikipedia/commons/d/d0/International_Space_Station.svg',
    iconSize: [60, 38],
    iconAnchor: [30, 19],
    className: 'iss-icon-bright' // Applies the CSS neon glow
});

const marker = L.marker([0, 0], { icon: issIcon }).addTo(map);

// High-Visibility Yellow Ground Track (Trajectory)
const trajectory = L.polyline([], { color: '#FFFF00', weight: 4 }).addTo(map);

let firstLoad = true;
let previousLongitude = null;

// 4. Asynchronous Telemetry Polling Function
async function getISSData() {
    try {
        const response = await fetch('https://api.wheretheiss.at/v1/satellites/25544');
        const data = await response.json();
        const { latitude, longitude, altitude, velocity } = data;

        // Update Marker Coordinates
        const currentCoords = [latitude, longitude];
        marker.setLatLng(currentCoords);

        // Antimeridian Cross Detection (Prevents horizontal wrap artifacts)
        if (previousLongitude !== null && Math.abs(longitude - previousLongitude) > 180) {
            trajectory.setLatLngs([]); 
        }

        trajectory.addLatLng(currentCoords);
        previousLongitude = longitude;

        // Auto-center Map on Initial Satellite Acquisition
        if (firstLoad) {
            map.setView(currentCoords, 3);
            firstLoad = false;
        }

        // Update DOM Telemetry Elements
        document.getElementById('lat').textContent = latitude.toFixed(4) + '°';
        document.getElementById('lon').textContent = longitude.toFixed(4) + '°';
        document.getElementById('alt').textContent = altitude.toFixed(2);
        document.getElementById('vel').textContent = Math.round(velocity).toLocaleString();

    } catch (error) {
        console.error('Error fetching ISS telemetry data:', error);
    }
}

// Initial Telemetry Call & Continuous Polling Interval (Every 2 seconds)
getISSData();
setInterval(getISSData, 2000);