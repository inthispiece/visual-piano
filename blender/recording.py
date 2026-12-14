"""Matched close microphones with articulated clamps, grilles and cable relief."""
from form import *


def build():
    root='StudioPair'
    group(root,parent='Grand')
    mat('MicSteel','988f7e',.84,.33)
    mat('MicBody','292725',.37,.44)
    mat('Cable','181619',.09,.64)
    # Compact pair just clear of the dampers; the lid opens towards +X.
    for k,p in enumerate([(-.211,.441,1.014),(.153,.514,1.026)]):
        axis=V((.38 if k else -.46,.65,.29)).normalized()
        right=V((0,0,1)).cross(axis).normalized()
        up=axis.cross(right)
        def point(t,u=0,h=0):
            return V(p)+axis*t+right*u+up*h
        def barrel(name,material,profile):
            tube(name,material,[point(t) for t,r in profile],[r for t,r in profile],root,n=24,ref=right)
        barrel('Capsules','MicSteel',[(.0,.0082),(.0008,.0096),(.009,.0096),
               (.01,.0092),(.014,.0094),(.015,.0096),(.137,.0096),(.138,.0089)])
        barrel('MeshGrille','MicBody',[(-.0005,.0069),(.0001,.0085),(.0018,.0086)])
        barrel('Sockets','MicBody',[(.137,.0086),(.139,.0107),(.167,.0107),(.17,.0074),
               (.192,.0059),(.202,.0038)])
        for t in (.004,.008,.012,.0145,.019,.116,.121,.134):
            barrel('Rings','MicBody',[(t,.00982),(t+.00064,.00982)])
        for t in (.142,.151,.162,.174,.177,.18,.183,.186):
            r=.0111 if t<.17 else .0075
            barrel('Bands','Cable',[(t,r),(t+.0012,r)])
        for j in range(18):
            a=j*TAU/18
            tube('Vents','Cable',[point(t,.00942*cos(a),.00942*sin(a))
                 for t in (.025,.037)],.00075,root,n=5,ref=(0,0,1))
        barrel('Mark','Gold',[(.045,.00987),(.047,.00987)])
        barrel('Suspension','MicBody',[(.078,.0105),(.083,.014),(.098,.014),(.103,.0105)])
        base=point(.09,0,-.011)
        joint=point(.09,0,-.042)
        anchor=V((base.x,.502 if not k else .605,.806))
        tube('Clips','MicBody',[base,joint],[.007,.009],root,n=14)
        tube('Swivels','MicBody',[joint-.017*right,joint+.017*right],.012,root,n=18,ref=up)
        tube('Screws','MicSteel',[joint-.018*right,joint+.018*right],.006,root,n=12,ref=up)
        rod=anchor.lerp(joint,.26)
        tube('Stalk','MicBody',[joint,rod],[.0046,.0057],root,n=12)
        tube('Sock','MicBody',[rod,anchor],[.0082,.012],root,n=14)
        tube('Shaft','MicSteel',[rod,rod.lerp(joint,.086)],.006,root,n=12)
        x=1 if k else -1
        lead=[point(.2),point(.23),point(.28,.017,-.017),
              point(.318,.023,-.063),point(.325,.017,-.152),
              (x*.405,.861,.833),(x*.52,.94,.832),(x*.603,.996,.817)]
        tube('Leads','Cable',lead,.0028,root,n=8,steps=6)
        for j in range(10):
            u=j*.00132-.006
            v=sqrt(.0068**2-u*u)
            tube('Screen','MicSteel',[point(-.00071,u,-v),point(-.00071,u,v)],.000153,root,n=4,ref=right)
