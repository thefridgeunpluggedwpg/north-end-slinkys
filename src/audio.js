import { AUDIO_BANK } from './audio-bank.js';

const guns=new Set(['Pistol','Smg','Shotgun','Rifle']);
const volumes={
 Pistol:.78,Smg:.48,Shotgun:.88,Rifle:.70,pump:.48,
 dry:.4,swap:.25,step:.24,pickup:.55,
 zombieGroan:.60,zombieAttack:.72,zombieHit:.57,zombieDeath:.70,
 slinky:.52,hit:.42,hurt:.70,death:.75,wave:.45
};

export function createAudio(){
 const downloads=new Map(),buffers=new Map();
 const voices=new Set(),last=new Map(),recent=new Map();
 let ctx=null,master=null,limiter=null,preload=null,loading=null;
 let muted=false;
 const history=[];

 function fetchFiles(){
  if(!preload){
   preload=Promise.all(Object.values(AUDIO_BANK).flat().map(async file=>{
    const url=new URL('../assets/audio/'+file,import.meta.url);
    try{
     const r=await fetch(url);
     if(!r.ok)throw new Error('Audio '+file+': '+r.status);
     downloads.set(file,await r.arrayBuffer());
    }catch(e){console.warn(e);}
   }));
  }
  return preload;
 }

 function unlock(){
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)return;
  if(!ctx){
   try{
    ctx=new AC({latencyHint:'interactive'});
    master=ctx.createGain();master.gain.value=muted?0:.72;
    limiter=ctx.createDynamicsCompressor();
    limiter.threshold.value=-10;limiter.knee.value=6;limiter.ratio.value=20;
    limiter.attack.value=.002;limiter.release.value=.15;
    // A final soft ceiling keeps overlapping sounds below digital full scale.
    const ceiling=ctx.createWaveShaper();
    const curve=new Float32Array(2049);
    for(let i=0;i<curve.length;i++){
     const x=i/(curve.length-1)*2-1,a=Math.abs(x);
     const y=a<=.65?a:.65+.25*Math.tanh((a-.65)/.25);
     curve[i]=Math.sign(x)*y;
    }
    ceiling.curve=curve;
    limiter.connect(ceiling).connect(ctx.destination);
    master.connect(limiter);
    const analyser=ctx.createAnalyser();analyser.fftSize=2048;
    ceiling.connect(analyser);
    outputAnalyser=analyser;
   }catch(e){console.warn(e);return;}
  }
  // A silent buffer unlocks Web Audio during the Play tap on iOS Safari.
  try{
   const silent=ctx.createBufferSource();
   silent.buffer=ctx.createBuffer(1,1,ctx.sampleRate);
   silent.connect(ctx.destination);silent.start(0);
  }catch{}
  if(ctx.state!=='running')ctx.resume().catch(()=>{});
  load();
 }
 let outputAnalyser=null;

 function load(){
  if(!ctx)return Promise.resolve();
  if(!loading){
   loading=fetchFiles().then(async()=>{
    const items=[...downloads.entries()];
    let next=0;
    async function worker(){
     while(next<items.length){
      const [file,data]=items[next++];
      try{
       const buffer=await new Promise((resolve,reject)=>{
        const p=ctx.decodeAudioData(data,resolve,reject);
        if(p&&p.catch)p.catch(reject);
       });
       buffers.set(file,buffer);
       downloads.delete(file);
      }catch(e){console.warn('Could not decode '+file,e);}
     }
    }
    await Promise.all([worker(),worker(),worker(),worker()]);
   });
  }
  return loading;
 }

 function stopVoice(v,fade=.025){
  if(!voices.has(v))return;
  voices.delete(v);
  try{
   const t=ctx.currentTime;
   v.gain.gain.cancelScheduledValues(t);
   v.gain.gain.setValueAtTime(v.gain.gain.value,t);
   v.gain.gain.linearRampToValueAtTime(0,t+fade);
   v.source.stop(t+fade+.01);
  }catch{}
 }
 function stopWhere(test){for(const v of [...voices])if(test(v))stopVoice(v);}

 function updateListener(camera){
  if(!ctx)return;
  const l=ctx.listener,p=camera.position;
  camera.updateMatrixWorld();
  const e=camera.matrixWorld.elements;
  if(l.positionX){
   const t=ctx.currentTime;
   l.positionX.setTargetAtTime(p.x,t,.015);l.positionY.setTargetAtTime(p.y,t,.015);l.positionZ.setTargetAtTime(p.z,t,.015);
   l.forwardX.setTargetAtTime(-e[8],t,.015);l.forwardY.setTargetAtTime(-e[9],t,.015);l.forwardZ.setTargetAtTime(-e[10],t,.015);
   l.upX.setTargetAtTime(e[4],t,.015);l.upY.setTargetAtTime(e[5],t,.015);l.upZ.setTargetAtTime(e[6],t,.015);
  }else{
   l.setPosition(p.x,p.y,p.z);
   l.setOrientation(-e[8],-e[9],-e[10],e[4],e[5],e[6]);
  }
 }

 function play(name,entity=null,{gain:level=1,group=name}={}){
  if(!ctx||muted)return null;
  const files=AUDIO_BANK[name];
  if(!files)return null;
  const available=files.filter(f=>buffers.has(f));
  if(!available.length)return null;
  let choices=available.length>1?available.filter(f=>f!==last.get(name)):available;
  const file=choices[Math.floor(Math.random()*choices.length)];
  last.set(name,file);

  const all=[...voices];
  const same=all.filter(v=>v.group===group);
  const limit=name==='Smg'?6:guns.has(name)?4:name==='hit'?4:name==='step'?2:3;
  if(same.length>=limit)stopVoice(same[0]);
  if(guns.has(name)){
   const activeGuns=[...voices].filter(v=>guns.has(v.name));
   if(activeGuns.length>=10)stopVoice(activeGuns[0]);
  }
  if(voices.size>=24){
   const list=[...voices];
   stopVoice(list.find(v=>!guns.has(v.name))||list[0]);
  }

  const source=ctx.createBufferSource(),gain=ctx.createGain();
  source.buffer=buffers.get(file);
  const fixed=name.startsWith('reload');
  source.playbackRate.value=fixed?1:1+(Math.random()*.08-.04);
  gain.gain.value=(volumes[name]??.45)*level*(fixed?1:(.9+Math.random()*.1));
  source.connect(gain);
  let panner=null,position=null;
  if(entity){
   panner=ctx.createPanner();
   panner.panningModel='equalpower';
   panner.distanceModel='inverse';
   panner.refDistance=3;panner.rolloffFactor=1.1;panner.maxDistance=65;
   position={x:entity.x,y:(entity.y||0)+1.2,z:entity.z};
   if(panner.positionX){
    panner.positionX.value=position.x;panner.positionY.value=position.y;panner.positionZ.value=position.z;
   }else panner.setPosition(position.x,position.y,position.z);
   gain.connect(panner).connect(master);
  }else gain.connect(master);

  const v={name,file,group,source,gain,panner,entity,started:ctx.currentTime};
  voices.add(v);
  source.onended=()=>{voices.delete(v);source.disconnect();gain.disconnect();if(panner)panner.disconnect();};
  source.start();
  history.push({name,file,time:+ctx.currentTime.toFixed(3),position,rate:source.playbackRate.value});
  if(history.length>200)history.shift();
  return v;
 }

 function throttle(key,seconds){
  if(!ctx)return false;
  const now=ctx.currentTime;
  if(recent.has(key)&&now-recent.get(key)<seconds)return false;
  recent.set(key,now);return true;
 }

 function setMuted(value){
  muted=value;
  if(master){
   master.gain.cancelScheduledValues(ctx.currentTime);
   master.gain.setValueAtTime(muted?0:.72,ctx.currentTime);
  }
  if(muted)stopWhere(()=>true);
 }

 function pause(){if(ctx&&ctx.state==='running')ctx.suspend().catch(()=>{});}
 function resume(){if(ctx&&ctx.state!=='running')ctx.resume().catch(()=>{});}

 function update(camera){
  if(!ctx)return;
  for(const v of voices){
   if(!v.entity||!v.panner)continue;
   const e=v.entity,p=v.panner,t=ctx.currentTime;
   if(p.positionX){
    p.positionX.setTargetAtTime(e.x,t,.02);p.positionY.setTargetAtTime((e.y||0)+1.2,t,.02);p.positionZ.setTargetAtTime(e.z,t,.02);
   }else p.setPosition(e.x,(e.y||0)+1.2,e.z);
  }
  updateListener(camera);
 }

 return {
  preload:fetchFiles,unlock,load,play,throttle,setMuted,pause,resume,update,updateListener,
  stopWhere,clear(){stopWhere(()=>true);},
  get state(){return {context:ctx?.state||'none',loaded:buffers.size,total:Object.values(AUDIO_BANK).flat().length,voices:voices.size,muted};},
  history,buffers,
  get context(){return ctx;},
  get analyser(){return outputAnalyser;}
 };
}
