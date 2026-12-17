import {E} from './ui.mjs';
import {ROLES} from '/src/engine.mjs';
import {treeLayout} from '/src/tree.mjs';
const color={pass:'#188874',conflict:'#dd523f',pending:'#bc770c',neutral:'#9eafb6'};
const area=(x,y,w,h,r,fill,stroke='none',extra='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" stroke="'+stroke+'" '+extra+'/>';
const text=(x,y,str,cl='',anchor='start',fill='')=>'<text x="'+x+'" y="'+y+'" class="'+cl+'" text-anchor="'+anchor+'"'+(fill?' fill="'+fill+'"':'')+'>'+E(str)+'</text>';
const circle=(x,y,r,fill,stroke='none',sw=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+sw+'"/>';
const line=(d,stroke,width=2,extra='')=>'<path d="'+d+'" fill="none" stroke="'+stroke+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round" '+extra+'/>';
const shorten=(s,n=17)=>s?.length>n?s.slice(0,n-1)+'…':s||'—';
function board(x,y,w,h,id,name,desc,hot,side='right') {
  const main=hot?'#e05a44':'#188874',bg=hot?'#fff8f5':'#fff';
  let out='<g class="board-shape">'+area(x+1,y+3,w,h,9,'#132d3c0b')+area(x,y,w,h,9,bg,hot?'#ed9586':'#acc6c6','stroke-width="1.3"');
  for(const dx of [9,w-9])for(const dy of [9,h-9])out+=circle(x+dx,y+dy,2.1,'none',hot?'#e9ae9f':'#bcd0d2');
  const X=x+18,Y=y+h/2;
  out+=area(X,Y-19,36,36,5,hot?'#f9ded6':'#d6f3eb');
  for(let i=0;i<4;i++) {
    const at=Y-10+i*6;
    out+=line('M'+(X+6)+' '+at+'h5m14 0h5',main,1.8)+line('M'+(X+10+i*5.3)+' '+(Y-14)+'v4m0 17v4',main,1.8);
  }
  out+=area(X+10,Y-10,16,18,2,main)+circle(X+13,Y-7,1,'white');
  out+=text(X+46,Y-15,id,'svg-kicker','start',main)+text(X+46,Y+5,shorten(name,10),'svg-name')+text(X+46,Y+22,desc,'svg-small');
  if(side==='right')out+=area(x+w-4,Y-18,8,36,3,'#496675');
  else out+=area(x-4,Y-18,8,36,3,'#496675');
  return out+'</g>';
}

export function rigDiagram(s,r,focus){
  const layout={H1:['CTRL/J10','HUB/J20',8],H2:['HUB/J21','DRV/J30',6],H3:['HUB/J22','SEN/J40',5]};
  if(s.boards.length!==4||s.harnesses.length!==3||
     !s.harnesses.every(h=>Object.hasOwn(layout,h.id)&&layout[h.id][0]===h.from&&
       layout[h.id][1]===h.to&&layout[h.id][2]===h.wires.length))return genericDiagram(s,r,focus);
  const active=new Set(focus?.pathWires??[]),affected=new Set(focus?.wires??[]);
  const trace=focus?.level==='pending'?color.pending:color.conflict;
  const boxes={CTRL:[18,128,164,100],HUB:[337,100,168,156],DRV:[661,26,173,99],SEN:[661,231,173,99]};
  const routes={H1:[182,178,337,178],H2:[505,140,661,76],H3:[505,216,661,280]};
  let out='<svg class="topology" viewBox="0 0 852 354" role="img" aria-label="主控板通过转接板连接驱动板和传感器板，线芯按所选故障高亮"><defs><pattern id="grid" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".85" fill="#c8d7dc"/></pattern></defs>'+area(0,0,852,354,8,'url(#grid)');
  for(const c of s.harnesses){
    if(!routes[c.id])continue;
    const [x,y,x2,y2]=routes[c.id],n=c.wires.length,seg=(i)=>{const o=(i-(n-1)/2)*5;
      return 'M'+x+' '+(y+o)+' C'+(x+82)+' '+(y+o)+' '+(x2-82)+' '+(y2+o)+' '+x2+' '+(y2+o);};
    const highlight=c.wires.some(w=>active.has(c.id+':'+w.id));
    out+='<g data-act="cable:'+c.id+'" tabindex="0" role="button" aria-label="选择线束 '+c.id+'" class="hit">';
    out+=line(seg((n-1)/2),'transparent',52);
    for(let i=n-1;i>=0;i--){
      const w=c.wires[i],k=c.id+':'+w.id;
      const edge=active.has(k),part=affected.has(k),missing=w.b===null;
      const hue=edge?trace:missing?'#cf553b':part?'#e8a486':focus?'#b4c8ce':'#489f92';
      out+=line(seg(i),hue,edge?3.1:1.5,missing?'stroke-dasharray="5 6"':'');
    }
    const mid=(x+x2)/2,my=(y+y2)/2-35;
    out+=area(mid-34,my-14,68,24,6,highlight?'#fff0e9':'#fff',highlight?'#f1aa99':'#cfdee1')+text(mid,my+2,c.id+' · '+n+' 芯','svg-tag','middle',highlight?trace:'#385763');
    out+='</g>';
  }
  const hitUnits=new Set((focus?.path??[]).map(t=>t.pin.split('/')[0]));
  for(const b of s.boards){
    const [x,y,w,h]=boxes[b.id];
    const count=b.ports.reduce((n,p)=>n+p.pins.length,0);
    const desc=b.id==='HUB'?'3 口 · '+count+' 针':b.ports[0].ref+'  /  '+count+' 针';
    out+='<g class="hit" tabindex="0" role="button" data-act="view-board:'+b.id+'" aria-label="查看'+E(b.name)+'原生画布">'+
      board(x,y,w,h,b.id,b.name,desc,hitUnits.has(b.id),b.id==='CTRL'?'right':'left')+'</g>';
    if(b.id==='HUB')out+=area(501,123,8,34,3,'#496675')+area(501,199,8,34,3,'#496675');
  }
  if(focus?.boards.includes('SEN')&&!hitUnits.has('SEN'))out+=text(746,218,'共享网络受影响','svg-tag','middle','#b2692c');
  if(focus?.code==='POWER_SHORT')out+=area(296,29,252,32,6,'#fff0ec','#f4b6a9')+text(422,50,shorten(r.pins[focus.path[0].pin].net,11)+' → '+shorten(r.pins[focus.path.at(-1).pin].net,10)+'   /   跨板导通','svg-alert','middle',trace);
  return out+'</svg>';
}
function treeDiagram(layout,r,focus){
  const {width,height,nodes,links}=layout;
  const path=new Set(focus?.path.filter(x=>x.via?.type!=='net').map(x=>x.via?.tag)??[]),affected=new Set(focus?.affected??[]);
  const selected=new Set(focus?.path.map(x=>x.pin.split('/')[0])??[]);
  let out=`<svg class="topology tree" viewBox="0 0 ${width} ${height}" role="img" aria-label="${nodes.length} 块板的装配拓扑，紫色为固定插合">
    <defs><pattern id="patch-grid" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".9" fill="#c4d3d7"/></pattern></defs>`+
    area(0,0,width,height,8,'url(#patch-grid)');
  for(const {h,x,y,toX,toY} of links){
    const mate=h.kind==='mating',id=E(h.id);
    const pinIndex=key=>{
      const [unit,ref]=key.split('/');
      const p=nodes.find(o=>o.id===unit).board.ports.find(p=>p.ref===ref);
      return p.pins.map(p=>p.number);
    };
    const input=pinIndex(h.from),output=pinIndex(h.to);
    const offset=(pins,key)=>{
      const n=pins.indexOf(key);
      return (n-(pins.length-1)/2)*Math.min(4.8,29/Math.max(1,pins.length-1));
    };
    const middle=(x+toX)/2,midY=Math.min(y,toY);
    const curve=(start,end)=>'M'+x+' '+start+' C'+middle+' '+start+' '+middle+' '+end+' '+toX+' '+end;
    const shape=h.wires.map(w=>{
      const a=h.from+'.'+w.a,b=h.to+'.'+w.b,tag=h.id+':'+w.id;
      const hot=path.has(tag)||w.b===null,near=affected.has(a)||affected.has(b);
      const hue=hot?color[focus?.level??'conflict']:near?'#e89876':mate?'#7562ae':focus?'#b6c5cb':'#279780';
      const dy=offset(input,w.a),dy2=w.b===null?dy:offset(output,w.b);
      return {hot,s:'<g><title>'+E(tag+' · '+a+' → '+(w.b===null?'未接':b))+'</title>'+
        line(curve(y+dy,toY+dy2),hue,hot?3.2:1.8,w.b===null?'stroke-dasharray="4 5"':'')+'</g>'};
    }).sort((a,b)=>Number(a.hot)-Number(b.hot));
    const title=mate?h.wires.length+' 对插合':shorten(h.id,6)+' · '+h.wires.length+' 芯';
    const isHot=shape.some(x=>x.hot);
    out+=`<g data-act="cable:${id}" class="hit" tabindex="0" role="button" aria-label="${E(title)}">`+
      line(curve(y,toY),'transparent',42)+shape.map(x=>x.s).join('')+
      area(middle-42,midY-48,84,25,6,'white',isHot?'#f3ac95':mate?'#cfc6e8':'#c7deda')+
      text(middle,midY-31,title,'svg-tag','middle',isHot?'#b63b25':mate?'#6d559d':'#27685e')+
      area(x-3,y-17,7,34,2,'#45626d')+area(toX-4,toY-17,7,34,2,'#45626d')+'</g>';
  }
  for(const {board:b,id,x,y,width:w,height:h} of nodes){
    const hot=selected.has(id),passive=b.ports.every(p=>p.pins.every(pin=>pin.role==='passive'));
    const hue=hot?'#c9503e':passive?'#6851a1':'#0c7768';
    const anyMate=links.some(l=>l.h.kind==='mating'&&l.h.from.split('/')[0]===id);
    const pins=b.ports.reduce((n,p)=>n+p.pins.length,0);
    const refs=b.ports.map(p=>p.ref).join(' / ');
    const code=shorten(id,12),name=shorten(anyMate?b.name.replace(/转接板$/,'')||b.name:b.name,w<168?8:10);
    out+=`<g data-act="view-board:${E(id)}" class="hit" tabindex="0" role="button" aria-label="查看 ${E(b.name)} 原生画布"><title>${E(b.name+' · '+refs)}</title>`+
      area(x+1,y+4,w,h,9,'#1936460b')+area(x,y,w,h,9,hot?'#fff5f2':anyMate?'#faf8ff':'white',hot?'#e98877':anyMate?'#ad9ed2':'#9dbdbf','stroke-width="1.5"')+
      area(x+14,y+14,23,19,4,hue);
    for(let i=0;i<3;i++)out+=line('M'+(x+18)+' '+(y+19+i*4.5)+' h15','#fff',1.5);
    out+=text(x+44,y+28,code,'svg-kicker','start',hue)+
      text(x+14,y+56,name,'svg-name')+text(x+14,y+77,shorten(refs,19),'svg-small')+
      text(x+14,y+97,(anyMate?'无源换序':b.ports.length+' 个接口')+' · '+pins+' 针','svg-tag','start',hue)+'</g>';
  }
  return out+'</svg>';
}
function genericDiagram(s,r,focus){
  const layout=treeLayout(s);
  if(layout)return treeDiagram(layout,r,focus);
  const path=new Set(focus?.path.filter(x=>x.via?.type!=='net').map(x=>x.via?.tag)??[]),near=new Set(focus?.wires??[]);
  const byUnit=new Map(s.boards.map(b=>[b.id,b]));
  const port=k=>{const [id,ref]=k.split('/'),b=byUnit.get(id);return {b,p:b.ports.find(p=>p.ref===ref)};};
  const endpoint=(v,key,x,side)=>{
    const hot=focus?.path.some(x=>x.pin.startsWith(key+'.'));
    const textId=shorten(v.b.id,12),title=shorten(v.b.name,9),desc=shorten(v.p.ref,9)+' / '+v.p.pins.length+' 针';
    return '<g class="hit" tabindex="0" role="button" aria-label="查看 '+E(key)+'" data-act="view-board:'+E(v.b.id)+'"><title>'+E(v.b.name+' · '+key)+'</title>'+
      board(x,32,207,103,textId,title,desc,hot,side)+'</g>';
  };
  return '<div class="generic">'+s.harnesses.map(h=>{
    const A=port(h.from),B=port(h.to);
    const at=(idx,count)=>82+(idx-(count-1)/2)*Math.min(8,66/Math.max(1,count-1));
    const curves=h.wires.map(w=>{
      const k=h.id+':'+w.id,ai=A.p.pins.findIndex(x=>x.number===w.a),bi=B.p.pins.findIndex(x=>x.number===w.b);
      const y=at(ai,A.p.pins.length),end=bi<0?y:at(bi,B.p.pins.length);
      const hot=path.has(k),missing=w.b===null;
      const stroke=hot||missing?color[focus?.level??'conflict']:near.has(k)?'#ec9d85':focus?'#b4c8ce':'#329782';
      const d='M226 '+y+' C385 '+y+' 467 '+end+' 626 '+end;
      return {hot,shape:'<g><title>'+E(k+'　'+w.a+' → '+(w.b??'未接'))+'</title>'+line(d,stroke,hot?3.5:h.wires.length>16?1.1:2.3,missing?'stroke-dasharray="6 5"':'')+'</g>'};
    }).sort((a,b)=>Number(a.hot)-Number(b.hot)).map(x=>x.shape).join('');
    const label=h.kind==='mating'?h.wires.length+' 对固定插合':shorten(h.id,13)+' · '+h.wires.length+' 芯';
    return '<svg class="custom-harness" viewBox="0 0 852 167" role="img" aria-label="'+E(h.from+' 通过 '+h.id+' 连接 '+h.to)+'">'+
      '<g class="hit" data-act="cable:'+E(h.id)+'" tabindex="0" role="button" aria-label="编辑 '+E(h.id)+'">'+
      area(222,5,410,150,0,'transparent')+curves+area(331,10,190,25,7,'white','#ccdcdf')+text(426,27,label,'svg-tag','middle','#246967')+
      text(426,149,shorten(h.wires.map(w=>w.b??'−').join(' · '),50),'svg-small','middle')+'</g>'+
      endpoint(A,h.from,19,'right')+endpoint(B,h.to,626,'left')+'</svg>';
  }).join('')+'</div>';
}
export function pairDiagram(project,result){
  const {left,right}=project;
  const n=Math.max(left.pins.length,right.pins.length),H=94+62*n;
  if(n>64)return '<div class="message">大连接器已切换为逐针表格，请在下方检查对应关系。</div>';
  let out='<svg class="pair-svg" viewBox="0 0 886 '+H+'" role="img" aria-label="两侧连接器逐芯对应图">';
  for(const [b,x] of [[left,18],[right,604]]){
    out+=area(x,14,264,H-28,12,'#f6f9fa','#cfdddf')+text(x+18,46,shorten(b.name,15)+'   /   '+b.ref,'svg-name');
  }
  const y=i=>92+i*62;
  for(const r of result.rows){
    if(!r.a||!r.b)continue;
    const ai=left.pins.findIndex(p=>p.number===r.a.number),bi=right.pins.findIndex(p=>p.number===r.b.number);
    const d='M282 '+y(ai)+' C410 '+y(ai)+' 476 '+y(bi)+' 604 '+y(bi);
    const stroke=color[r.status];
    const cy=y(ai);
    out+='<g class="hit" data-act="row:'+E(r.key)+'"><title>'+E(r.items.map(e=>e.message).join(' / '))+'</title>'+
      line(d,'#fff',8)+line(d,stroke,3.5,r.status==='pending'?'stroke-dasharray="8 6"':'')+
      circle(320,cy,12,'white',stroke,1.6)+text(320,cy+4,shorten(r.id,3),'svg-tag','middle',stroke)+'</g>';
  }
  for(const [b,x,side] of [[left,18,'a'],[right,604,'b']]) {
    b.pins.forEach((p,i)=>{
      const row=result.rows.find(r=>r[side]?.number===p.number),c=color[row?.status??'neutral'],cy=y(i);
      const ax=x+(side==='a'?246:18),tx=x+(side==='a'?16:50);
      out+='<g class="hit" data-act="edit-'+side+'"><title>'+E(p.net)+' / '+E(ROLES[p.role])+'</title>'+
        area(x+10,cy-25,244,50,6,'#fff','#dfe8e9')+circle(ax,cy,13,c)+text(ax,cy+4,shorten(p.number,4),'svg-tag','middle','white')+
        text(tx+5,cy-3,shorten(p.net,21),'svg-name')+text(tx+5,cy+14,ROLES[p.role]+(p.required===true?' · 必接':''),'svg-small')+'</g>';
    });
  }
  return out+'</svg>';
}

/** Compact, accessible connector-by-connector route for portrait layouts. */
export function compactRig(s,r,focus){
  const active=new Set(focus?.path.filter(x=>x.via?.type!=='net').map(x=>x.via?.tag)??[]),near=new Set(focus?.wires??[]);
  return '<div class="portable-rig">'+s.harnesses.map(h=>{
    const port=key=>{
      const [id,ref]=key.split('/'),b=s.boards.find(b=>b.id===id);
      return `<button data-act="view-board:${E(id)}"><b>${E(b.name)}</b><small>${E(id+' / '+ref)}</small></button>`;
    };
    const wires=h.wires.map(w=>{
      const k=h.id+':'+w.id,c=active.has(k)?'hot':w.b==null?'open':near.has(k)?'near':focus?'base':'safe';
      return '<i class="'+c+'"></i>';
    }).join('');
    return `<div class="portrait-lane">${port(h.from)}<button class="portrait-bundle" data-act="cable:${E(h.id)}"><b>${h.kind==='mating'?h.wires.length+' 对固定插合':E(h.id)+' · '+h.wires.length+' 芯'}</b><span>${wires}</span></button>${port(h.to)}</div>`;
  }).join('')+'</div>';
}
