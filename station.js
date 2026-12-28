// 1. Build a Lightweight ISS Illustration in Local Coordinates
// This is a simplified model. Its orientation is illustrative and its screen size is exaggerated.
function createStationModel() {
    const vertices = [];
    const colors = [];
    const silver = [0.82, 0.9, 1];
    const gold = [1, 0.57, 0.18];
    const dark = [0.06, 0.1, 0.17];
    const blue = [0.07, 0.2, 0.55];

    // 2. Add Shaded Faces to a Single Mesh
    function face(a, b, c, d, color, shade = 1) {
        for (const point of [a, b, c, a, c, d]) {
            vertices.push(...point);
            colors.push(...color.map(channel => channel * shade));
        }
    }

    function box(x, y, z, width, height, depth, color) {
        const corners = [];
        for (const dy of [-1, 1]) {
            for (const dz of [-1, 1]) {
                for (const dx of [-1, 1]) {
                    corners.push([x + (dx * width) / 2, y + (dy * height) / 2, z + (dz * depth) / 2]);
                }
            }
        }

        for (const [a, b, c, d, shade] of [
            [0, 1, 3, 2, 0.48],
            [4, 5, 7, 6, 1],
            [0, 1, 5, 4, 0.8],
            [2, 3, 7, 6, 0.6],
            [0, 2, 6, 4, 0.5],
            [1, 3, 7, 5, 0.72]
        ]) {
            face(corners[a], corners[b], corners[c], corners[d], color, shade);
        }
    }

    // 3. Connect the Pressurized Modules Along the Centerline
    function cylinder(z, length, radius, color) {
        const point = (angle, end) => [radius * Math.cos(angle), radius * Math.sin(angle), z + end];
        for (let i = 0; i < 16; i++) {
            const a = (i * Math.PI) / 8;
            const b = ((i + 1) * Math.PI) / 8;
            face(
                point(a, 0),
                point(b, 0),
                point(b, length),
                point(a, length),
                color,
                0.25 + 0.7 * Math.abs(Math.sin(a + 0.4))
            );
            for (const end of [0, length]) {
                const center = [0, 0, z + end];
                face(center, point(a, end), point(b, end), center, color, 0.45);
            }
        }
    }

    cylinder(-31, 62, 1.9, dark);
    for (const z of [-29, -19, -9, 1, 11, 21]) {
        cylinder(z, 8.6, 3.2, silver);
        cylinder(z + 0.7, 0.6, 3.3, gold);
    }
    box(0, -1, 14, 26, 4, 5, silver);
    box(0, -3, 0, 106, 4, 4, silver);

    // 4. Attach Radiators, Panel Frames and Eight Solar Array Wings
    for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
            box(17 * side, -3, 10 * end, 8, 1, 16, silver);
            for (const offset of [31, 48]) {
                const x = offset * side;
                box(x, 0, end * 20, 1.1, 1, 40, silver);
                for (const half of [-1, 1]) {
                    const center = x + half * 3.6;
                    box(center, 0, end * 23, 6, 0.7, 34, gold);
                    for (let cell = 0; cell < 6; cell++) {
                        box(center, 0, end * (8.9 + cell * 5.6), 5.2, 0.85, 5.15, blue);
                    }
                }
            }
        }
    }

    // 5. Package Positions and Vertex Colors as glTF for Local and Hosted Pages
    // Embedded buffers avoid a second request or a separate model hosting service.
    const data = new Float32Array([...vertices, ...colors]);
    function encode(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        return btoa(binary);
    }

    const size = vertices.length * 4;
    const gltf = {
        asset: { version: '2.0' },
        extensionsUsed: ['KHR_materials_unlit'],
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0 }] }],
        materials: [{ doubleSided: true, extensions: { KHR_materials_unlit: {} } }],
        buffers: [
            {
                byteLength: data.byteLength,
                uri: 'data:application/octet-stream;base64,' + encode(new Uint8Array(data.buffer))
            }
        ],
        bufferViews: [0, size].map(byteOffset => ({ buffer: 0, byteLength: size, byteOffset })),
        accessors: [0, 1].map(bufferView => ({
            bufferView,
            componentType: 5126,
            count: vertices.length / 3,
            type: 'VEC3'
        }))
    };
    for (const operation of ['min', 'max']) {
        gltf.accessors[0][operation] = [0, 1, 2].map(axis =>
            Math[operation](...vertices.filter((value, index) => index % 3 === axis))
        );
    }
    return 'data:model/gltf+json;base64,' + btoa(JSON.stringify(gltf));
}
