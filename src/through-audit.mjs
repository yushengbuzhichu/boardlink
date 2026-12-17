import {segmentDistance} from './copper.mjs';

const need=(ok,m)=>{if(!ok)throw Error(m);};
const coords=(x,y)=>({x1:x,y1:y,x2:x,y2:y});
const fmt=n=>Number(n.toFixed(3));
const num=(...list)=>list.every(Number.isFinite);

/** Audit physical connectivity from copper and drill geometry. A net label
 * alone never joins two objects. A T-junction can fall inside a segment. */
export function auditThroughBoard(board,routing){
  const {width,height,parts,clearance=10,widths={}}=board,{tracks,vias}=routing;
  need(num(width,height,clearance)&&width>0&&height>0&&clearance>=8,'板框或铜间距无效');
  const shapes=[],drills=[],labels=new Set(),refs=new Set(),allNets=new Set();
  const root=i=>shapes[i].parent===i?i:shapes[i].parent=root(shapes[i].parent);
  let edge=Infinity,gap=Infinity,holeGap=Infinity,drillGap=Infinity,pads=0,npth=0,total=0;
  const add=(s,net,mask,radius,tag,extra={})=>{
    const {x1,y1,x2,y2}=s;
    need(num(x1,y1,x2,y2,radius)&&radius>0&&[1,2,3].includes(mask),tag+' 坐标或层不符');
    const x0=Math.min(x1,x2),x3=Math.max(x1,x2),y0=Math.min(y1,y2),y3=Math.max(y1,y2);
    edge=Math.min(edge,x0-radius,width-x3-radius,y0-radius,height-y3-radius);
    need(edge>=20,tag+' 距板边不足 20 mil');
    const obj={x1,y1,x2,y2,x0,y0,x3,y3,radius,tag,net,mask,parent:shapes.length,...extra};
    shapes.push(obj);
    return obj;
  };
  function drilled(p,tag,mechanical=false){
    need(num(p.drill)&&p.drill>0,tag+' 孔径无效');
    if(mechanical)need(!p.net&&p.plated===false,tag+' 非金属孔不能带网络或镀铜');
    else need(num(p.diameter)&&p.diameter-p.drill>=16,tag+' 孔环不足 8 mil');
    drills.push(add(coords(p.x,p.y),mechanical?null:p.net,3,(mechanical?p.drill:p.diameter)/2,tag,{drill:p.drill}));
  }
  for(const part of parts){
    need(part.ref&&!refs.has(part.ref)&&part.pads.length>0,'位号重复或没有焊盘');
    refs.add(part.ref);
    if(part.box){
      need(part.box.length===4&&num(part.x,part.y,...part.box),'器件外形字段不完整');
      const [x0,y0,x1,y1]=part.box;
      need(x0<x1&&y0<y1&&Math.min(part.x+x0,part.y+y0,width-part.x-x1,height-part.y-y1)>=12,part.ref+' 器件外形超出板边');
      for(const q of parts){
        if(q===part)break;
        if(!q.box)continue;
        const [a,b,c,d]=q.box;
        const space=Math.max(q.x+a-part.x-x1,part.x+x0-q.x-c,q.y+b-part.y-y1,part.y+y0-q.y-d);
        need(space>=8,part.ref+' 与 '+q.ref+' 器件预留空间不足');
      }
    }
    for(const p of part.pads){
      const tag=part.ref+'.'+p.number;
      need(String(p.number??'').length&&!labels.has(tag)&&typeof p.net==='string'&&p.net,tag+' 焊盘号重复或网络为空');
      labels.add(tag);allNets.add(p.net);drilled(p,tag);pads++;
    }
    for(const h of part.mechanical??[]){drilled(h,part.ref+' NPTH',true);npth++;}
  }
  for(const [i,h] of (board.mounting??[]).entries()){
    drilled(h,'M'+(i+1)+' NPTH',true);npth++;
    if(h.keepout!==undefined){
      need(num(h.keepout)&&h.keepout>=h.drill/2,'安装孔工具半径无效');
      need(Math.min(h.x,h.y,width-h.x,height-h.y)>=h.keepout,'安装孔工具空间超出板边');
      for(const p of parts)if(p.box){
        const [a,b,c,d]=p.box;
        const dx=Math.max(p.x+a-h.x,0,h.x-p.x-c),dy=Math.max(p.y+b-h.y,0,h.y-p.y-d);
        need(Math.hypot(dx,dy)>h.keepout,'安装孔与器件外形太近 '+p.ref);
      }
    }
  }
  for(const [i,v] of vias.entries()){
    need(allNets.has(v.net)&&v.diameter===34&&v.drill===16,'过孔规格或网络无效');
    drilled(v,'V'+i);
  }
  for(const [i,t] of tracks.entries()){
    const dx=Math.abs(t.x1-t.x2),dy=Math.abs(t.y1-t.y2);
    const tag='T'+i+' '+t.net;
    need(allNets.has(t.net)&&[1,2].includes(t.layer)&&t.width===(Object.hasOwn(widths,t.net)?widths[t.net]:12)&&t.width>=10&&t.width<=60,tag+' 网络、布线层或线宽无效');
    need((dx||dy)&&(!dx||!dy||Math.abs(dx-dy)<1e-7),tag+' 仅允许水平、垂直和 45° 线段');
    total+=Math.hypot(dx,dy);
    add(t,t.net,t.layer,t.width/2,tag,{ends:[false,false]});
  }
  need(pads>0,'没有可复核的电气焊盘');
  for(const [i,h] of (board.mounting??[]).entries())if(h.keepout!==undefined){
    for(const o of shapes){
      if(o.tag==='M'+(i+1)+' NPTH')continue;
      const distance=segmentDistance(coords(h.x,h.y),o)-o.radius;
      need(distance>h.keepout,'安装孔预留范围有铜或其他钻孔 '+o.tag);
    }
  }
  for(const [i,a] of drills.entries())for(let j=0;j<i;j++){
    const b=drills[j],d=segmentDistance(a,b);
    drillGap=Math.min(drillGap,d-(a.drill+b.drill)/2);
    need(drillGap>=12,'钻孔边距不足 '+a.tag+' / '+b.tag);
    if(a.net&&a.net===b.net)need(d-a.radius-b.radius>=8,'同网孔环相交或过近 '+a.tag+' / '+b.tag);
  }
  function touch(a,b){
    if(!a.ends)return;
    for(const [i,p] of [coords(a.x1,a.y1),coords(a.x2,a.y2)].entries())
      if(segmentDistance(p,b)<=b.radius+1e-6)a.ends[i]=true;
  }
  for(const [i,a] of shapes.entries())for(let j=0;j<i;j++){
    const b=shapes[j];
    if(!(a.mask&b.mask))continue;
    const r=a.radius+b.radius;
    const same=a.net!==null&&a.net===b.net,mechanical=!a.net||!b.net;
    const check=r+(same?0:mechanical?holeGap:gap);
    if(a.x0-b.x3>check||b.x0-a.x3>check||a.y0-b.y3>check||b.y0-a.y3>check)continue;
    const d=segmentDistance(a,b)-r;
    if(mechanical){
      if(a.net||b.net){
        holeGap=Math.min(holeGap,d);
        need(d>=Math.max(12,clearance)-1e-6,'定位孔过近 '+a.tag+' / '+b.tag+' '+fmt(d));
      }
    }else if(same){
      if(d<=1e-6){
        shapes[root(i)].parent=root(j);
        touch(a,b);touch(b,a);
      }
    }else{
      gap=Math.min(gap,d);
      need(d>=clearance-1e-6,'不同网络短接或间距不足 '+a.tag+' / '+b.tag+' '+fmt(d));
    }
  }
  const islands=new Map();
  for(const [i,a] of shapes.entries()){
    if(!a.net)continue;
    need(!a.ends||a.ends.every(Boolean),a.tag+' 走线有悬空端点');
    const r=root(i);
    need(!islands.has(a.net)||islands.get(a.net)===r,a.net+' 有断路或孤立铜箔 '+a.tag);
    islands.set(a.net,r);
  }
  const metric=n=>Number.isFinite(n)?fmt(n):null;
  return {passed:true,components:refs.size,pads,nets:islands.size,mechanical:npth,segments:tracks.length,vias:vias.length,
    copperLengthMil:fmt(total),clearanceMil:metric(gap),edgeMil:metric(edge),holeToCopperMil:metric(holeGap),drillGapMil:metric(drillGap)};
}
