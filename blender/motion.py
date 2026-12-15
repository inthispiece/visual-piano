"""Stream solved skin and camera samples from the same TypeScript player as Pages."""
import bpy
import os
import json
import subprocess
from contextlib import contextmanager
from pathlib import Path
import numpy as np
from math import radians,tan
from mathutils import Matrix
from form import color

ROOT=Path(__file__).resolve().parent.parent
CONVERT=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))


def as_matrix(elements):
    return Matrix(np.asarray(elements).reshape(4,4).T.tolist())


def image(name,side,data):
    # The browser's procedural textures are linear RGBA8.
    pix=np.frombuffer(data,dtype=np.uint8).astype(np.float32)/255
    img=bpy.data.images.new(name,width=side,height=side,alpha=True,float_buffer=True)
    img.colorspace_settings.name='Non-Color'
    img.pixels.foreach_set(pix)
    img.update()
    img.filepath_raw=str(ROOT/'tmp'/f'{name}.exr')
    img.file_format='OPEN_EXR'
    img.save()
    img.pack()
    img.filepath_raw=f'//pigments/{name}.exr'
    return img


def show(name,enabled):
    obj=bpy.data.objects[name]
    for child in [obj,*obj.children_recursive]:
        child.hide_viewport=not enabled
        child.hide_render=not enabled


class Playback:
    def __init__(self,source,in_build):
        self.source=source
        header=json.loads(source.readline())
        if header['version']!=3:
            raise ValueError('Wrong pose format')
        self.artist=header['artist']
        for i in range(3):
            show(f'Actor{i}',i==self.artist)
        for name in ('Tux','Trouser','Tailoring'):
            show(name,self.artist==1)
        for name in ('Adornments','Skirts','Gown','CapSleeves'):
            show(name,self.artist!=1)
        for name,h in header['palette'].items():
            m=bpy.data.materials[name]
            m.diffuse_color=color(h)
            nodes=m.node_tree.nodes
            nodes['Principled BSDF'].inputs['Base Color'].default_value=color(h)
            if 'Performance colour' in nodes:
                nodes['Performance colour'].inputs[1].default_value=color(h)
        self.maps={}
        for name,side in zip(('Corneal pigment','Strand pigment','Hand relief'),header['images']):
            data=source.read(4*side*side)
            if in_build:
                self.maps[name]=image(name,side,data)
        self.shapes=[]
        for shape in header['shapes']:
            obj=bpy.data.objects[shape['name']]
            n=shape['vertices']
            if len(obj.data.vertices)!=n:
                raise RuntimeError(f'Blender / glTF version mismatch for {obj.name}')
            for key,attribute in (('tinted','_TINT'),('skin','_DETAIL')):
                if not shape[key]:continue
                data=source.read(n*3*4)
                if len(data)!=n*3*4:
                    raise RuntimeError('Truncated '+attribute+' '+obj.name)
                if in_build:
                    attr=obj.data.attributes.new(attribute,'FLOAT_VECTOR','POINT')
                    attr.data.foreach_set('vector',np.frombuffer(data,dtype='<f4'))
            self.shapes.append((obj,n))

    def next(self):
        line=self.source.readline()
        if not line:
            raise RuntimeError('Pose stream ended prematurely')
        pose=json.loads(line)
        for name,matrix in pose['transforms'].items():
            bpy.data.objects[name].matrix_basis=CONVERT@as_matrix(matrix)@CONVERT.transposed()
        for obj,count in self.shapes:
            data=obj.data
            buf=self.source.read(count*6*4)
            if len(buf)!=count*6*4:
                raise RuntimeError('Truncated '+obj.name)
            xyz=np.frombuffer(buf,dtype='<f4')
            data.vertices.foreach_set('co',xyz[:count*3])
            data.update()
            if obj.name.startswith(('Palm','Digit','Arm')):
                # Preserve smoothed normals across the six open rings.
                data.normals_split_custom_set_from_vertices(xyz[count*3:].reshape(-1,3).tolist())
        scene=bpy.context.scene
        c=pose['camera']
        cam=scene.camera
        cam.matrix_world=CONVERT@as_matrix(c['matrix'])
        lens=cam.data
        lens.lens=lens.sensor_width/(2*tan(radians(c['fov'])/2)*(16/9))
        lens.clip_start=c['near']
        lens.dof.use_dof=True
        lens.dof.focus_distance=c['focus']
        lens.dof.aperture_blades=9
        lens.dof.aperture_fstop={'profile':2.8,'keys':6.3,'wide':4.5,'low':4.5,
                                    'side':3.2,'shoulder':3.5,'overhead':11}[c['mode']]
        obj=bpy.data.objects['Head']
        obj.hide_render=c['detail']
        for child in obj.children_recursive:
            if child.name.startswith('Actor'):continue
            if not child.hide_viewport:
                child.hide_render=c['detail']
        gaze=bpy.data.materials['Cornea'].node_tree.nodes.get('Look ahead')
        if gaze:gaze.inputs[1].default_value[0]=pose['gaze']
        scene['score_time_seconds']=pose['t']
        scene['camera_angle']=c['mode']
        bpy.context.view_layer.update()
        return pose


@contextmanager
def stream(*,midi='-',start=3.38,frames=1,fps=30,view=0,artist=0,in_build=False):
    exe=os.environ.get('NODE_BINARY','node')
    command=[exe,'--import','tsx','tools/pose.ts',midi,str(start),str(frames),str(fps),str(view),str(artist)]
    with subprocess.Popen(command,cwd=ROOT,stdout=subprocess.PIPE,bufsize=1024*1024) as player:
        try:
            yield Playback(player.stdout,in_build)
            if player.wait()!=0:raise RuntimeError('Pose generation failed')
        finally:
            if player.poll() is None:
                player.terminate()
            player.stdout.close()
