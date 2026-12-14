"""Articulated portraits, in metres. The atlas and the neutral head are CC0.
The eye surface, lash line, brow hairs and grooming are modelled here.
"""
from pathlib import Path
from random import Random
import numpy as np
from mathutils.bvhtree import BVHTree
from form import *
import hair, wardrobe

ASSETS = Path(__file__).parent/'assets'
UPPER = [63,60,57,54,1,0,6,9,12,15,18,21]
LOWER = [63,66,69,72,53,50,47,44,41,36,33,30,27,24,21]


def fade(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)


class Head:
    def __init__(self, i):
        self.i=i
        self.root=f'Actor{i}'
        self.rng=Random(5771+i)
        group(self.root,parent='Head')
        data=np.load(ASSETS/f'head-{i}.npz')
        self.eye=V(data['eye'])
        p=data['vertices']
        # Between the shoulders and sternocleidomastoid the costume should
        # cover the cut edge of the mesh, even when the artist looks sideways.
        for q in p:
            x,y,z=q
            tuck=fade((-z-.069)/.060)
            q[0]*=1-.37*tuck
            q[1]=(y+.012)*(1-.29*tuck)-.012-.011*tuck
            # Keep the cut at the clavicle inside the turned collar in all
            # three postures, including an oblique glance across the keyboard.
            dx,dy=q[0],q[1]+.026
            scale=.061 if i==1 else .049
            r=sqrt((dx/scale)**2+(dy/(scale*.87))**2)
            factor=1-(1-1/max(r,1))*fade((-z-.068)/.027)
            q[0]=dx*factor
            q[1]=dy*factor-.026
        self.v=[V(x) for x in p]
        f=data['faces'].tolist()
        self.skull=BVHTree.FromPolygons(self.v,f)
        by_id={int(key):pt for key,pt in zip(data['index'],self.v)}
        self.upper=[by_id[k] for k in UPPER]
        self.lower=[by_id[k] for k in LOWER]
        self.arch=max(self.upper[4].z-self.lower[6].z,.006)
        # In a neutral downward gaze, the upper lid already covers the upper
        # quarter of the eye. The rest of its travel is driven by the clock.
        rest=[]; close=[]
        for q in self.v:
            change=self.blink(q)
            rest.append(q+change*.23)
            close.append(change*.77)
        mesh(f'Face{i}',f'Complexion{i}',rest,f,parent=self.root,
             uv=data['uv'].reshape(-1,2).tolist(), blink=close)
        for s in (-1,1):
            self.eyes(s)
            self.brows(s)
            if i!=1:
                self.ornament(s)
        hair.groom(self)

    def front(self,x,z,clearance=0):
        hit,normal,_,_=self.skull.ray_cast((x,.205,z),(0,-1,0))
        if hit is None:
            return V((x,.005,z))
        return hit + normal*clearance

    def blink(self, p):
        x=abs(p.x)
        if p.y<self.eye.y+.002 or abs(p.z-self.eye.z)>.027 or abs(x-self.eye.x)>.020:
            return V()
        upper,lower=self.upper,self.lower
        def value(trace):
            for a,b in zip(trace,trace[1:]):
                if a.x<=x<b.x:
                    return a.z+(b.z-a.z)*(x-a.x)/(b.x-a.x)
            return (trace[0] if x<trace[0].x else trace[-1]).z
        top,bottom=value(upper),value(lower)
        delta=max(.0,top-bottom)
        is_top=p.z>(top+bottom)*.5
        reach=fade(1-max(0,p.z-top,bottom-p.z)/(.018 if is_top else .012))
        reach*=fade((p.y-self.eye.y-.003)/.006)
        dz=(-.846 if is_top else .185)*delta*reach
        return V((0,abs(dz)*(.083 if is_top else .23),dz))

    def eyes(self,s):
        # The sclera sits just inside the lid loops. A continuous corneal
        # surface makes highlights travel with the view. UV origin is pupil.
        i=self.i
        pts,uv=[],[]
        e=self.eye
        cols,rows=37,15
        def lid(q,x):
            v=sorted(q,key=lambda p:p.x)
            a=next(((a,b) for a,b in zip(v,v[1:]) if a.x<=x<=b.x),None)
            return a[0].lerp(a[1],(x-a[0].x)/(a[1].x-a[0].x)) if a else (v[0] if x<v[0].x else v[-1])
        for j in range(rows):
            u=j/(rows-1)
            for k in range(cols):
                t=k/(cols-1)
                x=mix(self.lower[1].x-.0005,self.upper[-1].x+.0005,t)
                a,b=lid(self.lower,x),lid(self.upper,x)
                y=mix(a.y,b.y,u)-.00048+.00127*sin(pi*u)*sin(pi*t)
                z=mix(a.z-.0011,b.z+.0009,u)
                pts.append((x*s,y,z))
                uv.append((.5+((x-e.x)*s)/.032,.5+(z-e.z)/.032))
        mesh(f'Cornea{i}','Cornea',pts,grid_faces(cols,rows,loop=False,reverse=s>0),
             parent=self.root,uv=uv)
        rng=self.rng
        for upper,trace in [(True,self.upper),(False,self.lower)]:
            curve=spline([tuple(v) for v in trace],9)
            verts=[]; expression=[]; indices=[]
            def blade(a,b,c,width):
                u=V((width*s,0,.15*width))
                start=len(verts)
                d=self.blink(a)
                for t,(p,r) in enumerate(((a,1),(b,.65),(c,.072))):
                    for sign in (1,-1):
                        offset=d.copy()
                        offset.z-=t*.22*abs(d.z)
                        offset.y+=t*.14*abs(d.z)
                        q=V((p.x*s,p.y,p.z))+u*sign*r
                        verts.append(q+offset*.23)
                        expression.append(offset*.77)
                for j in (start,start+2):
                    indices.append((j,j+1,j+3,j+2))
            for k,raw in enumerate(curve):
                t=k/(len(curve)-1)
                if t<.085 or t>.977:continue
                p=V(raw);p.y+=.0007
                d=rng.uniform(.71,1.12)*sin(pi*t)**.42
                d*=.0042 if upper else .00185
                if i==1:d*=.75
                dx=(t*.65+rng.uniform(-.16,.18))*d
                blade(p, p+V((dx*.43,d*.67,-d*(.38 if upper else .42))),
                      p+V((dx,d,d*(rng.uniform(-.11,.16) if upper else -.83))),rng.uniform(.000065,.000116))
            # The eye contour and lashes share authored displacements, so
            # eyelashes never detach when the eyes close between phrases.
            row=[];motion=[]
            for k,raw in enumerate(curve):
                v=V(raw)
                radius=(.00049 if upper else .00018)*(.17+.83*max(0,sin(pi*k/(len(curve)-1)))**.32)
                d=self.blink(v)
                for j in range(6):
                    a=j*TAU/6
                    row.append(V((v.x*s,v.y+.00051+radius*cos(a),v.z+radius*sin(a)))+.23*d)
                    motion.append(.77*d)
            mesh(f'Liner{i}','Lash',row,grid_faces(6,len(curve),reverse=s<0),
                 parent=self.root,blink=motion)
            mesh(f'Lashes{i}','Lash',verts,indices,parent=self.root,blink=expression)

    def brows(self,s):
        rng=self.rng
        e=self.eye
        male=self.i==1
        path=spline([(-.018,.011, .0014),(-.013,.0135,.0026),(-.002,.016,.0021),
                     (.009,.017,.0018),(.016,.015,.0012),(.024,.010,.00017)],24)
        # A tapered underlayer avoids specular pinholes between the hairs.
        verts=[]
        for j,(dx,dz,r) in enumerate(path):
            t=j/(len(path)-1)
            x=(e.x+dx+.0014)*s
            z=e.z+dz+(-.001 if male else .0007)+.0021*(.93-1.59*t)
            w=r*(1.04 if male else .78)*fade(t/.108)
            for k in range(5):
                q=k/2-1
                verts.append(self.front(x,z+q*w,.00042-.00025*q*q))
        mesh(f'BrowBase{self.i}',f'Brow{self.i}',verts,grid_faces(5,len(path),loop=False,reverse=s<0),parent=self.root)
        for j in range(272):
            t=rng.random()
            dx,dz,w=path[int((len(path)-1)*t)]
            dz+=rng.uniform(-1,1)*w*(1.39 if male else 1)
            z=e.z+dz+(-.001 if male else .0007)
            x=(e.x+dx)*s
            step=rng.uniform(.0024,.0044)
            lift=step*(.93-1.59*t)
            pts=[self.front(x,z,.00050),self.front(x+s*step*.41,z+lift*.64+.0004,.00091),
                 self.front(x+s*step,z+lift,.00052)]
            w=rng.uniform(.000081,.000141)*(1.07 if male else 1)
            tube(f'Arch{self.i}',f'Brow{self.i}',pts,[w*.57,w,w*.07],self.root,n=3)

    def ornament(self,s):
        i=self.i
        x,y,z=(.081*s,.006,-.008) if not i else (.078*s,.007,-.012)
        ball(f'Post{i}','Gold',(x,y,z),(.0028,)*3,self.root,n=16,rings=10)
        hoop(f'Setting{i}','Gold',(x,y,z),(.003,.003),.00036,self.root,n=20,axis='X')
        hoop(f'Drop{i}','Gold',(x,y,z-.007),(.0037,.0064),.00066,self.root,n=25,axis='X')
        ball(f'Nacre{i}','Pearl',(x,y,z-.014),(.0042,.0041,.0055),self.root,n=18,rings=10)

def finish_heads():
    for i in range(3):
        obj=objects[f'Face{i}']
        smoothing=obj.modifiers.new('Facial subdivision','SUBSURF')
        smoothing.levels=smoothing.render_levels=1
        smoothing.uv_smooth='PRESERVE_BOUNDARIES'
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_apply(modifier=smoothing.name)


def vertex_ids():
    # A stable index survives triangulation and UV seams in glTF. This
    # allows the exact posed WebGL skin to return to Blender for Cycles.
    for name,obj in objects.items():
        data=obj.data
        if not (data.attributes.get('_LOFT') or data.attributes.get('_BLINK')
                or name.startswith(('Arch','BrowBase','Cornea','Locks2','Wisp2'))):
            continue
        attr=data.attributes.new('_POINT','FLOAT','POINT')
        attr.data.foreach_set('value',np.arange(len(data.vertices),dtype=np.float32))


def bind_texture(mat_name,path,slot='Base Color',scale=1):
    mat=M[mat_name]
    nodes=mat.node_tree.nodes
    link=mat.node_tree.links.new
    tex=nodes.new('ShaderNodeTexImage')
    img=tex.image=bpy.data.images.load(str(path),check_existing=True)
    img.pack()
    node=nodes.get('Principled BSDF')
    tex.location=(-515,292)
    if slot=='Base Color':
        link(tex.outputs['Color'],node.inputs[slot])
    if scale!=1:
        env=nodes.new('ShaderNodeTexCoord')
        env.location=(-960,300)
        m=nodes.new('ShaderNodeVectorMath')
        m.operation='SCALE'
        m.location=(-742,300)
        m.inputs['Scale'].default_value=scale
        link(env.outputs['Object'],m.inputs[0])
        tex.projection='BOX'
        tex.projection_blend=.2
        link(m.outputs[0],tex.inputs[0])


def pack_textures(assets):
    # A texture-free GLB keeps the geometry testable in Node. Web and
    # Cycles use the same atlases, packed into the native .blend here.
    for i in range(3):
        bind_texture(f'Complexion{i}',assets/f'face-{i}.webp')
        node=M[f'Complexion{i}'].node_tree.nodes['Principled BSDF']
        node.inputs['Subsurface Weight'].default_value=.065
        node.inputs['Subsurface Scale'].default_value=.003
    for name in ('Hair0','Hair1','Hair2'):
        node=M[name].node_tree.nodes['Principled BSDF']
        node.inputs['Anisotropic'].default_value=.53
    if (assets/'veneer.webp').exists():
        bind_texture('Mahogany',assets/'veneer.webp',scale=1.3)


def build():
    group('Performer')
    wardrobe.build()
    group('Head',(0,-.397,1.219),'Chest')
    mat('Lash','281715',.0,.51)
    mat('Cornea','574037',.0,.22)
    for i in range(3):
        mat(f'Complexion{i}','ffffff',0,.54)
        mat(f'Brow{i}',('4b3228','33231f','604231')[i],0,.56)
        mat(f'Hair{i}',('321e17','241b18','794933')[i],.05,.36)
        mat(f'Fly{i}',('472c21','38251b','925932')[i],.03,.42)
        Head(i)
