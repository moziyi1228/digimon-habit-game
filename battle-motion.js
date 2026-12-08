"use strict";

const DigiMotion = (() => {
 const byId = id => document.getElementById(id);
 const reduced = matchMedia("(prefers-reduced-motion: reduce)");
 const sources = new WeakMap();
 const originalClips = new Set(["evolve-0","evolve-1","evolve-2","strike-0","strike-1","strike-2","strike-3"]);
 const canvas = byId("battleFX");
 const context = canvas.getContext("2d");
 const palettes = {
  pepper:["#fff3a7","#ff982f","#fc4827"], flame:["#fff8c9","#ff6b2b","#c52f21"],
  missiles:["#fef8d2","#8fe7fc","#f99751"], gaia:["#fffce0","#ffd554","#fb8f2e"],
  breath:["#fff0ba","#ff6f32","#ce352c"], laser:["#f5fffe","#6af4ff","#2197cf"],
  shadow:["#f6caff","#bd64ff","#713dbf"]
 };
 const profiles = {
  pepper:{charge:210, travel:300, impact:440},
  flame:{charge:280, travel:530, impact:520},
  missiles:{charge:270, travel:680, impact:640},
  gaia:{charge:450, travel:540, impact:740},
  breath:{charge:400, travel:610, impact:460},
  laser:{charge:420, travel:560, impact:500},
  shadow:{charge:580, travel:600, impact:650}
 };

 function image(img, src, alt, ...fallbacks){
  img.alt=alt;
  if(sources.get(img)===src)return;
  sources.set(img,src);
  const candidates=[...new Set(fallbacks.filter(item=>item&&item!==src))];
  img.onerror=()=>{
   if(candidates.length)img.src=candidates.shift();
   else img.onerror=null;
  };
  img.src=src;
 }

 function timeline(duration, draw, signal){
  if(signal?.aborted)return Promise.resolve(false);
  return new Promise(resolve=>{
   const start=performance.now();
   let frame;
   let timeout;
   const finish=ok=>{
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    signal?.removeEventListener("abort",abort);
    resolve(ok);
   };
   const abort=()=>finish(false);
   const tick=time=>{
    const elapsed=Math.max(0,time-start);
    draw(Math.min(1,elapsed/duration),elapsed);
    if(elapsed>=duration)finish(true);
    else frame=requestAnimationFrame(tick);
   };
   signal?.addEventListener("abort",abort,{once:true});
   frame=requestAnimationFrame(tick);
   timeout=setTimeout(()=>finish(true),duration+120);
  });
 }

 function cinema({kind,theme,label,title,before,after,clip,duration,signal}){
  const dialog=byId("cinema"), frame=byId("cinemaFrame"), video=byId("cinemaVideo");
  if(signal?.aborted)return Promise.resolve(false);
  if(reduced.matches)return Promise.resolve(true);
  if(dialog.open)return Promise.resolve(false);
  frame.dataset.kind=kind;
  frame.dataset.theme=theme;
  frame.style.setProperty("--duration",duration+"ms");
  byId("cinemaLabel").textContent=label;
  byId("cinemaTitle").textContent=title;
  image(byId("cinemaBefore"),...before);
  byId("cinemaAfter").hidden=!after;
  if(after)image(byId("cinemaAfter"),...after);
  dialog.showModal();
  return new Promise(resolve=>{
   let timer;
   const arm=(ms,callback=()=>finish(true))=>{clearTimeout(timer);timer=setTimeout(callback,ms);};
   const finish=ok=>{
    clearTimeout(timer);
    signal?.removeEventListener("abort",abort);
    byId("cinemaSkip").onclick=null;
    dialog.oncancel=null;
    video.onplaying=null;
    video.onended=null;
    video.onerror=null;
    video.pause();
    if(video.hasAttribute("src")){
     video.removeAttribute("src");
     video.load();
    }
    video.hidden=true;
    dialog.close();
    resolve(ok);
   };
   const abort=()=>finish(false);
   arm(duration);
   signal?.addEventListener("abort",abort,{once:true});
   byId("cinemaSkip").onclick=()=>finish(true);
   dialog.oncancel=e=>{e.preventDefault();finish(true);};
   if(clip){
    const play=original=>{
     arm(original?4500:duration,original?()=>play(false):undefined);
     video.hidden=true;
     video.dataset.source=original?"original":"local";
     video.src="assets/"+(original?"original/":"animation/")+clip+".mp4";
     video.play().catch(()=>{});
    };
    video.onplaying=()=>{
     video.hidden=false;
     if(Number.isFinite(video.duration))arm((video.duration-video.currentTime)*1000+650);
    };
    video.onended=()=>finish(true);
    video.onerror=()=>{
     video.hidden=true;
     if(video.dataset.source==="original")play(false);
    };
    play(originalClips.has(clip));
   }
  });
 }

 function startFrame(){
  const bounds=canvas.getBoundingClientRect();
  const scale=Math.min(devicePixelRatio||1,2);
  const width=Math.round(bounds.width*scale), height=Math.round(bounds.height*scale);
  if(canvas.width!==width||canvas.height!==height){
   canvas.width=width;
   canvas.height=height;
  }
  context.setTransform(scale,0,0,scale,0,0);
  context.clearRect(0,0,bounds.width,bounds.height);
  return bounds;
 }
 function resetCanvas(){
  if(!context)return;
  context.setTransform(1,0,0,1,0,0);
  context.clearRect(0,0,canvas.width,canvas.height);
 }
 function clearArena(){
  resetCanvas();
  for(const side of ["ally","enemy"]){
   delete byId(side+"Figure").dataset.pose;
   byId(side+"Damage").textContent="";
  }
 }
 function position(side,bounds){
  const rect=byId(side+"Figure").getBoundingClientRect();
  return {x:rect.left-bounds.left+rect.width*(side==="ally"?.63:.41),y:rect.top-bounds.top+rect.height*.44};
 }
 const blend=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
 const clamp=t=>Math.max(0,Math.min(1,t));
 function halo({x,y},r,colors,alpha=1){
  if(r<.5)return;
  const gradient=context.createRadialGradient(x,y,r*.06,x,y,r);
  gradient.addColorStop(0,colors[0]);
  gradient.addColorStop(.31,colors[1]);
  gradient.addColorStop(.66,colors[2]+"c9");
  gradient.addColorStop(1,colors[2]+"00");
  context.globalAlpha=alpha;
  context.fillStyle=gradient;
  context.beginPath();
  context.arc(x,y,r,0,Math.PI*2);
  context.fill();
  context.globalAlpha=1;
 }
 function ring({x,y},r,color,alpha=1,width=2,tilt=0){
  if(r<1)return;
  context.globalAlpha=alpha;
  context.strokeStyle=color;
  context.lineWidth=width;
  context.beginPath();
  context.ellipse(x,y,r,r*.68,tilt,0,Math.PI*2);
  context.stroke();
  context.globalAlpha=1;
 }
 function sparks(origin,progress,palette,count,spread,seed=0){
  for(let i=0;i<count;i++){
   const angle=i*2.39996+seed, distance=spread*(.27+(i%7)*.11)*progress;
   const x=origin.x+Math.cos(angle)*distance, y=origin.y+Math.sin(angle)*distance+progress*progress*14;
   context.globalAlpha=1-progress;
   context.fillStyle=palette[i%3];
   const size=Math.max(1,(i%4+2)*(1-progress));
   context.fillRect(x,y,size*1.6,size);
  }
  context.globalAlpha=1;
 }
 function bolt(a,b,color,width,alpha=1){
  context.globalAlpha=alpha;
  context.strokeStyle=color;
  context.lineWidth=width;
  context.lineCap="round";
  context.beginPath();
  context.moveTo(a.x,a.y);
  context.lineTo(b.x,b.y);
  context.stroke();
  context.globalAlpha=1;
 }
 function flame(from,to,t,palette,radius,long){
  const p=blend(from,to,t);
  const length=long?13:5;
  for(let i=length;i>=1;i--){
   const tail=blend(from,to,Math.max(0,t-i*(long?.018:.015)));
   tail.y+=Math.sin(i*.8+t*13)*i*.7;
   halo(tail,radius*(1-i/(length+3)),palette,.72*(1-i/(length+1)));
  }
  halo(p,radius,palette);
 }
 function rockets(from,to,t,palette){
  for(let lane=0;lane<2;lane++){
   const travel=clamp((t-lane*.12)/.88);
   if(!travel)continue;
   const arc=part=>{
    const p=blend(from,to,part);
    p.y-=Math.sin(Math.PI*part)*(lane?20:65);
    return p;
   };
   const p=arc(travel), previous=arc(Math.max(0,travel-.035));
   for(let i=10;i>0;i--){
    halo(arc(Math.max(0,travel-i*.026)),5+i*.85,["#d8e3df","#8094a2","#435567"],.58-i*.044);
   }
   bolt(previous,p,palette[0],6);
   bolt(arc(Math.max(0,travel-.07)),previous,palette[2],4);
   halo(p,5,palette,.86);
  }
 }
 function projectile(kind,from,to,t,scale){
  const palette=palettes[kind];
  const p=blend(from,to,t);
  switch(kind){
   case "pepper": flame(from,to,t,palette,16*scale,false);break;
   case "flame": flame(from,to,t,palette,38*scale,true);break;
   case "missiles": rockets(from,to,t,palette);break;
   case "gaia":
    halo(p,56*scale,palette);
    ring(p,(48+7*Math.sin(t*20))*scale,palette[0],.86,2,t*5);
    ring(p,63*scale,palette[1],.62,3,-t*5);
    sparks(p,.56,palette,14,95*scale,t*5);
    break;
   case "breath":
    for(let i=0;i<24;i++){
     const progress=clamp(t*1.28-i*.021);
     const mote=blend(from,to,progress);
     mote.y+=Math.sin(i*2.4+t*12)*(5+i*.62)*progress*scale;
     halo(mote,(12+(i%6)*3)*scale,palette,.25+(i%5)*.112);
    }
    break;
   case "laser": {
    const pulse=.66+.34*Math.sin(t*21)**2;
    bolt(from,p,palette[2],18*scale,.5*pulse);
    bolt(from,p,palette[1],8*scale,.9*pulse);
    bolt(from,p,palette[0],2*scale,pulse);
    const shell=blend(from,to,clamp((t-.22)*1.28));
    shell.y+=12*scale;
    halo(shell,10*scale,palette);
    break;
   }
   case "shadow":
    halo(p,39*scale,palette);
    halo(p,20*scale,["#21143d","#342050","#7542c2"]);
    for(let i=0;i<3;i++)ring(p,(20+i*9+(t*35)%9)*scale,palette[i],.82,2,t*7+i);
    sparks(p,.46,palette,11,65*scale,-t*7);
    break;
  }
 }

 async function flight(kind,source,target,signal){
  if(reduced.matches||!context)return timeline(90,()=>{},signal);
  const actor=byId(source+"Figure"), palette=palettes[kind], profile=profiles[kind];
  actor.dataset.pose="charge";
  const charged=await timeline(profile.charge,t=>{
   const bounds=startFrame(),p=position(source,bounds),scale=Math.min(bounds.width/610,1);
   const radius=(kind==="shadow"||kind==="gaia"?39:24)*scale;
   halo(p,Math.sin(t*Math.PI/2)*radius,palette,.9);
   for(let i=0;i<3;i++)ring(p,((1-t)*32+9+i*8)*scale,palette[i],t*.75,2,t*1.2+i);
  },signal);
  if(!charged){resetCanvas();return false;}
  actor.dataset.pose="attack";
  const sent=await timeline(profile.travel,t=>{
   const bounds=startFrame();
   projectile(kind,position(source,bounds),position(target,bounds),t,Math.min(bounds.width/610,1));
  },signal);
  delete actor.dataset.pose;
  resetCanvas();
  return sent;
 }

 async function impact(kind,target,damage,signal,victory=false){
  if(signal.aborted)return false;
  const actor=byId(target+"Figure"), number=byId(target+"Damage"), palette=palettes[kind];
  actor.dataset.pose=victory?"defeated":"hit";
  number.textContent="−"+damage;
  const hit=await timeline(reduced.matches?110:profiles[kind].impact+(victory?230:0),t=>{
   if(reduced.matches||!context)return;
   const bounds=startFrame(),p=position(target,bounds),scale=Math.min(bounds.width/610,1);
   if(kind==="missiles"){
    for(let i=0;i<2;i++){
     const beat=clamp((t-i*.28)*1.5);
     if(!beat)continue;
     const center={x:p.x+(i-1)*24*scale,y:p.y+(1-i)*15*scale};
     halo(center,(13+39*beat)*scale,["#fff4c2","#ffab47","#ad5340"],1-beat);
     sparks(center,beat,palette,20,76*scale,i);
    }
   }else{
    halo(p,(22+44*t)*scale,palette,.85*(1-t));
    sparks(p,t,palette,kind==="laser"?29:18,85*scale);
    if(kind==="gaia"||kind==="shadow"){
     for(let i=0;i<3;i++){
      const wave=clamp((t-i*.13)*1.3);
      if(wave)ring(p,(12+108*wave)*scale,palette[i],1-wave,3,kind==="shadow"?.55:0);
     }
    }
   }
   if(victory){
    const ally=position("ally",bounds);
    ring(ally,24+103*t,"#ffe597",1-t,3);
    sparks(ally,t,["#fff9ce","#ffd873","#b7fff0"],34,130*scale);
   }
  },signal);
  if(!victory)delete actor.dataset.pose;
  number.textContent="";
  resetCanvas();
  return hit;
 }

 return {image,reduced,cinema,flight,impact,clearArena};
})();
