"""Run with Blender 4.5 in background mode, or with the official bpy 4.5 module."""
import sys, json, gzip
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'blender'))
from form import *
import grand, portrait, limbs, recording, studio, motion

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.name='Pianora'
sc.unit_settings.system='METRIC'
sc.unit_settings.scale_length=1
sc.render.engine='CYCLES'
sc.cycles.samples=64
sc.render.resolution_x=1600
sc.render.resolution_y=900
sc.render.resolution_percentage=100
sc.world=bpy.data.worlds.new('Recital studio')
sc.world.use_nodes=True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = color('877e77')
sc.world.node_tree.nodes['Background'].inputs[1].default_value = .43

grand.build()
recording.build()
portrait.build()
limbs.build()
finish()
portrait.finish_heads()
portrait.vertex_ids()

# Keep the generated keyboard data and the modelling source in lockstep.
(ROOT/'src/music/keyboard.json').write_text(json.dumps(grand.key_table(),separators=(',',':'),indent=2)+'\n')
(ROOT/'src/music/hand.json').write_text(json.dumps(dict(radius=limbs.RADII,knuckle=limbs.KNUCKLES,length=limbs.LENGTHS,thumbRoll=limbs.THUMB_ROLL))+'\n')
asset_dir=ROOT/'public/stage'
asset_dir.mkdir(exist_ok=True,parents=True)
(ROOT/'tmp').mkdir(exist_ok=True)
glb = ROOT/'tmp/concert.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',
    export_apply=True,export_attributes=True,export_animations=False,export_yup=True,
    export_normals=True,export_cameras=False,export_extras=False,export_lights=False,
    export_materials='EXPORT',export_texcoords=True,export_use_gltfpack=False)
(asset_dir/'concert.glb.gz').write_bytes(gzip.compress(glb.read_bytes(),compresslevel=8,mtime=0))

portrait.pack_textures(asset_dir)

studio.room(asset_dir)


def aim(obj, origin, target):
    obj.location=origin
    obj.rotation_euler=(V(target)-V(origin)).to_track_quat('-Z','Y').to_euler()


def area(name, origin, target, energy, size, tint):
    light=bpy.data.lights.new(name,'AREA')
    light.shape='DISK'
    light.energy=energy
    light.size=size
    light.color=color(tint)[:3]
    aim(link(bpy.data.objects.new(name,light),None),origin,target)


cam=link(bpy.data.objects.new('Recital',bpy.data.cameras.new('Lens')),None)
sc.camera=cam
with motion.stream(in_build=True) as player:
    studio.shading(player.maps)
    player.next()
area('Key',(1.34,.46,2.42),(0,-.42,.94),43,1.29,'ffecd9')
area('Bounce',(1.8,-1.2,1.33),(0,0,.89),18,1.75,'c4d2e0')
area('Rim',(-1.22,-.72,2.06),(0,-.42,1.14),61,.79,'ffe1b8')
area('Sky',(-.5,1.1,2.35),(0,0,.42),22,2.2,'adc1ff')
for img in bpy.data.images:
    if img.packed_file and img.source=='FILE' and not img.filepath.endswith('.exr'):
        img.filepath_raw='//../public/stage/'+Path(img.filepath).name
bpy.context.preferences.filepaths.save_version=0
for area in bpy.context.screen.areas if bpy.context.screen else []:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_perspective='CAMERA'
        area.spaces.active.overlay.show_overlays=False
        area.spaces.active.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blender/Pianora.blend'), compress=True)
print('Exported', len(objects), 'mesh objects', sum(len(o.data.vertices) for o in objects.values()),'vertices')
if '--render' in sys.argv:
    sc.cycles.samples=16
    sc.render.filepath=str(ROOT/'tmp/blender-check.png')
    bpy.ops.render.render(write_still=True)
