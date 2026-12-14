"""Curvilinear rest meshes. _LOFT = (distance parameter, lateral, dorsal) in local frames."""
from form import *

RADII=[.0094,.00755,.00768,.00728,.00645]
KNUCKLES=[-.039,-.027,-.006,.014,.033]
LENGTHS=[.054,.084,.091,.086,.072]


def surface(name, material, path, rows, n=18, style='arm', direction=1, parent='Performer',
            cap_start=True, cap_end=True):
    pts = [V(point[:3]) for point in path]
    vs, params = [], []
    for (x,y),point,(t,width,depth) in zip(frames(pts,(1,0,0)),pts,rows):
        for i in range(n):
            a = TAU*i/n
            dx,width_factor = cos(a),sin(a)
            if style == 'palm':
                # Flattened knuckle line and thenar eminence.
                u = signedpow(dx,.92)
                v = signedpow(width_factor,.79)
                v *= 1+.42*max(0,-u*direction)*max(0,-v)*sin(t*pi)
                v += .11*sin(4*pi*dx)*t*t*max(0,v)**2
                u = mix(dx,u,min(1,t*3))
                v = mix(width_factor,v,min(1,t*3))
            elif style == 'tip':
                u,v = signedpow(dx,.96),signedpow(width_factor,.94)
                v *= .99 if v>0 else 1.04
            else:
                u,v=dx,width_factor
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
    top = V((s*.15,-.424,1.024))
    wrist = V((root,-.098,.783))
    arm = [top+V((0,-.01,.04)),top,top.lerp(elbow,.33),top.lerp(elbow,.7),elbow,elbow.lerp(wrist,.2),
           elbow.lerp(wrist,.54),elbow.lerp(wrist,.76),wrist]
    rows = [
        (0,.014,.013),(.04,.036,.036),(.098,.049,.048),(.14,.051,.051),
        (.21,.047,.047),(.30,.041,.044),(.40,.035,.036),(.46,.032,.034),
        (.50,.033,.034),(.545,.035,.034),(.59,.036,.0365),(.65,.035,.036),
        (.725,.031,.032),(.80,.028,.026),(.88,.024,.021),(.949,.0235,.0184),(1,.024,.0175)]
    rows=spline(rows,3)
    surface('Arm'+side,'Skin',[sample_path(arm,t) for t,w,h in rows],rows,32,direction=s,cap_end=False)
    # Sleeve and turned-back cuff can be shown independently of the skin.
    coat=[(0,.032,.031),(.04,.057,.056),(.116,.066,.066),(.188,.061,.061),
          (.34,.055,.056),(.433,.048,.047),(.47,.051,.05),(.50,.048,.049),
          (.535,.05,.05),(.60,.047,.047),(.70,.042,.044),(.81,.038,.037),(.88,.035,.035),(.906,.035,.035)]
    for name, material, profile in [
        ('Sleeve','Suit',spline(coat,3)),('Cuff','Shirt',[(.898,.033,.033),(.932,.032,.031),(.953,.032,.031)]),
        ('Band','Gold',[(.9,.036,.036),(.908,.036,.036)])]:
        surface(name+side,material,[sample_path(arm,t) for t,w,h in profile],profile,20,direction=s,parent='Tailoring')
    if side=='L':
        for at in [.92,.948]:
            band=[]
            for idx in range(11):
                a=idx*TAU/10
                band.append((at+.0038*cos(a),.0247+.0011*sin(a),.0200+.0011*sin(a)))
            surface('Bracelet'+side,'Gold',[sample_path(arm,t) for t,w,h in band],
                    band,36,direction=s,parent='Adornments',cap_start=False,cap_end=False)
    palmrows=spline([(0,.024,.0175),(.112,.0245,.0175),(.28,.028,.0175),(.49,.034,.0168),
                     (.69,.038,.015),(.825,.039,.014),(.917,.038,.012),(1,.034,.006)],3)
    palm=[wrist+V((0,.081*t,.007*sin(t*pi*.76))) for t,w,h in palmrows]
    surface('Palm'+side,'Skin',palm,palmrows,32,'palm',s,cap_start=False)
    for j in range(5):
        r=RADII[j]
        p0=V((root+(KNUCKLES[j] if j else -.018)*s,-.031 if j else -.069,.787 if j else .777))
        p3=V((root+s*(j-2)*.0235,.021+(.01 if j==2 else 0),.74+r))
        mid= p0.lerp(p3,.48)+V((0,.012,.013))
        def at(t):
            return p0*(1-t)**2+2*t*(1-t)*mid+t*t*p3
        fingerrows=[(0,1.22,1.25),(.132,1.17,1.18),(.26,1.055,1.07),(.383,1.03,1.005),
                    (.436,1.064,1.038),(.48,1.02,1.01),(.522,.976,.957),
                    (.636,.925,.914),(.704,.932,.941),(.748,.922,.913),(.785,.895,.88),
                    (.834,.88,.895),(.89,.873,.907),(.935,.805,.827),(.966,.648,.665),(.989,.41,.425),(1,.075,.083)]
        if j == 0:
            fingerrows[:3]=[(0,1.56,1.20),(.132,1.52,1.29),(.26,1.25,1.19)]
        fingerrows=[(t,w*r,d*r) for t,w,d in spline(fingerrows,2)]
        surface('Digit'+side+str(j),'Skin',[at(t) for t,w,h in fingerrows],fingerrows,16,'tip',s)
        # Slightly domed nails follow the distal phalanx and have their own finish.
        params,vs=[],[]
        for k in range(12):
            t=.741+.211*k/11
            size=(.43+.57*max(.0,sin(pi*k/11))**.37)*(.664 if j else .72)
            center=at(t)
            tangent=(at(t+.001)-at(t-.001)).normalized()
            lateral=V((1,0,0))
            lateral=(lateral-tangent*tangent.dot(lateral)).normalized()
            normal=lateral.cross(tangent)
            for a in range(9):
                w=size*(a/4-1)
                d=.96-.026*sin(pi*k/11)-.204*(k/11)**7-.49*w*w
                angle=-s*.83 if not j else 0
                u=(w*cos(angle)+d*sin(angle))*r
                v=(-w*sin(angle)+d*cos(angle))*r
                params.append((t,u,v))
                vs.append(center+u*lateral+v*normal)
        mesh('Nail'+side+str(j),'Nail',vs,grid_faces(9,12,loop=False),parent='Performer',params=params)


def build():
    group('Tailoring',parent='Performer')
    group('Adornments',parent='Performer')
    limb(-1,'L')
    limb(1,'R')
