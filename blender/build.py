"""Run with Blender 4.5 in background mode, or with the official bpy 4.5 module."""
import sys, os, json, gzip
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'blender'))
from form import *
import grand, portrait, limbs

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.name='Pianora'
sc.unit_settings.system='METRIC'
sc.unit_settings.scale_length=1
sc.render.engine='CYCLES'
sc.cycles.samples=16
sc.render.resolution_x=1600
sc.render.resolution_y=900
sc.render.resolution_percentage=100
sc.world=bpy.data.worlds.new('Twilight')
sc.world.use_nodes=True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = color('8981ac')
sc.world.node_tree.nodes['Background'].inputs[1].default_value = .43

grand.build()
portrait.build()
limbs.build()
finish()

# Keep the generated keyboard data and the modelling source in lockstep.
(ROOT/'src/music/keyboard.json').write_text(json.dumps(grand.key_table(),separators=(',',':'),indent=2)+'\n')
(ROOT/'src/music/hand.json').write_text(json.dumps(dict(radius=limbs.RADII,knuckle=limbs.KNUCKLES,length=limbs.LENGTHS))+'\n')
asset_dir=ROOT/'public/stage'
asset_dir.mkdir(exist_ok=True,parents=True)
(ROOT/'tmp').mkdir(exist_ok=True)
glb = ROOT/'tmp/concert.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),export_format='GLB',
    export_apply=True,export_attributes=True,export_animations=False,export_yup=True,
    export_normals=True,export_cameras=False,export_extras=False,export_lights=False,
    export_materials='EXPORT',export_texcoords=False,export_use_gltfpack=False)
(asset_dir/'concert.glb.gz').write_bytes(gzip.compress(glb.read_bytes(),compresslevel=8,mtime=0))

# The .blend opens in a clean, playable starting pose with the alternate looks hidden.
for alt in ('Tux','Trouser','Long','Crop','Tailoring'):
    for obj in [parents[alt],*parents[alt].children_recursive]:
        obj.hide_viewport=True
        obj.hide_render=True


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
cam.data.lens=46
cam.data.clip_start=.01
aim(cam,(2.07,-.775,1.311),(0,-.038,.957))
area('Key',(1.1,.65,2.45),(0,-.42,.94),95,1.45,'ffddca')
area('Bounce',(1.8,-1.2,1.33),(0,0,.89),42,1.8,'b7b8ff')
area('Rim',(-1.1,-.55,2.06),(0,-.42,1.14),160,.84,'ffbba1')
area('Sky',(-.5,1.1,2.35),(0,0,.42),80,2.2,'adc1ff')
bpy.context.preferences.filepaths.save_version=0
for area in bpy.context.screen.areas if bpy.context.screen else []:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_perspective='CAMERA'
        area.spaces.active.overlay.show_overlays=False
        area.spaces.active.shading.color_type='MATERIAL'
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blender/Pianora.blend'), compress=True)
print('Exported', len(objects), 'mesh objects', sum(len(o.data.vertices) for o in objects.values()),'vertices')
if '--render' in sys.argv:
    sc.render.filepath=str(ROOT/'tmp/blender-check.png')
    bpy.ops.render.render(write_still=True)
