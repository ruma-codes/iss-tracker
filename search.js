(() => {
    // 1. Initialize Search Controls and Map Layers
    const $ = id => document.getElementById(id);
    const field = $('country');
    const list = $('suggestions');
    const status = $('status');

    // Group prediction layers so clearing a search leaves the live marker and yellow track intact.
    const overlay = L.layerGroup().addTo(map);
    const compact = matchMedia('(max-width: 700px), (max-height: 640px)');
    let generation = 0;
    let timer;
    let selected;
    let matches = [];
    let active = -1;
    let cache;
    let pending;

    // 2. Load and Cache ISS Orbital Data
    // Share one request across searches and refresh the TLE after an hour.
    async function getOrbit() {
        if (cache && Date.now() - cache.loaded < 3600000) {
            return cache.model;
        }
        if (!pending) {
            pending = fetch('https://api.wheretheiss.at/v1/satellites/25544/tles', {
                signal: AbortSignal.timeout(12000),
                cache: 'no-store'
            })
                .then(async response => {
                    if (!response.ok) {
                        throw Error('TLE unavailable');
                    }
                    const model = Predictor.orbit(await response.json());
                    cache = { model, loaded: Date.now() };
                    return model;
                })
                .finally(() => {
                    pending = null;
                });
        }
        return pending;
    }

    // 3. Clear the Previous Search and Countdown
    function reset() {
        // Ignore results from older searches that finish after the selection changes.
        generation++;
        clearInterval(timer);
        overlay.clearLayers();
        window.ViewManager?.clearSearch();
        $('result').hidden = $('retry').hidden = true;
        status.textContent = 'Search in English or Spanish.';
        selected = null;
    }

    // 4. Open the Predictor or Return to Live Tracking
    function toggle(open) {
        browsingPass = open;
        $('controls').classList.toggle('searching', open);
        $('open').hidden = open;
        $('open').setAttribute('aria-expanded', open);
        $('predictor').hidden = !open;
        if (open) {
            field.focus();
        } else {
            reset();
            dismiss();
            field.value = '';
            $('open').focus();
            window.ViewManager?.followStation();
            if (lastFix) {
                map.setView(marker.getLatLng(), 3);
            } else {
                map.setView([0, 0], 2);
            }
        }
    }

    $('open').onclick = () => toggle(true);
    $('close').onclick = $('back').onclick = () => toggle(false);
    $('retry').onclick = () => search(selected);

    // 5. Index Country Names, Codes and Alternate Spellings
    // Remove accent marks so a search for Espana also matches España.
    const normal = text =>
        text
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
    const aliases = {
        USA: 'eeuu ee. uu. estados unidos usa',
        GBR: 'uk gran bretaña',
        TWN: 'taiwan taiwán',
        NLD: 'holanda',
        CZE: 'chequia',
        SWZ: 'esuatini',
        CHN: 'china'
    };
    const catalog = countries
        .map(feature => {
            const { name, es, code, iso } = feature.properties;
            return { feature, name, es, keys: [name, es, code, iso, aliases[code] || ''].map(normal) };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'en'));

    // 6. Display and Rank Country Suggestions
    function dismiss() {
        list.hidden = true;
        active = -1;
        field.setAttribute('aria-expanded', 'false');
        field.removeAttribute('aria-activedescendant');
    }

    function suggest() {
        const query = normal(field.value);

        // Show exact matches first, then names starting with the query, then partial matches.
        const score = item => {
            if (item.keys.includes(query)) {
                return 0;
            }

            return item.keys.some(key => key.startsWith(query)) ? 1 : 2;
        };

        matches = catalog
            .filter(item => item.keys.some(key => key.includes(query)))
            .sort((a, b) => score(a) - score(b));
        dismiss();
        list.replaceChildren();
        if (!matches.length) {
            status.textContent = 'No match. Try another name or country code.';
            return;
        }
        matches.forEach((item, index) => {
            const option = document.createElement('li');
            option.textContent = item.name === item.es ? item.name : item.name + ' · ' + item.es;
            option.id = 'option-' + index;
            option.setAttribute('role', 'option');
            option.onmousedown = e => e.preventDefault();
            option.onclick = () => search(item);
            list.append(option);
        });
        list.scrollTop = 0;
        list.hidden = false;
        field.setAttribute('aria-expanded', 'true');
    }

    // 7. Handle Search Input, Pointer Events and Keyboard Navigation
    field.oninput = () => {
        reset();
        suggest();
    };
    field.onfocus = () => {
        if (!selected) {
            suggest();
        } else {
            field.select();
        }
    };
    field.onclick = () => {
        if (list.hidden && !selected) {
            suggest();
        }
    };
    document.addEventListener('pointerdown', e => {
        if (e.target !== field && !list.contains(e.target)) {
            dismiss();
        }
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && browsingPass) {
            if (list.hidden) {
                toggle(false);
            } else {
                dismiss();
            }
        }
    });
    field.onkeydown = event => {
        if (event.key === 'Tab') {
            return dismiss();
        }
        if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
            return;
        }
        event.preventDefault();
        if (list.hidden) {
            suggest();
        }
        if (!matches.length) {
            return;
        }
        if (event.key === 'Enter') {
            if (active >= 0 || field.value.trim()) {
                search(matches[Math.max(0, active)]);
            }
            return;
        }
        if (active >= 0) {
            list.children[active].setAttribute('aria-selected', 'false');
        }
        active =
            event.key === 'ArrowDown'
                ? (active + 1) % matches.length
                : active <= 0
                  ? matches.length - 1
                  : active - 1;
        const row = list.children[active];
        row.setAttribute('aria-selected', 'true');
        field.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
    };

    // 8. Fit the Map Around the Selected Area
    function fit(bounds, maxZoom) {
        // Reserve space for the panel on the right or at the bottom on small screens.
        const box = $('controls').getBoundingClientRect();
        map.fitBounds(bounds, {
            maxZoom,
            animate: false,
            paddingTopLeft: [28, 38],
            paddingBottomRight: compact.matches ? [28, box.height + 50] : [box.width + 54, 45]
        });
    }

    // 9. Format Local and UTC Dates and Countdown Digits
    const formatTime = (ms, timeZone) =>
        new Date(ms).toLocaleString('en-GB', {
            timeZone,
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
    const two = n => String(n).padStart(2, '0');

    // 10. Draw the Predicted Track and Display Overflight Times
    function showPass(model, pass, item, id) {
        const { entry, exit } = pass;

        // Leaflet expects latitude first, while GeoJSON stores longitude first.
        const path = Predictor.track(model, pass).map(line => line.map(([x, y]) => [y, x]));
        L.polyline(path, { color: '#38bdf8', weight: 4, dashArray: '9 8', interactive: false }).addTo(
            overlay
        );

        // Mark entry in green and exit in orange.
        const points = [entry, exit].map((time, i) => {
            const [lng, lat] = model.point(time);
            const point = [lat, lng];
            L.circleMarker(point, {
                color: '#0a1525',
                weight: 2,
                radius: 6,
                fillOpacity: 1,
                fillColor: i ? '#ffb357' : '#57f59a'
            })
                .bindTooltip(i ? 'Exit' : 'Entry', {
                    permanent: true,
                    direction: i ? 'bottom' : 'top',
                    className: 'pass-label',
                    opacity: 0.95
                })
                .addTo(overlay);
            return point;
        });
        // Format the same instant twice. The countdown always uses absolute timestamps.
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        $('zone').textContent = 'Local time · ' + zone;
        for (const [fieldId, time] of [
            ['entry', entry],
            ['exit', exit]
        ]) {
            const field = $(fieldId);
            field.textContent = formatTime(time, zone);
            if (zone !== 'UTC') {
                const reference = document.createElement('small');
                reference.style.display = 'block';
                reference.textContent = formatTime(time, 'UTC') + ' UTC';
                field.append(reference);
            }
        }
        const seconds = Math.round((exit - entry) / 1000);
        $('duration').textContent =
            exit - entry < 1000 ? '< 1 s' : Math.floor(seconds / 60) + ' min ' + two(seconds % 60) + ' s';
        $('result').hidden = false;

        // Count down to entry, then to exit. Refresh the prediction when the pass ends or the cache expires.
        function tick() {
            if (id !== generation) {
                return;
            }
            const now = Date.now();
            if (now >= exit || now - cache.loaded >= 3600000) {
                return search(item);
            }
            const before = now < entry;
            status.textContent = before ? 'Next overflight in' : 'Overhead now · Ends in';
            const s = Math.ceil(((before ? entry : exit) - now) / 1000);
            $('countdown').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
                .map(two)
                .join(':');
        }
        timer = setInterval(tick, 1000);
        tick();
        if (id !== generation) {
            return;
        }
        const focus = () => {
            // Reuse the computed track, entry and exit without starting another search.
            window.ViewManager?.showPass(path, points);

            // With a non-wrapping map, avoid zooming out to the whole world at ±180°.
            const acrossDateLine = Math.abs(points[0][1] - points[1][1]) > 180;
            fit(L.latLngBounds(acrossDateLine ? [points[0]] : points), acrossDateLine ? 5 : 9);
        };
        $('focus-pass').onclick = focus;
        focus();
    }

    // 11. Calculate the Next Overflight for the Selected Country
    async function search(item) {
        reset();
        selected = item;
        const id = generation;
        dismiss();
        field.value = item.name;
        field.blur();
        status.textContent = 'Calculating the next 7 days…';
        const country = L.geoJSON(item.feature, {
            interactive: false,
            style: { color: '#57f59a', weight: 2, fillOpacity: 0.13 }
        }).addTo(overlay);
        fit(country.getBounds(), 8);
        window.ViewManager?.selectCountry(item.feature);
        try {
            const model = await getOrbit();
            if (id !== generation) {
                return;
            }
            const areas = Predictor.regions(item.feature.geometry);

            // Check all islands before ruling out a country on latitude alone.
            if (areas.every(r => r.south > model.limit || r.north < -model.limit)) {
                status.textContent = 'Outside the latitude range of the ISS ground track.';
                return;
            }

            // A seven-day search can find no crossing even when the orbit reaches this latitude.
            const pass = await Predictor.nextPass(model, areas, Date.now(), () => id !== generation);
            if (id !== generation) {
                return;
            }
            if (!pass) {
                status.textContent = 'No overflight predicted in the next 7 days.';
                return;
            }
            showPass(model, pass, item, id);
        } catch (error) {
            if (id !== generation) {
                return;
            }
            console.warn(error);
            status.textContent = 'Could not get a reliable prediction. Check your connection or retry later.';
            $('retry').hidden = false;
        }
    }
})();
