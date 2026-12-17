/** Process window for the generated low-speed, two-layer 1 oz adapter only.
 * Dimensions are in mil. The independent rule limits are intentionally not
 * copied into the editor's proprietary PCB rule tables. */
export const processProfile=Object.freeze({
  id:'bl-fr4-2l-1oz-routed-v2',material:'FR-4',layers:2,finishedCopperOz:1,edge:'routed',
  minTrack:12,minGap:12,minEdge:20,minPthRing:10,minViaRing:8,minDrillGap:18,
  minViaDrill:12,minSilkHeight:40,minSilkStroke:5,minSilkGap:6,
  source:'https://www.jlc.com/portal/vtechnology.html'
});
const requireRule=(ok,msg)=>{if(!ok)throw Error('制板预检 · '+msg);};
const rounded=n=>Math.round(n*1e4)/1e4;
const minOf=(items,fn)=>items.length?Math.min(...items.map(fn)):null;
const ring=p=>(p.diameter-p.drill)/2;

export function checkProcess(b,audit,markings){
  const r=processProfile;
  const pegs=b.components.flatMap(c=>c.mechanical??[]);
  const pads=b.components.flatMap(c=>c.pads),holes=[...pads,...b.vias,...pegs],vias=b.vias;
  requireRule(pegs.length===(audit.mechanicalHoles??0)&&(!pegs.length||audit.holeToCopperMil>=r.minGap),'机械孔数量或到铜距离不符');
  const track=minOf(b.tracks,t=>t.width),viaRing=minOf(vias,ring),pthRing=minOf(pads,ring),viaDrill=minOf(vias,v=>v.drill);
  requireRule(audit.passed&&track>=r.minTrack&&audit.clearanceMil>=r.minGap&&audit.edgeMil>=r.minEdge,'走线宽度、间距或板边余量不足');
  requireRule(pthRing>=r.minPthRing,'插件焊盘单边焊环不足');
  requireRule(!vias.length||viaRing>=r.minViaRing&&viaDrill>=r.minViaDrill,'过孔钻径或单边焊环不足');
  let drillGap=Infinity;
  for(let i=0;i<holes.length;i++)for(let j=0;j<i;j++){
    const a=holes[i],p=holes[j];
    drillGap=Math.min(drillGap,Math.hypot(a.x-p.x,a.y-p.y)-(a.drill+p.drill)/2);
  }
  requireRule(drillGap>=r.minDrillGap,'孔壁之间不足 '+r.minDrillGap+' mil');
  // A straight continuation or a 45-degree turn. A via resets this check.
  const endpoints=new Map();
  let bends=0;
  function add(t,x,y,dx,dy){
    const key=[t.layer,x,y].join('/');
    const v=endpoints.get(key);
    if(v){
      const dot=v.dx*dx+v.dy*dy,cross=Math.abs(v.dx*dy-v.dy*dx);
      requireRule(dot<0&&cross<=-dot,'发现直角、锐角或原路折返');
      if(cross)bends++;
    }
    endpoints.set(key,{dx,dy});
  }
  for(const t of b.tracks){
    add(t,t.x1,t.y1,t.x2-t.x1,t.y2-t.y1);
    add(t,t.x2,t.y2,t.x1-t.x2,t.y1-t.y2);
  }
  const result={profile:r.id,trackMil:track,gapMil:audit.clearanceMil,edgeMil:audit.edgeMil,
    pthRingMil:pthRing,viaRingMil:viaRing,viaDrillMil:viaDrill,drillGapMil:rounded(drillGap),bends45:bends};
  if(pegs.length)Object.assign(result,{mechanicalHoles:pegs.length,holeToCopperMil:audit.holeToCopperMil});
  if(markings){
    requireRule(markings.length>=9,'缺少丝印标识');
    let gap=Infinity;
    const height=minOf(markings,m=>m.fontSize),stroke=minOf(markings,m=>m.strokeWidth);
    requireRule(height>=r.minSilkHeight&&stroke>=r.minSilkStroke,'丝印字号或线粗不足');
    for(const m of markings){
      const text=m.text??m.value;
      requireRule(m.origin==='CENTER_MIDDLE'&&m.angle===0&&m.layerId===3&&typeof text==='string'&&/^[A-Z0-9 .\/-]+$/.test(text),'仅复核顶层水平标记');
      // Bounding rectangles use one em for every character. This is a
      // conservative estimate for these ASCII labels, not a Gerber check.
      const rx=(text.length*m.fontSize+m.strokeWidth)/2,ry=(m.fontSize+m.strokeWidth)/2;
      requireRule(Math.min(m.x-rx,b.width-m.x-rx,m.y-ry,b.height-m.y-ry)>=10,'字符估计范围越过板边');
      for(const p of [...pads,...pegs]){
        const dx=Math.max(0,Math.abs(m.x-p.x)-rx),dy=Math.max(0,Math.abs(m.y-p.y)-ry);
        gap=Math.min(gap,Math.hypot(dx,dy)-(p.diameter??p.drill)/2);
      }
    }
    requireRule(gap>=r.minSilkGap,'字符估计范围离露铜焊盘或定位孔过近');
    result.silk={labels:markings.length,minFontMil:height,minStrokeMil:stroke,estimatedPadGapMil:rounded(gap)};
  }
  return result;
}

export function routingComparison(layout,reference){
  const a=layout.metrics,b=reference.metrics;
  requireRule(a.vias<=b.vias&&a.widthMm<=b.widthMm&&a.lengthMm<=b.lengthMm+.001,'优化结果超出基准板范围');
  return {baseline:{vias:b.vias,widthMm:b.widthMm,lengthMm:b.lengthMm},savedVias:b.vias-a.vias,
    savedMm:rounded(b.lengthMm-a.lengthMm),sameOutline:a.widthMm===b.widthMm&&a.heightMm===b.heightMm,
    states:layout.zones.reduce((s,z)=>s+(z.states??0),0),
    channelLowerBound:layout.zones.reduce((s,z)=>s+(z.lowerBound??0),0)};
}
