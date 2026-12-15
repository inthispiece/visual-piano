"""Curvilinear rest meshes. _LOFT = (distance parameter, lateral, dorsal) in local frames."""
from form import *
from pathlib import Path
import numpy as np

RADII=[.01012,.00727,.00739,.00684,.00619]
THUMB_ROLL=.815
KNUCKLES=[-.040,-.0265,-.0055,.014,.0315]
LENGTHS=[.052,.084,.091,.086,.072]


def surface(name, material, path, rows, n=18, style='arm', direction=1, parent='Performer',
            cap_start=True, cap_end=True):
    pts = [V(point[:3]) for point in path]
    vs, params = [], []
    for (x,y),point,(t,width,depth) in zip(frames(pts,(1,0,0)),pts,rows):
        for i in range(n):
            a = TAU*i/n
            dx,width_factor = cos(a),sin(a)
            if style=='textile':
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
                if material=='Skin':
                    # Extensor ridges flatten towards the hand. The two
                    # styloid processes sit at different distances from it.
                    flex=min(1.,(1-t)*65)*exp(-((t-.87)/.139)**2)
                    u+=direction*.034*flex*(max(0,v)**2-.4)
                    v+=flex*max(0,v)*(.045*exp(-((direction*u+.38)/.19)**2)
                                     +.031*exp(-((direction*u-.29)/.15)**2))
                    ulnar=exp(-((t-.964)/.022)**2)*max(0,direction*dx)**6
                    radial=exp(-((t-.935)/.036)**2)*max(0,-direction*dx)**6
                    u+=dx*(.033*ulnar+.018*radial)*min(1.,(1-t)*56)
                    v+=.036*ulnar*max(0,width_factor)*min(1.,(1-t)*56)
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


def digit_profile(name, side, direction, index, radius, path, source):
    """A distinct bone, pad and nail profile for every finger.

    Cross-sections are measured from the adult hand. The animator drives
    their local frames and preserves the difference between dorsal and
    volar skin, including the short, opposed thumb.
    """
    thumb=index==0
    n=20 if thumb else 28
    root=(.137,.142,.131,.119,.079)[index]
    if thumb:
        # A fleshy thenar transition, a single IP joint, and a broad oval
        # pad. Keep the nail bed flatter than the pulp that bears the load.
        controls=[(root,1.228,1.171),(.229,1.147,1.104),(.36,1.021,1.026),
                  (.469,.991,1.024),(.526,1.031,1.081),(.575,.975,1.014),
                  (.642,.916,.979),(.70,.928,.99),(.768,.950,.976),
                  (.83,.923,.95),(.882,.855,.89),(.926,.746,.763),
                  (.952,.591,.612),(.976,.442,.452),(.993,.232,.237),(1,.045,.043)]
    else:
        controls=[(root,1.179,1.21),(.205,1.128,1.149),(.277,1.045,1.096),
                  (.357,.997,1.015),(.394,1.035,.994),(.42,1.064,1.031),
                  (.439,1.072,1.065),(.458,1.033,1.043),(.48,.983,.976),
                  (.523,.946,.935),(.588,.922,.889),(.648,.893,.878),
                  (.675,.908,.907),(.694,.922,.927),(.714,.94,.951),
                  (.737,.904,.91),(.756,.879,.861),(.79,.862,.834),
                  (.848,.852,.883),(.887,.827,.863),(.929,.774,.794),
                  (.953,.687,.687),(.976,.51,.552),(.989,.374,.385),
                  (.996,.201,.218),(1,.052,.047)]
    rows=spline(controls,3 if thumb else 2)
    ts=np.array([t for t,_,_ in rows])
    widths=np.array([w for _,w,_ in rows])
    depths=np.array([h for _,_,h in rows])
    def measure(t,angle):
        # The left and right surfaces have opposite polar windings.
        alpha=angle if direction==1 else pi-angle
        i=alpha/TAU*n
        j=(min(.925,max(.098,(t-root)/(1-root)))-.098)*48/.827
        a,b=int(i//1)%n,int(j//1)
        r0=source[b,a]*(1-i%1)+source[b,(a+1)%n]*(i%1)
        r1=source[min(48,b+1),a]*(1-i%1)+source[min(48,b+1),(a+1)%n]*(i%1)
        return r0*(1-j%1)+r1*(j%1)
    def section(t,a,w,h):
        bone,r,g,b=measure(t,a)
        x,z=cos(a),sin(a)
        # Small departures from an ellipse survive flexion. Fade them out
        # at the sewn boundary and beyond the finger pulp.
        fade=min(1,max(0,(t-root)/.1),max(0,(.98-t)/.14))
        scale=1+fade*(bone-1)*.74
        rot=-direction*THUMB_ROLL if thumb else 0
        dorsal=max(0,cos(a-(pi/2-rot)))
        lateral=sin(a-(pi/2-rot))
        fold=0
        for j in ((.483,.536,.569) if thumb else (.397,.433,.466,.689,.725)):
            fold+=exp(-((t-j+.008*cos(4*lateral+j*31))/.010)**2)
        scale*=1-.034*fold*dorsal**1.9
        v=signedpow(z,.913)*scale*h
        u=signedpow(x,.945)*scale*w
        if not thumb:
            v*=1-.067*max(0,min(1,(t-.762)/.064)) if v>0 else 1.045
            v+=.074*max(0,z)**2*exp(-(x/.36)**2)*exp(-((t-.313)/.18)**2)
            u+=direction*.014*exp(-((t-.548)/.18)**2)
        else:
            # Round off the MCP ridge into the side of the thenar pad.
            v+=.044*dorsal**2*exp(-((t-.259)/.14)**2)
            v*=1.027 if v<0 else .965
            u*=1-.092*dorsal**2*max(0,min(1,(t-.651)/.09))
        return float(u*radius),float(v*radius),(r,g,b)
    params,vs,tone=[],[],[]
    pts=[path(float(t)) for t in ts]
    for (x,y),p,(t,w,h) in zip(frames(pts,(1,0,0)),pts,rows):
        for i in range(n):
            u,v,colour=section(t,TAU*i/n,w,h)
            vs.append(p+x*u-y*v)
            params.append((t,u,v))
            tone.append(colour)
    faces=grid_faces(n,len(rows),reverse=True)
    faces.append(tuple(range((len(rows)-1)*n,len(rows)*n))[::-1])
    pigments[name]=tone
    mesh(name,'Skin',vs,faces,parent='Performer',params=params)
    # Fit the nail to its own curved bed. The cuticle and both lateral folds
    # taper into the skin, the distal edge turns gently over the fingertip.
    params,vs=[],[]
    for k in range(18):
        q=k/17
        start=(.688,.802,.809,.799,.783)[index]
        size=(.818 if thumb else .86)*(.53+.47*max(0,sin(pi*q))**.27)
        for i in range(15):
            r=i/7-1
            t=start+(.973-start)*q+(.032*(1-q)-.017*q)*r*r
            center=path(t)
            tangent=(path(t+.001)-path(t-.001)).normalized()
            lateral=V((1,0,0))
            lateral=(lateral-tangent*tangent.dot(lateral)).normalized()
            normal=lateral.cross(tangent)
            a=pi/2+(direction*THUMB_ROLL if thumb else 0)-size*r
            u,v,_=section(t,a,np.interp(t,ts,widths),np.interp(t,ts,depths))
            offset=.00043+.000077*cos(5.2*r)-.00029*abs(r)**4-.00023*exp(-q*27)
            u+=cos(a)*offset
            v+=sin(a)*offset
            params.append((t,u,v))
            vs.append(center+u*lateral+v*normal)
    mesh('Nail'+side+str(index),'Nail',vs,grid_faces(15,18,loop=False),parent='Performer',params=params)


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
        (.725,.0337,.0333),(.80,.0307,.0276),(.88,.0272,.0226),(.918,.0262,.0208),
        (.948,.0256,.0198),(.973,.0253,.0189),(1,.0262,.0182)]
    rows=spline(rows,3)
    surface('Arm'+side,'Skin',[sample_path(arm,t) for t,w,h in rows],rows,40,direction=s,cap_end=False)
    # Sleeve and turned-back cuff can be shown independently of the skin.
    coat=[(0,.032,.031),(.04,.057,.056),(.116,.066,.066),(.188,.061,.061),
          (.34,.055,.056),(.433,.048,.047),(.47,.051,.05),(.50,.048,.049),
          (.535,.05,.05),(.60,.047,.047),(.70,.042,.044),(.81,.038,.037),(.88,.035,.035),(.906,.035,.035)]
    for name, material, profile in [
        ('Sleeve','Suit',spline(coat,3)),('Cuff','Shirt',[(.898,.033,.033),(.932,.032,.031),(.953,.032,.030)]),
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
                band.append((at+.0038*cos(a),.0277+.00112*sin(a),.0221+.00112*sin(a)))
            surface('Bracelet'+side,'Gold',[sample_path(arm,t) for t,w,h in band],
                    band,36,direction=s,parent='Adornments',cap_start=False,cap_end=False)
    # Continuous hand web on the CC0 topology. Open rings are stitched to
    # the arm and to each digit after deformation in the browser.
    data=np.load(Path(__file__).parent/'assets/palm.npz')
    params=[(d/.082,s*u,h) for u,d,h in data['points'].tolist()]
    labels=[(code,s*x,z) for code,x,z in data['labels'].tolist()]
    bindings['Palm'+side]=labels
    pigments['Palm'+side]=data['tone'].tolist()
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
        digit_profile('Digit'+side+str(j),side,s,j,r,at,data['section'+str(j)])


def build():
    group('Tailoring',parent='Performer')
    group('Adornments',parent='Performer')
    group('CapSleeves',parent='Performer')
    limb(-1,'L')
    limb(1,'R')
