import { PerspectiveCamera, Vector3 } from 'three'
import { type Plan, wrists } from '../music/fingering'
import { clamp, smooth, upper } from '../music/score'

// The edit is a function of the score alone. Cuts favour a breath in the
// phrase, a new chord, a strong note or a downbeat close to the target time.
// Every camera can be sampled out of order for seeking and offline rendering.
export type Angle='side'|'keys'|'overhead'|'wide'|'profile'|'low'|'shoulder'
export type Cut={at:number,angle:Angle}
const presets:Angle[]=['side','keys','overhead','wide']
const sequence:Angle[]=['side','low','profile','shoulder','keys','wide','side','keys','profile','low','shoulder','wide']
const cache=new WeakMap<Plan,Cut[]>()

export function shots(plan:Plan){
  const saved=cache.get(plan)
  if(saved)return saved
  const beat=60/(plan.song.bpm||100)
  const cuts:Cut[]=[{at:0,angle:'side'}]
  const strikes=plan.strikes
  const end=plan.song.length
  let start=0,index=0
  while(start<end-7.2){
    const target=start+clamp([10,8,8,12,8,12][index%6]*beat,4.6,7.8)
    const limit=Math.min(end-3.2,target+1.24)
    let best=-Infinity,at=target
    for(let i=upper(strikes,target-1.21,n=>n.at);i<strikes.length;i++){
      const n=strikes[i]
      if(n.at>limit)break
      const gap=i?n.at-strikes[i-1].at:.5
      if(gap<.035)continue
      const chord=(strikes[i+1]?.at??Infinity)-n.at<.042
      const score=Math.min(.67,gap)*1.25+n.velocity*.44+(chord?.27:0)
        +.12*Math.cos(n.at*Math.PI/beat)-Math.abs(n.at-target)*.42
      if(score>best){best=score;at=n.at}
    }
    if(at>limit)break
    start=at
    const angle=sequence[++index%sequence.length]
    cuts.push({at,angle:end-at<7.2&&index>=3?'wide':angle})
  }
  // Avoid two identical establishing shots at the end.
  const last=cuts.length-1
  if(last>0 && cuts[last].angle===cuts[last-1].angle)cuts.splice(last-1,1)
  cache.set(plan,cuts)
  return cuts
}

export function shotAt(plan:Plan,t:number,view:number){
  if(view<4)return {angle:presets[view],progress:0,automatic:false}
  const cuts=shots(plan)
  const index=Math.max(0,upper(cuts,t,c=>c.at)-1)
  const {angle,at}=cuts[index]
  const end=cuts[index+1]?.at??plan.song.length
  return {angle,progress:clamp((t-at)/Math.max(.001,end-at)),automatic:true}
}

// Smooth extrema favour the widest hand positions without a sudden zoom
// on a large jump. Avoid averaging the two hands into a single fixed centre.
function hands(plan:Plan,t:number) {
  const span=1.16,k=20
  let left=0,right=0,total=0
  for(let i=Math.ceil((t-span)*24);i<=(t+span)*24;i++){
    const {L,R}=wrists(plan,clamp(i/24,0,plan.song.length))
    const weight=smooth(1-Math.abs(i/24-t)/span)**3
    left+=weight*Math.exp(-k*L.x)
    right+=weight*Math.exp(k*R.x)
    total+=weight
  }
  const low=-Math.log(left/total)/k,high=Math.log(right/total)/k
  const x=(low+high)*.5,extra=(high-low)*.5-.104
  const widen=.79*(extra+Math.hypot(extra,.022))
  return {x,widen}
}

export function compose(cam:PerspectiveCamera,plan:Plan,t:number,view:number,portrait=false,
                        angle=0,altitude=0,zoom=1){
  const look=new Vector3()
  const {angle:mode,progress,automatic}=shotAt(plan,t,view)
  const track=progress*.66+smooth(progress)*.34
  const u=track-.5
  const aspect=cam.aspect
  cam.up.set(0,1,0)
  let fov=29,aperture=.024
  if(portrait){
    fov=21
    aperture=.014
    cam.position.set(.705,1.268,-.37)
    look.set(0,1.22,.334)
  }else if(mode==='profile'){
    cam.position.set(1.37-.16*u,1.308+.047*u,-.421-.29*u)
    look.set(.03,1.116-.016*u,.287+.024*u)
    fov=22.7
    aperture=.024
  }else if(mode==='shoulder'){
    cam.position.set(1.36+.21*u,1.68-.23*u,1.23-.37*u)
    look.set(0,1.015-.05*u,.10)
    fov=29
  }else if(mode==='side'){
    const slide=automatic?-.98*u:Math.sin(t*.157)
    cam.position.set(2.068+.098*slide,1.292+.044*Math.sin(t*.215),.44+.15*slide)
    look.set(0,.974+.012*Math.sin(t*.171),.073+.024*slide)
    fov=27.2
  }else if(mode==='wide'){
    const dolly=automatic?u*1.63:Math.sin(t*.102)
    cam.position.set(3.02+.116*dolly,1.48+.13*Math.sin(.147*t),2.09-.23*dolly)
    look.set(0,.747,-.429)
    fov=33
    aperture=.031
  }else if(mode==='overhead'){
    cam.position.set(0,2.14,.034)
    look.set(0,.743,-.019)
    fov=2*Math.atan(1.34/(2*1.397*aspect))*180/Math.PI
    aperture=.001
  }else{
    const {x,widen}=hands(plan,t)
    look.set(x,.755,-.025)
    if(mode==='low'){
      // Bias the centre a little towards the treble end. Being nearer
      // the lens, a large right-hand leap needs more room at the bottom.
      look.x+=.009+widen*.131
      look.z+=.010
      cam.position.set(x+.302+.106*u+widen*.32,1.055+.054*u+widen*1.25,.25-.053*u+widen*.21)
      fov=37.6
      aperture=.0056
    }else{
      // A player-side close-up keeps both wrists and thumb turns visible
      // below the fallboard. Reserve the oblique dolly for concert cuts.
      const pan=automatic?.093+.135*u:.027
      // Rise with the span of the hands. Dolly back only as far as the
      // forearms, leaving the player's collar below the bottom edge.
      const margin=clamp(1.62-aspect,0,.3)*.18
      look.z=-.014-widen*.27-margin
      cam.position.set(x+pan,1.225+widen*1.38,.246-widen*.046-margin)
      fov=35.7
      aperture=.002
    }
  }
  if(aspect<1.62 && mode!=='overhead' && !portrait)
    fov*=Math.min(1.64,Math.pow(1.62/aspect,.67))
  const v=cam.position.sub(look)
  const distance=v.length()/zoom
  const azimuth=Math.atan2(v.x,v.z)+angle
  const alt=clamp(Math.asin(v.y/v.length())+altitude,.025,Math.PI/2-.019)
  v.set(Math.sin(azimuth)*Math.cos(alt),Math.sin(alt),Math.cos(azimuth)*Math.cos(alt)).multiplyScalar(distance).add(look)
  const detail=!portrait && (mode==='keys'||mode==='overhead'||mode==='low')
  // The head is hidden in a hand close-up. A near plane proportional
  // to the keyboard distance would slice through sleeves as we zoom out.
  const side=smooth((Math.abs(Math.sin(azimuth))-.20)/.47)
  const near=mode==='overhead'?.61:.61-.397*side
  cam.near=detail&&mode!=='keys'?Math.max(.018,distance*near):.018
  cam.fov=fov
  cam.lookAt(look)
  cam.updateProjectionMatrix()
  return {focus:distance,aperture,detail,mode}
}

// A short ~144 degree shutter sampled symmetrically around the soundtrack
// time. Render the centre last so labels and the restored rig use the exact
// frame time. Never accumulate samples across two different camera shots.
export function shutter(plan:Plan,t:number,view:number,step:number,from:number,to:number){
  const center=shotAt(plan,t,view).angle
  return [
    [-.16,-.34, .14],[ .16,.34,-.14],
    [-.08, .14, .34],[ .08,-.14,-.34],
    [0,0,0]
  ].map(([d,x,y],i)=>{
    const sample=clamp(t+step*d,from,to)
    return {time:shotAt(plan,sample,view).angle===center?sample:t,x,y,index:i}
  })
}
export type Exposure=ReturnType<typeof shutter>[number]
