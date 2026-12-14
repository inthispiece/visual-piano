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
    ix,t=np.unique(f[sorted(selected)].reshape(-1),return_inverse=True)
    assert 140<len(ix)<800,len(ix)
    t=t.reshape(-1,4)
    remap={id:k for k,id in enumerate(ix)}
    cycles=[[remap[p] for p in cut] for cut in cuts]
    # Subdivide quads once. Keep the six borders open and equally sampled.
    pts=list(q[ix])
    smooth={}
    faces=[]
    for face in t:
        centre=len(pts)
        pts.append(np.mean(q[ix[face]],axis=0))
        mid=[]
        for e in edges(face):
            if e not in smooth:
                smooth[e]=len(pts)
                pts.append(.5*(pts[e[0]]+pts[e[1]]))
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
    u=u*1.059-5.0*reach
    h=h+12.4*reach-.85
    d=d*.872
    # Raised extensor tendons and hollows between the knuckles.
    dorsal=np.clip((h-2)/7,0,1)
    for k,(start,end) in enumerate(zip((-11,-4,4,11),(-27,-5.5,15,32))):
        along=d/75
        axis=start+(end-start)*along
        h+=dorsal*(1.18*np.exp(-((u-axis)/2.95)**2)*np.sin(np.pi*reach)**2
                   +1.53*np.exp(-((u-axis)/6.4)**2-((along-.89)/.095)**2))
    h+=dorsal*.69*np.exp(-((u+5*np.cos(d*.086))/2.32)**2)*np.sin(np.pi*reach)**2
    points=np.column_stack((u,d,h))*.001
    seam=labels[:,0]==1
    points[seam]=np.column_stack((.024*labels[seam,1],np.zeros(seam.sum()),.0175*labels[seam,2]))
    print('Palm',len(pts),'vertices',len(faces),'quads')
    for i in range(6):
        print('joint',i,points[labels[:,0]==i+1].mean(0).round(4))
    PROFILES.mkdir(exist_ok=True)
    np.savez_compressed(PROFILES/'palm.npz',points=points.astype('f'),
                        faces=np.array(faces,dtype='i'),labels=labels)


if __name__=='__main__':
    prepare()
