import {mapContacts} from './pin-map.mjs';
import {selectConnectors,padOffset,outlineOf,locatingHoles} from './connectors.mjs';

const need=(ok,message)=>{if(!ok)throw Error(message);};
const positive=n=>Number.isFinite(n)&&n>0;
const dpoint=(x,y,t)=>{
  const dx=t.x2-t.x1,dy=t.y2-t.y1;
  const a=Math.min(1,Math.max(0,((x-t.x1)*dx+(y-t.y1)*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-t.x1-a*dx,y-t.y1-a*dy);
};
function opposite(a,b){
  const cross=(x,y)=>(a.x2-a.x1)*(y-a.y1)-(a.y2-a.y1)*(x-a.x1);
  return cross(b.x1,b.y1)*cross(b.x2,b.y2)<0;
}
export function segmentDistance(a,b){
  if(opposite(a,b)&&opposite(b,a))return 0;
  return Math.min(dpoint(a.x1,a.y1,b),dpoint(a.x2,a.y2,b),dpoint(b.x1,b.y1,a),dpoint(b.x2,b.y2,a));
}

/** Verify actual copper rather than declared routing summaries. Circular pads
 * and vias touch both layers. Lines are round-ended capsules. This audit is
 * limited to the listed single-row through-hole families.
 */
export function auditCopper(board,expected=board.map??board.order){
  const {pairs,spares,counts}=mapContacts(expected),n=pairs.length;
  const {components,tracks,vias,width,height,traceWidth}=board;
  const pair=selectConnectors(counts,board.connectors);
  need(board.unit==='mil'&&positive(width)&&positive(height)&&width<=5000&&height<=5000,'板框或坐标单位无效');
  need(Number.isInteger(traceWidth)&&traceWidth>=12&&traceWidth<=28,'线宽不在验证范围');
  need(components?.length===2&&Array.isArray(tracks)&&tracks.length<=n*12&&Array.isArray(vias)&&vias.length<=n*4,'转接板几何数量异常');
  const objects=[],mechanical=[],ends=new Map(),byNet=new Map(),isolated=[];
  let edge=Infinity;
  const add=(s,tag,mask,radius,spare=false)=>{
    const {x1,y1,x2,y2}=s;
    // Blank editor nets are unrelated islands. Give every spare its own
    // identity inside the geometry audit so clearance also covers spare pairs.
    const net=spare?Symbol(tag):s.net;
    need([x1,x2,y1,y2].every(Number.isFinite)&&(spare||typeof net==='string'&&net.length>0),tag+' 的坐标或网络无效');
    const x0=Math.min(x1,x2),x3=Math.max(x1,x2),y0=Math.min(y1,y2),y3=Math.max(y1,y2);
    edge=Math.min(edge,x0-radius,width-x3-radius,y0-radius,height-y3-radius);
    need(edge>=20,tag+' 离板边不足 20 mil');
    const obj={x1,y1,x2,y2,x0,x3,y0,y3,mask,radius,net,tag,index:objects.length};
    objects.push(obj);
    if(!byNet.has(net))byNet.set(net,[]);
    byNet.get(net).push(obj);
    return obj;
  };
  // Graph nodes are layer-specific track ends. A through hole is the only
  // allowed way to jump between layers. Each trace must form one simple path.
  function end(x,y,layer,obj){
    const key=layer+'/'+x+'/'+y;
    if(!ends.has(key))ends.set(key,[]);
    ends.get(key).push(obj.index);
  }
  const hole=(p,tag,via,spec)=>{
    need(positive(p.drill)&&positive(p.diameter)&&p.diameter-p.drill>=16,tag+' 孔径或环宽不足');
    if(via)need(p.diameter===34&&p.drill===16,tag+' 过孔尺寸不同');
    else need(p.diameter===spec.diameter&&p.drill===spec.drill,tag+' 封装孔径不同');
    const spare=!via&&spares.includes(tag);
    if(spare)need(p.net==='',tag+' 预留孔不能分配网络');
    const obj=add({x1:p.x,x2:p.x,y1:p.y,y2:p.y,net:p.net},tag,3,p.diameter/2,spare);
    if(spare)isolated.push(obj);
    end(p.x,p.y,1,obj);end(p.x,p.y,2,obj);
    return obj;
  };
  const heads=pair.map(spec=>{
    const {ref}=spec;
    const c=components.find(c=>c.ref===ref);
    need(c?.pads?.length===spec.count&&c.angle===spec.angle&&c.pitch===spec.pitch&&Number.isFinite(c.x)&&Number.isFinite(c.y),'连接器数量、角度或节距异常');
    const fixed=locatingHoles(spec,c.x,c.y),actual=c.mechanical??[];
    need(Array.isArray(actual)&&actual.length===fixed.length,ref+' 非金属化定位孔数不符');
    for(const [k,h] of actual.entries()){
      const target=fixed[k];
      need(h&&h.plated===false&&h.net===undefined&&h.x===target.x&&h.y===target.y&&h.drill===target.drill,
        ref+' 定位孔位置、孔径、镀层或网络不符');
      need(Math.min(h.x,width-h.x,h.y,height-h.y)-h.drill/2>=20,ref+' 定位孔离板边不足 20 mil');
      mechanical.push(h);
    }
    const [,bottom,side,top]=outlineOf(spec);
    need(Math.min(c.x-side,width-c.x-side,c.y+bottom,height-c.y-top)>=12,ref+' 外壳超出板边预留范围');
    return Array.from({length:spec.count},(_,i)=>{
      const p=c.pads.find(p=>p.number===i+1),tag=ref+'.'+(i+1);
      need(p&&p.x===c.x&&p.y===c.y+(spec.angle===180?-1:1)*padOffset(spec,i+1),tag+' 焊盘落点偏离封装');
      return hole(p,tag,false,spec);
    });
  });
  need(heads[0][0].x1+pair[0].side+pair[1].side+60<=heads[1][0].x1,'两端外壳之间需预留装配空间');
  need(byNet.size===n+spares.length&&new Set(heads[0].map(h=>h.net)).size===counts[0],'输入端焊盘网络未一一隔离');
  for(const {from,to} of pairs)need(heads[0][from-1].net===heads[1][to-1].net,'铜网与指定输入输出映射不符');
  for(const [i,t] of tracks.entries()){
    const x=Math.abs(t.x2-t.x1),y=Math.abs(t.y2-t.y1);
    need((t.layer===1||t.layer===2)&&t.width===traceWidth&&(x||y)&&(!x||!y||x===y),'走线层、宽度或 45° 方向异常');
    const o=add(t,'走线 '+(i+1),t.layer,t.width/2);
    end(t.x1,t.y1,t.layer,o);end(t.x2,t.y2,t.layer,o);
  }
  vias.forEach((v,i)=>hole(v,'过孔 '+(i+1),true));
  need(byNet.size===n+spares.length,'发现未指定的额外铜网');
  // Mechanical holes pass through both copper layers and have no net.
  // Evaluate them against every object including the closest same-pin track.
  let holeGap=Infinity;
  for(const h of mechanical)for(const o of objects){
    holeGap=Math.min(holeGap,dpoint(h.x,h.y,o)-o.radius-h.drill/2);
    need(holeGap>=12,'非金属化定位孔距铜不足 12 mil · '+o.tag);
  }
  let gap=Infinity,closest;
  // Compare every pair sharing copper. Skip a pair only if its bounding boxes
  // already prove it cannot improve the current minimum.
  for(let i=0;i<objects.length;i++)for(let j=0;j<i;j++){
    const a=objects[i],b=objects[j];
    if(a.net===b.net||!(a.mask&b.mask))continue;
    const r=a.radius+b.radius;
    if(a.x0-b.x3>=gap+r||b.x0-a.x3>=gap+r||a.y0-b.y3>=gap+r||b.y0-a.y3>=gap+r)continue;
    const d=segmentDistance(a,b)-r;
    if(d<gap){
      gap=d;closest=[a.tag,b.tag];
      need(gap>=12,'不同网络铜间距不足 12 mil 或短路 · '+closest.join(' / '));
    }
  }
  const neighbors=objects.map(()=>[]);
  for(const pins of ends.values()){
    need(pins.length<=2,'走线存在分叉或重合端点');
    if(pins.length===2){
      const [a,b]=pins;
      neighbors[a].push(b);neighbors[b].push(a);
    }
  }
  // Traverse by geometry only. Check labels along the way, never union by name.
  for(const obj of isolated)need(neighbors[obj.index].length===0,obj.tag+' 预留孔有铜线相接');
  for(const {from,to} of pairs){
    const first=heads[0][from-1],last=heads[1][to-1];
    need(neighbors[first.index].length===1&&neighbors[last.index].length===1,first.net+' 焊盘没有唯一的走线端点');
    const seen=new Set(),queue=[first.index];
    while(queue.length){
      const k=queue.pop();
      if(seen.has(k))continue;
      seen.add(k);
      need(objects[k].net===first.net,'端点网络不一致');
      if(k!==first.index&&k!==last.index)need(neighbors[k].length===2,first.net+' 铜线断开、过孔缺失或层间不通');
      for(const neighbor of neighbors[k])queue.push(neighbor);
    }
    need(seen.has(last.index)&&seen.size===byNet.get(first.net).length,first.net+' 存在断路或孤立铜段');
  }
  return {connected:n,...(spares.length?{isolated:spares}:{}),clearanceMil:Number(gap.toFixed(4)),edgeMil:edge,closest,
    ...(mechanical.length?{mechanicalHoles:mechanical.length,holeToCopperMil:Number(holeGap.toFixed(4))}:{}),
    copperObjects:objects.length,viaCount:vias.length,passed:true};
}
