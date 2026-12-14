"""Curvilinear rest meshes. _LOFT = (distance parameter, lateral, dorsal) in local frames."""
from form import *
from pathlib import Path
import numpy as np

RADII=[.0094,.00755,.00768,.00728,.00645]
KNUCKLES=[-.039,-.027,-.006,.014,.033]
LENGTHS=[.075,.084,.091,.086,.072]


def surface(name, material, path, rows, n=18, style='arm', direction=1, parent='Performer',
            cap_start=True, cap_end=True):
    pts = [V(point[:3]) for point in path]
    vs, params = [], []
    for (x,y),point,(t,width,depth) in zip(frames(pts,(1,0,0)),pts,rows):
        for i in range(n):
            a = TAU*i/n
            dx,width_factor = cos(a),sin(a)
            if style == 'tip':
                u,v = signedpow(dx,.965),signedpow(width_factor,.92)
                # Smaller, flatter nail bed and a softer pad. The shallow
                # ridges and grooves are part of the deforming skin.
                fold=sum(exp(-((t-a-.006*cos(3*dx))/.009)**2) for a in (.421,.465,.70,.743))
                v *= (1-.047*fold-.042*max(0,min(1,(t-.765)/.075))) if v>0 else 1.035
            elif style=='textile':
                # Bias folds around the inner elbow, tension at the shoulder
                # and small longitudinal puckers along each sleeve seam.
                tucks=exp(-((t-.52)/.125)**2)
                s=.022*sin(10*a+3*t)+.016*sin(18*a-4*t)+.009*cos(23*a+13*t)
                s+=tucks*(.045*cos(85*t+3*sin(a))+.021*sin(132*t-4*a))
                s+=.028*exp(-((t-.337)/.078)**2)*sin(102*t+7*cos(a))
                s+=.021*exp(-((t-.151)/.086)**2)*sin(19*a+9*t)
                u,v=dx*(1+s),width_factor*(1+s)
            else:
                u,v=dx,width_factor
                tendon=t*t*max(0,sin((1-t)*pi*5))*max(0,v)
                v+=.022*tendon*sin(14*a+t*3)
                v*=1-.077*exp(-((t-.494)/.019)**2)*max(0,v)
            u*=width
            v*=depth
            vs.append(point+x*u-y*v)
            params.append((t,u,v))
    faces=grid_faces(n,len(rows),reverse=True)
    if cap_start:
        faces.append(tuple(range(n)))
    if cap_end:
        faces.append(tuple(range((len(rows)-1)*n,len(rows)*n))[::-1])
    mesh(name,material,vs,faces,parent=parent,params=params)


def sample_path(coords,t):
    p = min(t,1)*(len(coords)-1)
    k = min(int(p),len(coords)-2)
    return V(coords[k]).lerp(V(coords[k+1]),p-k)


def limb(s, side):
    root = .15*s
    elbow = V((s*.202,-.353,.783))
    top = V((s*.156,-.426,1.034))
    wrist = V((root,-.098,.783))
    arm = [top+V((0,-.01,.04)),top,top.lerp(elbow,.33),top.lerp(elbow,.7),elbow,elbow.lerp(wrist,.2),
           elbow.lerp(wrist,.54),elbow.lerp(wrist,.76),wrist]
    rows = [
        (0,.011,.010),(.04,.028,.029),(.098,.041,.041),(.14,.046,.045),
        (.21,.044,.044),(.30,.040,.041),(.40,.035,.036),(.46,.032,.034),
        (.50,.032,.032),(.545,.032,.033),(.59,.034,.035),(.65,.035,.036),
        (.725,.031,.032),(.80,.028,.026),(.88,.024,.021),(.949,.0235,.0184),(1,.024,.0175)]
    rows=spline(rows,3)
    surface('Arm'+side,'Skin',[sample_path(arm,t) for t,w,h in rows],rows,40,direction=s,cap_end=False)
    # Sleeve and turned-back cuff can be shown independently of the skin.
    coat=[(0,.032,.031),(.04,.057,.056),(.116,.066,.066),(.188,.061,.061),
          (.34,.055,.056),(.433,.048,.047),(.47,.051,.05),(.50,.048,.049),
          (.535,.05,.05),(.60,.047,.047),(.70,.042,.044),(.81,.038,.037),(.88,.035,.035),(.906,.035,.035)]
    for name, material, profile in [
        ('Sleeve','Suit',spline(coat,3)),('Cuff','Shirt',[(.898,.033,.033),(.932,.032,.031),(.953,.032,.031)]),
        ('Band','Gold',[(.9,.036,.036),(.908,.036,.036)])]:
        surface(name+side,material,[sample_path(arm,t) for t,w,h in profile],profile,44,style='textile',direction=s,parent='Tailoring')
    short=[(0,.023,.026),(.031,.046,.045),(.074,.059,.058),(.109,.062,.062),(.148,.059,.059),
           (.20,.054,.053),(.29,.048,.049),(.363,.0415,.043),(.416,.039,.04)]
    short=spline(short,4)
    surface('Cap'+side,'Dress',[sample_path(arm,t) for t,w,h in short],short,52,
            style='textile',direction=s,parent='CapSleeves')
    edge=[(.39,.0415,.042),(.392,.042,.043),(.41,.0408,.042),(.418,.041,.0425),(.421,.039,.041)]
    surface('Binding'+side,'Satin',[sample_path(arm,t) for t,w,h in edge],edge,48,
            style='textile',direction=s,parent='CapSleeves')
    if side=='L':
        for at in [.92,.948]:
            band=[]
            for idx in range(11):
                a=idx*TAU/10
                band.append((at+.0038*cos(a),.0247+.0011*sin(a),.0200+.0011*sin(a)))
            surface('Bracelet'+side,'Gold',[sample_path(arm,t) for t,w,h in band],
                    band,36,direction=s,parent='Adornments',cap_start=False,cap_end=False)
    # Continuous hand web on the CC0 topology. Open rings are stitched to
    # the arm and to each digit after deformation in the browser.
    data=np.load(Path(__file__).parent/'assets/palm.npz')
    params=[(d/.082,s*u,h) for u,d,h in data['points'].tolist()]
    labels=[(code,s*x,z) for code,x,z in data['labels'].tolist()]
    bindings['Palm'+side]=labels
    palm=[wrist+V((u,.082*t,h)) for t,u,h in params]
    patches=data['faces'] if s==1 else data['faces'][:,::-1]
    mesh('Palm'+side,'Skin',palm,patches.tolist(),parent='Performer',params=params)
    for j in range(5):
        r=RADII[j]
        p0=V((root+(KNUCKLES[j] if j else -.026)*s,-.029 if j else -.054,.787 if j else .775))
        p3=V((root+s*(j-2)*.0235,.021+(.01 if j==2 else 0),.74+r))
        mid= p0.lerp(p3,.48)+V((0,.012,.013))
        def at(t):
            return p0*(1-t)**2+2*t*(1-t)*mid+t*t*p3
        fingerrows=[((.13,.15,.13,.115,.075)[j],1.133,1.14),(.205,1.095,1.10),(.267,1.045,1.068),(.383,1.03,1.005),
                    (.418,1.062,1.005),(.436,1.082,1.044),(.463,1.052,1.022),(.50,.987,.972),(.53,.976,.957),
                    (.63,.925,.914),(.69,.951,.96),(.714,.952,.96),(.747,.922,.909),(.785,.893,.866),
                    (.834,.88,.895),(.89,.873,.907),(.935,.805,.827),(.966,.648,.665),(.989,.41,.425),(1,.075,.083)]
        if j == 0:
            fingerrows[:3]=[(.091,1.14,1.105),(.182,1.12,1.054),(.26,1.067,1.086)]
        fingerrows=[(t,w*r,d*r) for t,w,d in spline(fingerrows,2)]
        surface('Digit'+side+str(j),'Skin',[at(t) for t,w,h in fingerrows],fingerrows,28 if j else 20,'tip',s,cap_start=False)
        # Slightly domed nails follow the distal phalanx and have their own finish.
        params,vs=[],[]
        for k in range(18):
            t=.766+.196*k/17
            size=(.38+.62*max(.0,sin(pi*k/17))**.295)*(.777 if j else .748)
            center=at(t)
            tangent=(at(t+.001)-at(t-.001)).normalized()
            lateral=V((1,0,0))
            lateral=(lateral-tangent*tangent.dot(lateral)).normalized()
            normal=lateral.cross(tangent)
            for a in range(15):
                w=size*(a/7-1)
                # Keep the domed middle just clear of the distal skin,
                # tapering into it along the cuticle and at both edges.
                d=.933-.028*exp(-(k/2.4)**2)-.174*(k/17)**6
                d-=.51*w*w+.14*w**4
                d+=.0065*cos(w*7.4)*sin(pi*k/17)
                angle=-s*.83 if not j else 0
                u=(w*cos(angle)+d*sin(angle))*r
                v=(-w*sin(angle)+d*cos(angle))*r
                params.append((t,u,v))
                vs.append(center+u*lateral+v*normal)
        mesh('Nail'+side+str(j),'Nail',vs,grid_faces(15,18,loop=False),parent='Performer',params=params)


def build():
    group('Tailoring',parent='Performer')
    group('Adornments',parent='Performer')
    group('CapSleeves',parent='Performer')
    limb(-1,'L')
    limb(1,'R')
