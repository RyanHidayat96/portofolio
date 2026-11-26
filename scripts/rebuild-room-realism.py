import math
import os
import sys
import bpy
import bmesh
import mathutils
import numpy as np

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BACKUP_GLB = r"C:\Users\exery\.gemini\antigravity\brain\6a312ad6-f781-400e-8baf-8a1235566295\scratch\haker_room_backup.glb"
INPUT_GLB = BACKUP_GLB if os.path.exists(BACKUP_GLB) else os.path.join(ROOT_DIR, "public", "models", "portfolio-3d", "haker_room.glb")
MASTER_BLEND = os.path.join(ROOT_DIR, "assets", "haker_room_master.blend")
OUTPUT_GLB = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.join(
    ROOT_DIR, "public", "models", "portfolio-3d", "haker_room.rebuilt.glb"
)

# Never modify vertices, UVs, transforms, or material slots on interactive screens/posters/marquee.
LOCKED_SCREEN_OBJECTS = {
    "gaming mashine_144d89",
    "gaming mashine_effe48",
    "Plane.013_c5040f",
    "Plane.008_d7a053",
    "Plane.005_a5ffa3",
    "computer_30f302",
    "poster 3",
    "poster 2",
    "poster",
    "papers over table",
}

LOCKED_SCREEN_MATERIALS = {
    "Material.013",
    "Material.002",
    "screen.002",
    "screen.001",
    "Material",
    "screen",
    "poster 3",
    "poster 2",
    "poster",
    "RealisticNotebookAndPaper",
}


def world_bounds(obj):
    pts = [obj.matrix_world @ mathutils.Vector(c) for c in obj.bound_box]
    return (
        mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
        mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
    )


def set_active_single(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def get_bsdf(mat):
    if not mat or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def set_bsdf_value(bsdf, names, value):
    for n in names:
        if n in bsdf.inputs and not bsdf.inputs[n].is_linked:
            bsdf.inputs[n].default_value = value
            return


def make_tileable_height_to_normal_image(name, height_2d, strength=2.5, non_color=True):
    """Convert a 2D numpy heightfield (H, W) into a packed Blender tangent-space normal map Image."""
    h, w = height_2d.shape
    dh_dx = (np.roll(height_2d, -1, axis=1) - np.roll(height_2d, 1, axis=1)) * 0.5 * strength
    dh_dy = (np.roll(height_2d, -1, axis=0) - np.roll(height_2d, 1, axis=0)) * 0.5 * strength
    nx = -dh_dx
    ny = -dh_dy
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgba = np.empty((h, w, 4), dtype=np.float32)
    rgba[..., 0] = np.clip((nx * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    rgba[..., 1] = np.clip((ny * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    rgba[..., 2] = np.clip((nz * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    rgba[..., 3] = 1.0

    img = bpy.data.images.get(name) or bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    img.pack()
    return img


def make_tileable_mr_image(name, rough_2d, metallic=0.0):
    """Create a glTF MetallicRoughness packed image (G = roughness, B = metallic)."""
    h, w = rough_2d.shape
    rgba = np.empty((h, w, 4), dtype=np.float32)
    rgba[..., 0] = 0.0
    rgba[..., 1] = np.clip(rough_2d, 0.04, 1.0)
    rgba[..., 2] = np.clip(metallic, 0.0, 1.0)
    rgba[..., 3] = 1.0

    img = bpy.data.images.get(name) or bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.colorspace_settings.name = "Non-Color"
    img.pack()
    return img


def build_periodic_noise(size, freqs_weights, seed=42):
    """Generate a guaranteed-seamless tileable multi-octave noise field using periodic trig harmonics."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size]
    u = 2.0 * np.pi * x / size
    v = 2.0 * np.pi * y / size
    acc = np.zeros((size, size), dtype=np.float32)
    for freq, amp in freqs_weights:
        for _ in range(4):
            kx = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            ky = int(rng.integers(1, freq + 1)) * (1 if rng.random() > 0.5 else -1)
            phase = rng.uniform(0, 2.0 * np.pi)
            acc += amp * np.sin(kx * u + ky * v + phase)
    mn, mx = acc.min(), acc.max()
    if mx > mn:
        acc = (acc - mn) / (mx - mn)
    return acc


def create_shared_pbr_maps():
    """Create seamless 256x256 micro-surface PBR maps for wood, plaster, leather, and retro ABS."""
    maps = {}

    # 1. Parquet wood normal + roughness (plank seams + grain)
    sz = 256
    grain = build_periodic_noise(sz, [(4, 0.45), (10, 0.30), (24, 0.15)], seed=101)
    y_idx, x_idx = np.mgrid[0:sz, 0:sz]
    # Vertical plank seams every 64px, staggered horizontal end joints
    plank_seam_x = np.exp(-((np.minimum(x_idx % 64, 64 - (x_idx % 64))) ** 2) / 1.8)
    col_id = (x_idx // 64) % 4
    y_shifted = (y_idx + col_id * 37) % 128
    plank_seam_y = np.exp(-((np.minimum(y_shifted, 128 - y_shifted)) ** 2) / 1.8)
    wood_h = grain * 0.5 + np.sin(2.0 * np.pi * x_idx / 8.0 + grain * 2.4) * 0.22 - np.maximum(plank_seam_x, plank_seam_y) * 0.9
    maps["parquet_norm"] = make_tileable_height_to_normal_image("PBR_Parquet_Normal", wood_h, strength=1.6)
    maps["parquet_mr"] = make_tileable_mr_image("PBR_Parquet_MR", 0.36 + grain * 0.18 + np.maximum(plank_seam_x, plank_seam_y) * 0.25, metallic=0.0)

    # 2. Architectural plaster wall normal + roughness
    plaster_h = build_periodic_noise(sz, [(3, 0.45), (8, 0.35), (20, 0.20)], seed=202)
    maps["plaster_norm"] = make_tileable_height_to_normal_image("PBR_Plaster_Normal", plaster_h, strength=0.85)
    maps["plaster_mr"] = make_tileable_mr_image("PBR_Plaster_MR", 0.84 + plaster_h * 0.12, metallic=0.0)

    # 3. Satin leather pebble grain (sofa / office chair)
    leather_h = build_periodic_noise(sz, [(12, 0.55), (28, 0.45)], seed=303)
    maps["leather_norm"] = make_tileable_height_to_normal_image("PBR_Leather_Normal", leather_h, strength=0.95)
    maps["leather_mr"] = make_tileable_mr_image("PBR_Leather_MR", 0.40 + leather_h * 0.16, metallic=0.0)

    # 4. Fine walnut wood grain (desk, baseboards, coffee table, stand)
    walnut_h = build_periodic_noise(sz, [(4, 0.5), (12, 0.3), (28, 0.2)], seed=404)
    walnut_grain = walnut_h * 0.55 + np.sin(2.0 * np.pi * x_idx / 12.0 + walnut_h * 3.0) * 0.2
    maps["walnut_norm"] = make_tileable_height_to_normal_image("PBR_Walnut_Normal", walnut_grain, strength=0.9)
    maps["walnut_mr"] = make_tileable_mr_image("PBR_Walnut_MR", 0.38 + walnut_h * 0.18, metallic=0.0)

    # 5. Subtle micro-texture ABS plastic (vintage computers, power strip)
    abs_h = build_periodic_noise(128, [(16, 0.6), (32, 0.4)], seed=505)
    maps["abs_norm"] = make_tileable_height_to_normal_image("PBR_ABS_Normal", abs_h, strength=0.45)

    return maps


def attach_normal_and_mr(mat, normal_img=None, mr_img=None, normal_scale=0.55, uv_scale=1.0):
    """Wire real Image Texture normalMap and metallicRoughnessMap for native glTF export."""
    bsdf = get_bsdf(mat)
    if not bsdf:
        return
    nt = mat.node_tree
    uv_node = None
    mapping = None

    def ensure_uv():
        nonlocal uv_node, mapping
        if uv_node is None:
            uv_node = nt.nodes.new("ShaderNodeTexCoord")
            if abs(uv_scale - 1.0) > 1e-4:
                mapping = nt.nodes.new("ShaderNodeMapping")
                mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, 1.0)
                nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])
        return mapping.outputs["Vector"] if mapping else uv_node.outputs["UV"]

    if normal_img is not None and not bsdf.inputs["Normal"].is_linked:
        vec = ensure_uv()
        t_norm = nt.nodes.new("ShaderNodeTexImage")
        t_norm.image = normal_img
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = normal_scale
        nt.links.new(vec, t_norm.inputs["Vector"])
        nt.links.new(t_norm.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    if mr_img is not None and not bsdf.inputs["Roughness"].is_linked and not bsdf.inputs["Metallic"].is_linked:
        vec = ensure_uv()
        t_mr = nt.nodes.new("ShaderNodeTexImage")
        t_mr.image = mr_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(vec, t_mr.inputs["Vector"])
        nt.links.new(t_mr.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])


def attach_gltf_occlusion(mat, ao_img, uv_layer_name="UVMap_AO"):
    """Wire a dedicated baked AO Image Texture cleanly to Blender's glTF Material Output -> Occlusion socket."""
    gltf_group_tree = bpy.data.node_groups.get("glTF Material Output")
    if gltf_group_tree is None:
        gltf_group_tree = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        gltf_group_tree.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")

    nt = mat.node_tree
    # Reuse existing glTF Material Output group node if present
    group_node = None
    for n in nt.nodes:
        if n.type == "GROUP" and n.node_tree and n.node_tree.name == "glTF Material Output":
            group_node = n
            break
    if group_node is None:
        group_node = nt.nodes.new("ShaderNodeGroup")
        group_node.node_tree = gltf_group_tree

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = uv_layer_name
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "AO_Bake_Target"
    tex_node.image = ao_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(uv_node.outputs["UV"], tex_node.inputs["Vector"])
    nt.links.new(tex_node.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Red"], group_node.inputs["Occlusion"])


def make_material(
    name,
    base_color,
    roughness=0.5,
    metallic=0.0,
    specular=0.45,
    coat_weight=0.0,
    coat_roughness=0.25,
    emission_color=None,
    emission_strength=0.0,
    normal_img=None,
    normal_scale=0.35,
):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = (*base_color[:3], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    set_bsdf_value(bsdf, ("Specular IOR Level", "Specular"), specular)
    set_bsdf_value(bsdf, ("Coat Weight",), coat_weight)
    set_bsdf_value(bsdf, ("Coat Roughness",), coat_roughness)

    if emission_color is not None and emission_strength > 0:
        set_bsdf_value(bsdf, ("Emission Color", "Emission"), (*emission_color[:3], 1.0))
        set_bsdf_value(bsdf, ("Emission Strength",), emission_strength)

    if normal_img is not None:
        attach_normal_and_mr(mat, normal_img=normal_img, normal_scale=normal_scale)

    return mat


def ensure_uv_and_smooth(obj, bevel_width=0.0, bevel_segments=2, smooth=True):
    if obj.type != "MESH" or obj.name in LOCKED_SCREEN_OBJECTS:
        return
    me = obj.data
    if smooth and len(me.polygons) > 0:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if bevel_width > 0 and len(me.polygons) < 4000:
        mod = obj.modifiers.new(name="RealismBevel", type="BEVEL")
        mod.width = bevel_width
        mod.segments = bevel_segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
        mod.harden_normals = False
        set_active_single(obj)
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            obj.modifiers.remove(mod)

    if len(me.uv_layers) == 0 and len(me.polygons) > 0:
        me.uv_layers.new(name="UVMap")
        set_active_single(obj)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        try:
            bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
        except Exception:
            pass
        bpy.ops.object.mode_set(mode="OBJECT")


def create_box_mesh(name, size_xyz, location_xyz, material, bevel=0.004, collection=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size_xyz, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location_xyz
    mesh.materials.append(material)
    ensure_uv_and_smooth(obj, smooth=True)
    return obj


def create_cylinder_mesh(name, radius, depth, segments, location_xyz, rotation_euler, material, bevel=0.002, collection=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (collection or bpy.context.scene.collection).objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=depth,
    )
    if bevel > 0:
        cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
        if cap_edges:
            bmesh.ops.bevel(bm, geom=cap_edges, offset=bevel, segments=2, affect="EDGES")
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location_xyz
    obj.rotation_euler = rotation_euler
    mesh.materials.append(material)
    ensure_uv_and_smooth(obj, smooth=True)
    return obj


def snap_geometry_z_extents(obj, new_min_z, new_max_z, threshold_z):
    inv = obj.matrix_world.inverted()
    for v in obj.data.vertices:
        w = obj.matrix_world @ v.co
        if w.z < threshold_z:
            w.z = new_min_z
        elif new_max_z is not None:
            w.z = new_max_z
        v.co = inv @ w
    obj.data.update()


def add_chair_casters_and_details(mat_steel, mat_rubber):
    c2 = bpy.data.objects.get("Cylinder.002")
    c1 = bpy.data.objects.get("Cylinder.001")
    armrests = bpy.data.objects.get("Plane.025")
    chair = bpy.data.objects.get("chair")

    if c2:
        cx, cy = c2.matrix_world.translation.x, c2.matrix_world.translation.y
        pts = [c2.matrix_world @ v.co for v in c2.data.vertices]
        outer = [p for p in pts if math.hypot(p.x - cx, p.y - cy) > 0.25]
        bins = {}
        for p in outer:
            ang = (math.degrees(math.atan2(p.y - cy, p.x - cx)) + 360) % 360
            placed = False
            for k in list(bins.keys()):
                if abs((ang - k + 180) % 360 - 180) < 30:
                    bins[k].append(p)
                    placed = True
                    break
            if not placed:
                bins[ang] = [p]

        col = c2.users_collection[0] if c2.users_collection else bpy.context.scene.collection
        for idx, (k, arr) in enumerate(sorted(bins.items())):
            tip = max(arr, key=lambda p: math.hypot(p.x - cx, p.y - cy))
            dir_v = mathutils.Vector((tip.x - cx, tip.y - cy, 0.0)).normalized()
            caster_xy = mathutils.Vector((tip.x, tip.y)) - dir_v.xy * 0.035
            min_tip_z = min(p.z for p in arr)
            stem_top_z = max(0.088, min_tip_z + 0.015)

            create_cylinder_mesh(
                f"chair_caster_stem_{idx}",
                radius=0.011,
                depth=max(0.03, stem_top_z - 0.042),
                segments=12,
                location_xyz=(caster_xy.x, caster_xy.y, 0.042 + max(0.03, stem_top_z - 0.042) * 0.5),
                rotation_euler=(0, 0, 0),
                material=mat_steel,
                bevel=0.001,
                collection=col,
            )

            wheel_r = 0.028
            wheel_z = wheel_r
            rot_z = math.radians(k)
            perp = mathutils.Vector((-math.sin(rot_z), math.cos(rot_z), 0.0))
            for side, sgn in (("L", -1.0), ("R", 1.0)):
                create_cylinder_mesh(
                    f"chair_caster_wheel_{idx}_{side}",
                    radius=wheel_r,
                    depth=0.014,
                    segments=18,
                    location_xyz=(caster_xy.x + perp.x * (0.016 * sgn), caster_xy.y + perp.y * (0.016 * sgn), wheel_z),
                    rotation_euler=(math.pi * 0.5, 0.0, rot_z),
                    material=mat_rubber,
                    bevel=0.003,
                    collection=col,
                )
            create_cylinder_mesh(
                f"chair_caster_axle_{idx}",
                radius=0.012,
                depth=0.042,
                segments=12,
                location_xyz=(caster_xy.x, caster_xy.y, wheel_z),
                rotation_euler=(math.pi * 0.5, 0.0, rot_z),
                material=mat_steel,
                bevel=0.001,
                collection=col,
            )

    if c1:
        col = c1.users_collection[0] if c1.users_collection else bpy.context.scene.collection
        mn, mx = world_bounds(c1)
        cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
        create_cylinder_mesh(
            "chair_piston_shroud",
            radius=0.032,
            depth=0.16,
            segments=18,
            location_xyz=(cx, cy, 0.27),
            rotation_euler=(0, 0, 0),
            material=mat_rubber,
            bevel=0.003,
            collection=col,
        )

    if armrests and chair:
        col = armrests.users_collection[0] if armrests.users_collection else bpy.context.scene.collection
        ensure_uv_and_smooth(armrests, bevel_width=0.008, bevel_segments=2, smooth=True)
        inv_chair = chair.matrix_world.inverted()
        left_pts, right_pts = [], []
        for v in armrests.data.vertices:
            wp = armrests.matrix_world @ v.co
            lp = inv_chair @ wp
            if lp.x < 0:
                left_pts.append(wp)
            else:
                right_pts.append(wp)

        seat_center = chair.matrix_world @ mathutils.Vector((0.0, 0.0, -0.05))
        for side, pts in (("L", left_pts), ("R", right_pts)):
            if not pts:
                continue
            ac = sum(pts, mathutils.Vector()) / len(pts)
            post_h = max(0.05, ac.z - 0.52)
            create_box_mesh(
                f"chair_arm_post_{side}",
                (0.024, 0.036, post_h),
                (ac.x, ac.y, 0.52 + post_h * 0.5),
                mat_steel,
                bevel=0.003,
                collection=col,
            )
            target_under = mathutils.Vector((seat_center.x + (ac.x - seat_center.x) * 0.3, seat_center.y + (ac.y - seat_center.y) * 0.3, 0.53))
            start_under = mathutils.Vector((ac.x, ac.y, 0.53))
            mid = (start_under + target_under) * 0.5
            vec = target_under - start_under
            yaw = math.atan2(vec.y, vec.x)
            strut = create_box_mesh(
                f"chair_arm_strut_{side}",
                (max(0.05, vec.length) + 0.02, 0.032, 0.022),
                (mid.x, mid.y, 0.53),
                mat_steel,
                bevel=0.003,
                collection=col,
            )
            strut.rotation_euler = (0, 0, yaw)


def fix_room_objects(maps):
    mat_dark_walnut = make_material("RoomWalnutDark", (0.11, 0.055, 0.032), roughness=0.46, specular=0.45, normal_img=maps["walnut_norm"], normal_scale=0.35)
    mat_satin_black = make_material("CabinetPlinthSatin", (0.025, 0.025, 0.028), roughness=0.48, specular=0.45, normal_img=maps["abs_norm"], normal_scale=0.25)
    mat_rubber = make_material("HardwareMatteRubber", (0.02, 0.02, 0.022), roughness=0.68, specular=0.35, normal_img=maps["abs_norm"], normal_scale=0.25)
    mat_steel = make_material("HardwareBrushedSteel", (0.36, 0.37, 0.40), roughness=0.28, metallic=0.88, specular=0.65)
    mat_dark_iron = make_material("PipeBracketDarkIron", (0.065, 0.065, 0.072), roughness=0.38, metallic=0.82, specular=0.55)
    mat_white_paper = make_material("ShelfNoteWhitePaper", (0.86, 0.85, 0.82), roughness=0.82, specular=0.18, normal_img=maps["plaster_norm"], normal_scale=0.15)
    mat_white_paper.use_backface_culling = False
    mat_monitor_base = make_material("MonitorSwivelBase", (0.18, 0.16, 0.13), roughness=0.46, metallic=0.12, specular=0.45, normal_img=maps["abs_norm"], normal_scale=0.25)

    # 1. Coffee Table: ground legs to Z=0.000 and meet tabletop bottom Z=0.526
    td = bpy.data.objects.get("table_de4daf")
    t_top = bpy.data.objects.get("table_6abf0a")
    if td:
        snap_geometry_z_extents(td, 0.0, 0.526, 0.25)
        ensure_uv_and_smooth(td, bevel_width=0.004, bevel_segments=2, smooth=True)
    if t_top:
        ensure_uv_and_smooth(t_top, bevel_width=0.006, bevel_segments=2, smooth=True)

    # 2. Arcade Cabinet plinth + rubber leveling feet (Z=0.000..0.108)
    arcade_body = bpy.data.objects.get("gaming mashine_4136a7")
    if arcade_body:
        col = arcade_body.users_collection[0] if arcade_body.users_collection else bpy.context.scene.collection
        mn, mx = world_bounds(arcade_body)
        cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
        create_box_mesh("arcade_base_plinth", ((mx.x - mn.x) - 0.05, (mx.y - mn.y) - 0.05, 0.088), (cx, cy, 0.064), mat_satin_black, bevel=0.004, collection=col)
        for fx in (mn.x + 0.08, mx.x - 0.08):
            for fy in (mn.y + 0.08, mx.y - 0.08):
                create_cylinder_mesh(
                    f"arcade_foot_{round(fx,2)}_{round(fy,2)}",
                    radius=0.032,
                    depth=0.022,
                    segments=14,
                    location_xyz=(fx, fy, 0.011),
                    rotation_euler=(0, 0, 0),
                    material=mat_rubber,
                    bevel=0.002,
                    collection=col,
                )

    # 3. Sofa legs: stretch Z from 0.000 up to 0.188 so zero air gap with sofa (Z=0.175)
    sl = bpy.data.objects.get("sofa_legs_fixed_textured")
    if sl:
        snap_geometry_z_extents(sl, 0.0, 0.188, 0.08)
        ensure_uv_and_smooth(sl, smooth=True)
    sofa = bpy.data.objects.get("sofa")
    if sofa:
        ensure_uv_and_smooth(sofa, smooth=True)

    # 4. Power strip + 4 plugs (Circle.008) + connected cords (NurbsPath.003): lower down onto floor Z=0.000
    for n in ("extensan board_32122d", "extensan board_19cdcb"):
        obj = bpy.data.objects.get(n)
        if obj:
            inv = obj.matrix_world.inverted()
            for v in obj.data.vertices:
                w = obj.matrix_world @ v.co
                w.z -= 0.084
                v.co = inv @ w
            obj.data.update()
            ensure_uv_and_smooth(obj, bevel_width=0.002, bevel_segments=1, smooth=True)

    c008 = bpy.data.objects.get("Circle.008")
    if c008 and c008.type == "MESH":
        inv = c008.matrix_world.inverted()
        for v in c008.data.vertices:
            w = c008.matrix_world @ v.co
            if 1.15 <= w.x <= 2.00 and 1.15 <= w.y <= 1.75 and w.z < 0.35:
                w.z -= 0.084
                v.co = inv @ w
        c008.data.update()

    np003 = bpy.data.objects.get("NurbsPath.003")
    if np003 and np003.type == "MESH":
        inv = np003.matrix_world.inverted()
        for v in np003.data.vertices:
            w = np003.matrix_world @ v.co
            if 1.10 <= w.x <= 2.05 and 1.10 <= w.y <= 1.85 and w.z < 0.45:
                t = max(0.0, min(1.0, (0.45 - w.z) / (0.45 - 0.18)))
                s = t * t * (3.0 - 2.0 * t)
                w.z = max(0.015, w.z - 0.084 * s)
                v.co = inv @ w
        np003.data.update()

    # 5. Office chair casters, piston sleeve, and armrest brackets
    add_chair_casters_and_details(mat_steel, mat_rubber)

    # 6. Second keyboard (Plane.016_aa2d2e + Plane.016_09a813): preserve original standing pose
    kb_keys = bpy.data.objects.get("Plane.016_aa2d2e")
    kb_case = bpy.data.objects.get("Plane.016_09a813")
    if kb_keys and kb_case:
        ensure_uv_and_smooth(kb_case, smooth=True)
        ensure_uv_and_smooth(kb_keys, smooth=True)

    # 7. Shelf note paper (Plane.003): keep original draped/hanging geometry and assign double-sided white paper mat
    p3 = bpy.data.objects.get("Plane.003")
    if p3:
        p3.data.materials.clear()
        p3.data.materials.append(mat_white_paper)
        ensure_uv_and_smooth(p3, smooth=True)

    # 8. Circle.002 (missing material under right monitor)
    c002 = bpy.data.objects.get("Circle.002")
    if c002:
        c002.data.materials.clear()
        c002.data.materials.append(mat_monitor_base)
        ensure_uv_and_smooth(c002, smooth=True)

    # 9. Architectural details: Baseboards along walls + Pipe mounting brackets
    scene_col = bpy.context.scene.collection
    create_box_mesh("room_baseboard_left", (0.022, 8.0, 0.115), (-1.989, -2.0, 0.0575), mat_dark_walnut, bevel=0.003, collection=scene_col)
    create_box_mesh("room_baseboard_back", (8.0, 0.022, 0.115), (2.0, 1.989, 0.0575), mat_dark_walnut, bevel=0.003, collection=scene_col)

    pipe = bpy.data.objects.get("expanded_pipe_constant_diameter")
    if pipe:
        p_mn, p_mx = world_bounds(pipe)
        pipe_z = (p_mn.z + p_mx.z) * 0.5
        for by in (-2.4, -1.1, 0.2, 1.4):
            create_box_mesh(f"pipe_bracket_left_{by}", (0.14, 0.04, 0.04), (-1.93, by, pipe_z), mat_dark_iron, bevel=0.003, collection=scene_col)
            create_cylinder_mesh(f"pipe_strap_left_{by}", 0.114, 0.036, 20, (-1.89, by, pipe_z), (math.pi * 0.5, 0, 0), mat_dark_iron, bevel=0.002, collection=scene_col)
        for bx in (-1.2, 0.1, 1.4, 2.7):
            create_box_mesh(f"pipe_bracket_back_{bx}", (0.04, 0.14, 0.04), (bx, 1.93, pipe_z), mat_dark_iron, bevel=0.003, collection=scene_col)
            create_cylinder_mesh(f"pipe_strap_back_{bx}", 0.114, 0.036, 20, (bx, 1.89, pipe_z), (0, math.pi * 0.5, 0), mat_dark_iron, bevel=0.002, collection=scene_col)

    # 10. Decimate over-tessellated NURBS cables (187k -> ~11k tris) + smooth normals
    for name in ("NurbsPath", "NurbsPath.002", "NurbsPath.003", "NurbsPath.004", "NurbsPath.005"):
        cable = bpy.data.objects.get(name)
        if cable and cable.type == "MESH":
            mod = cable.modifiers.new(name="CableDecimate", type="DECIMATE")
            mod.ratio = 0.075 if len(cable.data.vertices) > 10000 else 0.18
            set_active_single(cable)
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception:
                cable.modifiers.remove(mod)
            ensure_uv_and_smooth(cable, smooth=True)


def upgrade_materials_and_uvs(maps):
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in LOCKED_SCREEN_OBJECTS:
            is_arch_flat = o.name in {"expanded_left_wall", "expanded_back_wall", "expanded_floor_parquet", "board_63ca8f"}
            ensure_uv_and_smooth(o, smooth=not is_arch_flat)

    for mat in bpy.data.materials:
        if not mat or mat.name in LOCKED_SCREEN_MATERIALS:
            continue
        bsdf = get_bsdf(mat)
        if not bsdf:
            continue

        mname = mat.name
        if mname == "PARQUET_STRUCTURAL_0":
            # Preserve original warm wood parquet texture & dielectric finish.
            set_bsdf_value(bsdf, ("Metallic",), 0.0)
            set_bsdf_value(bsdf, ("Roughness",), 0.56)
        elif mname == "Walls_Balanced_Like_Left":
            for k in ("Emission Strength",):
                if k in bsdf.inputs:
                    bsdf.inputs[k].default_value = 0.07
            set_bsdf_value(bsdf, ("Specular IOR Level", "Specular"), 0.22)
            attach_normal_and_mr(mat, normal_img=maps["plaster_norm"], mr_img=maps["plaster_mr"], normal_scale=0.45, uv_scale=3.5)
        elif mname == "Material.016":
            set_bsdf_value(bsdf, ("Metallic",), 0.72)
            set_bsdf_value(bsdf, ("Roughness",), 0.36)
        elif mname == "Material.014":
            set_bsdf_value(bsdf, ("Base Color",), (0.04, 0.42, 0.13, 1.0))
            set_bsdf_value(bsdf, ("Roughness",), 0.24)
            set_bsdf_value(bsdf, ("Metallic",), 0.0)
            set_bsdf_value(bsdf, ("Coat Weight",), 0.35)
            set_bsdf_value(bsdf, ("Coat Roughness",), 0.18)
            set_bsdf_value(bsdf, ("Emission Color", "Emission"), (0.015, 0.12, 0.04, 1.0))
            set_bsdf_value(bsdf, ("Emission Strength",), 0.18)
        elif mname in ("Material.028", "Material.001"):
            attach_normal_and_mr(mat, normal_img=maps["leather_norm"], mr_img=maps["leather_mr"], normal_scale=0.40, uv_scale=4.0)
        elif mname == "Material.018":
            attach_normal_and_mr(mat, normal_img=maps["plaster_norm"], mr_img=maps["plaster_mr"], normal_scale=0.55, uv_scale=5.0)
        elif mname in ("Material.019", "Material.023", "Material.024", "Material.035", "Material.036", "Material.074"):
            attach_normal_and_mr(mat, normal_img=maps["walnut_norm"], mr_img=maps["walnut_mr"], normal_scale=0.35, uv_scale=2.5)
        elif mname in ("computer", "computer.001", "computer.002", "computer.003", "COMPUTER", "button", "switch", "seitch", "Material.009"):
            set_bsdf_value(bsdf, ("Roughness",), 0.48)
            attach_normal_and_mr(mat, normal_img=maps["abs_norm"], normal_scale=0.22, uv_scale=4.0)
        elif mname in ("Material.020", "Material.021", "Material.032", "Material.057", "Material.068"):
            set_bsdf_value(bsdf, ("Base Color",), (0.018, 0.018, 0.020, 1.0))
            set_bsdf_value(bsdf, ("Roughness",), 0.62)
        elif mname == "Material.025":
            set_bsdf_value(bsdf, ("Roughness",), 0.56)
            attach_normal_and_mr(mat, normal_img=maps["leather_norm"], mr_img=maps["leather_mr"], normal_scale=0.30, uv_scale=3.0)
        elif mname == "Material.029":
            set_bsdf_value(bsdf, ("Roughness",), 0.44)
            attach_normal_and_mr(mat, normal_img=maps["abs_norm"], normal_scale=0.22, uv_scale=3.0)


def subdivide_room_shells_and_bake_ao():
    """Subdivide walls & floor and bake Cycles contact AO to UVMap_AO -> glTF Occlusion socket."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True

    # Bake clean Cycles AO on floor and both walls (table.001_06eb49 already has its own occlusionTexture).
    targets = [
        ("expanded_floor_parquet", 1024, 6),
        ("expanded_left_wall", 512, 4),
        ("expanded_back_wall", 512, 4),
    ]

    for name, res, cuts in targets:
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "MESH":
            continue
        set_active_single(obj)
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
        if name == "expanded_back_wall" and len(obj.data.polygons) > 0:
            n_world = (obj.matrix_world.to_3x3().inverted_safe().transposed() @ obj.data.polygons[0].normal).normalized()
            if n_world.y > 0.0:
                bm = bmesh.new()
                bm.from_mesh(obj.data)
                bmesh.ops.reverse_faces(bm, faces=bm.faces)
                bm.normal_update()
                bm.to_mesh(obj.data)
                bm.free()
                obj.data.update()
        set_active_single(obj)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.subdivide(number_cuts=cuts)
        bpy.ops.object.mode_set(mode="OBJECT")

        ao_uv = obj.data.uv_layers.get("UVMap_AO") or obj.data.uv_layers.new(name="UVMap_AO")
        obj.data.uv_layers.active = ao_uv
        mw = obj.matrix_world
        pts = [mw @ v.co for v in obj.data.vertices]
        if name == "expanded_left_wall":
            y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
            z0, z1 = min(p.z for p in pts), max(p.z for p in pts)
            for poly in obj.data.polygons:
                for li in poly.loop_indices:
                    co = mw @ obj.data.vertices[obj.data.loops[li].vertex_index].co
                    u = 0.02 + 0.96 * ((co.y - y0) / max(0.01, y1 - y0))
                    v = 0.02 + 0.96 * ((co.z - z0) / max(0.01, z1 - z0))
                    ao_uv.data[li].uv = (u, v)
        elif name == "expanded_back_wall":
            x0, x1 = min(p.x for p in pts), max(p.x for p in pts)
            z0, z1 = min(p.z for p in pts), max(p.z for p in pts)
            for poly in obj.data.polygons:
                for li in poly.loop_indices:
                    co = mw @ obj.data.vertices[obj.data.loops[li].vertex_index].co
                    u = 0.02 + 0.96 * ((co.x - x0) / max(0.01, x1 - x0))
                    v = 0.02 + 0.96 * ((co.z - z0) / max(0.01, z1 - z0))
                    ao_uv.data[li].uv = (u, v)
        else:
            x0, x1 = min(p.x for p in pts), max(p.x for p in pts)
            y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
            for poly in obj.data.polygons:
                for li in poly.loop_indices:
                    co = mw @ obj.data.vertices[obj.data.loops[li].vertex_index].co
                    u = 0.02 + 0.96 * ((co.x - x0) / max(0.01, x1 - x0))
                    v = 0.02 + 0.96 * ((co.y - y0) / max(0.01, y1 - y0))
                    ao_uv.data[li].uv = (u, v)

        ao_img = bpy.data.images.new(f"AO_{name}", width=res, height=res, alpha=False)
        ao_img.colorspace_settings.name = "Non-Color"

        for idx, mat in enumerate(list(obj.data.materials)):
            if not mat:
                continue
            if mat.users > 1:
                mat = mat.copy()
                mat.name = f"{mat.name}__{name}"
                obj.data.materials[idx] = mat
            attach_gltf_occlusion(mat, ao_img, uv_layer_name="UVMap_AO")
            tex_node = mat.node_tree.nodes.get("AO_Bake_Target")
            if tex_node:
                mat.node_tree.nodes.active = tex_node

        set_active_single(obj)
        try:
            bpy.ops.object.bake(type="AO", margin=4)
            px = np.array(ao_img.pixels[:], dtype=np.float32)
            base_ao, scale_ao = (0.60, 0.40) if name == "expanded_floor_parquet" else (0.50, 0.50)
            px[0::4] = np.clip(base_ao + scale_ao * px[0::4], 0.0, 1.0)
            px[1::4] = np.clip(base_ao + scale_ao * px[1::4], 0.0, 1.0)
            px[2::4] = np.clip(base_ao + scale_ao * px[2::4], 0.0, 1.0)
            ao_img.pixels.foreach_set(px)
            ao_img.pack()
        except Exception as exc:
            print(f"AO bake warning on {name}: {exc}")

        if len(obj.data.uv_layers) > 0:
            obj.data.uv_layers.active_index = 0


def setup_warm_moody_lights():
    for o in [ob for ob in bpy.data.objects if ob.type == "LIGHT"]:
        bpy.data.objects.remove(o, do_unlink=True)

    configs = [
        ("Studio_Key_Warm", "POINT", (0.0, 0.0, 2.75), (1.0, 0.85, 0.70), 0.34, 0.28),
        ("LeftWall_WarmFill", "POINT", (-0.35, -0.95, 2.10), (1.0, 0.86, 0.74), 0.14, 0.35),
        ("RightRim_SoftSlate", "POINT", (1.85, -0.65, 2.15), (0.86, 0.89, 0.96), 0.08, 0.35),
        ("DeskLamp_Left_Warm", "POINT", (-1.38, 0.66, 1.06), (1.0, 0.76, 0.48), 0.10, 0.08),
        ("DeskLamp_Right_Warm", "POINT", (0.04, 1.48, 1.08), (1.0, 0.76, 0.48), 0.09, 0.08),
    ]

    for name, ltype, loc, col, energy, radius in configs:
        ldata = bpy.data.lights.new(name=name, type=ltype)
        ldata.color = col
        ldata.energy = energy
        if hasattr(ldata, "shadow_soft_size"):
            ldata.shadow_soft_size = radius
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.scene.collection.objects.link(lobj)
        lobj.location = loc


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=INPUT_GLB)

    maps = create_shared_pbr_maps()
    fix_room_objects(maps)
    upgrade_materials_and_uvs(maps)
    subdivide_room_shells_and_bake_ao()
    setup_warm_moody_lights()

    os.makedirs(os.path.dirname(MASTER_BLEND), exist_ok=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=MASTER_BLEND)

    os.makedirs(os.path.dirname(OUTPUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT_GLB,
        export_format="GLB",
        use_selection=False,
        export_lights=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=False,
        export_image_format="AUTO",
    )
    print("EXPORT_DONE:", OUTPUT_GLB, "MASTER_BLEND:", MASTER_BLEND)


if __name__ == "__main__":
    main()
