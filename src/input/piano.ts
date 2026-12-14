import { clamp, type Note } from '../music/score'
import { pianoRate as sampleRate } from './audio'
import mel from './mel.json' with {type:'json'}

// The piano model works on 128 ms Hann windows of mono audio at 16 kHz.
// Each row has 229 triangular filters and a 10 ms hop. mel.json stores the
// first non-zero frequency bin followed by the weights of each filter.
export const hop=160
const N=2048
const hann=new Float64Array(N)
const cosine=new Float64Array(N/2)
const sine=new Float64Array(N/2)
const reflected=new Uint16Array(N)
for(let j=0;j<N;j++){
  const t=2*Math.PI*j/N
  hann[j]=.5-.5*Math.cos(t)
  reflected[j]=(reflected[j>>>1]>>>1)|((j&1)*(N>>1))
  if(j<N/2){cosine[j]=Math.cos(t);sine[j]=-Math.sin(t)}
}

// Compute only the required slice. A fifteen-minute import need never keep
// the full spectrogram or a copy of all the convolution activations in RAM.
export function logMel(pcm:Float32Array,from:number,to:number,gain=1) {
  const real=new Float64Array(N),imag=new Float64Array(N)
  const out=new Float32Array((to-from)*mel.length)
  let dest=0
  for(let t=from;t<to;t++){
    const offset=t*hop-N/2
    for(let j=0;j<N;j++){
      let k=offset+j
      if(k<0)k=-k
      if(k>=pcm.length)k=2*(pcm.length-1)-k
      real[reflected[j]]=(pcm[k]??0)*gain*hann[j]
    }
    imag.fill(0)
    for(let m=2;m<=N;m*=2){
      const half=m>>>1, stride=N/m
      for(let i=0;i<N;i+=m){
        for(let j=i,k=0;j<i+half;++j,k+=stride){
          const a=j+half
          const u=real[a]*cosine[k]-imag[a]*sine[k]
          const v=real[a]*sine[k]+imag[a]*cosine[k]
          real[a]=real[j]-u
          imag[a]=imag[j]-v
          real[j]+=u
          imag[j]+=v
        }
      }
    }
    for(let j=0;j<=N/2;j++)real[j]=real[j]*real[j]+imag[j]*imag[j]
    for(const band of mel){
      let energy=0
      for(let i=1;i<band.length;i++)energy+=band[i]*real[band[0]+i-1]
      out[dest++]=10*Math.log10(Math.max(energy,1e-10))
    }
  }
  return out
}

export type Prediction=Record<'onset'|'velocity'|'frame'|'offset',Float32Array>
export type Candidate=Note & {strength:number,confidence:number}

export function pianoNotes(p:Prediction,pcm:Float32Array){
  const seconds=pcm.length/sampleRate
  const candidates:Candidate[]=[]
  const frames=Math.floor(p.onset.length/88)
  for(let key=0;key<88;++key){
    const value=(series:Float32Array,i:number)=>series[i*88+key]??0
    const isPeak=(a:Float32Array,i:number)=>value(a,i)>=value(a,i-1) && value(a,i)>value(a,i+1)
    const timing=(a:Float32Array,i:number)=>{
      // Quadratic interpolation around the local maximum of a regression.
      const l=value(a,i-1),r=value(a,i+1)
      const delta=.5*(r-l)/Math.max(.00001,2*value(a,i)-l-r)
      return clamp((i+clamp(delta,-.5,.5))/100,0,seconds)
    }
    const attacks:number[]=[]
    for(let i=0;i<frames;i++){
      if(value(p.onset,i)<.36 || !isPeak(p.onset,i))continue
      const prev=attacks.at(-1)
      if(prev!==undefined && i-prev<4){
        if(value(p.onset,i)>value(p.onset,prev))attacks[attacks.length-1]=i
      }else attacks.push(i)
    }
    for(const [index,i] of attacks.entries()){
      const at=timing(p.onset,i)
      if(at>seconds-.018)continue
      const strength=value(p.onset,i)
      let confidence=0
      for(let k=i;k<Math.min(i+6,frames);k++)confidence+=value(p.frame,k)
      confidence/=Math.min(6,frames-i)
      if(confidence<.08 && strength<.6) continue
      const limit=Math.min(frames,attacks[index+1]??Infinity,i+1800)
      let stop=limit,offPeak=-1
      for(let k=i+3;k<limit;k++){
        if(value(p.offset,k)>.36 && isPeak(p.offset,k)) offPeak=k
        if(value(p.frame,k)<.25 && value(p.frame,k+1)<.25){
          stop=k
          break
        }
      }
      // Use the release regression when it agrees with the key activity.
      const lifted=offPeak>=0 && stop-offPeak<=Math.max(7,(stop-i)*.45)
        ?timing(p.offset,offPeak):stop/100
      const off=clamp(lifted,at+.035,seconds)
      const velocity=clamp(value(p.velocity,i),.08,1)
      candidates.push({midi:key+21,at,off,tail:off,velocity,strength,confidence})
    }
  }
  return groupAttacks(candidates,pcm)
}

// Look for independent support for the upper octave. Its fourth partial
// is usually much weaker if only the lower string is vibrating. Measure
// just these frequency bands with Goertzel filters over a 96 ms window.
export function partialRatio(pcm:Float32Array,n:Note) {
  const start=Math.floor(n.at*sampleRate), count=1536
  const bass=440*2**((n.midi-81)/12)
  const power=(frequency:number)=>{
    let best=0
    for(const delta of [-9,0,9,18]){
      const c=2*Math.cos(2*Math.PI*(frequency+delta)/sampleRate)
      let a=0,b=0
      for(let i=0;i<count;i++){
        const x=(pcm[start+i]??0)*hann[Math.round(i*N/count)]
        const next=x+c*a-b
        b=a;a=next
      }
      best=Math.max(best,a*a+b*b-c*a*b)
    }
    return best
  }
  return 10*Math.log10((power(bass*8)+1e-9)/(power(bass)+1e-9))
}

export function groupAttacks(candidates:Candidate[],pcm:Float32Array){
  candidates.sort((a,b)=>a.at-b.at || a.midi-b.midi)
  const notes:Note[]=[]
  for(let i=0;i<candidates.length;){
    const start=i
    while(i<candidates.length && candidates[i].at-candidates[start].at<.012)++i
    const group=candidates.slice(start,i)
    const at=group[Math.floor(group.length/2)].at
    for(const n of group){
      const lower=group.find(m=>m.midi===n.midi-12)
      // Avoid mistaking residual ringing at a video cut for a fresh attack.
      if(n.at<.025 && n.strength<.53)continue
      if(lower && Math.abs(lower.at-n.at)<.008 && lower.confidence>.70 &&
        lower.strength>.74 && n.velocity<lower.velocity){
        if(n.confidence<.45)continue
        // In the treble the fourth partial can be too faint to measure.
        // Restrict the spectral check to the bass and middle registers.
        if(lower.confidence>.88 && n.midi<=78 && ((n.confidence<.94 &&
          n.velocity<lower.velocity*.935) || partialRatio(pcm,n)<-31))continue
      }
      notes.push({midi:n.midi,velocity:n.velocity,at,off:n.off,tail:n.tail})
    }
  }
  return notes
}
