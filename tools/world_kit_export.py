"""Creator-side Blender add-on. Export only from trusted, already open scenes."""

bl_info = {
    "name": "FanMade World Kit",
    "author": "FanMade World Kit contributors",
    "version": (1, 0, 0),
    "blender": (4, 5, 0),
    "location": "File > Export > World Kit Scene",
    "category": "Import-Export",
}

import json
import re
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from bpy.props import BoolProperty, StringProperty
from bpy_extras.io_utils import ExportHelper
from mathutils import Matrix


def _clean(data, markers):
    """Do not copy arbitrary custom properties or source names."""
    magic, version, size, length, kind = struct.unpack_from("<4sIIII", data)
    if (magic, version, size, kind) != (b"glTF", 2, len(data), 0x4E4F534A):
        raise ValueError("Expected a glTF 2.0 binary")
    doc = json.loads(data[20:20 + length].decode("utf-8"))
    for group in ("scenes", "nodes", "meshes", "materials", "images", "textures"):
        for record in doc.get(group, []):
            record.pop("name", None)
            record.pop("extras", None)
    if len(doc["scenes"]) != 1:
        raise ValueError("Expected a single snapshot")
    for label, position, angle, width, height in markers:
        from math import cos, sin
        x, y, z = position
        doc["scenes"][0]["nodes"].append(len(doc["nodes"]))
        doc["nodes"].append({
            "name": label,
            "translation": [x, z, -y],
            "rotation": [0.0, sin(angle / 2), 0.0, cos(angle / 2)],
            "extras": {"width": width, "height": height},
        })
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode("utf8")
    header += b" " * (-len(header) % 4)
    tail = data[20 + length:]
    if len(header) > 1024 ** 2 or len(header) + 20 + len(tail) > 24 * 1024 ** 2:
        raise ValueError("Select a smaller region or reduce texture sizes")
    return struct.pack("<4sIIII", magic, version, len(tail) + 20 + len(header), len(header), kind) + header + tail


def export_snapshot(context, filename, selected_only=False):
    if context.mode != "OBJECT":
        raise ValueError("Switch to Object Mode before exporting")
    target = Path(filename)
    if target.suffix.lower() != ".glb" or target.exists():
        raise ValueError("Choose a new .glb filename")
    source, window = context.scene, context.window
    scale = source.unit_settings.scale_length if source.unit_settings.system != "NONE" else 1.0
    root = Matrix.Scale(scale, 4)
    stage = bpy.data.scenes.new("World Kit snapshot")
    objects, meshes, markers = [], [], []
    triangles = 0
    try:
        depsgraph = context.evaluated_depsgraph_get()
        for instance in depsgraph.object_instances:
            evaluated = instance.object
            owner = instance.parent.original if instance.is_instance and instance.parent else evaluated.original
            if not owner.visible_get() or (selected_only and not owner.select_get()):
                continue
            matrix = instance.matrix_world.copy()
            if evaluated.type == 'EMPTY' and evaluated.name.startswith("PORTAL_"):
                if not re.fullmatch(r'PORTAL_[a-z][a-z0-9-]{0,31}', evaluated.name):
                    raise ValueError("Invalid PORTAL_ name")
                xyz, rot, factors = matrix.decompose()
                euler = rot.to_euler('XYZ')
                if abs(euler.x) + abs(euler.y) > 0.00001 or any(abs(v-1) > 0.00001 for v in factors):
                    raise ValueError("Use upright, unit-scale portal empties")
                markers.append((evaluated.name, list(xyz * scale), euler.z,
                                float(evaluated.get("width", 1.4)), float(evaluated.get("height", 2.35))))
                continue
            if evaluated.type not in {'MESH', 'CURVE', 'FONT', 'SURFACE', 'META'}:
                continue
            mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=depsgraph)
            meshes.append(mesh)
            if not mesh.polygons:
                continue
            mesh.calc_loop_triangles()
            triangles += len(mesh.loop_triangles)
            if triangles > 300000 or len(objects) >= 1984:
                raise ValueError("Select a smaller district or simplify repeated geometry")
            mesh.transform(root @ matrix)
            if matrix.to_3x3().determinant() < 0:
                mesh.flip_normals()
            for i, slot in enumerate(evaluated.material_slots):
                if slot.link == 'OBJECT' and i < len(mesh.materials):
                    mesh.materials[i] = slot.material
            obj = bpy.data.objects.new("Surface", mesh)
            objects.append(obj)
        if not objects:
            raise ValueError("No visible faces to export")
        if len(markers) > 64 or len(set(m[0] for m in markers)) < len(markers):
            raise ValueError("Check portal count and names")
        for obj in objects:
            stage.collection.objects.link(obj)
        window.scene = stage
        stage.view_layers[0].update()
        with TemporaryDirectory(prefix="world-kit-", dir=target.parent) as folder:
            raw = Path(folder) / "snapshot.glb"
            result = bpy.ops.export_scene.gltf(
                filepath=str(raw), export_format='GLB', use_active_scene=True,
                export_yup=True, export_animations=False, export_skins=False,
                export_morph=False, export_lights=False, export_cameras=False,
                export_texcoords=True, export_normals=True, export_extras=False,
                export_materials='EXPORT', export_image_format='AUTO', export_gpu_instances=False,
                export_draco_mesh_compression_enable=False
            )
            if 'FINISHED' not in result:
                raise ValueError("GLB export cancelled")
            data = _clean(raw.read_bytes(), markers)
            with target.open("xb") as handle:
                handle.write(data)
        return len(objects), triangles
    finally:
        if window.scene == stage:
            window.scene = source
        for obj in objects:
            bpy.data.objects.remove(obj, do_unlink=True)
        for mesh in meshes:
            if not mesh.users:
                bpy.data.meshes.remove(mesh)
        bpy.data.scenes.remove(stage)


class WORLDKIT_OT_export(bpy.types.Operator, ExportHelper):
    bl_idname = "export_scene.world_kit"
    bl_label = "Export World Kit Scene"
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb", options={'HIDDEN'})
    selected_only: BoolProperty(name="Selected objects only", default=False)

    def execute(self, context):
        try:
            n, faces = export_snapshot(context, self.filepath, self.selected_only)
        except Exception as error:
            self.report({'ERROR'}, str(error))
            return {'CANCELLED'}
        self.report({'INFO'}, f"Saved {n} objects and {faces} triangles. Check materials and doors in World Kit.")
        return {'FINISHED'}


def draw_menu(self, context):
    self.layout.operator(WORLDKIT_OT_export.bl_idname, text="World Kit Scene (.glb)")


def register():
    bpy.utils.register_class(WORLDKIT_OT_export)
    bpy.types.TOPBAR_MT_file_export.append(draw_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_export.remove(draw_menu)
    bpy.utils.unregister_class(WORLDKIT_OT_export)


if __name__ == "__main__":
    register()
