"""Flow-aligned swept hair with a fitted scalp, fine fibres and flyaways.
The coordinate along each guide is also the strand direction in the UV map.
"""
from form import *
from math import acos


def ease(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)


def groom(head):
    i,root,rng=head.i,head.root,head.rng
    fibre=f'Hair{i}'
    accent=f'Fly{i}'
    male=i==1
    sx,sy,sz=[(1,1,1),(1.037,1.097,1.07),(.973,1.006,.99)][i]
    center=V((0,-.0005,.049*sz))
    # Parameterise the scalp with circles around a fore-aft axis so the
    # fibres travel from the hairline to the occiput, around the ears.
    line=[(0,.512),(.20,.543),(.38,.549),(.6,.59),(.80,.744),(.94,.931),
          (1.06,1.015),(1.168,1.049),(1.274,1.141),(1.367,1.232),
          (1.477,1.32),(1.50,1.375),(1.535,1.73),(1.59,1.83),
          (1.71,1.963),(2.05,1.98),(2.33,1.983),(2.68,1.923),(pi,1.928)]
    def flow(a,t,detail=0):
        width=acos(max(-1,min(1,cos(a))))
        theta=0
        for (x1,y1),(x2,y2) in zip(line,line[1:]):
            if x1<=width<=x2:
                theta=mix(y1,y2,(width-x1)/(x2-x1))
                break
        if male:
            theta+=.026+.032*sin(7*a)-.15*ease((width-1.67)/.85)
            theta-=.087*exp(-((width-1.3)/.25)**2)
        theta+=.013*sin(17*a+.35)+.006*sin(53*a)+.011*sin(6*a+3)
        theta=mix(theta,pi-.0005,t)
        front=max(0,cos(a))
        along=sin(t*pi)
        split=(-.31,-.66,.08)[i]
        part=a-split
        swell=(.155 if male else .098)*sin(part*3.4)*front+.045*front*sin(9*a+t)
        b=a+along*(swell+(.26 if male else .015)*front+.027*sin(7*a+4*t))
        u=sin(theta)
        v=cos(theta)
        d=V((sx*.076*sin(b)*u,sy*.092*v,sz*(.097*cos(b)*u-.041*ease(-v))))
        length=d.length
        d.normalize()
        _,_,_,dist=head.skull.ray_cast(center,d)
        if not dist or dist<.046 or dist>.156:dist=length
        if abs(d.x)>.745 and d.z<.051:dist=min(length,dist)
        # Near the skin, follow the true silhouette. Further out, groom
        # away local fluctuations over the ear and temple.
        r=mix(dist,max(length,dist+.00075),ease(t/.115))
        crest=exp(-((theta-1.07)/.58)**2)*front
        peak=exp(-((part-.11)/.73)**2) if male else 1
        volume=(.0096 if not male else .005)*(.56+.49*front)
        volume+=crest*(.020*peak if male else .005)+.006*ease(t*2)
        volume*=1-.52*exp(-(part/.053)**2)*(1-ease(t*2.3))
        relief=(.00068*sin(21*a+.7*cos(6*t))+.00054*sin(53*a+4*t)
                +.00023*sin(117*a)+.00026*sin(37*a+7*t))*(1-t)**.65
        thickness=mix(-.0014,.002+volume+relief+detail,ease(t/.092))
        return center+d*(r+thickness),d

    verts,uv=[],[]
    cols,rows=221,46
    for k in range(cols):
        a=TAU*k/(cols-1)-pi
        for j in range(rows):
            t=j/(rows-1)
            p,d=flow(a,t)
            verts.append(p)
            uv.append((a*.85,t*1.75))
    mesh(f'Roots{i}',fibre,verts,grid_faces(rows,cols,loop=False),parent=root,uv=uv)

    def wisp(points,normals,radius):
        vs=[]
        for j,(p,n) in enumerate(zip(points,normals)):
            tangent=(points[min(j+1,len(points)-1)]-points[max(j-1,0)]).normalized()
            side=n.cross(tangent).normalized()
            f=radius*(.12+.88*sin(pi*(j+.02)/len(points))**.42)
            vs.extend([p-side*f,p+side*f])
        mesh(f'Wisp{i}',accent,vs,grid_faces(2,len(points),loop=False),parent=root)

    for j in range(780):
        a=rng.uniform(-pi,pi)
        offset=rng.uniform(-.014,.014)
        lift=rng.uniform(.00051,.0029)
        loose=j%8==0
        if loose:lift+=rng.uniform(.001,.0038)
        length=rng.uniform(.29,.87)
        fuzz=rng.uniform(.000062,.000174)
        p,n=[],[]
        for k in range(16):
            t=k/15
            drift=(.028 if loose else .004)*sin(7*t+j)*t
            q,dir=flow(a+offset*t+drift,.004+length*t)
            q+=dir*(lift*sin(pi*t)**.57+.00039)
            p.append(q)
            n.append(dir)
        wisp(p,n,fuzz)

    # Short fine hair along the temples breaks up the hard cap boundary.
    for j in range(430):
        a=rng.uniform(-1.56,1.56)
        start=rng.uniform(-.018,.020)
        slope=rng.uniform(-.044,.038)+.036*sin(a)
        p,n=[],[]
        for k in range(7):
            t=k/6
            q,d=flow(a+t*slope,start+.102*t)
            p.append(q+d*(.00168*(1-t)+.00023))
            n.append(d)
        wisp(p,n,rng.uniform(.000046,.000119))

    # Edge wisps, with finer roots than the surface behind them.
    def lock(points,widths,h=.39,start=(1,0,0),steps=5,twist=0,amount=4):
        keys=spline([(*q,r) for q,r in zip(points,widths)],steps)
        p=[V((x*sx,y*sy,z*sz)) for x,y,z,r in keys]
        dirs=frames(p,start)
        vs,coords=[],[]
        length=0
        rnd=rng.random()
        n=12
        for k,(u,v) in enumerate(dirs):
            t=k/(len(p)-1)
            if k:length+=(p[k]-p[k-1]).length
            width=max(.000036,keys[k][3])
            for j in range(n+1):
                a=j*TAU/n
                b=a+twist*t
                height=1+.043*sin(4*a+2*t)+.026*sin(9*a+t+rnd)
                vs.append(p[k]+width*(u*cos(b)+v*(sin(b)*h*height)))
                coords.append((rnd+j/n*max(widths)*47,length*7))
        mesh(f'Locks{i}',fibre,vs,grid_faces(n+1,len(p),loop=False),parent=root,uv=coords)
        for _ in range(amount):
            a=rng.uniform(0,TAU)
            slope=rng.uniform(-.56,.56)
            loose=rng.uniform(.00087,.0038)
            q,normals=[],[]
            for j in range(0,len(p),2):
                t=j/(len(p)-1)
                b=a+(twist+slope)*t
                u,v=dirs[j]
                r=keys[j][3]+loose*sin(t*pi)
                n=u*cos(b)+v*h*sin(b)
                q.append(p[j]+r*n)
                normals.append(n.normalized())
            wisp(q,normals,rng.uniform(.00007,.00016))

    if male:
        # Fit the temples to the actual side of the head. Short hairs fan
        # down behind the hairline instead of a separate glued-on wedge.
        for s in (-1,1):
            for j in range(75):
                t=rng.random()
                u=.015+.015*t
                depth=rng.uniform(.018,.038)+.009*t
                p=[];normals=[]
                for k in range(10):
                    q=k/9
                    y=u+.006*(1-q)-.002*q+.00094*sin(j+q*3)
                    z=.066*(1-q)+depth*q
                    hit,n,_,_=head.skull.ray_cast((s*.154,y,z),(-s,0,0))
                    if hit is None:break
                    p.append(hit+n*(.00065+.00088*sin(q*pi)))
                    normals.append(n)
                if len(p)>2:
                    wisp(p,normals,rng.uniform(.000074,.000183))
        for j in range(6):
            t=j/5
            x=-.047+.011*t
            lock([(x,.073,.095),(x+.021,.087,.125+t*.008),
                  (.018+t*.02,.052,.149-.011*t),(.052+t*.01,.014,.129-.013*t),
                  (.068+.006*t,-.024,.092-.027*t)],
                 [.0001,.004,.008,.007,.00004],h=.27,start=(0,1,0),twist=.93,amount=9)
        return

    for s in (-1,1):
        # One loose curl on each side, with separate filaments. Keep the
        # roots embedded in the cap rather than starting on bare forehead.
        for j in range(3):
            t=j*.0018
            w=.00135-j*.00046
            lock([(s*.063,.038,.08),(s*(.072+t),.036,.063),
                  (s*(.076+t),.022,.043),(s*(.073+t),.016+.0015*j,.028),
                  (s*(.069+t),.019+.0023*j,.009),(s*(.065+t),.027+.0015*j,-.012),
                  (s*(.064+t),.027,-.033+j*.006+.007*s)],
                 [.0003,w,w*.86,w*.56,w*.41,w*.27,.000054],start=(0,1,0),h=.53,amount=7)

    # Sweep several arcs over the part with narrow ends instead of a
    # uniform radial comb. Subtle, intentionally asymmetric overlap.
    for j in range(10):
        t=j/9
        a=-.57+.052*j if not i else -.099+.047*j
        p,w=[],[]
        for k in range(9):
            d=k/8
            q,r=flow(a-(.36+.39*t)*sin(pi*d*.77),.024+d*(.53+.13*t))
            q+=(.0023*sin(pi*d)+.00041*cos(j*1.72)-.0014)*r
            p.append((q.x/sx,q.y/sy,q.z/sz))
            w.append(.00017+(.0032+.0043*t)*sin(pi*d)**.64)
        lock(p,w,h=.265,start=(1,0,0),steps=4,twist=.115,amount=7)

    if i==0:
        # Wrap the knot with a helicoid. The nested surfaces overlap with
        # continuous tangents, so it reads as coiled hair rather than ridges.
        ball('Roll','Brow0',(0,-.102,.004),(.049,.035,.046),root,n=35,rings=24)
        for arm in range(3):
            p,w=[],[]
            for k in range(24):
                t=k/23
                a=arm*TAU/3+t*TAU*1.13
                radius=.048-.045*ease((t-.36)/.64)
                p.append((radius*cos(a)*1.03,-.081-.056*ease(t*1.3),radius*sin(a)+.005))
                w.append(.003+.015*sin(t*pi)**.5)
            lock(p,w,h=.79,start=(0,1,0),steps=3,twist=2.1,amount=26)
        for s in (-1,1):
            lock([(s*.03,-.061,.102),(s*.033,-.089,.06),(s*.041,-.102,.029),
                  (s*.049,-.107,.005),(s*.038,-.109,-.033),(s*.002,-.123,-.042)],
                 [.002,.01,.014,.009,.009,.0005],h=.54,twist=.95,amount=8)
        for k in range(3):
            a=.33+k*.23
            ball('Pins','Pearl',(.054*cos(a),-.117,.007+.052*sin(a)),(.0027,)*3,root,n=12,rings=6)
    else:
        # Long waves are partially skinned to the shoulders in the player.
        for k in range(24):
            x=(k/23*2-1)
            a=x*pi*.5
            u=sin(a)*.067
            y=-cos(a)*.056-.044
            f=rng.uniform(-.007,.007)
            length=rng.uniform(.292,.37)-.048*x*x
            wave=rng.uniform(-.007,.007)
            lock([(u*.75,y*.65,.089),(u,y,.053),(u*.98,y-.014,.011),
                  (u*1.1+wave,-.102+x*x*.03+f,-.076),
                  (u*1.19-wave,-.124+f,-.139),(u*1.26+.008,-.147+f,-.20),
                  (u*1.28-.006,-.137+f,-length*.88),(u*1.24+.012,-.144+f,-length)],
                 [.006,.017,.017,.016,.017,.014,.008,.00014],h=.63,steps=4,twist=x*.97,amount=9)
