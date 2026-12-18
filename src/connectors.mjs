/** Board-side through-hole parts and wire-side contacts. Dimensions are in mm.
 * The envelope is for clearance planning, not a vendor 3D model. Sources and
 * the drawing variants used here are listed in docs/connectors.md. */
const mkds={2:'1715721',3:'1715734',4:'1715747',5:'1715750',6:'1710726',7:'1755897',8:'1715789',9:'1715815',10:'1715802',12:'1715828'};
const jst=series=>'https://www.jst-mfg.com/product/pdf/eng/e'+series+'.pdf';
const range=n=>Array.from({length:n-1},(_,i)=>i+2);
const contact=(part,awgMin,awgMax,odMin,odMax,note='标准型')=>({part,awgMin,awgMax,odMin,odMax,note});
const digits=n=>String(n).padStart(2,'0');
// Offsets are from pin 1 in the vendor's component-side drawing (+Y up).
// In the single-row top-entry drawings pin 1 is the rightmost contact.
const xaContacts=[contact('SXA-001T-P0.6',22,28,.8,1.9),contact('SXA-01T-P0.6',20,24,1.5,1.9),
  contact('SXA-001T-P0.6L',22,26,1.3,1.7,'低插入力，抗振需另核对')];
const psiContacts=[contact('SPSI-001T-M1.1',22,26,1.3,2.4),contact('SPSI-41T-M1.1',16,20,1.7,3.2)];
const bniContacts=[{...contact('SBNI-01T-P0.5',20,24,1.3,2.5),gauges:Object.freeze([20,22,24])}];
const keyed=(group,values)=>values.map(([key,code,color])=>{
  const bni=group==='BNI';
  return {id:(group+'-'+key).toLowerCase(),short:group+'-'+key,name:'JST '+group+' · '+key+' 键 · '+color,
    kind:'crimp',key,group,color,defense:key+' 键配同键线壳，带锁扣和 PCB 定位柱',source:jst(group),
    ...(bni?{pitch:3.3,counts:[2,3,6],end:3.2,side:5.2,hole:.775,pad:1.4,
      mechanical:{dx:1.4,dy:-2.7,drill:1.75},contacts:bniContacts,
      model:n=>'B'+digits(n)+'B-BNI'+code+'K-'+key+'-1',mate:n=>'BNIRP-'+digits(n)+'V-'+key+'-'+code,
      retainer:n=>'BNIS-'+digits(n)+'V'}:
      {pitch:4,counts:[2,3,4],end:2.5,side:6.5,hole:1.7,pad:2.4,
        mechanical:{dx:1.65,dy:-4.5,drill:1.35},contacts:psiContacts,
        model:n=>'B'+digits(n)+'B-PSI'+code+'-'+key+'1',mate:n=>'PSIP-'+digits(n)+'V-'+code+'-'+key})};
});
const library=[
  {id:'header',short:'HDR',name:'直插排针',kind:'generic',defense:'无强制防呆',pitch:2.54,counts:range(16),end:1.27,side:1.27,
    model:n=>'HDR-1X'+n+'-2.54',mate:()=>'匹配排母，另核对方针尺寸',hole:1.016,pad:1.524},
  {id:'socket',short:'SKT',name:'直插排母',kind:'generic',defense:'无强制防呆',pitch:2.54,counts:range(16),end:1.27,side:1.5,
    model:n=>'SKT-1X'+n+'-2.54',mate:()=>'匹配排针，另核对插入长度',hole:1.016,pad:1.524},
  {id:'ph',short:'PH',name:'JST PH 直插',kind:'crimp',defense:'有方向的护壳，同款插头仍可能插错座',pitch:2,counts:range(16),end:1.95,side:2.8,
    model:n=>'B'+n+'B-PH-K-S',mate:n=>'PHR-'+n,hole:.75,pad:1.32,source:jst('PH'),
    contacts:[contact('SPH-004T-P0.5S',28,32,.5,.9),contact('SPH-002T-P0.5S',24,30,.8,1.5),
      contact('SPH-002T-P0.5L',24,28,.8,1.5,'低插入力，抗振需另核对')]},
  {id:'xh',short:'XH',name:'JST XH 直插无定位柱',kind:'crimp',defense:'有方向的护壳，本型号不带 PCB 定位柱',pitch:2.5,counts:range(16),end:2.45,side:3.4,
    model:n=>'B'+n+'B-XH-A',mate:n=>'XHP-'+n,hole:n=>n===2?1:.95,pad:1.6,source:jst('XH'),
    contacts:[contact('SXH-002T-P0.6',26,30,.9,1.3),contact('SXH-001T-P0.6',22,28,.9,1.9),
      contact('SXH-001T-P0.6N',22,26,1.3,1.9,'低插入力，抗振需另核对')]},
  {id:'vh',short:'VH',name:'JST VH 直插标准型',kind:'crimp',defense:'外壳导向和锁扣，同款插头仍可能插错座',pitch:3.96,counts:range(10),end:2.1,side:5.7,
    model:n=>'B'+n+'P-VH',mate:n=>'VHR-'+n+'N',hole:1.7,pad:2.4,source:jst('VH'),
    contacts:[contact('SVH-21T-P1.1',18,22,1.7,3),contact('SVH-41T-P1.1',16,20,1.7,3)]},
  ...[false,true].map(boss=>({id:boss?'xa-boss':'xa',short:boss?'XA-P':'XA',name:'JST XA 直插锁扣'+(boss?' · 定位柱':''),
    kind:'crimp',defense:(boss?'PCB 定位柱、':'')+'导向键与锁扣，不能区分同款插头',pitch:2.5,counts:range(15),end:2.5,side:3.7,
    model:n=>'B'+digits(n)+'B-XASK-1'+(boss?'-A':''),mate:n=>'XAP-'+digits(n)+'V-1',hole:.95,pad:1.6,source:jst('XA-WB'),
    ...(boss?{mechanical:{dx:1.6,dy:1.6,drill:1.25}}:{}),contacts:xaContacts})),
  ...keyed('BNI',[['A','S','本色'],['B','M','绿'],['C','E','蓝']]),
  ...keyed('PSI',[['A','LE','浅蓝'],['B','Y','黄'],['C','R','红']]),
  {id:'mkds',short:'MKDS',name:'Phoenix Contact 螺钉端子',kind:'screw',defense:'螺钉端子无可互换线壳键位',pitch:5.08,
    counts:Object.keys(mkds).map(Number),end:2.54,side:5.2,hole:1.3,pad:2.1,
    model:n=>'MKDS 1,5/'+n+'-5,08',mate:()=>'导线直接接入，进线方向需装配核对',item:n=>mkds[n],
    source:n=>'https://www.phoenixcontact.com/us/products/'+mkds[n]}
];
const requireInput=(ok,msg)=>{if(!ok)throw Error(msg);};
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const mil=mm=>Math.round(mm/.0254*1024)/1024;
const valueAt=(x,n)=>typeof x==='function'?x(n):x;
const frozen=v=>Object.freeze(v);
export const connectorCatalog=frozen(library.map(({id,name,pitch,counts,kind,defense,contacts=[],group,key})=>
  frozen({id,name,pitch,kind,defense,group,key,counts:frozen(counts),contacts:frozen(contacts.map(frozen))})));
export const connectorRefs=frozen(['J51','J52']);
export function connectorOptions(n){
  return connectorCatalog.filter(c=>c.counts.includes(n));
}
export function matchesWire(c,awg,od){
  return (awg===undefined||(c.gauges?c.gauges.includes(awg):awg>=c.awgMin&&awg<=c.awgMax))&&(od===undefined||od>=c.odMin&&od<=c.odMax);
}
export function terminal(ref,n,choice='header'){
  requireInput(connectorRefs.includes(ref)&&Number.isInteger(n)&&n>=2&&n<=16,'连接器位号或针数无效');
  if(typeof choice==='string'){
    const fields=choice.split(':');
    requireInput(fields.length<=2&&fields[1]!=='',ref+' 的端子格式应为型号代号或代号:bottom');
    choice={family:fields[0],pin1:fields[1]};
  }
  requireInput(plain(choice)&&Object.keys(choice).every(k=>['family','pin1','contact','awg','od'].includes(k)),ref+' 端子选型参数无效');
  const {family,pin1='top',contact,awg,od}=choice;
  const f=library.find(v=>v.id===family);
  requireInput(f,ref+' 未知端子系列，请从端子库选择');
  requireInput(f.counts.includes(n),ref+' 的 '+f.name+' 没有收录 '+n+' 针版，请另选系列或调整针数');
  requireInput(pin1==='top'||pin1==='bottom',ref+' 的针 1 方向须为 top 或 bottom');
  const crimp=f.kind==='crimp';
  requireInput(crimp||[contact,awg,od].every(v=>v===undefined),ref+' 不使用本库的压接件，无法按压接件线规核对');
  requireInput(awg===undefined||Number.isInteger(awg)&&awg>=10&&awg<=40,ref+' 请填写有效的整数 AWG');
  requireInput(od===undefined||Number.isFinite(od)&&od>0&&od<=10,ref+' 请填写绝缘外径，单位为 mm');
  const available=(f.contacts??[]).filter(c=>matchesWire(c,awg,od));
  requireInput(!crimp||available.length,ref+' 没有同时匹配该线规和绝缘外径的压接端子');
  const selected=available.find(c=>c.part===contact);
  requireInput(contact===undefined||selected,ref+' 所选压接件与系列、线规或绝缘外径不匹配');
  const choiceSafe={family,pin1,...(contact===undefined?{}:{contact}),...(awg===undefined?{}:{awg}),...(od===undefined?{}:{od})};
  const holeMm=valueAt(f.hole,n);
  const state=crimp?selected&&awg!==undefined&&od!==undefined?'dimensions-checked':'pending':'manual';
  return {ref,choice:choiceSafe,family,short:f.short,title:f.name,kind:f.kind,defense:f.defense,model:f.model(n),item:f.item?.(n)??'',
    ...(f.key?{key:f.key,group:f.group,color:f.color}:{}),
    ...(f.mechanical?{mechanical:{...f.mechanical}}:{}),...(f.retainer?{retainer:f.retainer(n)}:{}),
    mate:f.mate(n),source:valueAt(f.source,n)??'',count:n,pin1,angle:pin1==='top'?180:0,
    pitchMm:f.pitch,holeMm,padMm:f.pad,pitch:mil(f.pitch),drill:mil(holeMm),diameter:mil(f.pad),
    side:Math.ceil(f.side/.0254),end:Math.ceil(f.end/.0254),footprint:'BL-'+f.short+'-'+n+'P-P'+f.pitch.toFixed(2),
    contacts:available,wireCheck:state};
}
export function selectConnectors(n,choices={}){
  requireInput(plain(choices)&&Object.keys(choices).every(k=>connectorRefs.includes(k)),'端子参数只允许 J51 和 J52');
  if(Array.isArray(n))requireInput(n.length===2&&n.every(Number.isInteger),'请按顺序提供 J51 和 J52 的针数');
  return connectorRefs.map((ref,i)=>terminal(ref,Array.isArray(n)?n[i]:n,choices[ref]));
}
export const choicesOf=pair=>Object.fromEntries(pair.map(t=>[t.ref,t.choice]));
// Convert each absolute location only once. A rounded pitch multiplied by N
// would accumulate error. Binary fractions keep adjoining trace ends identical.
export function padOffset(spec,number){
  return mil((number-(spec.count+1)/2)*spec.pitchMm);
}
/** Rotate the component-side drawing clockwise by 90° into the native
 * footprint (pin 1 at bottom), then apply the PCB component rotation. */
export function locatingHoles(spec,x=0,y=0,angle=spec.angle){
  if(!spec.mechanical)return [];
  const {dx,dy,drill}=spec.mechanical,sign=angle===180?-1:1;
  return [{x:x+sign*mil(dy),y:y+sign*mil(-(spec.count-1)*spec.pitchMm/2-dx),drill:mil(drill),plated:false}];
}
export function outlineOf(spec){
  const half=Math.ceil(padOffset(spec,spec.count)+spec.end);
  return [-spec.side,-half,spec.side,half];
}
export function rowOf(spec,pin){return spec.pin1==='top'?pin:spec.count+1-pin;}
export function legendOffset(spec){return Math.max(85,spec.side+35,Math.ceil(spec.diameter/2+52));}
export function wireNote(t){
  if(t.kind==='screw')return '核对进线空间、线径、剥线长度与紧固要求';
  if(t.kind==='generic')return '待按实物核对接触尺寸和高度';
  return t.wireCheck==='dimensions-checked'?'线规与绝缘外径在所选压接件范围内':'压接件、AWG 或绝缘外径尚未完整确认';
}

/** Compare the two cable-side mates separately from the electrical pin map. */
export function matingReview(pair){
  const [a,b]=pair;
  if(pair.some(t=>t.kind==='screw'))return {status:'manual',text:'螺钉端子需要逐线核对，外壳无法阻止接错单根导线。'};
  if(pair.some(t=>t.kind==='generic'))return {status:'manual',text:'通用排针或排母没有强制方向。请另核对反插、偏插和错位一针的风险。'};
  if(a.mate===b.mate)return {status:'interchangeable',text:'两端使用同款线壳，仍能插错座。翻转针 1 或更换颜色不能区分插头。'};
  if(a.group&&a.group===b.group&&a.count===b.count&&a.key!==b.key)return {status:'keyed',group:a.group,
    keys:[a.key,b.key],text:'JST '+a.group+' 采用 '+a.key+' / '+b.key+' 两种机械键位。两只线壳各配同键板座，按厂家图纸区分错座。请核对现有线壳并试装。'};
  return {status:'different',text:'两端线壳型号不同。请按厂家图纸与样件核对，尚未证实能阻止互插。'};
}
export function connectorArgument(text){
  if(text===undefined)return 'header';
  const [spec,...values]=text.split(','),fields=spec.split(':');
  if(!values.length)return text;
  if(fields.length>2||!fields[0]||fields[1]==='')throw Error('请使用 系列:方向,awg=线规,od=外径,contact=压接件');
  const c={family:fields[0],pin1:fields[1]??'top'};
  for(const s of values){
    const m=/^(awg|od|contact)=([^=,]+)$/.exec(s);
    if(!m||Object.hasOwn(c,m[1]))throw Error('线端参数只允许各填写一次 awg、od、contact');
    if(m[1]!=='contact'&&!/^\d+(\.\d+)?$/.test(m[2]))throw Error('线端尺寸须为十进制数字');
    c[m[1]]=m[1]==='contact'?m[2]:Number(m[2]);
  }
  return c;
}
export function connectorCSV(specs,connected){
  const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
  const rows=[['位号','针数','板端型号','订货号','配套线端','压接件','压接件数量','AWG','绝缘外径_mm','针1方向_俯视',
    '节距_mm','设计孔径_mm','焊盘外径_mm','防呆说明','线端状态','手册','机械键位','颜色','可选保持器','定位孔径_mm','相对针1向右_mm','相对针1向上_mm']];
  for(const t of specs){
    const c=t.choice;
    const peg=t.mechanical,sign=t.pin1==='top'?1:-1;
    rows.push([t.ref,t.count,t.model,t.item,t.mate,c.contact,c.contact?(connected??t.count):'',c.awg,c.od,t.pin1==='top'?'朝上':'朝下',
      t.pitchMm,t.holeMm,t.padMm,t.defense,wireNote(t),t.source,t.key,t.color,t.retainer,peg?.drill,
      peg?-sign*peg.dy:'',peg?sign*peg.dx:'']);
  }
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
}

/** Suggest, never apply. For a supplied harness, J51 is fixed. Keep the
 * selected contact, wire constraints and orientation on each side. Only
 * same-series, distinct keys qualify as a documented mismatch barrier. */
export function keyingOptions(pair,{fixedInput=true}={}){
  const [a,b]=pair;
  if(!a||!b||a.count!==b.count)throw Error('防错座选型需要同针数的两端');
  const all=connectorOptions(a.count).filter(t=>t.key);
  const alternatives=[];
  for(const group of new Set(all.map(t=>t.group))){
    const options=all.filter(t=>t.group===group);
    const fits=(t,option)=>{
      const {awg,od,contact}=t.choice;
      return option.contacts.some(c=>(!contact||contact===c.part)&&matchesWire(c,awg,od));
    };
    const candidates=[];
    for(const x of options)for(const y of options){
      if(x.id===y.id||fixedInput&&x.id!==a.family||!fits(a,x)||!fits(b,y))continue;
      const count=Number(x.id!==a.family)+Number(y.id!==b.family);
      const choices={J51:{...a.choice,family:x.id},J52:{...b.choice,family:y.id}};
      const specs=selectConnectors(a.count,choices);
      candidates.push({group,choices:choicesOf(specs),specs,count,id:x.id+'_'+y.id,
        changes:specs.filter((t,i)=>t.family!==pair[i].family).map(t=>t.ref)});
    }
    candidates.sort((u,v)=>u.count-v.count||Number(u.changes.includes('J51'))-Number(v.changes.includes('J51')));
    const best=candidates[0];
    if(best?.count)alternatives.push(best);
  }
  return alternatives.sort((a,b)=>a.count-b.count);
}
