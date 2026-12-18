import {optimizeChannel} from './channel.mjs';
import {selectConnectors,choicesOf,rowOf,padOffset,legendOffset,locatingHoles} from './connectors.mjs';

import {mapContacts} from './pin-map.mjs';
export {pinOrder} from './pin-map.mjs';

const PITCH=100;
const netName=(a,b)=>'L'+String(a).padStart(2,'0')+'_R'+String(b).padStart(2,'0');
const length=t=>Math.hypot(t.x2-t.x1,t.y2-t.y1);
const round=n=>Math.round(n*1000)/1000;

function bands(routes,reference){
  // Split only at boundaries that no target crosses. Reuse the same corridor
  // on independent bands. This preserves via-free bands next to dense ones.
  const groups=[];
  let first=0,last=0;
  for(const r of routes){
    last=Math.max(last,r.to);
    if(r.from===last){
      const list=routes.slice(first,last);first=last;
      // For each increasing sequence use one copper layer. Put each contact
      // after the largest strictly smaller tail. A third tail requires a detour
      // in this family of monotone, no-via routes.
      const tails=[];
      for(const x of list){
        let k=-1;
        for(let j=0;j<tails.length;j++)if(tails[j]<x.to&&(k<0||tails[j]>tails[k]))k=j;
        if(k===-1)k=tails.length;
        tails[k]=x.to;
        x.layer=k+1;
      }
      const channel=tails.length>2;
      const stats=channel?optimizeChannel(list,{reference}):{columns:0};
      if(channel)for(const t of list)t.layer=t.column===undefined||t.viaIn?1:2;
      const span=channel?360+(stats.columns-1)*64:220+Math.max(...list.map(t=>Math.abs(t.start-t.end)));
      groups.push({first:list[0].from,last,method:channel?'channel':'ordered',span,...stats});
    }
  }
  return groups;
}

export function layoutAdapter(request,{traceWidth=20,reference=false,connectors}={}){
  const {map,counts,pairs,spares}=mapContacts(request),{order}=map;
  if(!Number.isInteger(traceWidth)||traceWidth<12||traceWidth>28)throw Error('本封装的线宽范围为 12 至 28 mil 整数');
  const n=pairs.length,pair=selectConnectors(counts,connectors),[a,b]=pair;
  // Rank only occupied pads on each side. An increasing fan maps the real
  // rows to a compact 100 mil lattice without inventing paths at empty pads.
  const radius=(n-1)*PITCH/2;
  const margin=pair.map(c=>Math.max(140,legendOffset(c)+55));
  const reach=pair.map(c=>padOffset(c,c.count));
  const height=2*Math.ceil(Math.max(250+radius,...pair.map((c,i)=>reach[i]+Math.max(250,c.end+194))));
  const pinY=row=>height/2+radius-PITCH*(row-1);
  const inputs=pairs.slice().sort((x,y)=>rowOf(a,x.from)-rowOf(a,y.from));
  const outputs=pairs.slice().sort((x,y)=>rowOf(b,x.to)-rowOf(b,y.to));
  const physical=inputs.map(({from:pin,to:target},i)=>{
    const from=i+1,to=outputs.findIndex(p=>p.to===target)+1;
    return {from,to,pin,target,net:netName(pin,target),start:pinY(from),end:pinY(to)};
  });
  const fan=pair.map((c,i)=>{
    const d=Math.max(...physical.map(r=>Math.abs((c.angle===180?-1:1)*padOffset(c,i?r.target:r.pin)
      -((i?r.end:r.start)-height/2))));
    return d===0?0:Math.ceil(d)+144;
  });
  const zones=bands(physical,reference),span=Math.max(540,...zones.map(g=>g.span));
  const left=margin[0]+fan[0],right=left+span,width=right+fan[1]+margin[1];
  const components=pair.map((spec,i)=>{
    const x=i?width-margin[i]:margin[i],y=height/2;
    return {ref:spec.ref,x,y,angle:spec.angle,pitch:spec.pitch,spec,mechanical:locatingHoles(spec,x,y),
      pads:Array.from({length:spec.count},(_,j)=>({number:j+1,x,y:y+(spec.angle===180?-1:1)*padOffset(spec,j+1),
        diameter:spec.diameter,drill:spec.drill,net:physical.find(r=>(i?r.target:r.pin)===j+1)?.net??''}))};
  });
  const tracks=[],vias=[];
  for(const t of physical){
    const {net,start,end,layer,column}=t;
    const before=tracks.length;
    const line=(layer,x1,y1,x2,y2)=>{
      if(x1===x2&&y1===y2)return;
      const prev=tracks.at(-1);
      if(tracks.length>before&&prev.layer===layer&&prev.x2===x1&&prev.y2===y1&&
          y1===y2&&prev.y1===y1&&x1<x2&&prev.x1<x1){prev.x2=x2;return;}
      tracks.push({net,layer,width:traceWidth,x1,y1,x2,y2});
    };
    const approach=(layer,x1,y1,x2,y2)=>{
      const dx=Math.abs(y2-y1),mid=(x1+x2)/2;
      if(!dx)return line(layer,x1,y1,x2,y2);
      line(layer,x1,y1,mid-dx/2,y1);
      line(layer,mid-dx/2,y1,mid+dx/2,y2);
      line(layer,mid+dx/2,y2,x2,y2);
    };
    const p=components[0].pads[t.pin-1],q=components[1].pads[t.target-1];
    approach(layer,p.x,p.y,left,start);
    if(start===end)line(layer,left,start,right,end);
    else if(column===undefined)approach(layer,left,start,right,end);
    else{
      const zone=zones.find(z=>z.first<=t.from&&t.from<=z.last);
      const x=left+130+(span-zone.span)/2+64*column,y=end-PITCH/2;
      const dir=Math.sign(y-start),cut=Math.min(30,Math.abs(y-start)/2);
      const a=t.viaIn?0:cut,b=t.viaOut?0:cut,out=t.viaOut?1:2;
      line(layer,left,start,x-a,start);
      if(a)line(2,x-a,start,x,start+dir*a);
      else vias.push({net,x,y:start,diameter:34,drill:16});
      line(2,x,start+dir*a,x,y-dir*b);
      if(b)line(2,x,y-dir*b,x+b,y);
      else vias.push({net,x,y,diameter:34,drill:16});
      line(out,x+b,y,right-150,y);
      line(out,right-150,y,right-100,end);
      line(out,right-100,end,right,end);
    }
    approach(tracks.at(-1).layer,right,end,q.x,q.y);
    t.lengthMil=round(tracks.slice(before).reduce((a,b)=>a+length(b),0));
    t.viaCount=column===undefined?0:Number(t.viaIn)+Number(t.viaOut);
  }
  const routes=physical.map(({pin,target,from,to,...r})=>({from:pin,to:target,rowIn:from,rowOut:to,...r})).sort((a,b)=>a.from-b.from);
  const metrics={nets:n,segments:tracks.length,vias:vias.length,
    lengthMm:round(tracks.reduce((s,t)=>s+length(t),0)*.0254),widthMm:round(width*.0254),heightMm:round(height*.0254)};
  return {format:spares.length?'boardlink-layout/2':'boardlink-layout/1',order,...(spares.length?{map,spares}:{}),unit:'mil',width,height,traceWidth,connectors:choicesOf(pair),
    connectorSpecs:Object.fromEntries(pair.map(t=>[t.ref,t])),
    components,zones,routes,tracks,vias,metrics};
}
