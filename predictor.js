// ISS Pass Predictor
// Geographic points use GeoJSON order [longitude, latitude]. Times are in milliseconds.
const Predictor = (() => {
    // 1. Prediction Time Window
    const DAY = 86400000;
    const HORIZON = 7 * DAY;

    // 2. Validate ISS Orbital Data and Calculate Ground Positions
    function orbit(tle, now = Date.now()) {
        if (!tle.line1?.startsWith('1 25544') || !tle.line2?.startsWith('2 25544')) {
            throw Error('Invalid ISS orbital data.');
        }
        const record = satellite.twoline2satrec(tle.line1, tle.line2);

        // Convert the Julian date in the two-line element set (TLE) to Unix time.
        const epoch = (record.jdsatepoch - 2440587.5) * DAY;
        if (![record.inclo, record.no, record.ecco].every(Number.isFinite) || record.error) {
            throw Error('Invalid orbit.');
        }
        if (!Number.isFinite(epoch) || now - epoch > 3 * DAY || epoch - now > DAY) {
            throw Error('Orbital data is out of date. Please try again later.');
        }

        function point(time) {
            const date = new Date(time);
            const { position } = satellite.propagate(record, date);
            if (!position) {
                throw Error('Unable to calculate ISS position.');
            }

            // Account for Earth's rotation before converting the orbital position to longitude and latitude.
            const geo = satellite.eciToGeodetic(position, satellite.gstime(date));
            return [satellite.degreesLong(geo.longitude), satellite.degreesLat(geo.latitude)];
        }

        // Allow for geodetic latitude and small variations in orbital inclination.
        return { point, limit: satellite.radiansToDegrees(record.inclo) + 0.35, epoch };
    }

    // 3. Calculate a Bounding Box for Each Country Polygon
    function regions(geometry) {
        // Keep islands separate so the search can skip the water between them.
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        return polygons.map(rings => {
            let west = Infinity,
                east = -Infinity,
                south = Infinity,
                north = -Infinity;
            for (const [x, y] of rings[0]) {
                west = Math.min(west, x);
                east = Math.max(east, x);
                south = Math.min(south, y);
                north = Math.max(north, y);
            }
            return { rings, west, east, south, north };
        });
    }

    // 4. Split Ground Track Segments at the Antimeridian
    // Keep each half on its own side of the map and preserve its fraction of the travel time.
    function segments(a, b) {
        const dx = b[0] - a[0];
        if (Math.abs(dx) <= 180) {
            return [[a, b, 0, 1]];
        }
        const edge = dx > 0 ? -180 : 180;
        const t = (edge - a[0]) / (dx + 2 * edge);
        const lat = a[1] + t * (b[1] - a[1]);
        return [
            [a, [edge, lat], 0, t],
            [[-edge, lat], b, t, 1]
        ];
    }

    // 5. Check Whether a Track Segment Reaches a Bounding Box
    function overlaps(region, a, b, margin = 0) {
        return (
            region.west <= Math.max(a[0], b[0]) + margin &&
            region.east >= Math.min(a[0], b[0]) - margin &&
            region.south <= Math.max(a[1], b[1]) + margin &&
            region.north >= Math.min(a[1], b[1]) - margin
        );
    }

    // 6. Test Whether a Point Lies Inside a Polygon Ring
    function inside(ring, x, y) {
        // A horizontal ray from an interior point crosses the boundary an odd number of times.
        let hit = false;
        for (let i = 1; i < ring.length; i++) {
            const [u, v] = ring[i - 1],
                [w, z] = ring[i];
            if (v > y !== z > y && x < u + ((w - u) * (y - v)) / (z - v)) {
                hit = !hit;
            }
        }
        return hit;
    }

    // 7. Find Entry and Exit Points Along a Segment
    // A track can cross an entire island between two samples, even when both endpoints are offshore.
    function intervals(region, a, b) {
        const dx = b[0] - a[0],
            dy = b[1] - a[1];
        const cuts = [0, 1];
        for (const ring of region.rings) {
            for (let i = 1; i < ring.length; i++) {
                const [x, y] = ring[i - 1];
                const sx = ring[i][0] - x,
                    sy = ring[i][1] - y;
                const det = dx * sy - dy * sx;
                if (Math.abs(det) < 1e-14) {
                    continue;
                }

                // The fractions t and u locate the intersection along the track and the border edge.
                const t = ((x - a[0]) * sy - (y - a[1]) * sx) / det;
                const u = ((x - a[0]) * dy - (y - a[1]) * dx) / det;
                if (t > 0 && t < 1 && u >= 0 && u <= 1) {
                    cuts.push(t);
                }
            }
        }

        // Check each midpoint against the outer boundary and exclude holes in the polygon.
        cuts.sort((x, y) => x - y);
        const results = [];
        for (let i = 1; i < cuts.length; i++) {
            const t = (cuts[i - 1] + cuts[i]) / 2;
            const x = a[0] + t * dx,
                y = a[1] + t * dy;
            if (
                cuts[i] > cuts[i - 1] &&
                inside(region.rings[0], x, y) &&
                !region.rings.some((ring, j) => j > 0 && inside(ring, x, y))
            ) {
                results.push([cuts[i - 1], cuts[i]]);
            }
        }
        return results;
    }

    // 8. Search for the Current or Next Overflight
    async function nextPass(model, areas, now, cancelled = () => false) {
        // Start earlier to recover entry time if an overflight is already in progress.
        const step = 12000;
        let start = now - 3600000,
            a = model.point(start),
            lastYield = performance.now();
        let pass = null;
        while (start < now + HORIZON + 3600000) {
            // Let the browser handle input so a new search can cancel this one.
            if (performance.now() - lastYield > 20) {
                await new Promise(resolve => setTimeout(resolve, 0));
                if (cancelled()) {
                    return null;
                }
                lastYield = performance.now();
            }
            const b = model.point(start + step);

            // Check 12-second segments first, then use 2-second steps near the selected country.
            const parts = segments(a, b);
            const candidates = areas.filter(r => parts.some(([p, q]) => overlaps(r, p, q, 0.02)));
            if (candidates.length) {
                let left = a;
                for (let offset = 0; offset < step; offset += 2000) {
                    const right = offset + 2000 === step ? b : model.point(start + offset + 2000);
                    for (const [p, q, from, to] of segments(left, right)) {
                        const hits = [];
                        for (const r of candidates) {
                            if (overlaps(r, p, q)) {
                                hits.push(...intervals(r, p, q));
                            }
                        }

                        // Convert each crossing fraction back to an absolute time, including split segments.
                        const time = t => Math.round(start + offset + 2000 * (from + t * (to - from)));
                        for (const [lo, hi] of hits.sort((m, n) => m[0] - n[0])) {
                            const entry = time(lo),
                                exit = time(hi);
                            if (exit <= entry) {
                                continue;
                            }

                            // Merge adjacent intervals, allowing one millisecond for rounding.
                            if (!pass || entry > pass.exit + 1) {
                                if (pass && pass.exit > now) {
                                    return pass;
                                }
                                if (entry > now + HORIZON) {
                                    return null;
                                }
                                pass = { entry, exit };
                            } else {
                                pass.exit = Math.max(pass.exit, exit);
                            }
                        }
                    }
                    left = right;
                }
            }
            start += step;
            a = b;
            if (pass && pass.exit < start && pass.exit > now) {
                return pass;
            }
            if (start >= now + HORIZON && (!pass || pass.exit <= now)) {
                return null;
            }
        }
        return null;
    }

    // 9. Build the Predicted Ground Track for Leaflet
    function track(model, pass) {
        // Include five minutes on either side of the overflight to show the direction of travel.
        const paths = [[]];
        let last = model.point(pass.entry - 300000);
        paths[0].push(last);
        for (let t = pass.entry - 298000; t <= pass.exit + 300000; t += 2000) {
            const point = model.point(t);
            const parts = segments(last, point);
            if (parts.length === 2) {
                paths.at(-1).push(parts[0][1]);
                paths.push([parts[1][0]]);
            }
            paths.at(-1).push(point);
            last = point;
        }
        return paths;
    }

    // 10. Expose the Prediction Functions
    return { orbit, regions, nextPass, track, intervals, segments };
})();
