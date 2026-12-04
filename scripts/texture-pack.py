# texture-pack.py — 给用户白模加正面平面 UV + 卡包美术贴图，导出正式 pack-s.glb。
# 不改动源 blend：打开 3d/pack-white.blend 的副本状态，仅新增 UV/材质，导出到 web/public/assets3d/。
# 运行: D:/Blender/blender.exe --background --factory-startup --python scripts/texture-pack.py
import bpy
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SRC = os.path.join(ROOT, "3d", "pack-white.blend")
TEX = os.path.join(ROOT, "3d", "pack-s-art.jpg")
OUT = os.path.join(ROOT, "web", "public", "assets3d", "pack-s.glb")

bpy.ops.wm.open_mainfile(filepath=SRC)

body = bpy.data.objects.get("PackBody")
if body is None:
    raise SystemExit("PackBody not found")

mesh = body.data
xs = [v.co.x for v in mesh.vertices]
zs = [v.co.z for v in mesh.vertices]
minx, maxx = min(xs), max(xs)
minz, maxz = min(zs), max(zs)
w = maxx - minx
h = maxz - minz
if w <= 0 or h <= 0:
    raise SystemExit("PackBody bounds invalid")

uv = mesh.uv_layers.get("UVMap") or mesh.uv_layers.new(name="UVMap")
for poly in mesh.polygons:
    for li in poly.loop_indices:
        co = mesh.vertices[mesh.loops[li].vertex_index].co
        u = (co.x - minx) / w
        v = (co.z - minz) / h
        if poly.normal.y < -0.5:
            u = 1.0 - u
        uv.data[li].uv = (u, v)

mat = bpy.data.materials.get("PackFront")
if mat is None:
    raise SystemExit("PackFront material not found")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get("Principled BSDF")
img = bpy.data.images.load(TEX, check_existing=True)
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = img
tex.interpolation = "Linear"
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Metallic"].default_value = 0.0
bsdf.inputs["Roughness"].default_value = 0.42

edge = bpy.data.materials.get("PackEdge")
if edge is not None:
    edge.use_nodes = True
    eb = edge.node_tree.nodes.get("Principled BSDF")
    if eb is not None:
        eb.inputs["Base Color"].default_value = (0.16, 0.10, 0.28, 1.0)
        eb.inputs["Metallic"].default_value = 0.25
        eb.inputs["Roughness"].default_value = 0.5

for ob in bpy.data.objects:
    ob.select_set(ob.name in ("PackBody", "SealStrip", "Pack_Seal_Top", "Pack_Fin_Left", "Pack_Fin_Right"))

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_yup=True,
)

print(f"TEXTURED_GLB={OUT} bytes={os.path.getsize(OUT)} tris={sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH' and o.select_get())}")