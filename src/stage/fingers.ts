import {Vector3 as V} from 'three'
import {bases, insetFor, keyMotion, lengths, sign, type Limb, type Palm, type Strike} from '../music/fingering'
import {lateral} from '../music/trajectory'
import {baseY,baseZ} from '../music/layout'
import {clamp, keyOf, smooth, upper} from '../music/score'

const at=(n:Strike)=>n.at
const bell=(d:number)=>Math.exp(-d*d)

export function target(midi:number,finger:number,depression:number,depth?:number) {
  const key=keyOf(midi)
  const inset=depth??insetFor(midi,finger)
  const r=key.pivot-(key.front+inset),a=key.angle*depression
  return new V(key.x,key.top-r*Math.sin(a),-key.pivot+r*Math.cos(a))
}

interface Contact {
  point:V
  angle:number
  force:number
  freedom:number
  relaxed:number
}

function motion(hand:Limb,t:number,rest:V,d:number):Contact {
  const events=hand.fingers[d]
  const tip=(n:Strike)=>target(n.midi,d,keyMotion(n,t),n.inset)
  const i=upper(events,t,at)
  const from=events[i-1],to=events[i]
  const pin=(n:Strike)=>({point:tip(n),angle:keyOf(n.midi).angle*keyMotion(n,t),force:1,freedom:0,relaxed:0})
  if(from && t<=from.lift)return pin(from)
  const gap=from && to?to.at-from.lift:Infinity
  if(from && to && from.midi===to.midi && gap<.083){
    const n=t<to.at-to.attack?from:to
    return pin(n)
  }
  // Follow the actual return and meet the next key before it descends.
  // The planner has already left room between these contact windows.
  const start=from?from.lift+from.release:-Infinity
  const end=to?to.at-to.attack:Infinity
  if(from && t<=start)return pin(from)
  if(to && t>=end)return pin(to)
  // Overlapping takeoff and preparation windows form a single arc. Both
  // ends use the actual moving key. The hand never switches at the nearest
  // note, even when the two legato releases nearly touch.
  const flight=end-start
  const up=t-start,down=end-t
  // Keep the relaxed fingers riding with the hand on large leaps. Only
  // detach the pad from this moving frame in its final approach.
  const reach=(n:Strike,part:number)=>{
    if(!part || flight<.195)return part
    const dx=Math.max(0,Math.abs(n.x-rest.x)-.039)
    return part/(1+dx*dx*290*(1-part))
  }
  const earlier=reach(from,1-smooth(up/Math.min(flight,d?.14:.189)))
  const later=reach(to,1-smooth(down/Math.min(flight,d?.169:.21)))
  const w=1-earlier-later
  const point=rest.clone().multiplyScalar(w)
  let angle=0
  if(earlier){
    point.addScaledVector(tip(from),earlier)
    angle+=earlier*keyOf(from.midi).angle*keyMotion(from,t)
  }
  if(later){
    point.addScaledVector(tip(to),later)
    angle+=later*keyOf(to.midi).angle*keyMotion(to,t)
  }
  const step=earlier && later?Math.abs(from.x-to.x):0
  const high=(earlier && keyOf(from.midi).black)||(later && keyOf(to.midi).black)
  const lift=.008+Math.min(.017,step*.105)+(high?.004:0)
  const arc=4*earlier*later
  point.y+=lift*arc+.008*4*w*(1-w)
  if(d){
    const x=lateral(hand,d,t,start,end,from?.x,to?.x)
    // With less than a tenth of a second for a single digit to return,
    // follow the direct arc, with no detour via the relaxed hand shape.
    point.x+=(x-point.x)*smooth((flight-.068)/.078)
  }
  const contact=Math.min(up,down)
  const force=1-smooth(contact/Math.min(.031,flight*.47))
  const freedom=smooth(contact/Math.min(.061,flight*.55))
  const relaxed=smooth(contact/.103)
  return {point,angle,force,freedom,relaxed}
}

const restX=[-.050,-.027,-.003,.018,.039]
const restZ=[.012,.060,.069,.062,.044]
const restY=[.006,.0043,.0035,.0038,.0056]

// A loose finger follows the hand but is also influenced by its own future
// strike, its neighbours and the shape of the coming chord. The ring finger
// follows the middle finger more closely than the independent index.
function poseHand(h:Limb,t:number,p:Palm,shoulder:V,stroke:number) {
  const s=sign(h.side),{x,rise,depth}=p
  const effort=h.fingers.map(line=>{
    let load=0,prepare=0
    for(let i=upper(line,t-.4,at);i<line.length && line[i].at<t+.4;i++){
      const n=line[i],dt=t-n.at
      load+=n.velocity*bell((dt-.004)/.106)
      prepare+=n.velocity*bell((dt+.092)/.064)
    }
    return {load:Math.tanh(load),prepare:Math.tanh(prepare)}
  })
  const yaw=clamp((x-shoulder.x)*.89+p.turn,-.41,.41)
  const roll=s*(-.055-.084*p.rock+.016*Math.sin(3*t+s))
  const across=new V(Math.cos(yaw),roll,Math.sin(yaw)).normalize()
  const along=new V(Math.sin(yaw),0,-Math.cos(yaw))
  const centre=new V(x,.7905+rise+.18*depth-.0024*stroke,.025-depth)
  const wrist=centre.clone().addScaledVector(along,-.084)
  wrist.y+=p.lead-.013-.007*stroke+.0024*Math.sin(2.22*t+s*1.7)
  const targets=effort.map(({load,prepare},d)=>{
    const neighbours=(effort[d-1]?.load??0)+(effort[d+1]?.load??0)
    const coupling=neighbours*(d===3?.95:d===0?.24:.6)
    const spread=1+.24*p.open-.16*(1-p.weight)
    const rest=centre.clone().addScaledVector(across,s*restX[d]*spread)
      .addScaledVector(along,restZ[d]+.003*prepare-.0025*coupling-.003*(1-p.weight))
    const clearance=.0118*smooth((-rest.z-.036)/.02)
    rest.y=.74+restY[d]+clearance+rise*(.57+.063*d)+.0025*prepare-.0012*load
      -.0027*coupling+.0016*Math.sin(3.1*t+.84*d+s*1.7)
    return motion(h,t,rest,d)
  })
  // As the web opens for a wide interval the resting index follows
  // the thumb. A finger that is sounding or preparing a note stays put.
  const index=targets[1]
  const reach=s*(index.point.x-targets[0].point.x)
  index.point.x-=s*.016*smooth((reach-.043)/.044)*index.relaxed
  // Distribute sideways movement among adjacent free fingers. The thumb
  // has its own lane underneath this row. Only the moving pads can yield.
  for(let pass=0;pass<5;pass++){
    for(let i=1;i<4;i++){
      const a=targets[i],b=targets[i+1]
      const x=s*(b.point.x-a.point.x)
      // Two fingers exchanging a repeated note can overlap horizontally
      // when their contact patches are separated along the key.
      const spacing=.0175*(1-smooth((Math.abs(b.point.z-a.point.z)-.011)/.012))
      if(x>=spacing && x<.044)continue
      const u=smooth(a.freedom*3),v=smooth(b.freedom*3)
      const correction=s*(x<spacing?(spacing-x)/(u+v+.16):.061*(.044-x))
      a.point.x-=u*correction
      b.point.x+=v*correction
    }
  }
  // Thumb opposition is a separate movement at the base. A thumb can
  // travel under the palm while the index and middle fingers arch over it.
  const thumb=targets[0]
  const tuck=smooth((s*(thumb.point.x-targets[1].point.x)+.027)/.035)
  thumb.point.z+=tuck*thumb.freedom*.012
  for(let d=1;d<5;d++){
    const digit=targets[d]
    const give=tuck*digit.freedom*(d===4?.75:1.29-.29*d)
    digit.point.y+=(d===4?.008:.0048)*give
    digit.point.z-=(d===4?.008:.0035)*give
  }
  const roots=targets.map(({point},d)=>{
    const base=centre.clone().addScaledVector(across,s*bases[d]).addScaledVector(along,baseZ[d])
    base.y+=baseY[d]
    const fan=s*(point.x-base.x)
    if(d===0){
      // The thumb's metacarpal originates by the wrist. Oppose it across
      // the palm instead of starting a fifth long finger at the MCP line.
      const origin=centre.clone().addScaledVector(across,-s*.022)
        .addScaledVector(along,-.060)
      origin.y-=.016
      const ray=point.clone().sub(origin)
      const len=Math.max(.02,ray.length())
      ray.divideScalar(len)
      const sweep=across.clone().multiplyScalar(-s)
      sweep.addScaledVector(ray,-sweep.dot(ray))
      // The two thumb phalanges end at the fleshy contact, with a little
      // of the distal pad extending past it. Let the web open with the
      // metacarpal instead of lengthening the thumb in an octave.
      base.copy(origin).addScaledVector(ray,clamp(len-lengths[0]*.796,.017,.074))
        .addScaledVector(sweep,.0062-.0031*tuck)
      // Sweep the MCP around the saddle joint. A wide reach opens the
      // web towards the player while the two phalanges point up the key.
      const spread=smooth((-s*ray.dot(across)-.28)/.47)
      base.addScaledVector(along,-.0076*spread)
      base.y+=.0065-.0029*tuck
    }else{
      base.addScaledVector(across,s*.0027*Math.tanh(fan*34))
      base.y+=.0018*effort[d].load-.0014*p.open
      // During a wide landing, cup the mobile fifth metacarpal towards
      // its target before stretching the little finger.
      if(d===4){
        const reach=point.clone().sub(base)
        base.addScaledVector(reach,.091*smooth((reach.length()/lengths[d]-1.038)/.220))
      }
    }
    return base
  })
  return {s,centre,wrist,along,across,roots,targets,tuck,thumbBow:0}
}
// The planned wrist track is sampled at 60 Hz. A key may actually
// return or land between two samples. If a planted finger reaches the
// edge of its envelope, carry the whole palm the remaining distance.
// Relaxed digits travel with it. Never slide the planted contact.
export function handFrame(h:Limb,t:number,p:Palm,shoulder:V,stroke:number){
  const frame=poseHand(h,t,p,shoulder,stroke)
  const {s,targets,centre,across,along,roots}=frame
  const saddle=centre.clone().addScaledVector(across,-s*.022).addScaledVector(along,-.060)
  saddle.y-=.016
  const shift=new V(),axis=new V()
  for(let pass=0;pass<3;pass++){
    for(let d=0;d<5;d++){
      const {point,freedom}=targets[d]
      if(freedom>=.38)continue
      axis.subVectors(point,d?roots[d]:saddle).sub(shift)
      const span=axis.length(),limit=d?lengths[d]*1.058:.120
      if(span<=limit)continue
      // A light contact during takeoff shares the correction with
      // the moving pad. Round off the onset of the constraint.
      const excess=span-limit
      const move=excess*excess/(excess+.003)*(1-smooth(freedom/.38))
      axis.y*=.18
      shift.addScaledVector(axis,move/span)
      shift.y=clamp(shift.y,-.006,.006)
    }
    if(shift.lengthSq()<1e-10)return frame
  }
  return poseHand(h,t,{...p,x:p.x+shift.x,depth:p.depth-shift.z,rise:p.rise+shift.y+.18*shift.z},shoulder,stroke)
}

export type HandFrame=ReturnType<typeof handFrame>

// Resolve free space in three dimensions. Only fingers in flight can yield.
// The thumb is intentionally excluded from the ordered set of long fingers.
function separate(a:Contact,b:Contact,axis:number,ordered:boolean,toward:number){
  const u=a.point,v=b.point
  const f=a.freedom**1.65,g=b.freedom**1.65
  if(f+g<1e-7)return
  const x=(v.x-u.x)*axis,y=v.y-u.y,z=v.z-u.z
  const d=Math.hypot(x,y,z)
  const clearance=ordered?.0182:.020
  const inv=1/(.12+f+g)
  if(ordered){
    // Order is a preference only within a common depth and height.
    // Forcing the index to remain on one side of a held middle finger
    // until release made it cover an entire hand position in a few frames.
    const aligned=1-smooth((Math.hypot(y,z)-.005)/.015)
    const deficit=.64*inv*aligned*clamp(clearance-x,0,.009)*
      (1-smooth((-x-.003)/.025))
    u.x-=axis*deficit*f
    v.x+=axis*deficit*g
  }
  if(d>=clearance)return
  const lift=(clearance-d)*inv
  // The pad with the higher trajectory passes over the held voice.
  const over=smooth(.5+(u.y-v.y)*65+(f-g)*.96+toward*.36)
  u.y+=1.12*lift*f*over
  v.y+=1.12*lift*g*(1-over)
  const spread=ordered?.28:.52
  u.z-=toward*spread*lift*f
  v.z+=toward*spread*lift*g
}

export function clearFingers(L:HandFrame,R:HandFrame) {
  const close=L.centre.x>R.centre.x-.26
  if(close){
    // Keep the whole thumb on its side of the other thumb. Two separated
    // pads can still weave through the shafts of the opposing fingers.
    // A held thumb has priority over both hands' resting positions.
    const l=L.targets[0],r=R.targets[0]
    // Opposing thumbs may hand the same pitch to one another. Leave
    // the pads on their assigned lanes and angle the rear metacarpal
    // outwards so the front thumb can pass beside the IP joint.
    const together=smooth((.047-Math.abs(l.point.x-r.point.x))/.034)
    const depth=r.point.z-l.point.z
    const room=Math.max(0,.029-(r.point.x-l.point.x))
    const give=room/(.36+.89*(l.freedom+r.freedom))
    for(const h of [L,R]){
      const thumb=h.targets[0]
      const back=together*smooth((.004-h.s*depth)/.023)*
        (1-smooth((-thumb.point.z-.038)/.022))
      h.thumbBow=.0087*back
      h.roots[0].x+=h.s*.0112*back
      const move=give*thumb.freedom
      thumb.point.x+=h.s*move
      thumb.point.z+=move*.22
      h.roots[0].x+=h.s*move*.51
      // Give the approaching opposite thumb room under the index, and
      // transfer the adjustment across the other three relaxed fingers.
      const other=h===L?r:l
      const first=h.targets[1]
      const entering=h.s*(first.point.x-other.point.x)
      const near=smooth((.058-Math.abs(first.point.z-other.point.z))/.046)
      const sweep=clamp(.033-entering,0,.039)*near
      for(let d=1;d<=4;d++){
        const contact=h.targets[d],amount=sweep*contact.freedom*(1.13-d*.20)
        contact.point.x+=h.s*amount
        contact.point.y+=.39*amount
      }
    }
  }
  for(const h of [L,R]){
    const [thumb,index]=h.targets
    const a=thumb.point,b=index.point
    const dx=(b.x-a.x)*h.s
    // A thumb coming out from a raised black key first travels around
    // the index. The proximal joint stays on the outside of its shaft.
    const rear=smooth((-a.z-.029)/.029)*(1-smooth((-b.z-.035)/.025))
    const bow=rear*smooth((.042-Math.abs(dx))/.024)
    a.x-=h.s*bow*thumb.freedom*.019
    h.roots[0].x-=h.s*bow*.0115
    // Oppose under the index instead of lifting through the proximal
    // phalanx. Roll the thumb toward the player as it crosses the knuckle.
    const under=smooth((.051-dx)/.04)*thumb.freedom
    const draw=under*clamp(.016-a.z,0,.046)
    a.z+=draw
    a.y-=Math.max(0,a.y-.7425)*under
    h.roots[0].z+=draw*.18
    h.roots[0].y-=.0038*under
  }
  for(let pass=0;pass<4;pass++){
    for(const h of [L,R]){
      const q=h.targets
      for(let i=1;i<4;i++)separate(q[i],q[i+1],h.s,true,i===2?1:-1)
      for(let i=1;i<3;i++)for(let j=i+2;j<5;j++)separate(q[i],q[j],h.s,false,1)
      for(let i=1;i<5;i++)separate(q[0],q[i],h.s,false,-1)
    }
    if(close)for(const a of L.targets)for(const b of R.targets)separate(a,b,1,false,-1)
  }
  for(const h of [L,R])for(const digit of h.targets){
    const v=digit.point
    const d=h.targets.indexOf(digit)
    const delta=v.clone().sub(h.roots[d])
    const reach=delta.length()
    const excess=Math.max(0,reach-lengths[d]*1.072)
    if(excess>0)v.addScaledVector(delta,-smooth(digit.freedom*3.5)*excess/reach)
    // The short thumb approaches the black-key lip at a shallower angle.
    // For a mixed black/white chord, follow the raised wrist into the
    // piano as soon as the finger is free. Otherwise an idle middle finger
    // can fold back against the palm when its neighbours reach in.
    if(d && digit.freedom>0){
      const origin=h.roots[d]
      const r=lengths[d]*.833
      const x=origin.x-v.x,y=origin.y-v.y
      const v2=r*r-x*x-y*y
      const z=Math.sqrt(.5*(v2+Math.hypot(v2,.00037)))
      const under=Math.max(0,v.z-origin.z+z)
      v.z-=Math.min(.044,under)*(.78*digit.freedom+.22*digit.relaxed)
    }
    const lip=d===0?smooth((-v.z-.018)/.018):smooth((-v.z-.034)/.010)
    const floor=.7417+.0132*lip
    v.y+=Math.max(0,floor-v.y)*smooth(digit.freedom*7.5)
  }
  for(const h of [L,R])for(let d=1;d<4;d++){
    const a=h.targets[d],b=h.targets[d+1]
    const x=h.s*(b.point.x-a.point.x)
    const distance=Math.hypot(b.point.z-a.point.z,b.point.y-a.point.y)
    const space=.020*(1-smooth((distance-.015)/.014))
    const nudge=h.s*clamp(space-x,0,.012)*a.relaxed*b.relaxed*.46
    a.point.x-=nudge
    b.point.x+=nudge
    // Extending the curled fingers can bring them back on to the same
    // path. Recheck the moving pads after the depth adjustment.
    separate(a,b,h.s,true,d===2?1:-1)
    // Two relaxed pads can converge again over the black keys when
    // both joints uncurl. Share their clearance only while in flight.
    const gap=a.point.distanceTo(b.point)
    if(gap<.017){
      const room=h.s*(.017-gap)*smooth((x+.006)/.01)*a.freedom*b.freedom*.71
      a.point.x-=room
      b.point.x+=room
    }
  }
  for(const h of [L,R]){
    const thumb=h.targets[0]
    for(let i=1;i<5;i++){
      // Avoid an in-flight thumb and a lifting long finger exchanging
      // places through one another. The thumb goes around the front
      // of the keys as the longer digit passes above and behind it.
      const digit=h.targets[i]
      const u=smooth(thumb.freedom*6),v=smooth(digit.freedom*6)
      if(u*v>0){
        const a=thumb.point,b=digit.point
        const dist=Math.hypot(a.x-b.x,a.y-b.y)
        const near=1-smooth((dist-.004)/.016)
        const overlap=1-smooth((b.z-a.z-.005)/.015)
        const d=u*v*near*overlap*clamp(.019-a.z+b.z,0,.021)
        a.z+=d*.46;b.z-=d*.54;b.y+=d*.27
      }
      const p=digit.point
      // As the hand opens out toward the fallboard, a passing index
      // can return to the thumb's path. Let the free pad clear the
      // retiring thumb, while the lower fingertip follows its release.
      if(v&&Math.abs(p.x-thumb.point.x)<.023&&Math.abs(p.z-thumb.point.z)<.025){
        const space=1-smooth((Math.hypot(p.x-thumb.point.x,p.z-thumb.point.z)-.006)/.018)
        const above=clamp(thumb.point.y+.018-p.y,0,.019)
        p.y+=space*above*smooth(digit.freedom*2.9)
      }
      // Allow for the thickness of a fingertip sweeping past the
      // front bevel of a black key during a white-key substitution.
      const high=smooth((-p.z-.036)/.006)
      const over=.741+.014*high
      p.y+=Math.max(0,over-p.y)*smooth(digit.freedom*16)
    }
  }
  // A pad almost clear of a key can still be following the exit arc
  // when the arm is already heading to another octave. Share excess
  // distance with the relaxing fingertip instead of stretching the bones.
  for(const h of [L,R])for(let d=1;d<5;d++){
    const {point,freedom}=h.targets[d]
    if(!freedom)continue
    const axis=point.clone().sub(h.roots[d])
    const span=axis.length(),limit=lengths[d]*(1.069-.035*freedom)
    if(span>limit)point.addScaledVector(axis,-(span-limit)*smooth(freedom/.27)/span)
  }
  if(close){
    // While exchanging two inner voices the thumbs can both be just
    // clear of their keys. Draw the shafts apart with the tips.
    const a=L.targets[0],b=R.targets[0]
    const crossing=clamp(.021-b.point.x+a.point.x,0,.036)
    const scale=crossing*smooth((.043-Math.abs(a.point.z-b.point.z))/.026)
    for(const h of [L,R]){
      const move=scale*smooth(h.targets[0].freedom*6)*h.s*.55
      h.targets[0].point.x+=move
      h.roots[0].x+=move*.62
      const other=(h===L?R:L).targets[1],thumb=h.targets[0]
      const x=h.s*(thumb.point.x-other.point.x)
      const z=Math.abs(thumb.point.z-other.point.z)
      const near=(1-smooth((z-.012)/.031))*(1-smooth((Math.abs(x)-.019)/.035))
      const space=near*clamp(.026-x,0,.034)
      const withdraw=space*smooth(thumb.freedom*2.4)
      thumb.point.x+=h.s*withdraw*.55
      thumb.point.z+=withdraw*.83
      h.roots[0].x+=h.s*withdraw*.45
      h.roots[0].z+=withdraw*.31
      other.point.x-=h.s*space*smooth(other.freedom*2.4)*.32
    }
  }
  // Re-evaluate the thumb after it has passed under the finger row.
  // The pad and its MCP travel on different arcs. If the tip came too
  // close to the knuckle, let the first metacarpal swing toward the
  // wrist. Only a free tip can shift. Preserve the planted contact.
  for(const h of [L,R]){
    const {point,freedom}=h.targets[0],root=h.roots[0]
    // Even fully opposed, the thumb knuckle sits above the key fronts.
    const low=.756+.006*smooth((-point.z-.035)/.026)
    root.y+=.5*(low-root.y+Math.hypot(low-root.y,.003))
    const delta=point.clone().sub(root),span=delta.length()
    // A rounded onset bounds the correction speed during a fast release.
    const ease=(x:number)=>x<=0?0:x<.006?x*x/.012:x-.003
    const open=ease(.036+.006*h.targets[0].relaxed-span)
    const share=freedom*.4
    root.z+=open*(1-share)
    root.y+=open*.38
    point.z-=open*share
    const limit=lengths[0]*(.83-.04*smooth(freedom*9))
    if(span>limit){
      const correction=ease(span-limit)/span
      const slide=.66*freedom
      root.addScaledVector(delta,.966*correction*(1-slide))
      point.addScaledVector(delta,-correction*slide)
      root.y+=Math.max(0,low-root.y)*.92
    }
  }
}

// Three phalanges in the finger's flexion plane. Solve total curl to reach
// the pad with the authored bone lengths. The thumb instead bends across
// the hand on an oblique plane. No azimuth singularity at a vertical strike.
function fingerBones(h:HandFrame,d:number){
  const {along,across,s,roots,targets}=h
  const base=roots[d],end=targets[d].point
  const axis=end.clone().sub(base)
  const chord=Math.max(.00001,axis.length())
  axis.divideScalar(chord)
  const thumb=d===0
  const arch=thumb?across.clone().multiplyScalar(-s*.39).setY(.89).addScaledVector(along,.23)
    :along.clone().multiplyScalar(.51).setY(1)
  arch.addScaledVector(axis,-arch.dot(axis)).normalize()
  const a=thumb?.537:.438,b=thumb?.232:.274,c=1-a-b
  const joint=thumb?1:[0,.65,.74,.61,.49][d]
  // In a relaxed hand the long fingers lie close to the key surface.
  // Share a small amount of flexion at the knuckle instead of curling
  // the entire spare length into a near-vertical hook at the fingertip.
  const free=targets[d].freedom
  // For a short reach over a white key with the wrist far into the
  // black keys, fold the proximal joint rather than shortening the shaft.
  const fold=thumb?0:smooth((.735-chord/lengths[d])/.18)
  const ratio=clamp(chord/lengths[d],thumb?.94:.755+.117*free-(.147+.117*free)*fold,1)
  // A small amount of curl remains even in a long reach. The fifth
  // digit distributes more of its flexion to the distal joint.
  const reserve=[.205,.58,.56,.62,.79][d]
  const extension=smooth((chord/lengths[d]-.985)/.13)
  let low=thumb?reserve:reserve*(1-.26*extension),high=thumb?.365+.127*h.tuck:1.66+fold*.66
  for(let i=0;i<12;i++){
    const bend=(low+high)*.5
    const u=a+b*Math.cos(joint*bend)+c*Math.cos(bend)
    const v=b*Math.sin(joint*bend)+c*Math.sin(bend)
    if(u*u+v*v>ratio*ratio)low=bend
    else high=bend
  }
  const bend=.5*(low+high)
  const x=a+b*Math.cos(joint*bend)+c*Math.cos(bend)
  const y=b*Math.sin(joint*bend)+c*Math.sin(bend)
  const root=Math.atan2(y,x),length=chord/Math.hypot(x,y)
  const bone=(angle:number)=>axis.clone().multiplyScalar(length*Math.cos(angle))
    .addScaledVector(arch,length*Math.sin(angle))
  const first=bone(root),mid=bone(root-joint*bend),last=bone(root-bend)
  // Steer the final phalanx into the key from above. Compensate in the
  // proximal two bones so that the key surface remains the end constraint.
  const bent=last.clone()
  // Roll on to the thumb pad in a wide interval. The side of a flat
  // thumb would otherwise graze the unpressed key next to the target.
  const roll=smooth((Math.abs(end.x-base.x)-.018)/.026)
  const raised=smooth((-end.z-.038)/.022)
  bent.x*=thumb?.68-.071*roll:.75
  bent.y=Math.min(bent.y,thumb?-.0385-.012*roll-.35*h.thumbBow+(.013+.008*roll)*raised:-.066+.011*free)
  const curl=thumb?0:smooth((.943-chord/lengths[d])/.222)
  bent.z=Math.min(bent.z,thumb?-.011-.018*raised:-.009-.010*free+(.056+.010*free)*curl)
  if(curl)bent.lerp(bent.clone().setLength(lengths[d]),.77*curl)
  if(curl){
    // A finger on a white key has to stay in front of the black key
    // bevel. Account for the pad thickness and its offset from the tip.
    const room=smooth((end.z+.040)/.022)+smooth((-end.z-.045)/.017)
    bent.z=Math.min(bent.z,-.009+.054*room)
  }
  const steer=bent.clone().sub(last).multiplyScalar(c/(a+b))
  if(thumb){
    first.addScaledVector(last.clone().sub(bent),(1-a)/a)
    mid.copy(bent)
  }else{
    first.sub(steer)
    mid.sub(steer)
  }
  const q=base.clone().addScaledVector(first,a)
  const r=end.clone().addScaledVector(bent,-c)
  // As an index curls in front of a held black key, its fingertip can
  // turn back towards the player. Recover the length of the other two
  // bones in this shortened reach without shifting the key contact.
  if(curl){
    const to=r.clone().sub(base)
    const dist=Math.max(.001,to.length()),l=lengths[d]
    const weight=curl*smooth((.744-dist/l)/.092)
    const foot=(dist*dist+l*l*(a*a-b*b))/(2*dist)
    const h2=(a*l)**2-foot*foot
    const height=Math.sqrt(.5*(h2+Math.hypot(h2,.000060)))
    to.divideScalar(dist)
    const plane=along.clone().setY(.84)
    plane.addScaledVector(to,-plane.dot(to)).normalize()
    q.lerp(base.clone().addScaledVector(to,foot).addScaledVector(plane,height),weight)
  }
  // The joints are placed after all digits have been solved. Separating
  // these interior bones cannot disturb an attached pad.
  return {q,r,base,end,a,b,c}
}

type Bones=ReturnType<typeof fingerBones>
function articulate(h:HandFrame,bones:Bones[]) {
  const s=h.s
  const separateJoint=(a:V,b:V,size:number)=>{
    const lateral=s*(b.x-a.x)
    const gap=Math.hypot(b.z-a.z,b.y-a.y)
    const limit=size*(1-.82*smooth((gap-.004)/size))
    const d=Math.max(0,limit-lateral)*.42
    a.x-=s*d
    b.x+=s*d
  }
  // Lateral clearance must be measured perpendicular to each phalanx.
  // A diagonal reach can bring two shafts together even though matching
  // joints are sufficiently far apart along the keyboard.
  const side=new V(s,0,0),axis=new V(),offset=new V()
  const corridor=(start:V,end:V,nextStart:V,nextEnd:V,a:V,b:V,r:number)=>{
    axis.subVectors(end,start).add(offset.subVectors(nextEnd,nextStart)).normalize()
    offset.subVectors(b,a)
    const x=axis.x*s
    side.set(s,0,0).addScaledVector(axis,-x).normalize()
    const forward=offset.dot(axis)
    const depth=offset.dot(side)
    const height=Math.sqrt(Math.max(0,offset.lengthSq()-forward*forward-depth*depth))
    const strength=1-smooth((Math.abs(forward)-.019)/.014)
    const minimum=r*(1-.87*smooth((height-.004)/r))
    const change=.44*clamp(minimum-depth,0,.011)*strength
    a.addScaledVector(side,-change);b.addScaledVector(side,change)
  }
  const thumb=bones[0],first=bones[1]
  thumb.q.x+=s*h.thumbBow
  thumb.r.x+=s*h.thumbBow*.48
  const inline=smooth((.025-Math.abs(first.end.x-thumb.end.x))/.015)
  const close=smooth((thumb.end.z-first.end.z-.006)/.015)
  const retreat=inline*close*smooth((.049-Math.abs(first.end.z-thumb.end.z))/.018)
  first.r.z-=.0065*retreat
  first.q.z-=.0057*retreat
  first.q.y+=.0024*retreat
  for(let run=0;run<4;run++){
    for(let i=1;i<4;i++){
      const a=bones[i],b=bones[i+1]
      separateJoint(a.q,b.q,.018)
      separateJoint(a.r,b.r,.015)
      corridor(a.base,a.r,b.base,b.r,a.q,b.q,.0185)
      corridor(a.q,a.end,b.q,b.end,a.r,b.r,.016)
    }
    // A thumb playing a black key reaches behind a shorter white-key
    // contact. Bow the IP toward the outside of the index's distal joint.
    const ip=bones[0].q,index=bones[1]
    const rear=smooth((index.end.z-bones[0].end.z+.014)/.032)
    const gap=s*(index.r.x-ip.x)
    const pressure=.49*rear*clamp(.021-gap,0,.012)*smooth((.037-gap)/.019)
    ip.x-=s*pressure*.68
    index.q.x+=s*pressure*.15
    index.r.x+=s*pressure*.34
    // Thumb passes beneath the index at the metacarpal joint.
    for(let i=1;i<4;i++){
      for(const field of ['q','r'] as const){
        const a=bones[0][field],b=bones[i][field]
        const amount=.62*Math.max(0,.019-a.distanceTo(b))
        a.y-=amount*.32; a.z+=amount*.39
        b.y+=amount*.61; b.z-=amount*.28
      }
    }
  }
  // When an outer finger reaches deep into the black keys, a neighbouring
  // digit can curl back to a white key. Keep both of its bend joints above
  // the lip or in front of it, including the thickness of the pad. The
  // actual key contact remains fixed on the original landing point.
  for(const {q,r,end} of bones.slice(1)){
    const white=1-smooth((-end.z-.038)/.014)
    if(!white)continue
    const lip=white*smooth((.764-r.y)/.012)
    r.z+=lip*Math.max(0,-.033-r.z)
    const near=white*smooth((-q.z-.033)/.012)
    q.y+=near*Math.max(0,.777-q.y)
    r.y+=white*smooth((-r.z-.029)/.011)*Math.max(0,.760-r.y)
  }
  const overBlack=smooth((-thumb.end.z-.038)/.021)
  const arch=overBlack*smooth((Math.abs(thumb.q.x-thumb.end.x)-.008)/.010)
  thumb.q.y+=.0035*arch
  thumb.r.y+=.0018*arch
}

export function handCurves(h:HandFrame){
  const joints=h.targets.map((_,i)=>fingerBones(h,i))
  articulate(h,joints)
  return joints.map(({q,r,base,end,a,b,c})=>{
    const first=q.clone().sub(base).divideScalar(a)
    const mid=r.clone().sub(q).divideScalar(b)
    const last=end.clone().sub(r).divideScalar(c)
    const u=mid.clone().sub(first),v=last.sub(mid)
    const turn=(x:number,r:number)=>x< -r?0:x>r?x:(x+r)*(x+r)/(4*r)
    const curve=(t:number,out:V)=>out.copy(base).addScaledVector(first,t)
      .addScaledVector(u,turn(t-a,.101)).addScaledVector(v,turn(t-a-b,.079))
    // Analytic tangent of the smoothed hinge. Nails use the very same
    // frame even where their individual surface rows are irregular.
    const slope=(t:number,out:V)=>out.copy(first)
      .addScaledVector(u,clamp(.5+(t-a)/.202)).addScaledVector(v,clamp(.5+(t-a-b)/.158))
    const yaw=clamp(end.clone().sub(base).normalize().dot(h.across),-.8,.8)
    const reference=h.across.clone().addScaledVector(h.along,-yaw).normalize()
    return {curve,slope,reference}
  })
}
