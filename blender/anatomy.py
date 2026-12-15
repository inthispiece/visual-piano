"""Extract the continuous hand surface between wrist and phalanges.
Optional asset preparation. The resulting CC0 geometry is in assets/palm.npz.
"""
from collections import defaultdict
from math import pi
import numpy as np
from basics import Base, profile, PROFILES


def edge(p,q):
    return tuple(sorted((int(p),int(q))))


def basis(along,across):
    y=along/np.linalg.norm(along)
    normal=np.cross(across,y)
    z=normal/np.linalg.norm(normal)
    return np.column_stack((np.cross(y,z),y,z))


def skin_samples(base, faces):
    """Bake only the hand's CC0 pigment onto the topology, in linear RGB."""
    from basics import SKINS, package, ROOT
    import bpy
    first=package('skins01','7495ab99287053bd19ff1636114e64b608994d9f7437fea6cc75ea387f96dba9')
    second=package('skins02','1613f1ef3afca53094511d26620ed7cf1d2dedc29ed3d384d60bdebe250698ae')
    subset=base.faces[faces]
    xyz=subset[:,:,0].ravel()
    uv=base.uv[subset[:,:,1].ravel()]
    result=np.zeros((len(base.v),3))
    uses=np.bincount(xyz,minlength=len(base.v)).clip(1)
    (ROOT/'tmp').mkdir(exist_ok=True)
    for i,weight in enumerate((.28,.57,.15)):
        path=ROOT/'tmp'/f'bake-input-{i}.png'
        path.write_bytes((second if i==1 else first).read(SKINS[i]))
        image=bpy.data.images.load(str(path))
        w,h=image.size
        pixels=np.empty(w*h*4,dtype='f')
        image.pixels.foreach_get(pixels)
        x,y=np.rint(uv*[w-1,h-1]).astype(int).T
        samples=pixels.reshape(h,w,4)[y,x,:3]
        avg=np.median(samples,axis=0)
        tone=np.clip(samples/avg,.53,1.43)
        np.add.at(result,xyz,tone*weight/uses[xyz,None])
        bpy.data.images.remove(image)
        del pixels
    return result


def sections(paths, q, f, j, wrist, hand, cuts, tone):
    """Measure departures from a round phalanx on planes normal to each digit.
    Map an individual finger's profile and diffuse pigment to the concentric
    topology used by the animation. Nail plates remain separate objects.
    """
    output={}
    for d,faces in enumerate(paths,1):
        root=q[cuts[d]].mean(axis=0)
        fingertip=(j[f'r-finger-{d}-4']-wrist)@hand*1000
        local=(q-root)@basis(fingertip-root,np.array([1.,0.,0.]))
        quads=f[list(faces)]
        edges=np.unique(np.sort(np.stack((quads,np.roll(quads,-1,axis=1)),axis=-1)
                                .reshape(-1,2),axis=1),axis=0)
        height=local[edges.ravel(),1].max()
        data=np.column_stack((local,tone))
        a,b=data[edges[:,0]],data[edges[:,1]]
        records=[]
        n=20 if d==1 else 28
        for t in np.linspace(.098,.925,49):
            y=t*height
            ok=(a[:,1]-y)*(b[:,1]-y)<0
            w=(y-a[ok,1])/(b[ok,1]-a[ok,1])
            pts=a[ok]+w[:,None]*(b[ok]-a[ok])
            xy=pts[:,[0,2]]
            xy-=(xy.min(0)+xy.max(0))*.5
            phases=np.arctan2(xy[:,1],xy[:,0])
            samples=2*pi*np.arange(n)/n
            radius=np.linalg.norm(xy,axis=1)
            unit=radius/np.median(radius)
            values=np.column_stack((unit,pts[:,3:]))
            section=np.column_stack([np.interp(samples,phases,c,period=2*pi) for c in values.T])
            records.append(section)
        contour=np.array(records)
        for _ in range(2):
            contour[1:-1]=.6*contour[1:-1]+.2*(contour[2:]+contour[:-2])
            contour=.68*contour+.16*(np.roll(contour,1,axis=1)+np.roll(contour,-1,axis=1))
        contour[:,:,0]=np.clip(contour[:,:,0],.79,1.21)
        output['section'+str(d-1)]=contour.astype('f')
    return output


def prepare():
    base=Base()
    v=base.shape(profile(0))
    j=base.marks(v)
    f=base.faces[:,:,0]
    wrist=j['r-hand']
    hand=basis(j['r-finger-3-1']-wrist,j['r-finger-5-1']-j['r-finger-2-1'])
    q=(v-wrist)@hand*1000
    adj=defaultdict(set)
    faces_at=defaultdict(list)
    def edges(face):
        return [edge(a,b) for a,b in zip(face,np.roll(face,-1))]
    for a,face in enumerate(f):
        for p,r in edges(face):
            adj[p].add(r)
            adj[r].add(p)
            faces_at[p,r].append(a)

    def cycle(start,n):
        for b in sorted(adj[start]):
            loop=[start,b]
            while len(loop)<=n and loop[-1]!=start:
                prev,c=loop[-2:]
                nxt=[d for d in adj[c] if d!=prev and not
                     set(faces_at[edge(prev,c)]).intersection(faces_at[edge(d,c)])]
                if len(nxt)!=1:break
                loop.append(nxt[0])
            if loop[-1]==start and len(loop)==n+1:return loop[:-1]
        raise ValueError(start)

    # Edge loops of the pinned CC0 topology. Keep the webbing and all five
    # metacarpal heads. The thumb is cut across its own oblique local axis.
    cuts=[cycle(3869,20),cycle(3632,10)]+[cycle(i,14) for i in (3268,3306,3296,3310)]
    blocked={e for loop in cuts for e in edges(loop)}
    seed=int(np.argmin(np.linalg.norm(q[f].mean(axis=1)-[0,54,10],axis=1)))
    selected=set()
    stack=[seed]
    while stack:
        face=stack.pop()
        if face in selected:continue
        selected.add(face)
        for e in edges(f[face]):
            if e not in blocked:stack.extend(faces_at[e])
    fingers=[]
    for ring in cuts[1:]:
        digit=set()
        stack=list(set(faces_at[edge(ring[0],ring[1])])-selected)
        while stack:
            face=stack.pop()
            if face in digit:continue
            digit.add(face)
            for e in edges(f[face]):
                if e not in blocked:stack.extend(faces_at[e])
        fingers.append(digit)
    colours=skin_samples(base,sorted(selected.union(*fingers)))
    measured=sections(fingers,q,f,j,wrist,hand,cuts,colours)
    ix,t=np.unique(f[sorted(selected)].reshape(-1),return_inverse=True)
    assert 140<len(ix)<800,len(ix)
    t=t.reshape(-1,4)
    remap={id:k for k,id in enumerate(ix)}
    cycles=[[remap[p] for p in cut] for cut in cuts]
    # Subdivide quads once. Keep the six borders open and equally sampled.
    pts=list(q[ix])
    samples=list(colours[ix])
    smooth={}
    faces=[]
    for face in t:
        centre=len(pts)
        pts.append(np.mean(q[ix[face]],axis=0))
        samples.append(np.mean(colours[ix[face]],axis=0))
        mid=[]
        for e in edges(face):
            if e not in smooth:
                smooth[e]=len(pts)
                pts.append(.5*(pts[e[0]]+pts[e[1]]))
                samples.append(.5*(samples[e[0]]+samples[e[1]]))
            mid.append(smooth[e])
        for k,a in enumerate(face):faces.append([a,mid[k],centre,mid[k-1]])
    adjacency=defaultdict(set)
    for face in faces:
        for a,b in edges(face):
            adjacency[a].add(b)
            adjacency[b].add(a)
    pts=np.asarray(pts)
    for _ in range(2):
        pts=pts*.72+.28*np.array([pts[sorted(adjacency[k])].mean(axis=0) for k in range(len(pts))])
    labels=np.zeros((len(pts),3),dtype='f')
    for channel,loop in enumerate(cycles):
        ring=[x for a,b in zip(loop,loop[1:]+loop[:1]) for x in (a,smooth[edge(a,b)])]
        p=pts[ring]
        delta=p-p.mean(axis=0)
        if channel==1:
            delta=delta@basis(np.array([-.53,.67,-.53]),np.array([1,0,0]))
        angles=np.unwrap(np.arctan2(delta[:,2],delta[:,0]))
        phase=np.arange(len(ring))*np.sign(angles[-1]-angles[0])
        step=2*pi/len(ring)
        phase+=round(np.mean(angles/step-phase))
        labels[ring,0]=channel+1
        labels[ring,1]=np.cos(phase*step)
        labels[ring,2]=np.sin(phase*step)

    # Fit the hand to the keyboard scale. Preserve the thenar eminence and
    # cupped cross-section over the first and fifth metacarpals.
    u,d,h=pts.T
    reach=np.clip(d/90,0.,1.)
    u=u*1.04-4.9*reach
    h=.93*(h+12.4*reach-.85)
    d=d*.872
    # Raised extensor tendons and hollows between the knuckles.
    dorsal=np.clip((h-2)/7,0,1)
    for k,(start,end) in enumerate(zip((-11,-4,4,11),(-27,-5.5,15,32))):
        along=d/75
        axis=start+(end-start)*along
        h+=dorsal*(1.82*np.exp(-((u-axis)/2.62)**2)*np.sin(np.pi*reach)**2
                   +2.28*np.exp(-((u-axis)/5.35)**2-((along-.898)/.098)**2))
    h+=dorsal*.69*np.exp(-((u+5*np.cos(d*.086))/2.32)**2)*np.sin(np.pi*reach)**2
    # Ulnar styloid, radial hollow and the shallow tongue of the thenar
    # web at the base of the thumb. Units are millimetres.
    h+=dorsal*(1.52*np.exp(-((u-19)/5.8)**2-((d-7)/8)**2)
               -1.34*np.exp(-((u+22)/5.1)**2-((d-28)/10)**2))
    h-=dorsal*.95*np.exp(-((u-5)/14)**2-((d-54)/15)**2)
    # Carry the distal radius into the web by tapering the last arm
    # profile over the carpal bones rather than pinching the wrist seam.
    cuff=np.clip(1.-np.maximum(0.,d)/38,0,1)
    cuff=cuff*cuff*(3.-2.*cuff)
    u*=1.+.092*cuff
    h*=1.+.04*cuff
    points=np.column_stack((u,d,h))*.001
    seam=labels[:,0]==1
    points[seam]=np.column_stack((.0262*labels[seam,1],np.zeros(seam.sum()),.0182*labels[seam,2]))
    print('Palm',len(pts),'vertices',len(faces),'quads')
    for i in range(6):
        print('joint',i,points[labels[:,0]==i+1].mean(0).round(4))
    PROFILES.mkdir(exist_ok=True)
    np.savez_compressed(PROFILES/'palm.npz',points=points.astype('f'),
                        faces=np.array(faces,dtype='i'),labels=labels,
                        tone=np.array(samples,dtype='f'),**measured)


if __name__=='__main__':
    prepare()
