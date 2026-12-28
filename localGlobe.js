// 1. Assemble a Local Texture Without Network Requests or WebGL
async function createLocalGlobe(container, state, setFollow) {
    const texture = document.createElement('canvas');
    texture.width = 2048;
    texture.height = 1024;
    const source = texture.getContext('2d');
    await Promise.all(
        earthTiles.map(async (url, index) => {
            const tile = new Image();
            tile.src = url;
            await tile.decode();
            source.drawImage(tile, (index % 8) * 256, Math.floor(index / 8) * 256);
        })
    );
    const pixels = source.getImageData(0, 0, 2048, 1024).data;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.style.touchAction = 'none';
    canvas.style.display = 'block';
    container.append(canvas);
    const rad = Math.PI / 180;
    let lon = 0,
        lat = 22,
        zoom = 1,
        radius,
        cx,
        cy,
        pending;
    let active = false;
    const stars = Array.from({ length: 950 }, () => [Math.random(), Math.random(), Math.random()]);
    const panel = document.getElementById('controls');

    // 2. Project Geographic Positions and Hide the Far Side
    function project([latitude, longitude], height = 0) {
        const a = latitude * rad,
            d = (longitude - lon) * rad,
            b = lat * rad;
        const scale = 1 + height / 6371;
        const z = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d);
        if (z < 0 && scale * scale * (1 - z * z) < 1) {
            return null;
        }
        return [
            cx + radius * scale * Math.cos(a) * Math.sin(d),
            cy - radius * scale * (Math.sin(a) * Math.cos(b) - Math.cos(a) * Math.sin(b) * Math.cos(d))
        ];
    }

    function line(points, color, width, dashed = false) {
        ctx.beginPath();
        let connected = false;
        for (const point of points) {
            const xy = project(point, point[2]);
            if (xy) {
                if (connected) ctx.lineTo(...xy);
                else ctx.moveTo(...xy);
            }
            connected = Boolean(xy);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dashed ? [8, 6] : []);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // 3. Cache the Star Field and Reuse the Surface Buffer
    const sky = document.createElement('canvas');
    const layer = document.createElement('canvas');
    const paint = layer.getContext('2d');
    let image;
    let lastSurface;
    let moving = false;
    let settleTimer;
    let country;
    let rings = [];

    function resize() {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width === canvas.width && height === canvas.height && sky.width === width) return;
        canvas.width = sky.width = width;
        canvas.height = sky.height = height;
        const background = sky.getContext('2d');
        background.fillStyle = '#030817';
        background.fillRect(0, 0, width, height);
        background.fillStyle = '#b7d4ff';
        for (const [x, y, size] of stars) {
            background.fillRect(x * width, y * height, size * 1.6, size * 1.6);
        }
    }

    // 4. Reduce Only the Earth Texture During Gestures
    // Keep borders, labels and the ISS sharp. Clip the work to the visible part of the sphere.
    function surface() {
        const x0 = Math.max(0, Math.floor(cx - radius));
        const y0 = Math.max(0, Math.floor(cy - radius));
        const spanX = Math.min(canvas.width, Math.ceil(cx + radius)) - x0;
        const spanY = Math.min(canvas.height, Math.ceil(cy + radius)) - y0;
        const scale = moving ? Math.min(0.75, Math.sqrt(100000 / (spanX * spanY))) : 1;
        const width = Math.ceil(spanX * scale);
        const height = Math.ceil(spanY * scale);

        // A telemetry update while exploring changes the trail, not the underlying globe.
        const minute = state.lighting ? Math.floor(Date.now() / 60000) : 0;
        const key = [cx, cy, lon, lat, radius, width, height, spanX, spanY, minute].join('/');
        if (key !== lastSurface) {
            if (!image || width !== layer.width || height !== layer.height) {
                layer.width = width;
                layer.height = height;
                image = paint.createImageData(width, height);
            }
            shade(width, height, x0, y0, spanX / width, spanY / height);
            paint.putImageData(image, 0, 0);
            lastSurface = key;
        }
        ctx.drawImage(layer, x0, y0, spanX, spanY);
    }

    function shade(width, height, x0, y0, stepX, stepY) {
        const now = new Date();
        const day = (now - Date.UTC(now.getUTCFullYear(), 0, 1)) / 86400000;
        const declination = 23.44 * rad * Math.sin(((day - 79) * 2 * Math.PI) / 365.24);
        const sun = Math.PI - (day % 1) * 2 * Math.PI - lon * rad;
        const sinB = Math.sin(lat * rad),
            cosB = Math.cos(lat * rad);
        const east = Math.cos(declination) * Math.sin(sun);
        const meridian = Math.cos(declination) * Math.cos(sun);
        const pole = Math.sin(declination);

        for (let j = 0; j < height; j++) {
            const v = (cy - j * stepY - y0) / radius;
            for (let i = 0; i < width; i++) {
                const u = (i * stepX + x0 - cx) / radius;
                const depth = 1 - u * u - v * v;
                const offset = (j * width + i) * 4;
                if (depth < 0) {
                    image.data[offset + 3] = 0;
                    continue;
                }
                image.data[offset + 3] = 255;
                const z = Math.sqrt(depth);
                const north = v * cosB + z * sinB;
                const front = z * cosB - v * sinB;
                const tx = Math.floor(1024 + ((Math.atan2(u, front) + lon * rad) * 1024) / Math.PI) & 2047;
                const ty = Math.min(1023, Math.max(0, Math.floor(512 - (Math.asin(north) * 1024) / Math.PI)));
                const idx = (ty * 2048 + tx) * 4;
                const cosine = u * east + front * meridian + north * pole;
                const daylight = state.lighting
                    ? 0.26 + 0.78 * Math.min(1, Math.max(0, cosine * 3 + 0.42))
                    : 1;
                const edge = 1 - z;
                const rim = edge * edge * edge;
                image.data[offset] = pixels[idx] * daylight + rim * 48;
                image.data[offset + 1] = pixels[idx + 1] * daylight + rim * 109;
                image.data[offset + 2] = pixels[idx + 2] * daylight + rim * 162;
            }
        }
    }

    // 5. Draw the Shared Prediction and Live Trail Above the Earth
    function draw() {
        pending = null;
        if (!active) return;
        resize();
        if (!canvas.width || !canvas.height) return;
        const box = panel.getBoundingClientRect();
        const narrow = canvas.width <= 700;
        const bottom = box.top > canvas.height * 0.3;
        const top = narrow && !bottom ? box.bottom : 58;
        const right = narrow || bottom ? canvas.width : box.left;
        const base = bottom ? box.top : canvas.height - 44;
        cx = right / 2;
        cy = (base + top) / 2;
        radius = Math.max(50, Math.min(right, base - top) * 0.435) * zoom;
        ctx.drawImage(sky, 0, 0);
        if (radius < Math.hypot(Math.max(cx, canvas.width - cx), Math.max(cy, canvas.height - cy))) {
            // A gradient avoids blurring a large off-screen disk when zoomed in.
            const halo = ctx.createRadialGradient(cx, cy, radius - 1, cx, cy, radius + 24);
            halo.addColorStop(0, '#46b3ff96');
            halo.addColorStop(1, '#46b3ff00');
            ctx.fillStyle = halo;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        surface();
        if (country !== state.country) {
            country = state.country;
            rings = [];
            if (country) {
                const geo = country.geometry;
                const polygons = geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates;
                rings = polygons.flat().map(ring => ring.map(([x, y]) => [y, x]));
            }
        }
        for (const ring of rings) line(ring, '#58ff98', 2);
        if (state.pass) {
            for (const path of state.pass.path) line(path, '#38cfff', 3, true);
            state.pass.points.forEach((point, index) => {
                const xy = project(point);
                if (!xy) return;
                ctx.fillStyle = index ? '#ffb357' : '#57f59a';
                ctx.beginPath();
                ctx.arc(...xy, 6, 0, Math.PI * 2);
                ctx.fill();
                ctx.font = 'bold 14px sans-serif';
                ctx.strokeStyle = '#051428';
                ctx.lineWidth = 4;
                const label = [index ? 'Exit' : 'Entry', xy[0] - 14, xy[1] + (index ? 22 : -12)];
                ctx.strokeText(...label);
                ctx.fillStyle = 'white';
                ctx.fillText(...label);
            });
        }
        const trail = state.history.map(f => [f.latitude, f.longitude, f.altitude]);
        line(trail, 'yellow', 3);
        if (trail.length) {
            const xy = project(trail.at(-1), trail.at(-1)[2]);
            if (xy) {
                ctx.font = '30px sans-serif';
                ctx.fillText('🛰️', xy[0] - 17, xy[1] + 9);
                ctx.fillStyle = '#ffff00';
                ctx.font = 'bold 14px sans-serif';
                ctx.fillText('ISS', xy[0] - 11, xy[1] - 22);
            }
        }
        ctx.fillStyle = 'white';
        ctx.font = '12px sans-serif';
        ctx.fillText('3D Lite · Natural Earth', 10, canvas.height - 9);
    }

    // 6. Keep the Camera Independent of the Prediction Clock
    function redraw() {
        if (active && !pending) pending = requestAnimationFrame(draw);
    }
    function updateStation() {
        const fix = state.history.at(-1);
        if (state.following && fix) {
            lon = fix.longitude;
            lat = fix.latitude;
            zoom = 1;
        }
        redraw();
    }
    function drawSearch() {
        if (state.following) return updateStation();
        if (state.pass) {
            const [a, b] = state.pass.points;
            lat = (a[0] + b[0]) / 2;
            lon = a[1] + (((b[1] - a[1] + 540) % 360) - 180) / 2;
            zoom = Math.min(
                10,
                Math.max(1, 0.7 / Math.max(0.01, Math.abs(a[0] - lat) * rad, Math.abs(a[1] - lon) * rad))
            );
        } else if (state.country) {
            const areas = Predictor.regions(state.country.geometry);
            const area = areas.sort(
                (a, b) => (b.north - b.south) * (b.east - b.west) - (a.north - a.south) * (a.east - a.west)
            )[0];
            lon = (area.west + area.east) / 2;
            lat = (area.north + area.south) / 2;
            zoom = 1.5;
        }
        redraw();
    }

    // 7. Combine Pointer Events into One Frame and Restore Detail After Motion
    const pointers = new Map();

    function move() {
        moving = true;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            moving = false;
            redraw();
        }, 170);
        redraw();
    }

    function changeZoom(factor) {
        zoom = Math.min(12, Math.max(0.65, zoom * factor));
        move();
    }

    function separation() {
        const [a, b] = pointers.values();
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }

    canvas.onpointerdown = event => {
        if (pointers.size >= 2) return;
        canvas.setPointerCapture(event.pointerId);
        setFollow(false);
        pointers.set(event.pointerId, event);
    };
    canvas.onpointermove = event => {
        const previous = pointers.get(event.pointerId);
        if (!previous || !radius) return;
        if (pointers.size === 2) {
            const distance = separation();
            pointers.set(event.pointerId, event);
            if (distance > 1) changeZoom(separation() / distance);
            return;
        }
        lon -= (event.clientX - previous.clientX) / (radius * rad);
        lat = Math.max(-89.9, Math.min(89.9, lat + (event.clientY - previous.clientY) / (radius * rad)));
        pointers.set(event.pointerId, event);
        move();
    };
    canvas.onlostpointercapture =
        canvas.onpointerup =
        canvas.onpointercancel =
            event => {
                pointers.delete(event.pointerId);
            };
    canvas.onwheel = event => {
        event.preventDefault();
        setFollow(false);
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.height : 1;
        changeZoom(Math.exp(-event.deltaY * unit * 0.001));
    };

    function pause() {
        active = false;
        moving = false;
        pointers.clear();
        clearTimeout(settleTimer);
        cancelAnimationFrame(pending);
        pending = null;
    }

    const observer = new ResizeObserver(redraw);
    observer.observe(container);
    observer.observe(panel);
    return {
        local: true,
        updateStation,
        centerStation: updateStation,
        drawSearch,
        updateLighting: redraw,
        resume() {
            active = true;
            drawSearch();
        },
        pause,
        destroy() {
            pause();
            observer.disconnect();
            canvas.remove();
        }
    };
}
