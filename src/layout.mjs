/** Two-layer through-hole interposer. Distances are in mil, seen from the top.
 * The input is a permutation of physical contact numbers, never wire indices.
 */
export function pinOrder(order){
  if(!Array.isArray(order)||order.length<2||order.length>16)throw Error('转接板需要 2 至 16 个针位');
  const out=Array.from(order,k=>{
    if(!['number','string'].includes(typeof k)||!/^([1-9]|1[0-6])$/.test(String(k))||Number(k)>order.length)throw Error('目标针号须从 1 连续编号，不能缺针或越界');
    return Number(k);
  });
  if(new Set(out).size!==out.length)throw Error('同一输出针不能分配给多个输入针');
  return out;
}

const PITCH=100;
const netName=(a,b)=>'L'+String(a).padStart(2,'0')+'_R'+String(b).padStart(2,'0');
const length=t=>Math.hypot(t.x2-t.x1,t.y2-t.y1);
const round=n=>Math.round(n*1000)/1000;

function bands(routes){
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
      const columns=[];
      if(channel){
        const moved=list.filter(t=>t.from!==t.to).map(t=>({
          t,low:Math.min(t.start,t.end-PITCH/2),high:Math.max(t.start,t.end-PITCH/2)
        })).sort((p,q)=>p.low-q.low||p.high-q.high||p.t.from-q.t.from);
        // Intervals have half-pitch resolution; non-overlapping intervals can
        // share their bottom-layer x coordinate while keeping the via rings apart.
        for(const {t,low,high} of moved){
          let i=columns.findIndex(end=>end<low);
          if(i===-1)i=columns.length;
          columns[i]=high;t.column=i;
        }
        for(const t of list)t.layer=1;
      }
      const span=channel?360+(columns.length-1)*64:220+Math.max(...list.map(t=>Math.abs(t.start-t.end)));
      groups.push({first:list[0].from,last,method:channel?'channel':'ordered',span,columns:columns.length});
    }
  }
  return groups;
}

export function layoutAdapter(request,{traceWidth=20}={}){
  const order=pinOrder(request);
  if(!Number.isInteger(traceWidth)||traceWidth<12||traceWidth>28)throw Error('本封装的线宽范围为 12 至 28 mil 整数');
  const n=order.length;
  const height=500+PITCH*(n-1),pinY=k=>height-250-PITCH*(k-1);
  const routes=order.map((to,i)=>({from:i+1,to,net:netName(i+1,to),start:pinY(i+1),end:pinY(to)}));
  const zones=bands(routes),span=Math.max(540,...zones.map(g=>g.span));
  const left=140,right=left+span,width=span+280;
  const components=['J51','J52'].map((ref,i)=>({ref,x:i?right:left,y:height/2,angle:180,pitch:PITCH,
    pads:order.map((_,j)=>({number:j+1,x:i?right:left,y:pinY(j+1),diameter:60,drill:40,
      net:routes[i?order.indexOf(j+1):j].net}))}));
  const tracks=[],vias=[];
  for(const t of routes){
    const {net,start,end,layer,column}=t;
    const line=(layer,x1,y1,x2,y2)=>{
      if(x1!==x2||y1!==y2)tracks.push({net,layer,width:traceWidth,x1,y1,x2,y2});
    };
    const before=tracks.length;
    if(start===end)line(layer,left,start,right,end);
    else if(column===undefined){
      const dx=Math.abs(start-end),x=(width-dx)/2;
      line(layer,left,start,x,start);
      line(layer,x,start,x+dx,end);
      line(layer,x+dx,end,right,end);
    }else{
      const zone=zones.find(z=>z.first<=t.from&&t.from<=z.last);
      const x=left+130+(span-zone.span)/2+64*column,y=end-PITCH/2;
      line(1,left,start,x,start);
      line(2,x,start,x,y);
      for(const row of [start,y])vias.push({net,x,y:row,diameter:34,drill:16});
      line(1,x,y,right-150,y);
      line(1,right-150,y,right-100,end);
      line(1,right-100,end,right,end);
    }
    t.lengthMil=round(tracks.slice(before).reduce((a,b)=>a+length(b),0));
    t.viaCount=column===undefined?0:2;
  }
  const metrics={nets:n,segments:tracks.length,vias:vias.length,
    lengthMm:round(tracks.reduce((s,t)=>s+length(t),0)*.0254),widthMm:round(width*.0254),heightMm:round(height*.0254)};
  return {format:'boardlink-layout/1',order,unit:'mil',width,height,traceWidth,components,zones,routes,tracks,vias,metrics};
}
