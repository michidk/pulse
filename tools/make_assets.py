#!/usr/bin/env python3
"""Writes the GLB fixtures of Pulse: assets/demo.glb and assets/second.glb.

Everything in them is made here from numbers: no model, texture or file from anywhere else goes in. Run it again with
`just assets`; the output is the same byte for byte. Needs only the Python standard library.
"""
import json, math, struct, sys, zlib
from pathlib import Path


def png(width, height, pixel):
    """An 8-bit RGBA PNG. `pixel(x, y)` gives (r, g, b); (0, 0) is the top left."""
    rows = b"".join(b"\x00" + b"".join(bytes(pixel(x, y)) + b"\xff" for x in range(width)) for y in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


# The four quarters of `corners`: top left red, top right green, bottom left blue, bottom right yellow.
# `pulse verify` looks for exactly these colors to prove that textures are the right way up.
CORNERS = {(0, 0): (220, 40, 40), (1, 0): (40, 200, 60), (0, 1): (40, 80, 220), (1, 1): (240, 210, 40)}


def corners(x, y):
    return CORNERS[(x // 32, y // 32)]


def checker(x, y):
    return (196, 200, 208) if (x // 8 + y // 8) % 2 == 0 else (70, 84, 110)


class Glb:
    def __init__(self):
        self.bin = bytearray()
        self.views, self.accessors = [], []

    def view(self, data, target=None, stride=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            v["target"] = target
        if stride:
            v["byteStride"] = stride
        self.bin += data
        self.views.append(v)
        return len(self.views) - 1

    def floats(self, rows, kind, bounds=False):
        data = b"".join(struct.pack("<%df" % len(r), *r) for r in rows)
        a = {"bufferView": self.view(data, 34962), "componentType": 5126, "count": len(rows), "type": kind}
        if bounds:
            packed = [struct.unpack("<%df" % len(r), struct.pack("<%df" % len(r), *r)) for r in rows]
            a["min"] = [min(r[i] for r in packed) for i in range(len(rows[0]))]
            a["max"] = [max(r[i] for r in packed) for i in range(len(rows[0]))]
        self.accessors.append(a)
        return len(self.accessors) - 1

    def indices(self, values, component):
        code = {5121: "B", 5123: "H", 5125: "I"}[component]
        data = struct.pack("<%d%s" % (len(values), code), *values)
        self.accessors.append({"bufferView": self.view(data, 34963), "componentType": component, "count": len(values), "type": "SCALAR"})
        return len(self.accessors) - 1

    def write(self, path, doc):
        while len(self.bin) % 4:
            self.bin.append(0)
        doc = {"asset": {"version": "2.0", "generator": "pulse tools/make_assets.py"}, **doc, "bufferViews": self.views, "accessors": self.accessors, "buffers": [{"byteLength": len(self.bin)}]}
        text = json.dumps(doc, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        body = struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)
        Path(path).write_bytes(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)
        print("wrote %s: %d bytes" % (path, 12 + len(body)))


def quad(corners4, normal, uvs=((0, 1), (1, 1), (1, 0), (0, 0))):
    """Corners go counter-clockwise seen from the side the normal points to, starting at the bottom left."""
    return [(c, normal, uv) for c, uv in zip(corners4, uvs)], [0, 1, 2, 0, 2, 3]


def merge(faces):
    vertices, indices = [], []
    for vs, idx in faces:
        indices += [len(vertices) + i for i in idx]
        vertices += vs
    return vertices, indices


def box(h):
    return merge([
        quad([(h, -h, h), (h, -h, -h), (h, h, -h), (h, h, h)], (1, 0, 0)),
        quad([(-h, -h, -h), (-h, -h, h), (-h, h, h), (-h, h, -h)], (-1, 0, 0)),
        quad([(-h, h, h), (h, h, h), (h, h, -h), (-h, h, -h)], (0, 1, 0)),
        quad([(-h, -h, -h), (h, -h, -h), (h, -h, h), (-h, -h, h)], (0, -1, 0)),
        quad([(-h, -h, h), (h, -h, h), (h, h, h), (-h, h, h)], (0, 0, 1)),
        quad([(h, -h, -h), (-h, -h, -h), (-h, h, -h), (h, h, -h)], (0, 0, -1)),
    ])


def primitive(g, vertices, indices, material, component=5123):
    return {
        "attributes": {"POSITION": g.floats([v[0] for v in vertices], "VEC3", True), "NORMAL": g.floats([v[1] for v in vertices], "VEC3"), "TEXCOORD_0": g.floats([v[2] for v in vertices], "VEC2")},
        "indices": g.indices(indices, component), "material": material,
    }


def turn_y(angle):
    return [0.0, math.sin(angle / 2), 0.0, math.cos(angle / 2)]


def outward(triangles, inside):
    """Orders each triangle so that it is counter-clockwise seen from outside."""
    out = []
    for a, b, c in triangles:
        n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])]
        away = sum(n[i] * (a[i] - inside[i]) for i in range(3))
        out += [a, b, c] if away > 0 else [a, c, b]
    return out


def image(g, name, data):
    return {"name": name, "mimeType": "image/png", "bufferView": g.view(data)}


def demo(path):
    g = Glb()
    images = [image(g, "checker", png(64, 64, checker)), image(g, "corners", png(64, 64, corners))]
    materials = [
        {"name": "ground", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0}},
        {"name": "crate", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.85, 0.7, 1.0], "baseColorTexture": {"index": 1}, "metallicFactor": 0.0}},
        {"name": "sign", "pbrMetallicRoughness": {"baseColorTexture": {"index": 1}, "metallicFactor": 0.0}},
        {"name": "amber", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.55, 0.1, 1.0], "metallicFactor": 0.0}},
        {"name": "slate", "pbrMetallicRoughness": {"baseColorFactor": [0.2, 0.25, 0.35, 1.0], "metallicFactor": 0.0}},
    ]
    # The ground repeats its texture four times each way.
    ground = quad([(-4, 0, 4), (4, 0, 4), (4, 0, -4), (-4, 0, -4)], (0, 1, 0), ((0, 4), (4, 4), (4, 0), (0, 0)))
    # The sign faces +Z; its top left corner, seen from there, is the top left of the texture.
    s = 0.75
    sign = quad([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], (0, 0, 1))
    # The marker has no indices, no normals and no texture coordinates: the loader makes its faces flat.
    base = [(-0.3, 0, 0.3), (0.3, 0, 0.3), (0.3, 0, -0.3), (-0.3, 0, -0.3)]
    apex, middle = (0, 0.8, 0), (0, 0.3, 0)
    sides = outward([(base[i], base[(i + 1) % 4], apex) for i in range(4)], middle)
    bottom = outward([(base[0], base[1], base[2]), (base[0], base[2], base[3])], middle)
    meshes = [
        {"name": "ground", "primitives": [primitive(g, *ground, 0)]},
        {"name": "crate", "primitives": [primitive(g, *box(0.5), 1)]},
        {"name": "sign", "primitives": [primitive(g, *sign, 2)]},
        {"name": "marker", "primitives": [{"attributes": {"POSITION": g.floats(sides, "VEC3", True)}, "material": 3}, {"attributes": {"POSITION": g.floats(bottom, "VEC3", True)}, "material": 4}]},
    ]
    c, n = math.cos(-0.3), math.sin(-0.3)
    nodes = [
        {"name": "ground", "mesh": 0},
        {"name": "stack", "translation": [-1.6, 0.0, 0.0], "rotation": turn_y(math.radians(30)), "children": [2, 3]},
        {"name": "crate.lower", "translation": [0.0, 0.5, 0.0], "mesh": 1},
        {"name": "crate.upper", "translation": [0.0, 1.35, 0.0], "rotation": turn_y(math.radians(20)), "scale": [0.7, 0.7, 0.7], "mesh": 1, "children": [4]},
        {"name": "marker", "translation": [0.1, 0.5, 0.0], "mesh": 3},
        # A matrix instead of translation, rotation and scale: turned by -0.3 around Y, at (1.5, 1.0, 0.4).
        {"name": "sign", "matrix": [c, 0.0, -n, 0.0, 0.0, 1.0, 0.0, 0.0, n, 0.0, c, 0.0, 1.5, 1.0, 0.4, 1.0], "mesh": 2},
    ]
    g.write(path, {
        "scene": 0, "scenes": [{"name": "demo", "nodes": [0, 1, 5]}], "nodes": nodes, "meshes": meshes, "materials": materials,
        "textures": [{"source": 0, "sampler": 0}, {"source": 1, "sampler": 0}], "images": images, "samplers": [{"magFilter": 9729, "minFilter": 9729, "wrapS": 10497, "wrapT": 10497}],
    })


def second(path):
    """Built differently on purpose: one interleaved vertex buffer, 8-bit and 32-bit indices, no hierarchy."""
    g = Glb()
    images = [image(g, "checker", png(64, 64, checker))]
    floor_v, floor_i = quad([(-3, 0, 3), (3, 0, 3), (3, 0, -3), (-3, 0, -3)], (0, 1, 0), ((0, 3), (3, 3), (3, 0), (0, 0)))
    data = b"".join(struct.pack("<8f", *p, *nm, *uv) for p, nm, uv in floor_v)
    view = g.view(data, 34962, 32)
    for offset, kind, extra in ((0, "VEC3", {"min": [-3.0, 0.0, -3.0], "max": [3.0, 0.0, 3.0]}), (12, "VEC3", {}), (24, "VEC2", {})):
        g.accessors.append({"bufferView": view, "byteOffset": offset, "componentType": 5126, "count": 4, "type": kind, **extra})
    floor = {"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": g.indices(floor_i, 5125), "material": 0}
    r = 0.9
    tips = [(r, 0, 0), (0, 0, -r), (-r, 0, 0), (0, 0, r)]
    faces = outward([(tips[i], tips[(i + 1) % 4], top) for i in range(4) for top in ((0, r, 0), (0, -r, 0))], (0, 0, 0))
    vertices = []
    for t in range(8):
        a, b, c = faces[t * 3:t * 3 + 3]
        nm = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])]
        length = math.sqrt(sum(x * x for x in nm))
        vertices += [(p, tuple(x / length for x in nm), (0.0, 0.0)) for p in (a, b, c)]
    gem = primitive(g, vertices, list(range(24)), 1, 5121)
    g.write(path, {
        "scenes": [{"name": "second", "nodes": [0, 1]}],
        "nodes": [{"name": "floor", "mesh": 0}, {"name": "gem", "translation": [0.0, 1.3, 0.0], "rotation": turn_y(0.5), "scale": [1.0, 1.3, 1.0], "mesh": 1}],
        "meshes": [{"name": "floor", "primitives": [floor]}, {"name": "gem", "primitives": [gem]}],
        "materials": [{"name": "floor", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0}}, {"name": "gem", "pbrMetallicRoughness": {"baseColorFactor": [0.15, 0.7, 0.9, 1.0], "metallicFactor": 0.0}}],
        "textures": [{"source": 0}], "images": images,
    })


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "assets")
    out.mkdir(exist_ok=True)
    demo(out / "demo.glb")
    second(out / "second.glb")
