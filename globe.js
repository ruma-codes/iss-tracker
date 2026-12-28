// 1. Initialize the 3D Earth Without a Cesium ion Account
function createGlobe(container, state, setFollow, recover, notify) {
    const C = Cesium;
    // Cesium 1.124 adds a slash when loading cross-origin worker modules.
    // Avoid a double slash in the CDN URL, which would stop the globe from rendering.
    if (new URL(window.CESIUM_BASE_URL).origin !== location.origin) {
        C.TaskProcessor._workerModulePrefix = 'Workers';
    }
    const viewer = new C.Viewer(container, {
        baseLayer: false,
        baseLayerPicker: false,
        animation: false,
        timeline: false,
        sceneModePicker: false,
        fullscreenButton: false,
        navigationHelpButton: false,
        selectionIndicator: false,
        infoBox: false,
        homeButton: false,
        geocoder: false,
        showRenderLoopErrors: false,
        requestRenderMode: true,
        maximumRenderTimeChange: 30,
        // Render on demand at the display refresh rate during navigation.
        msaaSamples: 1
    });
    const scene = viewer.scene;
    const camera = viewer.camera;
    const globe = scene.globe;
    const searchPanel = document.getElementById('controls');
    const fromDegrees = C.Cartesian3.fromDegrees;
    const degrees = C.Math.toRadians;
    let active = false;
    let range = 11500000;
    let horizontal = 0;
    let vertical = 0;
    let watchdog;
    let ready = false;

    // 2. Add Satellite Imagery Above a Low-Resolution Global Base
    // Natural Earth remains visible near the poles and while detailed tiles load.
    viewer.imageryLayers.addImageryProvider(
        new C.UrlTemplateImageryProvider({
            url: window.CESIUM_BASE_URL + 'Assets/Textures/NaturalEarthII/{z}/{x}/{reverseY}.jpg',
            tilingScheme: new C.GeographicTilingScheme(),
            maximumLevel: 2,
            credit: 'Natural Earth'
        })
    );
    viewer.imageryLayers.addImageryProvider(
        new C.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            maximumLevel: 17,
            credit: new C.Credit('Imagery © Esri and contributors', true)
        })
    );
    globe.lightingFadeOutDistance = 6500000;
    globe.lightingFadeInDistance = 10000000;
    globe.nightFadeOutDistance = 6500000;
    globe.nightFadeInDistance = 13000000;
    globe.dynamicAtmosphereLighting = true;
    globe.dynamicAtmosphereLightingFromSun = true;
    globe.baseColor = C.Color.fromCssColorString('#16385b');
    const detail = 2.5;
    globe.maximumScreenSpaceError = detail;
    globe.depthTestAgainstTerrain = true;
    scene.screenSpaceCameraController.minimumZoomDistance = 400;
    scene.screenSpaceCameraController.maximumZoomDistance = 42000000;
    scene.skyBox.show = true;
    scene.skyAtmosphere.show = true;
    scene.sun.show = true;
    scene.moon.show = true;

    // 3. Use UTC for the Sun Position and the Day/Night Boundary
    function updateLighting() {
        viewer.clock.clockStep = C.ClockStep.SYSTEM_CLOCK;
        globe.enableLighting = state.lighting;
        scene.requestRender();
    }

    // 4. Add the Station, Its Orbital Trail and Its Projection on Earth
    // Cesium uses meters. The telemetry API returns altitude in kilometers.
    function position(fix) {
        return fromDegrees(fix.longitude, fix.latitude, fix.altitude * 1000);
    }

    const station = viewer.entities.add({
        id: 'station',
        show: false,
        model: {
            uri: createStationModel(),
            minimumPixelSize: 78,
            silhouetteColor: C.Color.fromCssColorString('#ffdd65'),
            silhouetteSize: 1
        },
        label: {
            text: 'ISS',
            font: 'bold 14px sans-serif',
            pixelOffset: new C.Cartesian2(0, -60),
            fillColor: C.Color.YELLOW,
            showBackground: true
        }
    });
    const trail = viewer.entities.add({
        id: 'orbit',
        polyline: { width: 3, material: C.Color.YELLOW, arcType: C.ArcType.NONE }
    });
    const projection = viewer.entities.add({
        id: 'projection',
        polyline: {
            width: 2,
            material: new C.PolylineDashMaterialProperty({ color: C.Color.YELLOW.withAlpha(0.7) }),
            arcType: C.ArcType.NONE
        }
    });

    // 5. Leave Room for Telemetry and Search Results on Different Screens
    function frame() {
        const panel = searchPanel.getBoundingClientRect();
        const halfHeight = Math.tan(camera.frustum.fovy / 2);
        const bottomPanel = panel.top > innerHeight * 0.3;
        const narrow = innerWidth <= 700;
        const right = narrow || bottomPanel ? 0 : innerWidth - panel.left;
        const space = bottomPanel ? panel.top - innerHeight : narrow ? panel.bottom : 0;
        horizontal = Math.atan((halfHeight * right) / innerHeight);
        vertical = Math.atan((halfHeight * space) / innerHeight);
        scene.requestRender();
        return Math.max(
            0.25,
            Math.min(innerWidth - right, innerHeight - Math.abs(space)) / Math.max(innerWidth, innerHeight)
        );
    }

    function aim(target, distance, pitch) {
        camera.lookAt(target, new C.HeadingPitchRange(0, degrees(pitch), distance));
        // Release the local reference frame so the next drag can rotate the whole planet.
        camera.lookAtTransform(C.Matrix4.IDENTITY);
        camera.lookRight(horizontal);
        camera.lookUp(vertical);
        scene.requestRender();
    }

    function centerStation(resetRange = true) {
        const fix = state.history.at(-1);
        const ratio = frame();
        if (resetRange) {
            range = Math.min(38500000, 13500000 / ratio - 3400000);
        }
        const target = fix ? position(fix) : fromDegrees(0, 15, 0);
        aim(target, range, -83);
    }

    function updateStation() {
        const fix = state.history.at(-1);
        if (!fix) {
            return;
        }
        station.position = position(fix);
        station.orientation = C.Transforms.headingPitchRollQuaternion(
            position(fix),
            new C.HeadingPitchRoll(degrees(-18), degrees(8), degrees(15))
        );
        station.show = true;
        trail.polyline.positions = state.history.length > 1 ? state.history.map(position) : [];
        projection.polyline.positions = [fromDegrees(fix.longitude, fix.latitude), position(fix)];

        if (state.following) {
            centerStation(false);
        }
        scene.requestRender();
    }

    // 6. Outline All Country Polygons, Including Islands and Interior Boundaries
    const borders = scene.primitives.add(new C.PolylineCollection());
    const predictions = new C.CustomDataSource('Predicted overflight');
    viewer.dataSources.add(predictions);
    const marks = predictions.entities;
    const borderMaterial = C.Material.fromType('Color', {
        color: C.Color.fromCssColorString('#57f59a')
    });

    function outline(feature) {
        const geometry = feature.geometry;
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        const all = [];
        for (const polygon of polygons) {
            for (const ring of polygon) {
                const positions = ring.map(([lng, lat]) => fromDegrees(lng, lat, 1400));
                borders.add({ positions, width: 2.5, material: borderMaterial });
                all.push(...positions);
            }
        }
        return C.BoundingSphere.fromPoints(all);
    }

    // 7. Draw the Predicted Ground Track and Mark the Two Border Crossings
    // The blue line follows the surface so the points align with the same borders as in 2D.
    function plotPass(pass) {
        const surface = ([lat, lng]) => fromDegrees(lng, lat, 1800);
        for (const line of pass.path) {
            marks.add({
                polyline: {
                    positions: line.map(surface),
                    width: 4,
                    material: new C.PolylineDashMaterialProperty({
                        color: C.Color.fromCssColorString('#38bdf8'),
                        dashLength: 18
                    })
                }
            });
        }
        const positions = pass.points.map(surface);
        positions.forEach((point, index) => {
            marks.add({
                position: point,
                point: {
                    pixelSize: 13,
                    disableDepthTestDistance: 5000000,
                    color: C.Color.fromCssColorString(index ? '#ffb357' : '#57f59a'),
                    outlineColor: C.Color.BLACK,
                    outlineWidth: 2
                },
                label: {
                    disableDepthTestDistance: 5000000,
                    text: index ? 'Exit' : 'Entry',
                    font: 'bold 14px sans-serif',
                    pixelOffset: new C.Cartesian2(0, index ? 24 : -24),
                    showBackground: true
                }
            });
        });
        return C.BoundingSphere.fromPoints(positions);
    }

    function drawSearch() {
        borders.removeAll();
        marks.removeAll();
        const ratio = frame();
        if (state.country) {
            const region = outline(state.country);
            const bounds = state.pass ? plotPass(state.pass) : region;
            if (!state.following) {
                // Use a surface target even when two distant points have a midpoint inside Earth.
                const target = C.Ellipsoid.WGS84.scaleToGeodeticSurface(bounds.center) || fromDegrees(0, 0);
                const distance = Math.min(36000000, Math.max(75000, bounds.radius * 2.8) / ratio);
                aim(target, distance, -90);
            }
        }
        scene.requestRender();
    }

    // 8. Reduce Pixel and Tile Work Only While the User Moves the Camera
    // Keep tracking updates and automatic jumps to a pass at their normal resolution.
    const normalScale = viewer.resolutionScale;
    const controller = scene.screenSpaceCameraController;
    controller.inertiaZoom = 0.65;
    controller.inertiaSpin = 0.8;
    let navigating = false;
    let restoreTimer;

    function restoreDetail() {
        clearTimeout(restoreTimer);
        if (!navigating) return;
        navigating = false;
        viewer.resolutionScale = normalScale;
        globe.maximumScreenSpaceError = detail;
        scene.requestRender();
    }

    function navigate() {
        if (!active) return;
        if (!navigating) {
            navigating = true;
            const pixels = container.clientWidth * container.clientHeight;
            // Keep a larger fraction of the resolution on small screens.
            const scale = Math.max(0.55, Math.min(0.82, Math.sqrt(620000 / pixels)));
            viewer.resolutionScale = normalScale * scale;
            globe.maximumScreenSpaceError = 4;
            scene.requestRender();
        }
        clearTimeout(restoreTimer);
        restoreTimer = setTimeout(restoreDetail, 250);
    }

    scene.canvas.addEventListener('pointerdown', () => setFollow(false));
    scene.canvas.addEventListener('pointermove', event => {
        if (event.buttons || event.pointerType === 'touch') navigate();
    });
    scene.canvas.addEventListener(
        'wheel',
        () => {
            setFollow(false);
            navigate();
        },
        { passive: true }
    );
    scene.renderError.addEventListener((source, error) => recover(error));
    scene.canvas.addEventListener('webglcontextlost', recover, { once: true });
    const resize = new ResizeObserver(() => {
        if (active) {
            viewer.resize();
            if (state.following) {
                centerStation();
            } else {
                frame();
            }
        }
    });
    resize.observe(searchPanel);
    resize.observe(container);

    // 9. Keep the Loading Indicator Visible Until the First Earth Tiles Are Ready
    const stopWatching = scene.postRender.addEventListener(() => {
        if (globe.getHeight(camera.positionCartographic) !== undefined) {
            ready = true;
            clearTimeout(watchdog);
            stopWatching();
            if (active) {
                notify('');
            }
        }
    });

    // 10. Stop Drawing While Leaflet Is Active and Restore the Latest Shared Data on Return
    function pause() {
        active = false;
        restoreDetail();
        clearTimeout(watchdog);
        viewer.useDefaultRenderLoop = false;
    }

    function resume() {
        active = true;
        viewer.useDefaultRenderLoop = true;
        viewer.resize();
        // A blocked worker can leave just the star field without raising a render error.
        if (!ready) {
            const local = location.protocol === 'file:';
            notify(
                local
                    ? 'Loading Earth… If blocked, use the local preview or GitHub Pages.'
                    : 'Loading Earth imagery…'
            );
            watchdog = setTimeout(() => {
                if (active && !ready) {
                    recover(new Error('Globe tiles did not initialize.'));
                }
            }, 15000);
        }
        updateLighting();
        updateStation();
        drawSearch();
        if (state.following) {
            centerStation();
        }
    }

    function destroy() {
        active = false;
        clearTimeout(watchdog);
        clearTimeout(restoreTimer);
        resize.disconnect();
        if (!viewer.isDestroyed()) {
            viewer.destroy();
        }
    }

    return { pause, resume, destroy, updateStation, updateLighting, centerStation, drawSearch };
}
