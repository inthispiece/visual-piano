"""Small mesh-building library for the Pianora Blender scene. Coordinates are metres, Z up."""
from math import pi, sin, cos, sqrt, atan2, exp, radians
from collections import defaultdict
import bpy
from mathutils import Vector as V, Matrix

TAU = 2 * pi
M = {}
batches = {}
charts = defaultdict(list)
expressions = defaultdict(list)
bindings = defaultdict(list)
pigments = {}
parents = {}
objects = {}
origin = (0, 0, 0)


def color(h):
    def linear(component):
        c = component / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear(int(h[i:i+2], 16)) for i in (0, 2, 4)) + (1,)


def mat(name, h, metal=0, rough=.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = color(h)
    node = m.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value = color(h)
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = rough
    M[name] = m


def link(obj, parent):
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parents.get(parent)
    return obj


def group(name, pos=origin, parent=None):
    obj = link(bpy.data.objects.new(name, None), parent)
    obj.location = pos
    obj.empty_display_type = 'PLAIN_AXES'
    obj.empty_display_size = .04
    parents[name] = obj
    return obj


def batch(name, material, smooth, bevel, parent, pos):
    k = name, material, smooth, bevel, parent, pos
    if k not in batches:
        batches[k] = ([], [], [])
    return batches[k]


def mesh(name, material, verts, faces, smooth=True, bevel=0, parent=None, pos=origin, params=None,
         uv=None, blink=None):
    vs, fs, attr = batch(name, material, smooth, bevel, parent, pos)
    i = len(vs)
    vs.extend(verts)
    fs.extend([tuple(i+j for j in face) for face in faces])
    if params:
        attr.extend(params)
    if uv is not None:
        charts[name].extend(uv)
    if blink is not None:
        expressions[name].extend(blink)


def finish():
    for (name, material, smooth, bevel, parent, pos), (verts, faces, attrs) in batches.items():
        data = bpy.data.meshes.new(name)
        data.from_pydata(verts, [], faces)
        data.update()
        if len(attrs):
            assert len(attrs) == len(verts)
            # Rest coordinates relative to the moving centre line. They survive GLB export.
            channel = data.attributes.new('_LOFT', 'FLOAT_VECTOR', 'POINT')
            channel.data.foreach_set('vector', [x for p in attrs for x in p])
        if name in charts:
            layer = data.uv_layers.new(name='Mapping')
            coords = charts[name]
            if len(coords) == len(verts):
                coords = [coords[p.vertex_index] for p in data.loops]
            assert len(coords)==len(data.loops),name
            layer.data.foreach_set('uv', [v for xy in coords for v in xy])
        if name in pigments:
            assert len(pigments[name]) == len(verts)
            channel = data.attributes.new('_DERMIS', 'FLOAT_VECTOR', 'POINT')
            channel.data.foreach_set('vector', [x for p in pigments[name] for x in p])
        if name in bindings:
            channel = data.attributes.new('_LINK', 'FLOAT_VECTOR', 'POINT')
            channel.data.foreach_set('vector', [x for p in bindings[name] for x in p])
        if name in expressions:
            assert len(expressions[name]) == len(verts)
            channel = data.attributes.new('_BLINK', 'FLOAT_VECTOR', 'POINT')
            channel.data.foreach_set('vector', [x for p in expressions[name] for x in p])
        if smooth:
            data.polygons.foreach_set('use_smooth', [True] * len(faces))
        obj = link(bpy.data.objects.new(name, data), parent)
        obj.location = pos
        data.materials.append(M[material])
        if bevel:
            mod = obj.modifiers.new('Edge fillet', 'BEVEL')
            mod.width = bevel
            mod.segments = 3 if bevel > .0011 else 2
            mod.use_clamp_overlap = True
            mod.harden_normals = True
            mod.limit_method = 'ANGLE'
            norm = obj.modifiers.new('Panel normals', 'WEIGHTED_NORMAL')
            norm.keep_sharp = True
        objects[name] = obj


def signedpow(x, e):
    return (1 if x >= 0 else -1) * abs(x)**e


def mix(a, b, t):
    return a*(1-t) + b*t


def spline(points, segments=6):
    """Catmull-Rom in any number of dimensions."""
    def val(a,b,c,d,t):
        return .5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t)
    out = []
    for i in range(len(points)-1):
        q = points[max(0,i-1)], points[i], points[i+1], points[min(len(points)-1,i+2)]
        for j in range(segments):
            out.append(tuple(val(*v, j/segments) for v in zip(*q)))
    out.append(points[-1])
    return out


def grid_faces(n, rows, *, reverse=False, loop=True, caps=False):
    fs = []
    for j in range(rows-1):
        for i in range(n if loop else n-1):
            a = j*n+i
            b = j*n+(i+1) % n
            fs.append((a,b,b+n,a+n))
    if caps:
        fs += [tuple(range(n))[::-1], tuple(range((rows-1)*n, rows*n))]
    return [face[::-1] for face in fs] if reverse else fs


def box(name, material, xyz, dims, bevel=.001, parent=None, angle=0):
    x,y,z = xyz
    a,b,c = [d/2 for d in dims]
    p = [(x+u*cos(angle)-v*sin(angle), y+v*cos(angle)+u*sin(angle))
         for u,v in ((-a,-b),(a,-b),(a,b),(-a,b))]
    extrude(name, material, p, z-c,z+c,bevel,parent)


def extrude(name, material, points, z0,z1,bevel=.001,parent=None,pos=origin):
    p = list(points)
    if sum(u[0]*v[1]-v[0]*u[1] for u,v in zip(p,p[1:]+p[:1])) < 0:
        p.reverse()
    verts = [(x, y, z) for z in (z0,z1) for x,y in p]
    mesh(name, material, verts, grid_faces(len(p),2,caps=True), False,bevel,parent,pos)


def lathe(name, material, rows, parent=None, n=40, shape=1, deform=None, detail=1):
    """Rows: z, x, y, radius-x, radius-y. Profile at angle 0 is front (+Y)."""
    vs = []
    profile = spline(rows,detail) if detail > 1 else rows
    for j, (z, x, y, rx, ry) in enumerate(profile):
        for i in range(n):
            a = TAU*i/n
            p = (x + rx*signedpow(sin(a),shape), y+ry*signedpow(cos(a),shape), z)
            vs.append(deform(p,a,j/(len(profile)-1)) if deform else p)
    mesh(name,material,vs,grid_faces(n,len(profile),reverse=True,caps=True),parent=parent)


def ball(name, material, center, scale, parent=None, n=16, rings=10, tilt=(0,0,0), shape=1):
    x,y,z = center
    sx,sy,sz = scale
    rot = Matrix.Rotation(tilt[2],3,'Z') @ Matrix.Rotation(tilt[1],3,'Y') @ Matrix.Rotation(tilt[0],3,'X') if any(tilt) else None
    vs=[]
    for j in range(rings+1):
        b = pi*(j/rings-.5)*.9998
        r = signedpow(cos(b),shape)
        for i in range(n):
            a = i*TAU/n
            p = V((sx*r*signedpow(cos(a),shape), sy*r*signedpow(sin(a),shape), sz*signedpow(sin(b),shape)))
            if rot:
                p = rot @ p
            vs.append((p.x+x,p.y+y,p.z+z))
    mesh(name, material, vs, grid_faces(n,rings+1,caps=True),parent=parent)


def frames(pts, ref):
    frames = []
    x = V(ref)
    for j, p in enumerate(pts):
        t = (pts[min(len(pts)-1,j+1)] - pts[max(0,j-1)]).normalized()
        if abs(t.dot(x)) > .985:
            x = min([V((1,0,0)),V((0,1,0)),V((0,0,1))],key=lambda a:abs(t.dot(a)))
        x = (x - t*x.dot(t)).normalized()
        frames.append((x,t.cross(x).normalized()))
    return frames


def tube(name, material, points, radius, parent=None, n=10, steps=1, ref=(1,0,0), flat=1):
    """Parallel transport a round/elliptical profile along an interpolated curve."""
    if isinstance(radius,(int,float)):
        radius = [radius]*len(points)
    assert len(radius)==len(points), (name, len(radius),len(points))
    pp=[(*p,r) for p,r in zip(points,radius)]
    pp=spline(pp,steps) if steps>1 else pp
    pts=[V(p[:3]) for p in pp]
    vs=[]
    for j,(x,y) in enumerate(frames(pts,ref)):
        r=max(.000012, pp[j][3])
        for i in range(n):
            a = i*TAU/n
            vs.append(pts[j] + max(.00001,r)*cos(a)*x + r*flat*sin(a)*y)
    mesh(name,material,vs,grid_faces(n,len(pp),caps=True),parent=parent)


def hoop(name, material, center, dims, r, parent=None, n=48, axis='Z', thickness=7):
    x,y,z=center
    rx,ry=dims
    pts=[]
    for i in range(n+1):
        dx=rx*cos(i*TAU/n)
        dy=ry*sin(i*TAU/n)
        pts.append((x+dx,y+dy,z) if axis=='Z' else ((x,y+dx,z+dy) if axis=='X' else (x+dx,y,z+dy)))
    tube(name,material,pts,r,parent,n=thickness,ref={'X':(1,0,0),'Y':(0,1,0),'Z':(0,0,1)}[axis])


def blossom(name, material, center, size, parent, sign=1, petals=5):
    x,y,z = center
    for j in range(petals):
        a = TAU*j/petals+.2
        ball(name, material, (x,y+cos(a)*size*.6,z+sin(a)*size*.6), (size*.19,size*.58,size*.36), parent, n=8,rings=5,tilt=(a,0,0))
    ball(name+'Core','Gold',(x+sign*size*.16,y,z),(size*.28,)*3,parent,n=8,rings=5)
