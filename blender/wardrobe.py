"""Concert dress / dinner jacket and a seated lower-body pose."""
from form import *
from mathutils.bvhtree import BVHTree


def surface(name):
    vertices,faces,_=next(data for key,data in batches.items() if key[0]==name)
    tree=BVHTree.FromPolygons(vertices,faces)
    def front(x,z):
        hit=tree.ray_cast((x,.12,z),(0,-1,0))[0]
        if hit is None:
            raise ValueError((name,x,z))
        return hit.y
    return front


def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)


def wardrobe():
    for c in [('Skin','dca080',0,.53),('Nail','d99b8f',0,.31),('Pearl','eedec5',.22,.21),
              ('Dress','141b24',0,.48),('Satin','252832',.04,.29),('Braid','423b35',.17,.37),
              ('Suit','191b21',0,.56), ('Lapels','161616',.06,.275),('Shirt','ece4da',0,.72),
              ('Shoes','141112',.07,.23), ('Sole','0e0c0c',0,.48)]:
        mat(*c)
    group('Pelvis',(0,-.478,.56),'Performer')
    group('Chest',(0,.478,-.56),'Pelvis')
    for name in ('Tux','Gown'):
        group(name,parent='Chest')
    for name in ('Skirts','Trouser','Feet'):
        group(name,parent='Performer')


def bodice():
    profile=[(.573,0,-.461,.158,.126),(.636,0,-.462,.155,.112),
             (.714,0,-.457,.124,.095),(.752,0,-.45,.112,.093),
             (.772,0,-.448,.11,.090),(.792,0,-.44,.111,.092),
             (.843,0,-.426,.121,.103),(.901,0,-.41,.135,.121),
             (.932,0,-.404,.144,.124),(.963,0,-.409,.152,.117),
             (1.003,0,-.418,.157,.106),(1.043,0,-.425,.164,.094),
             (1.071,0,-.433,.157,.082),(1.084,0,-.433,.137,.071),
             (1.096,0,-.43,.109,.06),(1.108,0,-.424,.075,.062),
             (1.112,0,-.421,.066,.059),(1.115,0,-.421,.064,.057),
             (1.118,0,-.421,.062,.055),(1.118,0,-.421,.057,.052)]
    def folds(p,a,t):
        x,y,z=p
        c=cos(a)
        f=(.0036*sin(15*a-8*t)+.0014*sin(31*a+4*t)+.0012*sin(52*a-6*t))
        f*=.14+.55*exp(-((z-.833)/.045)**2)+.52*exp(-((z-.722)/.054)**2)
        # Cloth tension fans out from the fastened waistband and underarm.
        arm=exp(-((abs(sin(a))-.95)/.28)**2)
        wave=z-.87-.11*(abs(sin(a))-.83)+.022*sin(2*a)
        f+=arm*.00335*exp(-(wave/.077)**2)*(cos(wave*168)+.34*sin(wave*260))
        f+=.0024*cos(12*a+72*z)*exp(-((z-.81)/.041)**2)
        x+=f*sin(a); y+=f*c
        # Fine diagonal gathers run out from the side seam and neckline.
        gather=.0037*exp(-((z-.871)/.087)**2)*max(0,c)
        y+=gather*(sin(138*z-8*a+1.37*sin(5*a))+.53*cos(162*z+12*a))
        y+=.0065*sin(a*3)**2*max(0,c)*exp(-((z-.927)/.051)**2)
        z-=.016*abs(sin(a))**3*ease((t-.64)/.15)*(1-ease((t-.85)/.13))
        return x,y,z
    n=112
    lathe('Bodice','Dress',profile,'Gown',n=n,deform=folds,detail=5,shape=.91)
    # Fitted belt with a fabric clasp and folded edges.
    lathe('Belt','Satin',[(.748,0,-.45,.12,.106),(.752,0,-.448,.118,.1),
          (.779,0,-.445,.114,.098),(.789,0,-.441,.118,.10)],'Gown',n=88,detail=3)
    for z,y,x,rad in [(.749,-.45,.12,.102),(.787,-.441,.118,.101)]:
        hoop('Piping','Braid',(0,y,z),(x,rad),.00091,'Gown',n=88)
    # Gold and pearl pendant. Fit each link to the folded garment.
    front=surface('Bodice')
    for s in (-1,1):
        points=[]
        for k in range(60):
            t=k/59
            x=s*(.058*t+.008*sin(t*pi))
            z=1.007+.099*t**1.37
            points.append((x,front(x,z)+.00076,z))
        points.append((s*.057,-.401,1.111))
        points.append((s*.049,-.421,1.112))
        tube('Chain','Gold',points,.00052,'Gown',n=7)
    y=front(0,1.001)
    ball('Cabochon','Gold',(0,y+.0021,1.001),(.0057,.003,.008),'Gown',n=14)
    ball('Pendant','Pearl',(0,y+.004,1.001),(.0045,.003,.006),'Gown',n=14)


def jacket():
    def tailor(p,a,t):
        x,y,z=p
        crease=(.0052*sin(a*12+t*24)+.0023*cos(a*20-t*27))*(.18+.82*exp(-((z-.756)/.096)**2))
        return x+sin(a)*crease, y+cos(a)*crease, z-.014*abs(sin(a))**3*(1-ease((z-1.063)/.04))
    jacket=[(.541,0,-.463,.194,.154),(.655,0,-.478,.168,.13),(.768,0,-.46,.144,.127),
            (.821,0,-.446,.147,.124),(.91,0,-.424,.171,.127),(.956,0,-.42,.186,.119),
            (1.025,0,-.427,.193,.108),(1.069,0,-.438,.191,.10),
            (1.086,0,-.435,.154,.086),(1.097,0,-.429,.115,.075),
            (1.107,0,-.426,.088,.073),(1.113,0,-.425,.079,.069)]
    lathe('Jacket','Suit',jacket,'Tux',n=92,detail=5,shape=.87,deform=tailor)
    lathe('Collar','Shirt',[(1.063,0,-.418,.088,.071),(1.09,0,-.418,.078,.066),
              (1.107,0,-.421,.071,.064),(1.129,0,-.421,.065,.062),
              (1.132,0,-.421,.064,.060),(1.132,0,-.421,.061,.057)],'Tux',n=82,detail=3)
    # White dress shirt and lapels fitted to the chest instead of rigid tubes.
    front=surface('Jacket')
    bib=spline([(.828,.009),(.902,.033),(.958,.057),
                (1.018,.069),(1.057,.065),(1.086,.049),(1.108,.041),(1.112,.036)],7)
    for z,w in bib[6::5]:
        if z>1.041:continue
        ball('Stud','Lapels',(0,front(0,z)+.0036,z),(.0036,.0022,.0036),'Tux',n=12,rings=7)
    vs=[(x*w,front(x*w,z)+.0031+.00040*cos(x*w*870),z) for z,w in bib for x in [k/40-1 for k in range(81)]]
    mesh('Shirtfront','Shirt',vs,grid_faces(81,len(bib),loop=False,reverse=True),parent='Tux')
    for s in (-1,1):
        pts=spline([(0,-.325,.821,.012),(.035,-.292,.91,.047),(.07,-.303,1.011,.055),
                    (.071,-.341,1.058,.046),(.052,-.345,1.086,.036),(.034,-.353,1.106,.03)],10)
        vs=[]
        line=[]
        for x,y,z,w in pts:
            for k in range(11):
                t=k/10
                a=(x+(t-.22)*w)*s
                b=z+.006*t
                c=front(a,b)+.0035+.004*(1-t)+.004*sin(pi*t)
                p=(a,c,b)
                vs.append(p)
                if not k:line.append(p)
        mesh('Lapel','Lapels',vs,grid_faces(11,len(pts),loop=False,reverse=s>0),parent='Tux')
        tube('PipingBow','Lapels',line,.00083,'Tux',n=6)
        ball('Bow','Lapels',(s*.027,-.322,1.068),(.033,.014,.021),'Tux',shape=.66,tilt=(-.25,0,s*.13))
    ball('Knot','Lapels',(0,-.314,1.069),(.014,.014,.015),'Tux',shape=.78)
    for z in (.822,.749,.663):
        ball('Button','Lapels',(0,front(0,z)+.002,z),(.007,.004,.007),'Tux',n=14,rings=7)


def lap():
    rows=[(.013,0,-.232,.391,.373),(.037,0,-.236,.387,.374),(.128,0,-.218,.307,.294),
          (.274,0,-.211,.259,.208),(.40,0,-.248,.231,.192),(.479,0,-.272,.232,.237),
          (.542,0,-.307,.226,.266),(.57,0,-.331,.203,.252),(.598,0,-.35,.19,.237),
          (.617,0,-.377,.177,.205),(.636,0,-.431,.163,.151),(.67,0,-.464,.151,.124),
          (.716,0,-.456,.132,.109),(.747,0,-.45,.119,.102),(.775,0,-.447,.112,.095)]
    def drape(p,a,t):
        x,y,z=p
        phase=15*a+2.85*sin(3*a-t*7)+6.2*t
        hem=1-ease((z-.027)/.1)
        wave=.61*sin(phase)+.29*sin(2*phase+.9)+.13*cos(3*phase-.37)
        wave+=.63*cos(9*a-5*t)+.135*cos(27*a+8*t+sin(t*5))
        depth=(.0022+.019*(1-t)**2.2)*(.68+.27*cos(5*a+2*t))
        lap=exp(-((z-.586)/.067)**2)*max(0,cos(a))
        depth+=.0055*lap
        wave+=.49*sin(92*z+3*a+cos(a*9))*exp(-((z-.614)/.056)**2)
        z+=depth*wave*(.16+.66*lap)-.021*lap*cos(6*a)
        return x+depth*wave*sin(a), y+depth*wave*cos(a), z+hem*.011*sin(5*a+.2)
    lathe('Skirt','Dress',rows,'Skirts',n=177,detail=4,deform=drape,shape=.87)
    for s in (-1,1):
        tube('LegCloth','Suit',[(s*.068,-.474,.558),(s*.094,-.344,.549),(s*.10,-.161,.516),
             (s*.103,-.112,.504),(s*.097,-.095,.391),(s*.091,-.155,.16),(s*.082,-.189,.086)],
             [.099,.095,.073,.072,.067,.049,.055],'Trouser',n=28,steps=6)
        name='Ankle'+('R' if s>0 else 'L')
        pivot=group(name,(.062 if s>0 else -.113,-.201 if s>0 else -.218,.057 if s>0 else .046),'Feet')
        pivot.rotation_euler.x=.49 if s>0 else .012
        ball('Oxford'+name,'Shoes',(0,.091,.019),(.052,.147,.046),name,n=28,rings=16,shape=.83)
        ball('Sole'+name,'Sole',(0,.09,-.013),(.053,.148,.0095),name,n=26,rings=10,shape=.66)
        ball('Heel'+name,'Sole',(0,-.008,-.027),(.039,.041,.017),name,n=18,rings=9,shape=.49)


def build():
    wardrobe()
    bodice()
    jacket()
    lap()
