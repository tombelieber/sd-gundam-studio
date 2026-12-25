"""
Deterministic Blender 5.3.1 CAD pipeline for 10 2025-2026 Hong Kong Hero Landmarks.
Exports standard glTF 2.0 binary assets (.bin extension with 0x46546C67 GLB magic)
consumable identically by Three.js WebGPU (GLTFLoader.parse) and native Rust wgpu.

Usage:
  blender --background --python scripts/blender/build_hk_landmarks_2026.py -- --out <dir>

Attribution: Anchor footprints informed by HKSAR Lands Department / CSDI Portal /
TDOP 2025 open data. © The Government of the HKSAR.
"""

import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector


def parse_out_dir():
    argv = sys.argv
    if "--" in argv:
        args = argv[argv.index("--") + 1:]
        for i, a in enumerate(args):
            if a == "--out" and i + 1 < len(args):
                return os.path.abspath(args[i + 1])
    raise SystemExit("Missing -- --out <directory>")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.45, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emission is not None and emission_strength > 0.0:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(name, cx, cy, cz, sx, sy, sz, mat, rot_z=0.0):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sz, sy, 1.0)))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    # Blender Z-up -> glTF Y-up exporter maps (x, y, z)_blend -> (x, z, -y)_gltf
    obj.location = (cx, -cz, cy)
    obj.rotation_euler = (0.0, 0.0, rot_z)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def add_cylinder(name, cx, cy, cz, r1, r2, h, segs, mat, rot_x=0.0, rot_z=0.0):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=True,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=h,
    )
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (cx, -cz, cy)
    obj.rotation_euler = (rot_x, 0.0, rot_z)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def add_ring_bowl(name, rx, rz, rings, segs, mat, mat_accent=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    ring_verts = []
    for (s_x, s_z, y) in rings:
        verts = []
        for i in range(segs):
            a = (i / segs) * math.tau
            verts.append(bm.verts.new((math.cos(a) * rx * s_x, -math.sin(a) * rz * s_z, y)))
        ring_verts.append(verts)
    for r in range(len(ring_verts) - 1):
        a = ring_verts[r]
        b = ring_verts[r + 1]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            if mat_accent and (i + r) % 3 == 0:
                f.material_index = 1
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    if mat_accent:
        obj.data.materials.append(mat_accent)
    bpy.context.collection.objects.link(obj)
    return obj


def add_cable(name, p0, p1, radius, mat):
    v0 = Vector((p0[0], -p0[2], p0[1]))
    v1 = Vector((p1[0], -p1[2], p1[1]))
    d = v1 - v0
    length = d.length
    if length < 0.05:
        return None
    mid = (v0 + v1) * 0.5
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=radius, radius2=radius, depth=length)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = mid
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = Vector((0.0, 0.0, 1.0)).rotation_difference(d.normalized())
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


# --- 10 Handcrafted 2025-2026 Hong Kong Hero Landmarks ---

def _smooth_obj(obj):
    if obj and obj.type == 'MESH':
        for p in obj.data.polygons:
            p.use_smooth = True


def _add_elliptical_cap(name, rx, rz, y, thickness, segs, mat, y_lo=None, y_hi=None, dome_rise=1.2):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = 5
    top_rings = []
    for r in range(rings + 1):
        t = r / rings
        # Smooth arched elliptical roof shell
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            px = math.cos(a) * rx * t
            py_gltf = math.sin(a) * rz * t
            if y_lo is not None and py_gltf < y_lo:
                py_gltf = y_lo
            if y_hi is not None and py_gltf > y_hi:
                py_gltf = y_hi
            dome = dome_rise * (1.0 - (px / max(rx, 0.01)) ** 2 * 0.55 - (py_gltf / max(rz, 0.01)) ** 2 * 0.45)
            ring.append(bm.verts.new((px, -py_gltf, y + max(0.0, dome))))
        top_rings.append(ring)
    for r in range(rings):
        a, b = top_rings[r], top_rings[r + 1]
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thickness)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    _smooth_obj(obj)
    bpy.context.collection.objects.link(obj)
    return obj


def build_kai_tak_stadium():
    pearl_purple = make_mat("KT_PearlPurple", (0.36, 0.28, 0.62), metallic=0.82, roughness=0.18, emission=(0.28, 0.16, 0.72), emission_strength=0.32)
    pearl_blue = make_mat("KT_PearlBlue", (0.28, 0.46, 0.72), metallic=0.86, roughness=0.16, emission=(0.14, 0.34, 0.68), emission_strength=0.22)
    pearl_silver = make_mat("KT_PearlSilver", (0.72, 0.76, 0.86), metallic=0.88, roughness=0.14)
    roof_white = make_mat("KT_RoofWhite", (0.86, 0.89, 0.94), metallic=0.22, roughness=0.30)
    crown_trim = make_mat("KT_CrownTrim", (0.18, 0.21, 0.28), metallic=0.72, roughness=0.28)
    glass_south = make_mat("KT_SouthGlass", (0.12, 0.32, 0.48), metallic=0.92, roughness=0.06, emission=(0.22, 0.56, 0.92), emission_strength=0.55)
    turf = make_mat("KT_PitchGreen", (0.09, 0.42, 0.14), metallic=0.0, roughness=0.85)
    led_ring = make_mat("KT_LED", (0.62, 0.36, 1.0), metallic=0.1, roughness=0.15, emission=(0.68, 0.42, 1.0), emission_strength=3.2)
    podium = make_mat("KT_Podium", (0.50, 0.48, 0.46), metallic=0.10, roughness=0.68)

    # Tight granite podium deck matching the real Kai Tak waterfront apron
    plinth = add_ring_bowl("Plinth", 24.0, 28.8, [(1.02, 1.02, -0.3), (1.0, 1.0, 1.4), (0.94, 0.94, 2.0), (0.86, 0.86, 2.0)], 64, podium)
    _smooth_obj(plinth)

    # Smooth doubly-curved Pearl of the Orient ovoid facade shell (64 segs x 9 rings, triangulated panels)
    mesh = bpy.data.meshes.new("PearlShell")
    bm = bmesh.new()
    segs = 64
    profile = [
        (0.84, 2.0), (0.90, 3.0), (0.95, 4.4), (0.99, 6.0),
        (1.01, 7.6), (1.00, 9.2), (0.97, 10.6), (0.92, 11.7), (0.85, 12.4)
    ]
    ring_verts = []
    for (sc, y) in profile:
        row = []
        for i in range(segs):
            a = (i / segs) * math.tau
            # Leave clean curved cutout aperture for South Stand panoramic glass window
            row.append(bm.verts.new((math.cos(a) * 23.0 * sc, -math.sin(a) * 28.0 * sc, y)))
        ring_verts.append(row)
    for r in range(len(ring_verts) - 1):
        a, b = ring_verts[r], ring_verts[r + 1]
        for i in range(segs):
            j = (i + 1) % segs
            ang_deg = (i / segs) * 360.0
            in_south_window = (242 <= ang_deg <= 298) and (1 <= r <= 5)
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            if in_south_window:
                f.material_index = 3  # glass_south panoramic harbour wall
            elif r <= 1:
                f.material_index = 2  # brushed metallic silver plinth skirt
            elif r <= 4:
                f.material_index = 0  # Pearl-of-the-Orient iridescent violet band
            elif r <= 6:
                f.material_index = 1  # shimmering sapphire-pearl mid band
            else:
                f.material_index = 2  # bright silver crown rim
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    shell_obj = bpy.data.objects.new("PearlShell", mesh)
    for _m in (pearl_purple, pearl_blue, pearl_silver, glass_south):
        shell_obj.data.materials.append(_m)
    _smooth_obj(shell_obj)
    bpy.context.collection.objects.link(shell_obj)

    # Flush upper compression crown ring + glowing night LED ribbon
    crown = add_ring_bowl("CrownRing", 23.0, 28.0, [(0.86, 0.86, 12.35), (0.85, 0.85, 12.75), (0.76, 0.76, 12.75)], 64, crown_trim)
    _smooth_obj(crown)
    led1 = add_ring_bowl("LEDRingLower", 23.15, 28.15, [(0.992, 0.992, 7.35), (0.998, 0.998, 7.62)], 64, led_ring)
    led2 = add_ring_bowl("LEDRingCrown", 23.1, 28.1, [(0.862, 0.862, 12.32), (0.865, 0.865, 12.50)], 64, led_ring)
    _smooth_obj(led1)
    _smooth_obj(led2)

    # Curved split retractable roof leaves seated FLUSH inside the elliptical crown ring
    _add_elliptical_cap("RoofLeafNorth", 19.6, 23.8, 12.58, 0.45, 64, roof_white, y_lo=-24.0, y_hi=-0.9, dome_rise=2.1)
    _add_elliptical_cap("RoofLeafSouth", 19.6, 23.8, 12.58, 0.45, 64, roof_white, y_lo=0.9, y_hi=24.0, dome_rise=2.1)

    # Illuminated interior bowl floor + football pitch visible through the open South Stand window & roof gap
    add_cylinder("PitchBowl", 0.0, 2.25, 0.0, 17.5, 17.5, 0.4, 48, turf)


def build_kai_tak_arena_youth():
    metal_blue = make_mat("KTA_Blue", (0.28, 0.38, 0.56), metallic=0.65, roughness=0.28)
    warm_glass = make_mat("KTA_Glass", (0.22, 0.38, 0.48), metallic=0.8, roughness=0.12, emission=(0.95, 0.72, 0.35), emission_strength=0.28)
    track = make_mat("KTA_Track", (0.72, 0.24, 0.18), metallic=0.0, roughness=0.78)
    turf = make_mat("KTA_Turf", (0.14, 0.48, 0.18), metallic=0.0, roughness=0.85)
    retail = make_mat("KTA_Retail", (0.78, 0.76, 0.72), metallic=0.1, roughness=0.45)

    add_box("IndoorArena", -14.0, 5.2, 0.0, 22.0, 10.4, 18.0, metal_blue)
    add_box("ArenaGlassStrip", -14.0, 3.0, 9.1, 18.0, 3.6, 0.5, warm_glass)
    add_cylinder("YouthTrack", 15.0, 0.5, 6.0, 14.0, 14.0, 0.8, 32, track)
    add_cylinder("YouthField", 15.0, 0.75, 6.0, 9.6, 9.6, 0.6, 28, turf)
    add_box("RetailMallWest", -4.0, 3.2, -16.0, 26.0, 6.4, 9.0, retail)
    add_box("RetailMallEast", 18.0, 2.8, -14.0, 16.0, 5.6, 8.0, retail)


def build_airside_the_twins():
    glass_aqua = make_mat("AS_Glass", (0.22, 0.46, 0.56), metallic=0.82, roughness=0.10, emission=(0.18, 0.48, 0.65), emission_strength=0.35)
    garden = make_mat("AS_Garden", (0.18, 0.44, 0.20), metallic=0.0, roughness=0.82)
    twins_gold = make_mat("TW_Bronze", (0.58, 0.48, 0.36), metallic=0.72, roughness=0.22, emission=(0.95, 0.76, 0.45), emission_strength=0.22)
    podium = make_mat("TW_Podium", (0.82, 0.83, 0.84), metallic=0.12, roughness=0.4)

    # AIRSIDE stepped curved 200m+ tower
    add_box("AirsidePodium", -14.0, 4.0, 0.0, 22.0, 8.0, 18.0, podium)
    add_box("AirsideMid", -14.0, 18.0, 0.0, 16.0, 22.0, 13.0, glass_aqua)
    add_box("AirsideTerrace1", -14.0, 29.2, 0.0, 15.2, 0.8, 12.2, garden)
    add_box("AirsideCrown", -14.0, 35.5, 0.0, 12.4, 13.0, 10.2, glass_aqua)
    add_box("AirsideSkyGarden", -14.0, 42.3, 0.0, 11.4, 0.7, 9.2, garden)
    # The Twins (SOGO Kai Tak)
    add_box("TwinsTower1", 10.0, 12.0, -8.0, 11.0, 24.0, 11.0, twins_gold)
    add_box("TwinsTower2", 18.0, 10.5, 9.0, 10.0, 21.0, 10.0, twins_gold)
    add_box("TwinsBridge", 14.0, 5.2, 0.5, 9.0, 2.2, 10.0, podium)


def build_kai_tak_cruise_runway():
    # Aligns with the existing CSDI Kai Tak Cruise Terminal (shore-kaitak.mjs, yaw = -0.7676).
    # Adds a moored modern cruise liner berthed cleanly along the south quay (v = +14.2)
    # without duplicating the textured terminal building already rendered on the runway.
    ship_white = make_mat("Ship_White", (0.94, 0.95, 0.97), metallic=0.18, roughness=0.28)
    ship_navy = make_mat("Ship_Navy", (0.07, 0.15, 0.34), metallic=0.30, roughness=0.42)
    cabin_glow = make_mat("Ship_CabinGlow", (0.98, 0.88, 0.65), metallic=0.2, roughness=0.18, emission=(0.95, 0.78, 0.42), emission_strength=0.45)
    deck_pool = make_mat("Ship_Pool", (0.12, 0.62, 0.82), metallic=0.1, roughness=0.12, emission=(0.12, 0.56, 0.78), emission_strength=0.35)
    red_stripe = make_mat("Ship_Stripe", (0.78, 0.16, 0.18), metallic=0.2, roughness=0.35)

    # Local U = +42..+144 along the 606m berth, V = +14.8 beside the apron
    add_box("CruiseShipHull", 94.0, 1.5, 14.8, 62.0, 3.4, 7.6, ship_navy)
    add_box("CruiseShipBow", 127.0, 1.5, 14.8, 10.0, 3.2, 5.2, ship_navy)
    add_box("CruiseShipStripe", 94.0, 3.35, 14.8, 60.0, 0.35, 7.5, red_stripe)
    add_box("CruiseShipDeck1", 94.0, 4.4, 14.8, 54.0, 1.8, 6.8, ship_white)
    add_box("CruiseShipCabins", 94.0, 5.6, 14.8, 50.0, 0.9, 6.6, cabin_glow)
    add_box("CruiseShipDeck2", 92.0, 6.8, 14.8, 44.0, 1.5, 6.0, ship_white)
    add_box("CruiseShipPool", 104.0, 7.65, 14.8, 8.0, 0.25, 3.6, deck_pool)
    add_box("CruiseShipBridge", 112.0, 8.0, 14.8, 6.2, 1.4, 7.8, ship_white)
    add_box("CruiseShipFunnel", 80.0, 9.2, 14.8, 6.8, 3.2, 3.0, ship_navy)
    add_box("CruiseShipFunnelCap", 80.0, 11.0, 14.8, 7.2, 0.45, 3.2, red_stripe)


def build_the_henderson_ckc2():
    hend_glass = make_mat("HD_Glass", (0.76, 0.84, 0.92), metallic=0.88, roughness=0.06, emission=(0.45, 0.68, 0.92), emission_strength=0.35)
    ckc2_glass = make_mat("CKC2_Glass", (0.20, 0.30, 0.44), metallic=0.86, roughness=0.10, emission=(0.35, 0.56, 0.88), emission_strength=0.30)

    # The Henderson: stacked curved bauhinia-bud glass pods
    for idx, (y, rx, rz, h) in enumerate([(5.0, 6.4, 5.2, 8.5), (13.0, 7.2, 5.8, 9.0), (21.5, 6.6, 5.4, 8.5), (29.5, 5.2, 4.6, 7.0), (35.5, 3.6, 3.2, 5.0)]):
        add_cylinder(f"HendersonPod{idx}", -10.0, y, 0.0, rx, rz, h, 20, hend_glass)
    # Cheung Kong Center II crystalline asymmetric tower
    add_box("CKC2Main", 12.0, 21.0, 2.0, 12.0, 42.0, 10.5, ckc2_glass)
    add_box("CKC2Crown", 12.0, 43.0, 2.0, 10.2, 6.0, 8.6, hend_glass)


def build_west_kowloon_cultural():
    mplus_led = make_mat("MPlus_LED", (0.14, 0.16, 0.22), metallic=0.4, roughness=0.25, emission=(0.32, 0.72, 1.0), emission_strength=1.6)
    mplus_base = make_mat("MPlus_Concrete", (0.58, 0.60, 0.62), metallic=0.12, roughness=0.55)
    palace_gold = make_mat("Palace_Gold", (0.82, 0.68, 0.36), metallic=0.78, roughness=0.24)
    hsr_steel = make_mat("HSR_Canopy", (0.76, 0.82, 0.88), metallic=0.74, roughness=0.18)

    # M+ inverted-T museum + LED facade
    add_box("MPlusPodium", -36.0, 2.8, 8.0, 30.0, 5.6, 16.0, mplus_base)
    add_box("MPlusTower", -36.0, 11.5, 8.0, 22.0, 13.0, 6.2, mplus_led)
    # HK Palace Museum canted golden pavilion
    add_cylinder("PalaceBase", -78.0, 2.5, 14.0, 12.0, 15.5, 5.0, 4, palace_gold, rot_z=math.pi * 0.25)
    add_cylinder("PalaceTop", -78.0, 6.8, 14.0, 14.5, 17.5, 4.4, 4, palace_gold, rot_z=math.pi * 0.25)
    # Xiqu Centre metallic lantern
    add_box("XiquAtrium", 26.0, 6.2, 0.0, 18.0, 12.4, 16.0, hsr_steel)
    # HSR West Kowloon sweeping wave canopy
    add_cylinder("HSRWave", 4.0, 4.0, -34.0, 22.0, 16.0, 11.0, 16, hsr_steel, rot_x=math.pi * 0.5)


def build_stonecutters_bridge():
    tower_mat = make_mat("SCB_Tower", (0.74, 0.77, 0.80), metallic=0.42, roughness=0.35)
    deck_mat = make_mat("SCB_Deck", (0.24, 0.26, 0.29), metallic=0.35, roughness=0.62)
    cable_mat = make_mat("SCB_Cable", (0.86, 0.88, 0.92), metallic=0.72, roughness=0.22)
    beacon = make_mat("SCB_Beacon", (1.0, 0.22, 0.14), emission=(1.0, 0.22, 0.14), emission_strength=3.0)

    # Curved box-girder deck spanning ~320u (1.6 km scale)
    add_box("BridgeDeck", 0.0, 14.0, 0.0, 280.0, 1.4, 9.6, deck_mat)
    # Twin 298m (~59.6u) tapered towers
    for tx in (-76.0, 76.0):
        add_cylinder(f"Pylon_{tx}", tx, 29.8, 0.0, 3.6, 1.3, 59.6, 12, tower_mat)
        add_box(f"Beacon_{tx}", tx, 60.2, 0.0, 1.2, 1.2, 1.2, beacon)
        # Radial fan stay cables
        for s in (-1, 1):
            for k in range(1, 7):
                add_cable(f"Cable_{tx}_{s}_{k}", (tx, 34.0 + k * 3.8, 0.0), (tx + s * k * 11.0, 14.5, 0.0), 0.18, cable_mat)


def build_east_coast_boardwalk():
    deck_timber = make_mat("ECB_Timber", (0.48, 0.34, 0.22), metallic=0.0, roughness=0.72)
    iec_concrete = make_mat("ECB_IEC", (0.58, 0.60, 0.62), metallic=0.08, roughness=0.68)
    cyan_sign = make_mat("ECB_Sign", (0.18, 0.88, 1.0), emission=(0.18, 0.92, 1.0), emission_strength=3.2)

    add_box("BoardwalkDeck", 0.0, 0.9, 0.0, 145.0, 0.6, 4.2, deck_timber)
    add_box("IECFlyover", 0.0, 4.6, -4.5, 160.0, 1.2, 6.4, iec_concrete)
    for i in range(-6, 7):
        add_box(f"IECPier{i}", i * 12.0, 2.0, -4.5, 1.4, 5.0, 1.4, iec_concrete)
    # Glowing harbourfront sculpture beacons
    for i in range(6):
        add_box(f"HarbourGlow{i}", -24.0 + i * 9.5, 2.2, 2.0, 3.6, 2.2, 0.6, cyan_sign)


def build_aberdeen_typhoon_shelter():
    pavilion_red = make_mat("AB_Red", (0.68, 0.16, 0.12), metallic=0.1, roughness=0.52, emission=(0.95, 0.36, 0.14), emission_strength=0.45)
    roof_gold = make_mat("AB_Gold", (0.86, 0.66, 0.22), metallic=0.65, roughness=0.25)
    bridge_mat = make_mat("AB_Bridge", (0.62, 0.64, 0.66), metallic=0.1, roughness=0.65)
    hull_wood = make_mat("AB_Sampan", (0.34, 0.24, 0.16), metallic=0.0, roughness=0.78)

    add_box("FloatingPavilionBase", -12.0, 1.8, 0.0, 26.0, 3.6, 12.0, pavilion_red)
    add_box("FloatingPavilionRoof", -12.0, 4.4, 0.0, 28.0, 1.6, 13.5, roof_gold)
    add_box("ApLeiChauBridge1", 26.0, 5.0, -4.0, 96.0, 1.2, 4.2, bridge_mat)
    add_box("ApLeiChauBridge2", 26.0, 5.0, 4.0, 96.0, 1.2, 4.2, bridge_mat)
    for i in range(8):
        add_box(f"Sampan{i}", -48.0 + i * 8.5, 0.4, 18.0 + (i % 3) * 5.0, 4.6, 0.9, 1.8, hull_wood)


def build_kowloon_bay_kwun_tong():
    megabox_red = make_mat("MB_Crimson", (0.76, 0.14, 0.16), metallic=0.35, roughness=0.28, emission=(0.92, 0.18, 0.18), emission_strength=0.35)
    prom_wood = make_mat("KT_Prom", (0.46, 0.36, 0.26), metallic=0.0, roughness=0.72)
    tower_glass = make_mat("KT_Office", (0.20, 0.32, 0.44), metallic=0.78, roughness=0.18)

    # MegaBox iconic crimson cube
    add_box("MegaBoxBase", -24.0, 6.0, -14.0, 18.0, 12.0, 16.0, megabox_red)
    add_box("MegaBoxTop", -22.0, 14.5, -14.0, 20.0, 5.0, 14.0, megabox_red)
    # Kwun Tong waterfront promenade & tower
    add_box("KTPromenade", 18.0, 0.8, 12.0, 110.0, 0.8, 5.0, prom_wood)
    add_box("KTTower1", 22.0, 15.0, -12.0, 12.0, 30.0, 12.0, tower_glass)
    add_box("KTTower2", 44.0, 12.0, -8.0, 11.0, 24.0, 11.0, tower_glass)


BUILDERS = [
    ("kai-tak-stadium-2025", build_kai_tak_stadium),
    ("kai-tak-arena-youth", build_kai_tak_arena_youth),
    ("airside-the-twins", build_airside_the_twins),
    ("kai-tak-cruise-runway", build_kai_tak_cruise_runway),
    ("the-henderson-ckc2", build_the_henderson_ckc2),
    ("west-kowloon-cultural", build_west_kowloon_cultural),
    ("stonecutters-bridge", build_stonecutters_bridge),
    ("east-coast-boardwalk-2025", build_east_coast_boardwalk),
    ("aberdeen-typhoon-shelter", build_aberdeen_typhoon_shelter),
    ("kowloon-bay-kwun-tong", build_kowloon_bay_kwun_tong),
]


def main():
    out_dir = parse_out_dir()
    os.makedirs(out_dir, exist_ok=True)
    report = []
    for slug, fn in BUILDERS:
        clear_scene()
        fn()
        tmp_glb = os.path.join(out_dir, f"{slug}.tmp.glb")
        final_bin = os.path.join(out_dir, f"{slug}.bin")
        bpy.ops.export_scene.gltf(
            filepath=tmp_glb,
            export_format='GLB',
            export_yup=True,
            export_apply=True,
            export_materials='EXPORT',
            export_texcoords=True,
            export_normals=True,
        )
        os.replace(tmp_glb, final_bin)
        size = os.path.getsize(final_bin)
        tris = sum(len(o.data.polygons) * 2 for o in bpy.data.objects if o.type == 'MESH')
        report.append({"slug": slug, "file": f"{slug}.bin", "bytes": size, "estTris": tris})
        print(f"[hk-landmark] {slug}.bin bytes={size} estTris={tris}")

    with open(os.path.join(out_dir, "landmarks-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
