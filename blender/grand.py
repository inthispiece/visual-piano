"""Concert grand, including individual notched naturals and a raised, hinged lid."""
from form import *

UNIT = .0235
KEYTOP = .740
HINGE = .258
SHARPS = {1:-.0016, 3:.0016, 6:-.0022, 8:0., 10:.0022}


def key_table():
    result = []
    w = 0
    for pitch in range(21,109):
        b = pitch%12 in SHARPS
        x = (w-26)*UNIT + (SHARPS[pitch%12] if b else UNIT/2)
        result.append(dict(pitch=pitch,x=round(x,6),black=b,
                           top=KEYTOP+(.0127 if b else 0),pivot=HINGE,
                           front=.049 if b else .0, angle=.035 if b else .040))
        w += int(not b)
    return result


def keyboard():
    keys = key_table()
    group('Keyboard',parent='Grand')
    for i,key in enumerate(keys):
        x,b,top = key['x'],key['black'],key['top']
        name = f"Key_{key['pitch']}"
        pos = (x,HINGE,top)
        if b:
            # Slight taper, rounded corners and a slanted front on the accidental.
            profile = [(-.03,.0059,.0489),(-.012,.0059,.049),(-.0013,.00515,.052), (0,.0049,.053)]
            vs = [(v,y-HINGE,z) for z,r,f in profile for v,y in ((-r,f),(r,f),(r,.165),(-r,.165))]
            mesh(name,'Ebony',vs,grid_faces(4,4,caps=True),False,.00055,'Keyboard',pos)
        else:
            r = UNIT/2-.00038
            l1,h1 = -r,r
            points=[(-r,0),(r,0)]
            if i<87 and keys[i+1]['black']:
                h1=keys[i+1]['x']-x-.00634
                points += [(r,.0477),(h1,.0477)]
            if i and keys[i-1]['black']:
                l1=keys[i-1]['x']-x+.00634
            points += [(h1,.166),(l1,.166)]
            if l1 != -r:
                points += [(l1,.0477),(-r,.0477)]
            extrude(name,'Ivory',[(u,v-HINGE) for u,v in points],-.026,0,.00047,'Keyboard',pos)
    box('Keybed','Lacquer',(0,.159,.669),(1.439,.357,.066),.005,'Grand')
    box('Keyslot','Felt',(0,.08,.703),(1.25,.16,.006),.0008,'Grand')
    box('KeyBeam','Lacquer',(0,-.009,.696),(1.405,.011,.021),.002,'Grand')
    box('KeyTrim','Gold',(0,-.015,.689),(1.41,.0018,.0026),.0005,'Grand')
    box('Fallboard','Lacquer',(0,.178,.822),(1.353,.041,.188),.007,'Grand')
    box('Lip','Lacquer',(0,.16,.909),(1.348,.025,.026),.005,'Grand')
    for z in (.777,.893):
        box('Inlay','Gold',(0,.157,z),(1.324,.0017,.0016),.00045,'Grand')
    box('Felt','Red',(0,.154,.754),(1.254,.006,.008),.001,'Grand')
    for s in (-1,1):
        box('Cheek','Lacquer',(s*.642,.085,.738),(.06,.178,.077),.0035,'Grand')
        box('CheekBead','Gold',(s*.618,.082,.777),(.002,.153,.0014),.0004,'Grand')
        # S-shaped cheeks on either side of the keyboard.
        profile = [(-.016,.678),(-.016,.768),(.003,.788),(.024,.791),(.062,.798),
                   (.097,.832),(.122,.887),(.155,.924),(.192,.938),(.29,.939),(.29,.678)]
        vs = [(s*.694+u,y,z) for u in (-.024,.024) for y,z in profile]
        mesh('Arms','Lacquer',vs,grid_faces(len(profile),2,caps=True,reverse=True),False,.004,'Grand')
        tube('Fittings','Gold',[(s*.672,.059,.803),(s*.672,.105,.854),(s*.672,.151,.923)],.0017,'Grand',steps=3)
    # Tiny lyre emblem and fallboard logotype.
    for s in (-1,1):
        tube('Lyre','Gold',[(0,.154,.844),(s*.011,.154,.85),(s*.009,.154,.862),(s*.012,.154,.865)],.00115,'Grand',steps=4)
    for v in range(-2,3):
        tube('Lyre','Gold',[(v*.003,.154,.848),(v*.003,.154,.86)],.00048,'Grand',n=6)
    tube('Lyre','Gold',[(-.01,.154,.86),(.01,.154,.86)],.0009,'Grand')
    font = bpy.data.curves.new('Mark','FONT')
    font.body='P I A N O R A'
    font.size=.027
    font.align_x='CENTER'
    font.extrude=.00035
    font.bevel_depth=.00010
    font.bevel_resolution=1
    font.materials.append(M['Gold'])
    word = link(bpy.data.objects.new('Pianora',font),'Grand')
    word.location=(0,.155,.812)
    word.rotation_euler.x=radians(90)


def cabinet():
    # Side wall extends straight along bass strings and curves around the treble.
    profile = [(-.718,.242),(-.718,1.68),(-.696,1.855),(-.608,1.989),(-.446,2.063),
               (-.263,2.061),(-.095,1.980),(.006,1.812),(.135,1.496),(.248,1.323),
               (.421,1.217),(.565,1.151),(.671,1.048),(.718,.870),(.718,.242)]
    curve = profile[:1]+spline(profile[1:-1],7)+profile[-1:]
    # Keep the two ends straight at the flange.
    def offset(f):
        return [(x*f, .242+(y-.242)*f) for x,y in curve]
    def rim(name,mat,z0,z1,f,g,bevel,parent='Grand'):
        outer, inner = offset(f),offset(g)
        p=outer+inner[::-1]
        extrude(name,mat,p,z0,z1,bevel,parent)
    extrude('Cabinet','Lacquer',curve,.621,.706,.005,'Grand')
    extrude('Maple','Soundboard',offset(.97),.708,.751,.002,'Grand')
    rim('Rim','Lacquer',.641,.939,1,.935,.003)
    rim('RimDetail','Gold',.653,.657,1.0008,.984,.0006)
    rim('RimDetail','Gold',.919,.922,1.0008,.984,.0006)
    rim('Lining','Mahogany',.764,.935,.936,.911,.002)
    rim('RimCap','Gold',.937,.940,.96,.944,.0007)
    box('Front','Lacquer',(0,.246,.82),(1.437,.104,.237),.003,'Grand')
    box('Header','Lacquer',(0,.271,.954),(1.46,.182,.029),.004,'Grand')
    box('Hinge','Gold',(0,.18,.945),(1.46,.004,.004),.0007,'Grand')
    # Each short hinge leaf has a barrel, alternating knuckles and screws.
    for x in (-.563,-.253,.253,.563):
        box('Flaps','Gold',(x,.1835,.9445),(.114,.0038,.026),.00085,'Grand')
        for k in range(5):
            a=x-.057+.0228*k
            tube('Barrels','Gold',[(a,.18,.945),(a+.0222,.18,.945)],.0045,'Grand',n=12,ref=(0,0,1))
        for side in (-1,1):
            u=x+.042*side
            ball('PinsLid','Brass',(u,.181,.936),(.00265,.001,.00265),'Grand',n=10,rings=6)
            tube('Slots','Ebony',[(u-.002,.180,.936),(u+.002,.180,.936)],.00025,'Grand',n=4)
    # Lid local origin on the bass edge.
    lid = group('Lid',(-.72,.36,.962),'Grand')
    lid.rotation_euler.y=radians(-28)
    lidpoly = [(x+.72,y-.36 if y>.36 else 0) for x,y in offset(1.016)]
    extrude('LidPanel','Lacquer',lidpoly,0,.032,.005,'Lid')
    extrude('LidFillet','Gold',lidpoly,.006,.008,.0004,'Lid')
    box('Fold','Lacquer',(.724,.085,.051),(1.46,.163,.024),.004,'Lid')
    tube('FoldHinge','Gold',[(0,.001,.037),(1.447,.001,.037)],.004,'Lid',n=12)
    for u in (.16,.57,1.04,1.33):
        box('Clasp','Gold',(u,.026,.063),(.05,.041,.002),.0005,'Lid')
    for y in (.44,.87,1.52):
        tube('Clamps','Gold',[(-.719,y,.959),(-.719,y+.085,.959)],.006,'Grand')
        box('Locks','Gold',(-.719,y+.042,.935),(.005,.064,.035),.001,'Grand')
    a,b = (.656,.536,.907),(.243,.752,1.471)
    tube('Prop','Lacquer',[a,b],[.014,.0105],'Grand',n=14)
    for t in (0,.91,.96):
        tube('Ferrule','Gold',[V(a).lerp(V(b),t),V(a).lerp(V(b),t+.035)],.014,'Grand',n=12)
    # Cast harp, crossing bass strings, tuning pins and dampers.
    rim('PlateRim','Brass',.782,.81,.906,.832,.003)
    box('PinBlock','Brass',(0,.414,.808),(1.29,.161,.036),.004,'Grand')
    for x,tx,y in [(-.578,-.518,1.886),(-.337,-.29,1.914),(-.023,-.205,1.819),
                   (.266,.004,1.474),(.572,.431,1.116)]:
        tube('Ribs','Brass',[(x,.396,.828),(tx,y,.807)],[.023,.017],'Grand',n=10)
    # Raised cast plate bolts, recessed bosses and a curved hardwood
    # bridge under the bass and treble unions.
    for x,y in [(-.578,.396),(-.337,.396),(-.023,.396),(.266,.396),(.572,.396),
                (-.51,1.834),(-.29,1.895),(-.209,1.772),(.014,1.43),(.423,1.11)]:
        z=.844 if y<.5 else .816
        tube('Boss','Brass',[(x,y,z-.029),(x,y,z),(x,y,z+.014)],[.035,.032,.019],'Grand',n=24)
        tube('Washers','Gold',[(x,y,z+.014),(x,y,z+.017)],.016,'Grand',n=20)
        tube('Hex','Wire',[(x,y,z+.017),(x,y,z+.025)],.01,'Grand',n=6)
        tube('Tenon','Brass',[(x,y,z+.025),(x,y,z+.027)],.004,'Grand',n=12)
    for low in (True,False):
        line=[]
        for j in range(0 if low else 23,23 if low else 88):
            t=j/87
            line.append(((t-.5)*1.205+(.284 if low else -.107),
                        1.835-.91*t-.13*t*t-(0 if low else .072),.806 if low else .784))
        tube('Bridge','Mahogany',line,.025,'Grand',n=16,ref=(0,0,1))
        tube('Crown','Red',[(x,y,z+.023) for x,y,z in line],.004,'Grand',n=10,ref=(0,0,1))
    for j in range(88):
        t=j/87
        x=(t-.5)*1.205
        q=1.835-.91*t-.13*t*t
        bass=j<23
        tx=x+(.284 if bass else -.107)
        if not bass:
            q-=.072
        y=.4+(.03 if j%2==1 else 0)
        multiple=1 if j<9 else 2 if j<31 else 3
        for k in range(multiple):
            h=(k-.5*(multiple-1))*.00315
            offset=.019*(k-.5*(multiple-1))
            z=.84 if bass else .818
            tube('Bass' if bass else 'Treble', 'Copper' if bass else 'Wire',
                 [(x+h,y+offset,.845),(x+h,.55,z),(tx+h,q,z-.006)], .0012 if bass else .00046,'Grand',n=5)
            tube('Pegs','Wire',[(x+h,y+offset,.826),(x+h,y+offset,.849),(x+h,y+offset,.854)],
                 [.0033,.0033,.0022],'Grand',n=8)
            tube('Winding','Copper',[(x+h,y+offset,.837),(x+h,y+offset,.845)],.00366,'Grand',n=8)
            tube('Hitch','Gold',[(tx+h,q,z-.012),(tx+h,q,z-.002)],.00156,'Grand',n=6)
        if j<65:
            dh=.862 if bass else .852
            box('Damper','Ebony',(x,.539,dh),(.011,.06,.02),.0013,'Grand')
            box('DamperFelt','Felt',(x,.539,dh-.013),(.009,.058,.01),.0006,'Grand')
    box('Rail','Red',(0,.47,.839),(1.25,.014,.009),.001,'Grand')


def hardware():
    for x,y in ((-.607,.198),(.607,.198),(-.36,1.837)):
        # Square tapered legs, polished brass shoes and twin casters.
        def tapered(name,material,rows,bevel):
            vs = [(x+dx*r,y+dy*r,z) for z,r in rows for dx,dy in ((-1,-1),(1,-1),(1,1),(-1,1))]
            mesh(name,material,vs,grid_faces(4,len(rows),caps=True),False,bevel,'Grand')
        tapered('Legs','Lacquer',[(.115,.034),(.526,.056),(.548,.056),(.564,.066),(.63,.066)],.004)
        tapered('Cuffs','Gold',[(.085,.035),(.126,.036)],.002)
        tapered('Brackets','Lacquer',[(.577,.083),(.632,.083)],.005)
        for z,r in ((.135,.035),(.538,.057),(.566,.068)):
            tapered('Beading','Gold',[(z,r),(z+.004,r)],.0008)
        tube('Fork','Gold',[(x,y,.044),(x,y,.095)],.019,'Grand')
        for s in (-1,1):
            tube('Castors','Brass',[(x+s*.012,y,.042),(x+s*.034,y,.042)],.04,'Grand',n=20,ref=(0,0,1))
            hoop('Tyre','Ebony',(x+s*.023,y,.042),(.038,.038),.004,'Grand',n=20,axis='X')
    for s in (-1,1):
        box('LyreSupports','Lacquer',(s*.055,.135,.386),(.039,.065,.472),.004,'Grand')
        tube('PedalBraces','Gold',[(s*.075,.14,.181),(s*.216,.446,.621)],.005,'Grand')
    box('PedalBox','Lacquer',(0,.14,.136),(.211,.122,.129),.007,'Grand')
    box('PedalTrim','Gold',(0,.14,.099),(.213,.124,.005),.001,'Grand')
    for i in (-1,0,1):
        tube('Rods','Gold',[(i*.026,.132,.188),(i*.03,.132,.643)],.004,'Grand')
        box('Socket','Ebony',(i*.057,.078,.141),(.041,.006,.06),.002,'Grand')
        ped=group('Pedal'+str(i+1),(i*.057,.124,.132),'Grand')
        tube('PedalBar'+str(i+1),'Gold',[(0,0,0),(0,-.121,-.024),(0,-.147,-.025)],[.011,.012,.009],ped.name,n=12,steps=3,flat=.68)
        ball('PedalFoot'+str(i+1),'Gold',(0,-.156,-.024),(.02,.049,.009),ped.name,n=18)
    for x in (-.242,.242):
        for y in (-.617,-.367):
            box('BenchLegs','Lacquer',(x,y,.194),(.044,.044,.381),.004,'Grand')
            box('BenchShoes','Gold',(x,y,.022),(.046,.046,.04),.003,'Grand')
        tube('Knob','Lacquer',[(x,-.49,.382),(1.327*x,-.49,.382)],.024,'Grand',n=22,ref=(0,0,1))
        tube('KnobRim','Gold',[(1.314*x,-.49,.382),(1.337*x,-.49,.382)],.025,'Grand',n=22,ref=(0,0,1))
    box('BenchFrame','Lacquer',(0,-.492,.383),(.577,.355,.074),.01,'Grand')
    box('BenchEdge','Gold',(0,-.492,.41),(.581,.36,.005),.001,'Grand')
    cushion()


def cushion():
    # A single continuous upholstered panel. At each tuft there is a
    # depression with four fine radial folds and a sewn leather button.
    cx,cy=.308,.197
    n,m=112,72
    vs=[]
    for j in range(m+1):
        for i in range(n+1):
            x=(i/n*2-1)*cx
            y=(j/m*2-1)*cy
            u=max(0,abs(x)-cx+.028)
            v=max(0,abs(y)-cy+.028)
            corner=max(0,(u+v-.027)*.27)
            x-=(1 if x>=0 else -1)*corner
            y-=(1 if y>=0 else -1)*corner
            a=x-.083*round(x/.083)
            b=y-.088*(round(y/.088-.5)+.5)
            d=a*a+b*b
            fold=exp(-((abs(a)-abs(b))/.0036)**2)
            relief=.016*exp(-d/.00033)+.0041*fold*exp(-d/.0011)
            shadow=exp(-((x/.19)**4+(y/.167)**4))
            hem=(1-.72*ease(max(u,v)/.028))
            z=.505-.005*shadow-.018*(max(u,v)/.028)**2-hem*relief
            vs.append((x,y-.492,z))
    faces=grid_faces(n+1,m+1,loop=False)
    edge=list(range(n))+[j*(n+1)+n for j in range(m)]+list(range((m+1)*(n+1)-1,m*(n+1),-1))
    edge+=[j*(n+1) for j in range(m,0,-1)]
    prev=edge
    for s,z in [(1.012,.477),(1.014,.45),(1.011,.425),(.987,.416),(.906,.415)]:
        row=[]
        for k in edge:
            x,y,_=vs[k]
            row.append(len(vs))
            vs.append((x*s,(y+.492)*s-.492,z))
        for j,u in enumerate(prev):
            faces.append((u,prev[j-1],row[j-1],row[j]))
        if z==.477:
            path=[vs[k] for k in row]
            tube('Welt','Leather',path+path[:1],.0026,'Grand',n=7,ref=(0,0,1))
        prev=row
    faces.append(tuple(prev[::-1]))
    mesh('BenchSeat','Leather',vs,faces,parent='Grand')
    for j in range(7):
        for k in range(4):
            x=(j-3)*.083
            y=(k-1.5)*.088
            z=.489-.005*exp(-((x/.19)**4+(y/.167)**4))
            ball('Buttons','Leather',(x,y-.492,z),(.0085,.0085,.0051),'Grand',n=14,rings=7)


def ease(x):
    x=min(1,max(0,x))
    return x*x*(3-2*x)


def build():
    group('Grand')
    for args in [('Lacquer','131322',.32,.15),('Leather','251e1c',.01,.42),('Ebony','191723',.08,.26),
                 ('Ivory','fff9ee',.02,.31),('Gold','edbe6d',.78,.22),('Brass','cd8e3d',.6,.36),
                 ('Soundboard','c58953',.03,.64),('Felt','1e121c'),('Mahogany','632a20',.2,.3),
                 ('Copper','cd6738',.73,.3),('Wire','eae3dc',.7,.22),('Red','b1263d',.02,.77)]:
        mat(*args)
    keyboard()
    cabinet()
    hardware()
