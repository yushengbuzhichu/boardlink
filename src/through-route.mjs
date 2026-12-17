import {auditThroughBoard} from './through-audit.mjs';

// A point-to-tree router for through-hole layouts. Distances and coordinates
// are in mil. It only accepts an output after a separate continuous-geometry
// audit. A route failure says nothing about the existence of another layout.
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const directions=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
const length=(x,y)=>Math.max(x,y)+(Math.SQRT2-1)*Math.min(x,y);
const near=(a,b)=>length(Math.abs(a.x-b.x),Math.abs(a.y-b.y));
class Frontier {
  list=[];
  push(k,f,g){
    const q=this.list;
    let i=q.length;
    while(i){
      const parent=(i-1)>>1;
      if(q[parent].f<=f)break;
      q[i]=q[parent];i=parent;
    }
    q[i]={k,f,g};
  }
  pop(){
    const q=this.list,v=q[0],end=q.pop();
    if(q.length){
      let i=0;
      while(2*i+1<q.length){
        let child=2*i+1;
        if(child+1<q.length&&q[child+1].f<q[child].f)child++;
        if(end.f<=q[child].f)break;
        q[i]=q[child];i=child;
      }
      q[i]=end;
    }
    return v;
  }
}
const point=p=>({x1:p.x,y1:p.y,x2:p.x,y2:p.y});
function prepareGrid(board,net,trace,step,clearance,tracks,vias){
  const w=Math.floor(board.width/step)+1,h=Math.floor(board.height/step)+1,size=w*h;
  const wall=new Uint8Array(2*size),noHole=new Uint8Array(size),crowd=new Uint8Array(2*size);
  const viaRadius=17,guard=1.8;
  // Keep a small sampling allowance. The final audit measures the whole
  // segment, not just these grid sites. Holes always block both layers.
  function obstacle({x1,y1,x2,y2},r,layer,same,isHole=false,mechanical=false){
    const dx=x2-x1,dy=y2-y1,sq=dx*dx+dy*dy;
    const gap=mechanical?Math.max(16,clearance):clearance;
    const stop=r+trace/2+gap+guard,soft=stop+step*.7;
    const stopVia=r+viaRadius+(isHole?Math.max(12,gap):gap)+guard;
    const margin=Math.max(soft,stopVia);
    const i0=Math.max(0,Math.floor((Math.min(x1,x2)-margin)/step)),i1=Math.min(w-1,Math.ceil((Math.max(x1,x2)+margin)/step));
    const j0=Math.max(0,Math.floor((Math.min(y1,y2)-margin)/step)),j1=Math.min(h-1,Math.ceil((Math.max(y1,y2)+margin)/step));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const x=i*step-x1,y=j*step-y1;
      const t=sq?Math.min(1,Math.max(0,(x*dx+y*dy)/sq)):0;
      const distance=(x-dx*t)**2+(y-dy*t)**2, k=j*w+i;
      if((!same||isHole)&&distance<stopVia*stopVia)noHole[k]=1;
      if(same)continue;
      const mask=distance<stop*stop?wall:distance<soft*soft?crowd:null;
      if(mask){
        if(layer&1)mask[k]=1;
        if(layer&2)mask[k+size]=1;
      }
    }
  }
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const edge=Math.min(i*step,j*step,board.width-i*step,board.height-j*step);
    if(edge<30+Math.max(viaRadius,trace/2)){
      const k=j*w+i;
      if(edge<30+trace/2)wall[k]=wall[k+size]=1;
      if(edge<30+viaRadius)noHole[k]=1;
    }
  }
  for(const p of board.parts){
    for(const a of p.pads)obstacle(point(a),a.diameter/2,3,a.net===net,true);
    for(const h of p.mechanical??[])obstacle(point(h),h.drill/2,3,false,true,true);
  }
  for(const h of board.mounting??[])obstacle(point(h),h.keepout??h.drill/2,3,false,true,true);
  for(const v of vias)obstacle(point(v),v.diameter/2,3,v.net===net,true);
  for(const t of tracks)if(t.net!==net)obstacle(t,t.width/2,t.layer,false);
  const index=p=>Math.round(p.x/step)+Math.round(p.y/step)*w;
  const pos=k=>({x:(k%w)*step,y:Math.floor(k%size/w)*step,layer:k>=size?2:1});
  const costs=new Float64Array(size*2),prev=new Int32Array(size*2),incoming=new Int8Array(size*2);
  let visited=0;
  function search(tree,target){
    const dest=index(target),tx=dest%w,ty=Math.floor(dest/w);
    const estimate=k=>length(Math.abs(k%w-tx),Math.abs(Math.floor((k%size)/w)-ty));
    const queue=new Frontier();
    costs.fill(Infinity);
    for(const k of tree)if(!wall[k]){
      costs[k]=0;prev[k]=-1;incoming[k]=9;queue.push(k,estimate(k),0);
    }
    if(wall[dest]&&wall[dest+size])return null;
    while(queue.list.length){
      const {k,g}=queue.pop();
      if(g!==costs[k])continue;
      visited++;
      if(k%size===dest){
        const path=[];
        for(let a=k;a!==-1;a=prev[a])path.push(a);
        return path.reverse();
      }
      const old=incoming[k];
      for(let d=0;d<=8;d++){
        const up=d===8;
        if(up&&(noHole[k%size]||old===8))continue;
        const next=up?(k>=size?k-size:k+size):k+directions[d][0]+directions[d][1]*w;
        if(wall[next])continue;
        const bend=old>=8||up?0:Math.min((d-old+8)%8,(old-d+8)%8);
        if(bend>1)continue;
        const cost=g+(up?27:((d&1)?Math.SQRT2:1)+bend*1.9+crowd[next]*.22);
        if(cost+1e-8>=costs[next])continue;
        costs[next]=cost;prev[next]=k;incoming[next]=d;
        queue.push(next,cost+estimate(next),cost);
      }
    }
    return null;
  }
  function reserveHole(k){
    obstacle(point(pos(k)),viaRadius,3,true,true);
  }
  return {pos,index,search,reserveHole,size,count:()=>visited};
}
function routeNet(board,net,pads,trace,tracks,vias,step,gap){
  const grid=prepareGrid(board,net,trace,step,gap,tracks,vias);
  const tree=new Set(),remain=pads.slice(),centers=[],paths=[];
  const addPad=p=>{
    const k=grid.index(p);
    tree.add(k);tree.add(k+grid.size);centers.push(p);
  };
  addPad(remain.shift());
  while(remain.length){
    let distance=Infinity,choice=-1;
    for(const [i,p] of remain.entries())for(const q of centers){
      const score=near(p,q);
      if(score<distance){distance=score;choice=i;}
    }
    const p=remain.splice(choice,1)[0],path=grid.search(tree,p);
    if(!path)throw Error('找不到满足间距的路径 '+net+' → '+p.ref+'.'+p.number);
    let last=null;
    for(const [i,k] of path.entries()){
      tree.add(k);
      if(i===0)continue;
      const a=grid.pos(path[i-1]),b=grid.pos(k);
      if(a.layer!==b.layer){
        vias.push({net,x:a.x,y:a.y,diameter:34,drill:16});
        grid.reserveHole(k);last=null;continue;
      }
      const direction=k-path[i-1];
      if(direction!==last){
        tracks.push({net,width:trace,layer:b.layer,x1:a.x,y1:a.y,x2:b.x,y2:b.y});last=direction;
      }else Object.assign(tracks.at(-1),{x2:b.x,y2:b.y});
    }
    paths.push({to:p.ref+'.'+p.number,steps:path.length-1});
    addPad(p);
  }
  return {net,trace,paths,visited:grid.count()};
}

export function routeThroughBoard(board){
  const {step=10,clearance=10,sequence=[],widths={},lockedTracks=[],lockedVias=[]}=board;
  need([5,10,12.5,20,25].includes(step)&&Number.isFinite(clearance)&&clearance>=8,'网格或间距无效');
  need([board.width,board.height].every(n=>Number.isFinite(n)&&n>=200&&n<=10000)&&board.width*board.height/step**2<=600000,'布线网格超出范围');
  const groups=new Map(),tracks=structuredClone(lockedTracks),vias=structuredClone(lockedVias),stats=[];
  need(Array.isArray(board.parts)&&board.parts.length>0&&board.parts.length<=256,'布线需要 1–256 个器件');
  let count=0;
  for(const part of board.parts)for(const pad of part.pads){
    need(++count<=1024&&[pad.x,pad.y,pad.drill,pad.diameter].every(Number.isFinite)&&pad.x>=20&&pad.x<=board.width-20&&pad.y>=20&&pad.y<=board.height-20,'焊盘超出布线范围');
    need(typeof pad.net==='string'&&pad.net&&pad.diameter>=step*1.5,'网络名为空或焊盘过小，请使用更细网格');
    if(!groups.has(pad.net))groups.set(pad.net,[]);
    groups.get(pad.net).push({...pad,ref:part.ref});
  }
  for(const part of board.parts)for(const p of part.mechanical??[])
    need([p.x,p.y,p.drill].every(Number.isFinite)&&p.drill>0,'定位孔参数无效');
  const manual=new Set([...tracks,...vias].map(t=>t.net));
  const order=[...sequence,...[...groups.keys()].filter(n=>!sequence.includes(n))];
  need(new Set(order).size===order.length&&order.every(n=>groups.has(n))&&[...manual].every(n=>groups.has(n)),'布线优先级或保留网络无效');
  for(const net of order){
    if(manual.has(net))continue;
    const trace=Object.hasOwn(widths,net)?widths[net]:12;
    need(Number.isFinite(trace)&&trace>=10&&trace<=60,'走线宽度无效');
    stats.push(routeNet(board,net,groups.get(net),trace,tracks,vias,step,clearance));
  }
  return {tracks,vias,stats,audit:auditThroughBoard(board,{tracks,vias})};
}
