# FZ Poket! 卡包白模（无贴图）参数化建模脚本
# 运行: "D:/Blender/blender.exe" --background --factory-startup --python build_pack.py
# 产物: pack-white.blend / pack-white.glb / preview-*.png
# 形态参考: 箔袋 TCG 卡包（枕形鼓包 + 上下锯齿压封边 + 顶部挂孔 + 侧边捏合鳍）
# 物体拆分对齐 PRD 第8章撕开分镜: 上下封口为独立物体, 可单独驱动位移。

import bpy
import math
import os
from mathutils import Vector, noise

OUT = os.path.dirname(os.path.abspath(__file__))

# ---------------- 参数（米） ----------------
BODY_W      = 0.066     # 包身宽 (X)
BODY_H      = 0.080     # 包身高 (Z)
BODY_T      = 0.016     # 中部最大鼓包厚 (Y, 全厚)
SEAL_H      = 0.011     # 封边高
SEAL_T      = 0.0026    # 封边厚（压扁）
FIN_W       = 0.005     # 侧鳍总宽（伸入 2 mm + 中段外露 3 mm）
FIN_T       = 0.0008    # 侧鳍连续平板厚度
CRIMP_AMP   = 0.00024   # 低频平滑压纹幅度，避免侧视锯齿台阶
CRIMP_FREQ  = 180.0     # 平滑空间频率 (rad/m)
WRINKLE     = 0.00130   # 双频褶皱振幅：低频 0.65 mm，高频 0.13 mm
HOLE_W      = 0.016     # 挂孔宽
HOLE_H      = 0.0045    # 挂孔高

NX, NZ      = 40, 52    # 包身网格分辨率
SX, SZ      = 80, 6     # 封边 X 采样加密，避免侧投影出现离散台阶

CLAY = (0.82, 0.82, 0.83, 1.0)


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def reset_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.lights,
                  bpy.data.cameras, bpy.data.images):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def make_material(name="PackEdge"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = CLAY
    bsdf.inputs["Roughness"].default_value = 0.55
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat


def build_body(mat, front_mat=None, back_mat=None):
    """枕形鼓包: 闭合网格, 前后两面外凸, 向四周压扁收拢, 表面细微褶皱。"""
    if front_mat is None:
        front_mat = mat
    if back_mat is None:
        back_mat = mat
    verts, faces = [], []
    hw, hh, ht = BODY_W / 2, BODY_H / 2, BODY_T / 2

    def idx(i, j, side):
        return side * (NX + 1) * (NZ + 1) + j * (NX + 1) + i

    for side in (0, 1):
        sgn = 1 if side == 0 else -1
        for j in range(NZ + 1):
            z = -hh + BODY_H * j / NZ
            for i in range(NX + 1):
                x = -hw + BODY_W * i / NX
                # 连续双曲面，中心饱满、四周连续压扁。
                ux = min(1.0, abs(x) / hw)
                uz = min(1.0, abs(z) / hh)
                fx = 0.16 + 0.84 * math.cos(ux * math.pi / 2) ** 0.55
                fz = 0.18 + 0.82 * math.cos(uz * math.pi / 2) ** 0.55
                f = fx * fz
                y = sgn * ht * f
                # 各向异性低频 + 少量高频褶皱，避免等比例颗粒状噪声。
                if f > 0.02:
                    n = noise.noise(Vector((x * 125, z * 160, side * 7.3)))
                    n2 = noise.noise(Vector((x * 530, z * 420, side * 3.1)))
                    edge_fade = (1 - ux ** 4) * (1 - uz ** 4)
                    y += sgn * (WRINKLE * n + WRINKLE * 0.2 * n2) * f * edge_fade
                verts.append((x, y, z))

    for side in (0, 1):
        for j in range(NZ):
            for i in range(NX):
                a = idx(i, j, side); b = idx(i + 1, j, side)
                c = idx(i + 1, j + 1, side); d = idx(i, j + 1, side)
                faces.append((a, b, c, d) if side == 0 else (a, d, c, b))

    # 边界缝合（前后两片沿四周共享边界顶点位置, 用桥接面封闭）
    def boundary(side):
        loop = []
        for i in range(NX + 1):           # bottom
            loop.append(idx(i, 0, side))
        for j in range(1, NZ + 1):        # right
            loop.append(idx(NX, j, side))
        for i in range(NX - 1, -1, -1):   # top
            loop.append(idx(i, NZ, side))
        for j in range(NZ - 1, 0, -1):    # left
            loop.append(idx(0, j, side))
        return loop

    b0, b1 = boundary(0), boundary(1)
    n = len(b0)
    for k in range(n):
        k2 = (k + 1) % n
        faces.append((b0[k], b0[k2], b1[k2], b1[k]))

    mesh = bpy.data.meshes.new("PackBody")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("PackBody", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    obj.data.materials.append(front_mat)
    obj.data.materials.append(back_mat)
    for p in mesh.polygons:
        p.use_smooth = True
        if p.normal.y > 0.5:
            p.material_index = 1
        elif p.normal.y < -0.5:
            p.material_index = 2
        else:
            p.material_index = 0
    # 移除 subsurf 控制三角数；白模阶段不需要高精度
    return obj


def build_seal(name, z_center, mat, hole=False):
    """压封边: 扁平板 + 锯齿波形。独立物体, 原点置于封边下沿便于撕离。"""
    verts, faces = [], []
    hw = BODY_W / 2
    ht = SEAL_T / 2
    z0 = z_center - SEAL_H / 2

    def idx(i, j, side):
        return side * (SX + 1) * (SZ + 1) + j * (SX + 1) + i

    for side in (0, 1):
        sgn = 1 if side == 0 else -1
        for j in range(SZ + 1):
            z = z0 + SEAL_H * j / SZ
            for i in range(SX + 1):
                x = -hw + BODY_W * i / SX
                # 锯齿: 沿X的压纹, 上下缘略强
                edge = 0.5 + 0.5 * abs(2 * j / SZ - 1)
                crimp = CRIMP_AMP * math.sin(x * CRIMP_FREQ) * edge
                y = sgn * (ht + crimp)
                verts.append((x, y, z))

    for side in (0, 1):
        for j in range(SZ):
            for i in range(SX):
                a = idx(i, j, side); b = idx(i + 1, j, side)
                c = idx(i + 1, j + 1, side); d = idx(i, j + 1, side)
                faces.append((a, b, c, d) if side == 0 else (a, d, c, b))

    def boundary(side):
        loop = []
        for i in range(SX + 1):
            loop.append(idx(i, 0, side))
        for j in range(1, SZ + 1):
            loop.append(idx(SX, j, side))
        for i in range(SX - 1, -1, -1):
            loop.append(idx(i, SZ, side))
        for j in range(SZ - 1, 0, -1):
            loop.append(idx(0, j, side))
        return loop

    b0, b1 = boundary(0), boundary(1)
    for k in range(len(b0)):
        k2 = (k + 1) % len(b0)
        faces.append((b0[k], b0[k2], b1[k2], b1[k]))

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True

    if hole:
        # 挂孔: 圆角长孔, 布尔差集
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, z_center))
        cutter = bpy.context.active_object
        cutter.scale = (HOLE_W / 2, SEAL_T * 2, HOLE_H / 2)
        bpy.ops.object.transform_apply(scale=True)
        bev = cutter.modifiers.new("Bevel", 'BEVEL')
        bev.width = HOLE_H / 2 - 0.0002
        bev.segments = 6
        bpy.ops.object.modifier_apply(modifier=bev.name)
        boo = obj.modifiers.new("Hole", 'BOOLEAN')
        boo.operation = 'DIFFERENCE'
        boo.object = cutter
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=boo.name)
        bpy.data.objects.remove(cutter, do_unlink=True)

    # 原点移到封边下沿中心, 方便后续撕离位移
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.context.scene.cursor.location = (0, 0, z0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    obj.select_set(False)
    return obj


def build_fin(name, x_sign, mat):
    """连续捏合边：根部前后鳍面埋入包身曲面，向外渐变收拢为薄鳍。"""
    verts, faces = [], []
    hw, hh, ht = BODY_W / 2, BODY_H / 2, BODY_T / 2
    nx, nz = 20, 128
    for side in (0, 1):
        sgn = 1 if side == 0 else -1
        for j in range(nz + 1):
            z = -hh + BODY_H * j / nz
            uz = min(1.0, abs(z) / hh)
            fz = 0.18 + 0.82 * math.cos(uz * math.pi / 2) ** 0.55
            for i in range(nx + 1):
                t = i / nx
                # 从包身内部 2 mm 延伸至侧缘外 1–3 mm，保留原鳍宽与端部轮廓。
                tip = smoothstep(0.0, 0.10, 1 - abs(z) / hh)
                exposure = 0.001 + 0.002 * tip
                x = x_sign * (hw - 0.002 + (0.002 + exposure) * t)
                ux = min(1.0, abs(x) / hw)
                fx = 0.16 + 0.84 * math.cos(ux * math.pi / 2) ** 0.55
                body_y = ht * fx * fz
                if fx * fz > 0.02:
                    n = noise.noise(Vector((x * 125, z * 160, side * 7.3)))
                    n2 = noise.noise(Vector((x * 530, z * 420, side * 3.1)))
                    edge_fade = (1 - ux ** 4) * (1 - uz ** 4)
                    body_y += (WRINKLE * n + WRINKLE * 0.2 * n2) * fx * fz * edge_fade
                # 根部越过前后包身面 0.35 mm；仅在外露段渐收为薄板，消除贯通暗缝。
                root_overlap = 0.00035 * (1 - smoothstep(0.50, 1.0, t))
                y = sgn * (FIN_T / 2 + max(FIN_T / 2, body_y) *
                           (1 - smoothstep(0.28, 1.0, t)) + root_overlap)
                verts.append((x, y, z))

    def idx(i, j, side):
        return side * (nx + 1) * (nz + 1) + j * (nx + 1) + i

    for side in (0, 1):
        for j in range(nz):
            for i in range(nx):
                a = idx(i, j, side); b = idx(i + 1, j, side)
                c = idx(i + 1, j + 1, side); d = idx(i, j + 1, side)
                face = (a, b, c, d) if side == 0 else (a, d, c, b)
                faces.append(face if x_sign > 0 else tuple(reversed(face)))
    for j in range(nz):
        for i in (0, nx):
            a, b = idx(i, j, 0), idx(i, j + 1, 0)
            c, d = idx(i, j + 1, 1), idx(i, j, 1)
            faces.append((a, b, c, d) if (i == 0) == (x_sign > 0) else (a, d, c, b))
    for i in range(nx):
        for j in (0, nz):
            a, b = idx(i, j, 0), idx(i + 1, j, 0)
            c, d = idx(i + 1, j, 1), idx(i, j, 1)
            faces.append((a, b, c, d) if (j == 0) == (x_sign < 0) else (a, d, c, b))

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def setup_scene():
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in \
        [e.identifier for e in scene.render.bl_rna.properties['engine'].enum_items] \
        else 'BLENDER_EEVEE'
    scene.render.resolution_x = 900
    scene.render.resolution_y = 1200
    scene.render.film_transparent = False
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.045, 0.045, 0.055, 1)
    bg.inputs[1].default_value = 0.45

    # 水平承接面，避免立面与地面交线穿过包身。
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.052))
    floor = bpy.context.active_object
    floor.name = "Ground"
    fm = bpy.data.materials.new("GroundMat")
    fm.use_nodes = True
    fb = fm.node_tree.nodes.get("Principled BSDF")
    fb.inputs["Base Color"].default_value = (0.12, 0.12, 0.13, 1)
    fb.inputs["Roughness"].default_value = 0.9
    floor.data.materials.append(fm)

    def area(name, target, loc, energy, size, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.shape = 'DISK'
        ld.size = size
        ld.color = color
        ob = bpy.data.objects.new(name, ld)
        ob.location = loc
        ob.rotation_euler = (Vector(target) - ob.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(ob)
        return ob

    # 大侧上方主光读出枕形渐变；低强度补光保留暗部，不做正面冲淡。
    area("Key",  (0, 0, 0.01), (-0.09, -0.20, 0.11), 1.8, 0.15)
    area("Fill", (0, 0, 0), (0.14, -0.10, -0.06), 0.55, 0.20, (0.9, 0.95, 1))
    area("Rim",  (0, 0, 0.01), (0.04, 0.12, 0.13), 0.9, 0.15)

    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -1.0
    scene.view_settings.gamma = 1.0

    cam_data = bpy.data.cameras.new("Camera")
    cam_data.lens = 85
    cam = bpy.data.objects.new("Camera", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    return cam


def aim(cam, target=Vector((0, 0, 0.0))):
    d = cam.location - target
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


def render(cam, loc, path, target=Vector((0, 0, 0.0))):
    cam.location = loc
    aim(cam, target)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def export_glb(path):
    # 仅导出卡包物体（排除地面/灯光/相机）
    for ob in bpy.data.objects:
        ob.select_set(ob.name in ("PackBody", "SealStrip", "Pack_Seal_Top", "Pack_Fin_Left", "Pack_Fin_Right"))
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_yup=True,
    )


def main():
    reset_scene()
    mat_edge = make_material("PackEdge")
    mat_front = make_material("PackFront")
    mat_back = make_material("PackBack")
    body = build_body(mat_edge, mat_front, mat_back)
    top = build_seal("Pack_Seal_Top", BODY_H / 2 + SEAL_H / 2 - 0.001, mat_edge, hole=True)
    bot = build_seal("SealStrip", -BODY_H / 2 - SEAL_H / 2 + 0.001, mat_edge, hole=False)
    fin_l = build_fin("Pack_Fin_Left", -1, mat_edge)
    fin_r = build_fin("Pack_Fin_Right", 1, mat_edge)

    # 缩放到契约 bounds
    bpy.ops.object.select_all(action='DESELECT')
    pack_objs = [ob for ob in bpy.data.objects if ob.type == 'MESH' and
                 (ob.name.startswith("Pack") or ob.name == "SealStrip")]
    for ob in pack_objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 计算当前总 bounds
    all_pts = [ob.matrix_world @ Vector(c) for ob in pack_objs for c in ob.bound_box]
    cur_w = max(p.x for p in all_pts) - min(p.x for p in all_pts)
    cur_h = max(p.z for p in all_pts) - min(p.z for p in all_pts)
    cur_d = max(p.y for p in all_pts) - min(p.y for p in all_pts)
    sx = 0.222 / cur_w
    sy = 0.012 / cur_d
    sz = 0.296 / cur_h

    for ob in pack_objs:
        ob.scale.x *= sx
        ob.scale.y *= sy
        ob.scale.z *= sz
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ob.select_set(False)

    # 移动几何中心到原点
    all_pts = [ob.matrix_world @ Vector(c) for ob in pack_objs for c in ob.bound_box]
    cx = (max(p.x for p in all_pts) + min(p.x for p in all_pts)) / 2
    cy = (max(p.y for p in all_pts) + min(p.y for p in all_pts)) / 2
    cz = (max(p.z for p in all_pts) + min(p.z for p in all_pts)) / 2
    for ob in pack_objs:
        ob.location.x -= cx
        ob.location.y -= cy
        ob.location.z -= cz

    # SealStrip 原点移到下沿中心
    bot_pts = [bot.matrix_world @ Vector(c) for c in bot.bound_box]
    z_bot = min(p.z for p in bot_pts)
    x_mid = (max(p.x for p in bot_pts) + min(p.x for p in bot_pts)) / 2
    y_mid = (max(p.y for p in bot_pts) + min(p.y for p in bot_pts)) / 2
    for v in bot.data.vertices:
        v.co.x += bot.location.x - x_mid
        v.co.y += bot.location.y - y_mid
        v.co.z += bot.location.z - z_bot
    bot.location = (x_mid, y_mid, z_bot)

    cam = setup_scene()

    # 保存源文件
    blend_path = os.path.join(OUT, "pack-white.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    # 预览渲染
    render(cam, (0.0, -0.30, 0.02), os.path.join(OUT, "preview-front.png"))
    render(cam, (0.16, -0.26, 0.10), os.path.join(OUT, "preview-3quarter.png"))
    render(cam, (0.30, -0.02, 0.02), os.path.join(OUT, "preview-side.png"))
    render(cam, (0.18, -0.09, 0.035), os.path.join(OUT, "preview-fin-check.png"),
           Vector((0.033, 0, 0.0)))

    # GLB 导出
    export_glb(os.path.join(OUT, "pack-white.glb"))

    # 结构报告
    print("\n==== PACK STRUCTURE ====")
    for ob in (body, top, bot, fin_l, fin_r):
        me = ob.data
        print(f"{ob.name:20s} verts={len(me.vertices):5d} faces={len(me.polygons):5d} "
              f"origin=({ob.location.x:.4f},{ob.location.y:.4f},{ob.location.z:.4f})")
    glb = os.path.join(OUT, "pack-white.glb")
    print(f"GLB size = {os.path.getsize(glb)/1024:.1f} KB")
    print("========================\n")


if __name__ == "__main__":
    main()