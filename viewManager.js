// 1. Share Telemetry and Prediction Results Between the Two Views
window.ViewManager = (() => {
    const flat = document.getElementById('mode-2d');
    const space = document.getElementById('mode-3d');
    const container = document.getElementById('globe');
    const controls = document.getElementById('globe-tools');
    const message = document.getElementById('view-message');
    const follow = document.getElementById('follow');
    const light = document.getElementById('light');
    const state = { history: [], country: null, pass: null, following: true, lighting: true };

    let globe;
    let loading;
    let request = 0;
    let hideMessage;

    // 2. Load Cesium and the Station Model Only When 3D Is Requested
    const base = 'https://cdn.jsdelivr.net/npm/cesium@1.124.0/Build/Cesium/';

    function loadFile(url, stylesheet = false) {
        return new Promise((resolve, reject) => {
            const element = document.createElement(stylesheet ? 'link' : 'script');
            if (stylesheet) {
                element.rel = 'stylesheet';
                element.href = url;
            } else {
                element.src = url;
            }

            element.onload = resolve;
            element.onerror = () => {
                element.remove();
                reject(new Error('Could not load ' + url));
            };
            document.head.appendChild(element);
        });
    }

    function loadEngine() {
        if (!loading) {
            window.CESIUM_BASE_URL = base;
            loading = Promise.all([
                window.Cesium || loadFile(base + 'Cesium.js'),
                loadFile(base + 'Widgets/widgets.css', true),
                window.createStationModel || loadFile('station.js'),
                window.createGlobe || loadFile('globe.js')
            ]).catch(error => {
                loading = null;
                throw error;
            });
        }
        return loading;
    }

    // 3. Keep the 2D Map Available During Loading and After a Rendering Error
    function notify(text, duration = 0) {
        clearTimeout(hideMessage);
        message.textContent = text;
        message.hidden = !text;
        if (duration) {
            hideMessage = setTimeout(() => notify(''), duration);
        }
    }

    function display(active) {
        document.body.classList.toggle('in-space', active);
        flat.setAttribute('aria-pressed', !active);
        space.setAttribute('aria-pressed', active);
        space.removeAttribute('aria-busy');
        container.hidden = controls.hidden = !active;
        document.getElementById('map').inert = active;
        notify('');
    }

    function useMap() {
        request++;
        display(false);
        globe?.pause();
    }

    // 4. Use a Local Spherical Renderer When Web Workers or WebGL Are Unavailable
    async function recover(error) {
        const previous = globe;
        const id = ++request;
        globe = null;
        display(false);
        space.setAttribute('aria-busy', 'true');
        notify('Loading local globe…');
        try {
            // Release WebGL outside the current render callback.
            await new Promise(resolve => setTimeout(resolve, 0));
            previous?.destroy();
            if (id !== request) {
                return;
            }
            container.replaceChildren();
            if (previous?.local) {
                throw error;
            }
            await Promise.all([
                window.earthTiles || loadFile('earthTiles.js'),
                window.createLocalGlobe || loadFile('localGlobe.js')
            ]);
            if (id !== request) {
                return;
            }
            const local = await createLocalGlobe(container, state, setFollow);
            if (id !== request) {
                local.destroy();
                return;
            }
            globe = local;
            display(true);
            globe.resume();
        } catch (reason) {
            if (id === request) {
                console.warn('Globe initialization failed', reason);
                useMap();
                notify('Check that earthTiles.js and localGlobe.js are beside index.html.', 7000);
            }
        }
    }

    async function useGlobe() {
        if (!container.hidden || space.getAttribute('aria-busy') === 'true') {
            return;
        }

        if (globe) {
            display(true);
            refresh('resume');
            return;
        }
        if (location.protocol === 'file:' || !document.createElement('canvas').getContext('webgl2')) {
            return recover();
        }

        const id = ++request;
        space.setAttribute('aria-busy', 'true');
        notify('Loading 3D Earth…');
        let timeout;
        try {
            const deadline = new Promise((resolve, reject) => {
                timeout = setTimeout(() => reject(new Error('3D load timed out')), 15000);
            });
            await Promise.race([loadEngine(), deadline]);
            if (id !== request) {
                return;
            }

            display(true);
            if (!globe) {
                globe = createGlobe(container, state, setFollow, recover, notify);
            }
            globe.resume();
        } catch (error) {
            if (id === request) {
                recover(error);
            }
        } finally {
            clearTimeout(timeout);
        }
    }

    // 5. Isolate Rendering Errors from the Telemetry and Search Loops
    function refresh(method) {
        if (!globe || container.hidden) {
            return;
        }
        try {
            globe[method]();
        } catch (error) {
            recover(error);
        }
    }

    function telemetry(latitude, longitude, altitude) {
        const history = state.history;
        const time = Date.now();
        if (history.length && time - history.at(-1).time > 30000) {
            history.length = 0;
        }
        history.push({ latitude, longitude, altitude, time });

        // Keep at most one approximate orbit in the 3D trail.
        while (history[0].time < time - 93 * 60000) {
            history.shift();
        }
        refresh('updateStation');
    }

    // 6. Synchronize the Camera and Country Selection Without Restarting the Countdown
    function setFollow(enabled) {
        state.following = enabled;
        follow.setAttribute('aria-pressed', enabled);
    }

    function followStation() {
        setFollow(true);
        refresh('centerStation');
    }

    function clearSearch() {
        state.country = null;
        state.pass = null;
        refresh('drawSearch');
    }

    function selectCountry(feature) {
        setFollow(false);
        state.country = feature;
        refresh('drawSearch');
    }

    function showPass(path, points) {
        setFollow(false);
        state.pass = { path, points };
        refresh('drawSearch');
    }

    // 7. Switch Views and Control Automatic Tracking
    flat.onclick = useMap;
    space.onclick = useGlobe;
    follow.onclick = () => {
        if (state.following) {
            setFollow(false);
        } else {
            followStation();
        }
    };
    light.onclick = () => {
        state.lighting = !state.lighting;
        light.setAttribute('aria-pressed', state.lighting);
        refresh('updateLighting');
    };

    return { telemetry, clearSearch, selectCountry, showPass, followStation };
})();
