"""Prepare the CC0 anatomical data. Only geometry / scanned surface data is read.
Uses the Python standard library and NumPy that ships with Blender 4.5.
See CREDITS.md for the exact source archives. No MPFB plug-in is required.
"""
import gzip
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT/'.dev'
PROFILES = ROOT/'blender/assets'

def package(name, expected):
    path = REFERENCE / (name+'.zip')
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError('Unexpected data package: ' + name)
    return ZipFile(path)


class Base:
    # Build the metric coordinate system first. MH is Y up, +Z forward,
    # anatomical left is positive X. The pianist faces Blender +Y.
    def __init__(self):
        self.archive = package('mpfb-data', '5dc7b12082c54595c1a00bd54ddc3cdacd93c4d464d2d62b4ea312276d720738')
        self.prefix = self.archive.namelist()[0]+'src/mpfb/data/'
        vertices, texcoords, groups = [], [], {}
        for line in self.read('3dobjs/base.obj').decode('utf-8').splitlines():
            if line.startswith('v '):
                vertices.append([float(x) for x in line.split()[1:]])
            if line.startswith('vt '):
                texcoords.append([float(x) for x in line.split()[1:3]])
            if line.startswith('g '):
                group = groups.setdefault(line[2:].strip(), [])
            if line.startswith('f '):
                face = [tuple(int(s)-1 for s in field.split('/')[:2]) for field in line.split()[1:]]
                group.append(face)
        self.v = np.asarray(vertices)
        self.uv = np.asarray(texcoords)
        self.faces = np.array(groups['body'])
        self.joints = {name[6:]: np.unique([i for f in faces for i,t in f])
                       for name,faces in groups.items() if name.startswith('joint-')}
        self.weights = json.loads(self.read('rigs/standard/weights.default.json'))['weights']

    def read(self, name):
        return self.archive.read(self.prefix + name)

    def shape(self, targets):
        points = self.v.copy()
        for name, strength in targets.items():
            if strength:
                buf = gzip.decompress(self.read('targets/'+name+'.target.gz'))
                delta = np.fromstring(buf, sep=' ').reshape(-1,4)
                points[delta[:,0].astype(int)] += delta[:,1:] * strength
        return points[:, [0,2,1]] * [-.1,.1,.1]

    def marks(self, v):
        return {key: v[g].mean(axis=0) for key,g in self.joints.items()}


def profile(index):
    # Three different adult heads. Use the adult / young-adult defaults
    # and blend in mature features and independent fine-detail shapes.
    shapes = {}
    def add(name, amount):
        if '@' in name:
            for side in ('l','r'):
                add(name.replace('@',side), amount)
        else:
            shapes[name] = amount

    gender = 'male' if index == 1 else 'female'
    for (eth, weight) in zip(('asian','caucasian','african'),
                             [(.76,.2,.04),(.39,.5,.11),(.08,.78,.14)][index]):
        add(f'macrodetails/{eth}-{gender}-young',weight)
    for name, values in {
        'head/head-oval': (.24,.06,.04),
        'head/head-age-incr': (.065,.175,.09),
        'head/head-diamond': (.09,.11,.26),
        'head/head-square': (0,.20,0),
        'eyes/@-eye-corner2-up': (.15,0,.08),
        'eyes/@-eye-eyefold-up': (.11,.025,.06),
        'cheek/@-cheek-bones-incr': (.09,.155,.13),
        'mouth/mouth-angles-up': (.15,.06,.10),
        'mouth/mouth-upperlip-volume-incr': (.12,.035,.11),
        'mouth/mouth-lowerlip-volume-incr': (.10,.04,.06),
        'nose/nose-point-up': (.08,0,.095),
        'nose/nose-scale-depth-incr': (.11,.08,0),
        'nose/nose-width1-decr': (.08,.01,.06)
    }.items():
        add(name,values[index])
    return shapes


# Atlas UV size in pixels. Only the face, ears, small area of visible neck
# and clavicles are baked. Clothing, arms and hands have separate materials.
ATLAS = (1408, 1296)
SKINS = [
    'skins/onlytheghosts_young_eurasian_female/young_eurasian_female_diffuse.png',
    'skins/mindfront_aksel_skin/Aksel_Skin_diffuse.png',
    'skins/toigo_light_skin_female_freckles/young_lightskinned_female_diffuse_freckles.png',
]


def face_model(base, index):
    v = base.shape(profile(index))
    markers = base.marks(v)
    shoulder = markers['r-shoulder']
    center = markers['head']
    scale = (.195,.204,.197)[index] / (center[2]-shoulder[2])
    # Fit the real jaw hinge and clavicles to a seated musician. Keep the
    # differences of proportion between artists, including the male neck.
    v = (v-center)*scale
    for p in ('r-eye','r-shoulder','neck'):
        markers[p] = (markers[p]-center)*scale
    f = base.faces[:,:,0]
    uv = base.uv[base.faces[:,:,1]]
    mask = ((v[f,2].max(1)>-.222) & (np.abs(v[f,0]).mean(1)<.158)
            & (uv.mean(1)[:,0]>.16))
    # Distinct charts for the skin and the inside of the mouth.
    uv = uv[mask]
    a,b = uv.mean(1).T
    packed = np.empty_like(uv)
    for rows, origin, offset, scale in [
            ((a>.64)&(b>.14), (.14,.635), (0,535), 2048),
            ((a>.64)&(b<.14), (0,.746), (995,0), 1890),
            (a<.64, (.674,.18), (0,0), 1650)]:
        vu = uv[rows,:,::-1]
        if offset[0]==0 and offset[1]==0:
            packed[rows] = ((vu-origin)[:,:,::-1]*scale+offset)/ATLAS
        else:
            packed[rows] = ((vu-origin)*scale+offset)/ATLAS
    assert np.max(packed)<1 and np.min(packed)>0, (packed.min(axis=(0,1)),packed.max(axis=(0,1)))
    ix, indices = np.unique(f[mask].reshape(-1),return_inverse=True)
    return dict(vertices=v[ix].astype('f'),faces=indices.reshape(-1,4).astype('i'),
                uv=packed.astype('f'), eye=markers['r-eye'].astype('f'),
                shoulder=markers['r-shoulder'].astype('f'), index=ix.astype('i')),uv


def bake(index, data, source, package):
    """Cycles material bake to a compact face-only atlas, before subdivision."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=1
    surface = bpy.data.meshes.new('Portrait')
    surface.from_pydata(data['vertices'].tolist(),[],data['faces'].tolist())
    surface.update()
    head = bpy.data.objects.new('Portrait',surface)
    scene.collection.objects.link(head)
    bpy.context.view_layer.objects.active=head
    head.select_set(True)
    for name, xy in [('Source',source),('Atlas',data['uv'])]:
        layer=surface.uv_layers.new(name=name)
        layer.data.foreach_set('uv', xy.astype('f').reshape(-1))
    surface.uv_layers.active_index=1
    surface.uv_layers[1].active_render=True
    path=ROOT/'tmp'/f'bake-input-{index}.png'
    path.write_bytes(package.read(SKINS[index]))
    m=bpy.data.materials.new('Pigment')
    m.use_nodes=True
    surface.materials.append(m)
    nodes=m.node_tree.nodes
    link=m.node_tree.links.new
    uv=nodes.new('ShaderNodeUVMap')
    uv.uv_map='Source'
    img=nodes.new('ShaderNodeTexImage')
    img.image=bpy.data.images.load(str(path))
    link(uv.outputs[0],img.inputs[0])
    pigment=nodes.new('ShaderNodeEmission')
    link(img.outputs[0],pigment.inputs['Color'])
    link(pigment.outputs[0],nodes.get('Material Output').inputs['Surface'])
    atlas=nodes.new('ShaderNodeTexImage')
    baked=atlas.image=bpy.data.images.new('Face', *ATLAS,alpha=False)
    nodes.active=atlas
    bpy.ops.object.bake(type='EMIT', margin=14, margin_type='EXTEND',uv_layer='Atlas')
    baked.filepath_raw=str(ROOT/'tmp'/f'face-{index}.png')
    baked.file_format='PNG'
    baked.save()


if __name__=='__main__':
    PROFILES.mkdir(parents=True,exist_ok=True)
    (ROOT/'tmp').mkdir(exist_ok=True)
    base=Base()
    pack1=package('skins01','7495ab99287053bd19ff1636114e64b608994d9f7437fea6cc75ea387f96dba9')
    pack2=package('skins02','1613f1ef3afca53094511d26620ed7cf1d2dedc29ed3d384d60bdebe250698ae')
    for i in range(3):
        data,source=face_model(base,i)
        np.savez_compressed(PROFILES / f'head-{i}.npz',**data)
        bake(i,data,source, pack2 if i==1 else pack1)
