import { clamp, keyOf, mix, smooth } from './score'
import { bases, baseY, baseZ, lengths, inner, outer, insetFor, sign } from './layout'
import type { Limb, Plan } from './fingering'

// A whole phrase is planned in score time, once. The hand can already be
// moving into an octave while its last note is held. Sampling this path has
// no dependency on playback frame rate, frame order or camera cuts.
const hz=60,margin=27
const field=()=>({x:0,depth:0,rise:0,weight:0,turn:0,rock:0,open:0,lead:0,body:0})
export type Palm=ReturnType<typeof field>
export type Track=Record<keyof Palm,Float32Array>
const array=(size:number)=>new Float32Array(size)
const relaxed=[-.047,-.023,-.002,.019,.041]
const forward=[.033,.052,.059,.053,.039]

// Solve a weighted track with a cost on velocity and a stronger cost on
// acceleration. The matrix has only five diagonals. LDL^T factorisation
// keeps the solve linear in score length for both short and long imports.
function smoother(n:number) {
  const diag=new Float64Array(n),sub=new Float64Array(n)
  const rhs=new Float64Array(n)
  return (out:Float32Array,goal:Float32Array,time:number,weight?:Float32Array,
    min?:Float32Array,max?:Float32Array,pressure=0)=>{
    const a=(time*hz)**4,b=(time*hz*.48)**2
    for(let i=0;i<n;i++){
      const w=weight?.[i]??1
      const edge=i===0||i===n-1
      let d=w+(edge?a+b:(i===1||i===n-2?5:6)*a+2*b)
      let r=w*goal[i]
      if(min && max){
        const v=out[i]
        const near=min[i],far=max[i]
        if(v<near||v>far||near>far){
          d+=pressure
          r+=pressure*(near>far?(near+far)*.5:clamp(v,near,far))
        }
      }
      if(i>0){
        let s=-(i===1||i===n-1?2:4)*a-b
        if(i>1){
          const q=a/diag[i-2]
          d-=q*a
          r-=q*rhs[i-2]
          s-=a*sub[i-1]
        }
        sub[i]=s/diag[i-1]
        d-=sub[i]*s
        r-=sub[i]*rhs[i-1]
      }
      diag[i]=d
      rhs[i]=r
    }
    for(let i=n-1;i>=0;i--){
      out[i]=(rhs[i]-(i+2<n?a*out[i+2]:0))/diag[i]-(i+1<n?sub[i+1]*out[i+1]:0)
    }
  }
}

function route(h:Limb,n:number,solve:ReturnType<typeof smoother>){
  const track:Track={x:array(n),depth:array(n),rise:array(n),weight:array(n),
    turn:array(n),rock:array(n),open:array(n),lead:array(n),body:array(n)}
  const {x,depth,rise,weight,rock,open,lead,turn}=track
  const dir=sign(h.side),a=h.anchors
  if(!a.length){
    x.fill(.211*dir)
    depth.fill(-.012)
    rise.fill(.025)
    lead.fill(.006)
    return track
  }
  const goal=array(n),inset=array(n),w=array(n)
  const lo=array(n),hi=array(n),near=array(n),far=array(n)
  const lift=array(n),tilt=array(n),stretch=array(n),pass=array(n)
  const cursor=[0,0,0,0,0]
  let ix=0
  for(let i=0;i<n;i++){
    const t=(i-margin)/hz
    while(ix<a.length && a[ix].at<=t)ix++
    const prev=a[Math.max(0,ix-1)],next=a[Math.min(ix,a.length-1)]
    const before=ix?Math.max(0,t-prev.last):2
    const after=ix<a.length?next.at-t:2
    const between=ix>0 && ix<a.length
    const step=Math.abs(next.x-prev.x)
    const duration=Math.max(.01,Math.min(.43+step*.45,next.at-prev.last))
    const move=between?smooth(1-(after+.038)/duration):0
    const distance=Math.min(before,after)
    const idle=smooth(distance/.56)
    // Keep the wrist in the neighbourhood during a rest. A suspended hand
    // doesn't recenter on middle C on every eighth-note breath.
    const wait=mix(prev.x,next.x,move)
    const home=dir*.183
    let lower=-.62,upper=.62,back=-.027,front=.061
    let ideal=0,total=0,push=0,black=0,torque=0,amount=0
    let low=1,high=-1,thumb=-1,long=1
    for(let d=0;d<5;d++){
      const line=h.fingers[d]
      let j=cursor[d]
      while(j<line.length && line[j].lift<t-.087)j++
      cursor[d]=j
      for(;j<line.length && line[j].at<t+.097;j++){
        const note=line[j]
        const dist=Math.max(note.at-t-.011,t-note.lift,0)
        const influence=1-smooth(dist/.085)
        if(influence<=0)continue
        const k=keyOf(note.midi)
        const keyDepth=k.front+(note.inset??insetFor(note.midi,d))
        const u=dir*note.x
        const f=influence*(.67+.42*note.velocity)
        ideal+=f*(u-relaxed[d])
        total+=f
        black=Math.max(black,k.black?influence:0)
        amount=Math.max(amount,influence)
        const allowance=.118*(1-influence)
        lower=Math.max(lower,u-outer[d]-allowance)
        upper=Math.min(upper,u-inner[d]+allowance)
        if(d===0)thumb=Math.max(thumb,u-allowance*.51)
        else long=Math.min(long,u+allowance*.51)
        const depth=.026+keyDepth-forward[d]
        back=Math.max(back,depth-.012-allowance)
        front=Math.min(front,depth+.028+allowance)
        push+=f*depth
        torque+=(d-2)*f
        if(influence>.6){low=Math.min(low,u);high=Math.max(high,u)}
      }
    }
    // Overlap the end of a long finger's reach with an approaching
    // thumb (or the reverse). Treat both directions symmetrically.
    pass[i]=smooth((thumb-long+.005)/.02)
    const free=1-smooth(amount)
    goal[i]=total?ideal/total:mix(wait*dir,home*dir,.24*idle)
    lo[i]=lower; hi[i]=upper
    w[i]=.12+Math.min(1.8,total)
    const extend=smooth((high-low-.078)/.084)
    inset[i]=total?mix(push/total,.044,black*.5)+.014*extend:-.014*idle
    near[i]=back+.018*extend; far[i]=front+.005*extend
    weight[i]=1-smooth(distance/.325)
    // Release and preparation have different time constants. In a jump
    // the wrist rises first, the relaxed fingers follow it in an arc.
    const air=between?smooth(before/.115)*smooth(after/.154):smooth(distance/.24)
    lift[i]=.022*idle+(between?Math.min(.052,.007+step*.127):.008)*air+.003*free
    stretch[i]=smooth((high-low-.057)/.103)+air*clamp(step*3.1)
    tilt[i]=torque/(total+.6)
  }
  solve(x,goal,.09,w)
  solve(depth,inset,.088,w)
  for(const force of [9,36,96]){
    solve(x,goal,.09,w,lo,hi,force)
    solve(depth,inset,.088,w,near,far,force*.68)
  }
  solve(rock,tilt,.058)
  solve(open,stretch,.071)
  solve(rise,lift,.052)
  // Keep the MCP row above the outgoing fingers while the thumb
  // opposes underneath. Carry the weight over it in one rolling motion.
  solve(pass,pass,.047)
  for(let i=0;i<n;i++){
    x[i]=dir*(x[i]-.025*pass[i])
    depth[i]+=.0055*pass[i]
    rock[i]-=.47*pass[i]
  }
  for(let i=0;i<n;i++){
    const next=Math.min(n-1,i+5),prev=Math.max(0,i-5)
    const velocity=(x[next]-x[prev])*6
    const bend=x[next]+x[prev]-2*x[i]
    // Allow the forearm to lead a lateral shift and turn into the new
    // hand position. Do not rotate the whole hand around the active pad.
    turn[i]=.143*Math.tanh(-velocity*2.1)-.057*Math.tanh(bend*57)-dir*.069*pass[i]
    lead[i]=rise[Math.min(i+3,n-1)]-rise[i]*.3+.008*clamp(Math.abs(velocity)*1.32)
    rise[i]+=.0042*clamp(Math.abs(velocity)*1.04)-.0042*open[i]
  }
  satisfyReach(h,track,solve)
  return track
}

// Solve the depth of the palm from finger reach as well as keyboard colour.
// For example a white octave pushes the palm forward even though neither
// thumb nor little finger needs the black-key row. Work on the entire path
// so these corrections build up *before* a demanding contact.
function satisfyReach(h:Limb,path:Track,solve:ReturnType<typeof smoother>,finish=false){
  const {x,depth,rise,turn,rock}=path
  const n=x.length,dir=sign(h.side)
  const dx=array(n),dz=array(n),dy=array(n)
  for(let pass=finish?2:0;pass<(finish?4:3);pass++){
    dx.fill(0);dy.fill(0);dz.fill(0)
    for(const [d,line] of h.fingers.entries())for(const note of line){
      const key=keyOf(note.midi)
      const z=key.front+(note.inset??insetFor(note.midi,d))
      const contact=key.top-(key.pivot-z)*Math.sin(key.angle)
      const start=Math.max(0,Math.floor((note.at-.095)*hz)+margin)
      const end=Math.min(n,Math.ceil((note.lift+.084)*hz)+margin)
      for(let i=start;i<end;i++){
        const t=(i-margin)/hz
        const rest=Math.max(note.at-note.attack-t,t-note.lift-note.release,0)
        const yaw=clamp((x[i]*.75-dir*.145)*.89+turn[i],-.41,.41)
        const base=dir*bases[d]
        const u=x[i]+dx[i]-note.x+base*Math.cos(yaw)+baseZ[d]*Math.sin(yaw)
        const v=.7905+rise[i]+dy[i]+depth[i]*.18-contact+baseY[d]-
          (.055+.084*rock[i])*bases[d]
        const w=.025-depth[i]-dz[i]+z+base*Math.sin(yaw)-baseZ[d]*Math.cos(yaw)
        const r=Math.sqrt(u*u+v*v+w*w)
        const radius=(d===0?.090:lengths[d]*(finish?1.062:1.029))+.143*smooth(rest/(finish?.058:.084))
        if(r<=radius)continue
        const factor=Math.min(.33,(r-radius)/r)
        dx[i]-=factor*u*.82
        dy[i]-=factor*v*.34
        dz[i]+=factor*w
      }
    }
    solve(dx,dx,pass===3?.021:.039);solve(dy,dy,.046);solve(dz,dz,.04)
    for(let i=0;i<n;i++){
      x[i]+=clamp(dx[i],-.027,.027)
      depth[i]=Math.min(.072,depth[i]+dz[i])
      rise[i]=Math.max(-.009,rise[i]+dy[i])
    }
  }
}

// The four long fingers sweep around a planted thumb as a group. During
// a 3-1-2 turn, the index cannot prepare its next note through the still
// sounding middle finger. Solve a lateral corridor for each finger in
// advance, including both the last key to leave and the next one to land.
function longFingers(hand:Limb,solve:ReturnType<typeof smoother>){
  const track=hand.track!,dir=sign(hand.side)
  const n=track.x.length
  const goals=array(n),lo=array(n),hi=array(n),w=array(n)
  hand.lateral=[track.x]
  for(let d=1;d<5;d++){
    const out=array(n)
    hand.lateral.push(out)
    for(let i=0;i<n;i++){
      const x=track.x[i]
      const yaw=clamp((x*.75-dir*.145)*.89+track.turn[i],-.41,.41)
      const spread=.86+.14*track.weight[i]+.24*track.open[i]
      goals[i]=x*dir+Math.cos(yaw)*relaxed[d]*spread+dir*Math.sin(yaw)*forward[d]
    }
    lo.fill(-.74);hi.fill(.74);w.fill(1)
    for(let k=1;k<5;k++)for(const note of hand.fingers[k]){
      const same=d===k
      const limit=note.x*dir+(d-k)*.0185
      const a=note.at-note.attack
      const b=note.lift+note.release
      const start=Math.max(0,Math.ceil((a-(same?.14:0))*hz)+margin)
      const end=Math.min(n,Math.floor((b+(same?.125:0))*hz)+margin+1)
      for(let i=start;i<end;i++){
        const t=(i-margin)/hz
        if(same){
          const gap=Math.max(a-t,t-b,0)
          const force=1-smooth(gap/(t<a?.14:.125))
          if(!gap){
            lo[i]=hi[i]=goals[i]=limit
            w[i]=1600
          }else if(w[i]<100){
            const strength=1.8*force*force
            goals[i]=mix(goals[i],limit,strength/(strength+w[i]))
            w[i]+=strength
          }
        }else if(w[i]<100){
          const max=(.032+(k===1||d===1?.008:0))*Math.abs(k-d)
          const lower=d<k?note.x*dir-max:limit
          const upper=d>k?note.x*dir+max:limit
          lo[i]=Math.max(lower,lo[i])
          hi[i]=Math.min(upper,hi[i])
          goals[i]=mix(goals[i],limit,1.2/(w[i]+1.2))
          w[i]+=1.2
        }
      }
    }
    solve(out,goals,.041,w)
    for(const force of [12,80,510]){
      solve(out,goals,.041,w,lo,hi,force)
    }
    for(let i=0;i<n;i++)out[i]*=dir
  }
}

export function prepareMotion(L:Limb,R:Limb,length:number) {
  const n=Math.ceil(length*hz)+margin*2+1
  const solve=smoother(n)
  const l=L.track=route(L,n,solve),r=R.track=route(R,n,solve)
  const avoidL=array(n),avoidR=array(n)
  // An approaching chord and a departing chord can have equal phrase
  // weight, but only the planted one anchors the wrist. The other hand
  // can make room during the crossing, before its own fingers land.
  const grip=(h:Limb)=>{
    const contact=array(n)
    for(const line of h.fingers)for(const note of line){
      const start=note.at-note.attack,end=note.lift+note.release
      const from=Math.max(0,Math.floor((start-.076)*hz)+margin)
      const to=Math.min(n,Math.ceil((end+.076)*hz)+margin)
      for(let i=from;i<to;i++){
        const t=(i-margin)/hz
        contact[i]=Math.max(contact[i],1-smooth(Math.max(start-t,t-end)/.076))
      }
    }
    return contact
  }
  const holdL=grip(L),holdR=grip(R)
  for(let i=0;i<n;i++){
    const overlap=Math.max(0,.122-(r.x[i]-l.x[i]))
    const a=l.weight[i]+.006,b=r.weight[i]+.006
    const fixed=holdL[i]+holdR[i]
    const f=mix(b/(a+b),holdR[i]/Math.max(.01,fixed),smooth(fixed))
    const available=1-.25*l.weight[i]*r.weight[i]
    avoidL[i]=overlap*f*available
    avoidR[i]=overlap*(1-f)*available
  }
  solve(avoidL,avoidL,.049)
  solve(avoidR,avoidR,.049)
  for(let i=0;i<n;i++){
    l.x[i]-=avoidL[i]; r.x[i]+=avoidR[i]
    const crossing=smooth((.112-(r.x[i]-l.x[i]))/.062)
    l.rise[i]+=.004*crossing
    r.rise[i]+=.012*crossing
  }
  satisfyReach(L,l,solve,true)
  satisfyReach(R,r,solve,true)
  // The shoulder follows a phrase, never a single note in a fast run.
  for(const t of [l,r])solve(t.body,t.x,.166)
  longFingers(L,solve)
  longFingers(R,solve)
}

// Cubic interpolation is continuous in position and velocity at the knots.
// Four adjacent samples suffice, including for random access in the editor.
function interpolate(hand:Limb,t:number){
  const path=hand.track!
  const p=clamp(t*hz+margin,1,path.x.length-2.001)
  const i=Math.floor(p),f=p-i
  return (line:Float32Array)=>{
    const a=line[i-1],b=line[i],c=line[i+1],d=line[i+2]
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
  }
}

// The exact release/attack may be anywhere between grid samples. Join
// each key to the sweep with a Hermite segment. Velocity is zero on the
// key and matches the moving finger row at the other end of the segment.
export function lateral(hand:Limb,d:number,t:number,start:number,end:number,x0?:number,x1?:number){
  const line=hand.lateral![d]
  const value=(time:number)=>interpolate(hand,time)(line)
  const width=Math.min(.053,(end-start)*.5)
  const connect=(x:number,dt:number,join:number,direction:number)=>{
    const u=dt/width
    const speed=(value(join+.001)-value(join-.001))*500
    return mix(x,value(join),smooth(u))+(u-1)*u*u*speed*width*direction
  }
  if(x0!==undefined && t-start<width)return connect(x0,t-start,start+width,1)
  if(x1!==undefined && end-t<width)return connect(x1,end-t,end-width,-1)
  return value(t)
}

export function anchor(hand:Limb,t:number){
  const path=hand.track!,sample=interpolate(hand,t)
  return {x:sample(path.x),depth:sample(path.depth),rise:sample(path.rise),
    weight:sample(path.weight),turn:sample(path.turn),rock:sample(path.rock),
    open:sample(path.open),lead:sample(path.lead),body:sample(path.body)}
}

export function wrists(plan:Plan,t:number){
  return {L:anchor(plan.L,t),R:anchor(plan.R,t)}
}
