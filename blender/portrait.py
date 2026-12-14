"""Sculpted profile, coiffures, jewellery, tailored shirt and draped recital gowns."""
from form import *


def complexion():
    for args in [
        ('Skin','ffb994',0,.59),('Blush','e68674',0,.6),('Lip','c95e69',0,.39),
        ('Line','602a3d',0,.74),('Lashes','231526',0,.6),('Brow','452636',0,.7),
        ('Nail','ffd9cf',.03,.32),('Hair','241b30',.1,.36),('Locks','332239',.07,.33),
        ('LightHair','503346',.11,.31),('Ribbon','564078',.2,.4),('Pearl','fff1e1',.26,.22),
        ('Gem','88c7fb',.43,.18),('Dress','b0a6e1',.1,.43),('Gauze','dad3fe',.065,.49),
        ('Silk','8471af',.17,.32),('Suit','191d34',.05,.48),('Lapels','303043',.12,.32),
        ('Shirt','f6f2fa',.05,.46),('Shoes','292538',.12,.21)]:
        mat(*args)


# Heights from the atlanto-occipital pivot. Profile is narrower at the jaw.
FACE=[
   (.001,0,.067,.009,.012),(.005,0,.059,.022,.026),(.014,0,.042,.038,.047),
   (.024,0,.033,.05,.057),(.033,0,.028,.059,.065),(.045,0,.023,.066,.071),
   (.058,0,.018,.072,.076),(.070,0,.013,.076,.083),(.082,0,.010,.078,.086),
   (.095,0,.007,.079,.087),(.109,0,.005,.080,.09),(.125,0,.003,.081,.093),
   (.147,0,-.002,.081,.094),(.168,0,-.007,.077,.089),(.187,0,-.01,.067,.078),
   (.203,0,-.012,.05,.059),(.214,0,-.014,.023,.028),(.216,0,-.014,.004,.006)]
PROFILE=spline(FACE,5)


def facial(p, a, t):
    x,y,z=p
    def bell(cx,cz,rx,rz):
        return exp(-(((abs(x)-cx)/rx)**2+((z-cz)/rz)**2))
    if cos(a)>0:
        # Bridge, alae, philtrum, orbital sockets, cheek and chin pads.
        y += (max(0,cos(a))**2) * (
             .009*bell(0,.087,.008,.024) + .014*bell(0,.070,.009,.008)
            +.0055*bell(.009,.067,.005,.0045) - .003*bell(0,.061,.007,.0037)
            +.003*bell(.003,.046,.015,.010) + .0018*bell(0,.018,.013,.008)
            +.005*bell(.042,.079,.021,.016) - .0031*bell(.033,.098,.023,.014)
            +.0035*bell(.031,.115,.022,.008))
    return x,y,z


def front(x,z,d=.0003):
    row=next(j for j,r in enumerate(PROFILE) if r[0]>=z)
    lo,hi=PROFILE[row-1:row+1]
    ratio=(z-lo[0])/(hi[0]-lo[0])
    _,_,yc,rx,ry = [mix(a,b,ratio) for a,b in zip(lo,hi)]
    a = __import__('math').asin(max(-1,min(1,x/rx)))
    return (x,facial((x,yc+ry*cos(a),z),a,0)[1]+d,z)


def head():
    pivot=group('Head',(0,-.387,1.156),'Chest')
    pivot.rotation_euler.x=-.235
    pivot.rotation_euler.z=-.086
    lathe('Face','Skin',PROFILE,'Head',n=112,deform=facial)
    for s in (-1,1):
        ball('Ears','Skin',(s*.077,.002,.077),(.012,.018,.029),'Head',n=20,rings=14,tilt=(.28,0,0))
        ball('Concha','Blush',(s*.086,.003,.077),(.003,.010,.019),'Head',tilt=(.28,0,0))
        tube('Helix','Skin',[(s*.086,.009,.065),(s*.09,.002,.076),(s*.089,.009,.091),(s*.085,.012,.084)],
             [.001,.003,.002,.001],'Head',n=7,steps=5)
        # Eyes gently closed. The upper lash hugs the 3D surface with a lifted outer corner.
        def trace(name,material,points,rad,off=.0005):
            path = [front(s*x,z,off) for x,z in points]
            tube(name,material,path,rad,'Head',n=8,steps=5,ref=(0,1,0))
        trace('LashLine','Lashes',[(.013,.096),(.022,.0926),(.034,.0913),(.045,.092),(.054,.0948),(.061,.1001)],
              [.00015,.00123,.00166,.0018,.00125,.00005],.00105)
        trace('Shadow','Lip',[(.013,.097),(.022,.0946),(.034,.0935),(.043,.0942),(.052,.097)],
              [.0001,.001,.0013,.001,.0001])
        trace('Lids','Blush',[(.015,.100),(.027,.102),(.042,.103),(.055,.102)],
              [.0001,.00068,.0006,.0001])
        trace('Brows','Brow',[(.014,.114),(.023,.116),(.037,.1198),(.048,.1198),(.059,.115)],
              [.0006,.0025,.00215,.0016,.0001],.0006)
        for j in range(6):
            x=.036+.0032*j
            z=.0916+j*j*.00011
            p=V(front(s*x,z,.0015))
            tube('Flick','Lashes',[p,p+V((s*.0024,.003,-.0015)), p+V((s*.0048,.0052,-.0023+j*.0007))],
                 [.00077,.00052,.00002],'Head',n=5,steps=2)
        trace('Nostrils','Lip',[(.005,.0643),(.008,.0647),(.0115,.0652)],[.00012,.00069,.00011],.0001)
    for layer in [-1,1]:
        pts=[]
        for j in range(6):
            v=j/5
            for k in range(33):
                u=k/16-1
                z=.042+.0025*u*u+v*(1-u*u)*(.0042+.0013*exp(-((abs(u)-.29)/.23)**2))*layer
                pts.append(front(u*.018,z,.00041+(1-u*u)*(.00169+.0013*sin(v*pi))))
        mesh('Lips','Lip',pts,grid_faces(33,6,loop=False,reverse=layer==1),parent='Head')
    tube('Smile','Line',[front(u*.0184,.042+.0026*u*u,.00063+.00178*(1-u*u)) for u in [i/8 for i in range(-8,9)]],
         [.00012+.00041*sin(i*pi/16) for i in range(17)],'Head',n=6,steps=2)
    for s in (-1,1):
        ball('Studs','Pearl',(s*.087,.009,.058),(.0046,)*3,'Head')
    group('Jewels',parent='Head')
    for s in (-1,1):
        x = .089*s
        hoop('DropHoop','Gold',(x,.011,.046),(.006,.01),.0009,'Jewels',n=18,axis='X')
        tube('EarringWire','Gold',[(x,.01,.054),(x,.016,.026)],.0006,'Jewels',n=6)
        ball('Drop','Gem',(x,.016,.024),(.0053,.0053,.009),'Jewels',n=12,tilt=(.22,0,0))
        ball('DropGold','Gold',(x,.016,.032),(.003,)*3,'Jewels',n=10,rings=6)


def style_hair():
    group('Updo',parent='Head')
    group('Long',parent='Head')
    group('Crop',parent='Head')
    group('Coif',parent='Head')
    # The hairline rises over the forehead, sweeps above the ears and falls at the nape.
    def cap(a,t):
        f=cos(a)
        end=1.31+.65*(1-f)+.11*sin(3*a)*max(f,0)**4
        u=mix(end,.005,t)
        return (.092*sin(a)*sin(u),-.013+.116*cos(a)*sin(u),.12+.120*cos(u))
    vs=[cap(i*TAU/80,j/24) for j in range(25) for i in range(80)]
    mesh('Crown','Hair',vs,grid_faces(80,25,reverse=True,caps=False),parent='Coif')

    def lock(parent, points, widths, ident=0, flat=.45, ref=(1,0,0), shine=True):
        """Vary the cross-section of each lock and add fine ridges along its surface."""
        m=['Locks','Hair','Locks','Hair','LightHair'][ident%5]
        n=10
        prof=spline([(*p,r) for p,r in zip(points,widths)],5)
        pts=[V(p[:3]) for p in prof]
        vs=[]
        stripe=[]
        for j,(x,y) in enumerate(frames(pts,ref)):
            r=max(.00009,prof[j][3])
            for k in range(n):
                a=k*TAU/n
                vs.append(pts[j]+x*(cos(a)*r)+y*(sin(a)*flat*r))
            stripe.append(pts[j]+x*(.29*r)+y*(.95*flat*r))
        mesh(parent+'Locks'+str(ident%5),m,vs,grid_faces(n,len(prof),caps=True),parent=parent)
        if shine:
            tube(parent+'Glint','LightHair',stripe,[max(.00002,sin(j*pi/(len(pts)-1))*.00053) for j in range(len(pts))],parent,n=5)
    for s in (-1,1):
        # Brushed-back bands, crossed from the part to the chignon.
        for j in range(9):
            t=j/8
            a1=.38+t*1.44
            path=[]
            for angle,amount in [(a1,.03), (a1+.11,.25), (a1+.65,.39), (a1+1.17,.33), (2.75,.142)]:
                x,y,z=cap(s*angle,amount)
                path.append((x*1.025,y*1.022,z+.003))
            path.append((s*(.008+.018*t),-.117,.073))
            lock('Updo',path,[.002,.017,.022,.019,.015,.002],(j+1)%4,.42,ref=(0,0,1))
        # The face-framing strands taper into individual tips at the jaw.
        for j in range(3):
            f=j*.006
            lock('Updo',[(s*.006,.012,.231),(s*(.051+f),.069,.197),(s*(.072+f),.053,.144),
                         (s*(.073+f),.044,.095),(s*(.076+f),.052,.058),(s*(.068+f),.057,.029+j*.007)],
                 [.002,.012-j*.002,.011-j*.003,.007-j*.002,.004-j*.001,.00005],j,.43,(0,1,0))
        # A slender loose curl follows the ear.
        lock('Updo',[(s*.087,-.044,.149),(s*.083,-.029,.095),(s*.079,-.026,.052),
                     (s*.073,-.018,.023),(s*.065,-.028,.007)],[.005,.006,.004,.002,.0001],2,.6)
        for j in range(5):
            q=j/4
            lock('Long',[(s*(.013+.021*q),-.029,.227),(s*(.07+.018*q),-.063,.167),
                         (s*(.060+.021*q),-.096,.065),(s*(.078+.015*q),-.112,-.051),
                         (s*(.066+.021*q),-.174,-.157),(s*(.096+.018*q),-.160,-.244+q*.05),
                         (s*(.076+.025*q),-.182,-.326+q*.043)],
                 [.011,.032,.038,.038,.03,.022,.00025],j,.62)
        for j in range(4):
            q=j/4
            lock('Long',[(s*.024,.062,.207),(s*(.064+.015*q),.067,.159),(s*(.077+.011*q),.045,.102),
                         (s*(.075+.019*q),.044,.021),(s*(.097+.014*q),.055,-.047),
                         (s*(.095+.016*q),.10,-.114),(s*.094,.115,-.179+q*.044)],
                 [.006,.021,.018,.014,.012,.01,.0001],j,.48,(0,1,0))
        for j in range(9):
            q=j/8
            lock('Crop',[(s*.022,.005,.23),(s*.063,.052-.117*q,.212),(s*.09,.049-.145*q,.158),
                         (s*(.075+.01*(1-q)),.024-.12*q,.102-q*.033)],
                 [.006,.024,.014,.00007],j%4,.5,(0,1,0),False)
    # Fringes part asymmetrically over the temple.
    for j in range(8):
        f=j/7
        s=1 if j<5 else -1
        w=.005*j if s==1 else .008*(j-5)
        lock('Coif',[(-.028,.015,.23),(-.021+s*w,.064,.213),
                     (s*(.024+w),.093-w*.38,.175-f*.016),(s*(.056+w),.076-w*.88,.141-f*.014),
                     (s*(.072+w*.29),.042-w*.45,.11+f*.018)],
             [.005,.02,.018,.014,.00024],j%4,.5)
    # Loose hair volume and pins are separate style groups.
    ball('Knot','Hair',(0,-.126,.092),(.076,.057,.064),'Updo',n=28,rings=16)
    for j in range(12):
        a=TAU*j/12
        def knot(b,y,r): return (.072*cos(b)*r,y,.093+.061*sin(b)*r)
        lock('Updo',[knot(a-.9,-.085,.74),knot(a-.4,-.115,1),knot(a,-.149,1),
                     knot(a+.4,-.176,.63),knot(a+.96,-.171,.21)],
             [.011,.021,.022,.021,.006],j%4,.66)
    for s in (-1,1):
        tube('Pin','Gold',[(s*.062,-.171,.065),(s*.088,-.104,.121),(s*.10,-.081,.154)],.0015,'Updo',n=7)
        for j, (y,z,r) in enumerate([(-.09,.126,.015),(-.074,.141,.01),(-.106,.109,.009),(-.066,.128,.006)]):
            blossom('PearlSpray','Pearl',(s*(.101-.001*j),y,z),r,'Updo',s)
        for j in range(6):
            ball('Pearls','Pearl',(s*(.098-j*.002),-.072+j*.009,.139+j*.004),(.0028-j*.00018,)*3,'Updo',n=8,rings=5)
        # Fine contour lines along the crown and above the ear.
        for j in range(14):
            f=j/13
            path=[]
            for k in range(19):
                t=k/18
                u=.48+f*.9+1.0*t
                x,y,z=cap(s*u,.87-.73*t-.25*f)
                path.append((x*1.008,y*1.007,z+.0012))
            tube('Comb','Locks' if j%3 else 'LightHair',path,
                 [.00008+.00074*sin(pi*k/18) for k in range(19)],'Coif',n=5)
        for j in range(6):
            f=j/5
            p=[(s*.021,-.024,.218+.004*f),(s*.048,-.047,.202+.006*f),
               (s*.079,-.044,.172+.013*f),(s*.075,-.072,.135+.013*f),
               (s*.049,-.116,.103+.016*f)]
            lock('Updo',p,[.001,.008,.012,.014,.001],j%4,.45,ref=(0,0,1))
    for j in range(8):
        u=j/7
        lock('Long',[((u-.5)*.07,-.07,.214),((u-.5)*.134,-.114,.133),
                     ((u-.5)*.142,-.135,.04),((u-.5)*.154,-.146,-.086),
                     ((u-.5)*.145,-.185,-.208),((u-.52)*.17,-.179,-.335+.04*cos(u*6))],
             [.005,.029,.03,.036,.027,.0001],j%4,.5)
    for j in range(16):
        u=j/15
        x=(u-.5)*.135
        lock('Crop',[(x*.64,-.035,.231),(x,.033,.232-abs(x)*.31),(x-.01,.081,.202-.3*abs(x)),
                     (x-.014,.10-abs(x)*.33,.157+.015*sin(u*14)),(x-.029,.095-abs(x)*.37,.116+.024*cos(u*17))],
             [.002,.024,.021,.015,.0001],j%4,.43)


def bodice():
    group('Pelvis',(0,-.478,.568),'Performer')
    group('Chest',(0,.478,-.568),'Pelvis')
    group('Gown',parent='Chest')
    group('Tux',parent='Chest')
    # Shoulders form one continuous surface tapering into the neck.
    profile=[(.891,0,-.415,.124,.087),(.944,0,-.419,.135,.09),(.978,0,-.423,.148,.083),
             (1.01,0,-.426,.163,.075),(1.037,0,-.426,.169,.071),(1.055,0,-.422,.15,.064),
             (1.07,0,-.415,.104,.056),(1.088,0,-.403,.068,.049),(1.105,0,-.397,.049,.046),
             (1.138,0,-.391,.043,.043),(1.185,0,-.383,.048,.047),(1.21,0,-.38,.052,.047)]
    lathe('Neck','Skin',profile,'Chest',n=60,detail=4)
    dress=[(.527,0,-.458,.164,.129),(.594,0,-.459,.174,.138),(.65,0,-.469,.155,.118),
           (.723,0,-.459,.116,.092),(.773,0,-.445,.104,.086),(.801,0,-.431,.109,.093),
           (.838,0,-.418,.122,.107),(.892,0,-.403,.138,.123),(.931,0,-.402,.143,.123),
           (.958,0,-.406,.147,.111),(.985,0,-.414,.154,.104),(1.006,0,-.42,.16,.093)]
    def pleat(p,a,t):
        x,y,z=p
        v=max(0,cos(a))
        r=1+(.021+.012*cos(t*23))*sin(a*16+t*4)+.008*sin(a*32+t*9)
        return x*r, y+(r-1)*.082*cos(a)-.009*v*sin(a*3)**2*t, z-(.022*v**8+.011*(1-v))*t**20
    lathe('Bodice','Dress',dress,'Gown',n=104,detail=4,deform=pleat)
    for j in range(3):
        for s in (-1,1):
            points=[(0,-.348,1.028-j*.006),(s*.042,-.351,1.035-j*.005),
                    (s*.072,-.36,1.048-j*.004),(s*.082,-.382,1.071-j*.003)]
            tube('Strand','Gold',points,.0008,'Gown',n=6,steps=4)
            for k,p in enumerate(spline(points,7)):
                if s>0 or k:
                    ball('Necklace','Pearl',p,(.0025-.00029*j,)*3,'Gown',n=7,rings=5)
    tube('PendantChain','Gold',[(0,-.346,1.02),(0,-.32,.997)],.00069,'Gown')
    ball('Pendant','Gem',(0,-.319,.999),(.0074,.005,.011),'Gown')
    for s in (-1,1):
        path=[(s*.018,-.303,.965),(s*.074,-.336,.991),(s*.117,-.362,1.024),
              (s*.114,-.425,1.071),(s*.119,-.476,1.031),(s*.098,-.501,.986),(0,-.519,.953)]
        tube('Strap','Gauze',path,[.032,.027,.019,.015,.016,.02,.032],'Gown',n=14,steps=5,flat=.24)
        for j in range(3):
            points=[(s*.013,-.313,.985-.009*j),(s*.066,-.319,.993-.012*j),
                    (s*.124,-.364,1.008-.014*j),(s*.154,-.42,1.003-.012*j),
                    (s*.127,-.474,.995-.011*j),(s*.053,-.503,.975-.008*j),(0,-.513,.966-.006*j)]
            tube('Drape','Gauze',points,[.012,.013,.015,.015,.017,.013,.008],'Gown',n=12,steps=4,flat=.46,ref=(0,0,1))
            tube('DrapeEdge','Pearl',[(x,y-.003,z+.01) for x,y,z in points],.00124,'Gown',n=6,steps=4)
        for j in range(4):
            points=[(s*.088,-.37,.797+j*.008),(s*.038,-.324,.816+j*.011),
                    (-s*.065,-.307,.863+j*.014),(-s*.127,-.339,.892+j*.018)]
            tube('FoldTrim','Gauze',points,[.001,.002,.0025,.0001],'Gown',steps=5,n=7)
    lathe('Sash','Silk',[(.742,0,-.455,.121,.104),(.75,0,-.452,.118,.099),
                          (.785,0,-.439,.111,.094),(.793,0,-.435,.114,.096)],'Gown',n=48)
    for z,y in [(.746,-.454),(.79,-.437)]:
        hoop('SashTrim','Gold',(0,y,z),(.122,.105) if z<.76 else (.115,.097),.0019,'Gown')
    # A fitted jacket over a high collar. These parts are switched as one outfit.
    lathe('Jacket','Suit',[(.538,0,-.468,.18,.136),(.667,0,-.472,.16,.115),
          (.75,0,-.456,.128,.10),(.84,0,-.435,.142,.105),(.955,0,-.422,.172,.113),
          (1.036,0,-.425,.182,.106),(1.068,0,-.423,.162,.088),(1.091,0,-.402,.064,.064)],
          'Tux',n=60,detail=3,shape=.88)
    lathe('Collar','Shirt',[(1.04,0,-.406,.092,.084),(1.088,0,-.399,.061,.058),
                              (1.128,0,-.393,.051,.052)],'Tux',n=40)
    for s in (-1,1):
        tube('Lapel','Lapels',[(s*.062,-.402,1.094),(s*.086,-.35,1.04),
                               (s*.059,-.316,.96),(0,-.329,.85)],[.038,.04,.027,.004],
             'Tux',n=10,steps=5,flat=.22)
        ball('Bow','Suit',(s*.026,-.332,1.06),(.031,.013,.021),'Tux',shape=.64)
    ball('Tie','Lapels',(0,-.324,1.062),(.013,)*3,'Tux')
    for z in (.84,.78,.72):
        ball('Button','Gold',(0,-.333-(.84-z)*.38,z),(.005,)*3,'Tux',n=10,rings=6)


def skirt():
    group('Skirts',parent='Performer')
    group('Trouser',parent='Performer')
    def folds(p,a,t):
        x,y,z=p
        dr=(.63*sin(19*a+.6*sin(3*z))+.28*cos(28*a+6*z)+.10*sin(42*a-9*z))
        depth = (.021+.013*cos(3*a))*(1-t)**.55
        side=(1-cos(a))*.5
        return (x+dr*depth*sin(a),y+dr*depth*cos(a),
                z+.017*(1-t)*sin(6*a)+.026*max(0,cos(a))*(1-t)**6+.005*dr)
    profile=[(.03,0,-.275,.425,.305),(.054,0,-.278,.43,.30),(.13,0,-.281,.364,.26),
             (.276,0,-.274,.298,.218),(.408,0,-.284,.26,.210),(.485,0,-.302,.244,.237),
             (.536,0,-.321,.23,.253),(.574,0,-.351,.215,.247),(.596,0,-.373,.20,.222),
             (.628,0,-.439,.174,.159),(.676,0,-.468,.145,.126),(.722,0,-.46,.122,.101),
             (.751,0,-.452,.11,.094)]
    lathe('Skirt','Dress',profile,'Skirts',n=144,detail=4,deform=folds,shape=.9)
    for j in range(2):
        z,x,y,rx,ry=profile[j]
        pts=[folds((x+rx*signedpow(sin(a),.9),y+ry*signedpow(cos(a),.9),z),a,j*.021)
             for a in [k*TAU/180 for k in range(181)]]
        tube('Hem','Pearl',pts,.0021,'Skirts',n=6)
    for s in (-1,1):
        tube('LegCloth','Suit',[(s*.069,-.494,.566),(s*.093,-.35,.55),(s*.095,-.17,.536),
                                 (s*.094,-.137,.506),(s*.09,-.122,.386),(s*.083,-.123,.191),(s*.083,-.12,.091)],
             [.097,.093,.077,.073,.064,.053,.051],'Trouser',n=24,steps=4)
        ball('Shoe','Shoes',(s*.083,-.079,.062),(.055,.132,.054),'Performer',tilt=(.27,0,0),shape=.82)
        ball('Heel','Shoes',(s*.083,-.171,.032),(.035,.035,.029),'Performer',shape=.5)


def build():
    complexion()
    group('Performer')
    bodice()
    skirt()
    head()
    style_hair()
