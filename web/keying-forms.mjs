import {E,btn,opts} from './ui.mjs';
import {socketSpec,keyingSchema,cableEnds} from '/src/keying-sites.mjs';
import {connectorOptions} from '/src/connectors.mjs';
import {normalizeSystem} from '/src/system.mjs';

const select=(name,label,values,current,attr='')=>'<label class="key-input">'+E(label)+'<select id="'+name+'" '+attr+'>'+opts(values,current)+'</select></label>';
const input=(name,label,value,attributes='')=>'<label class="key-input">'+E(label)+'<input id="'+name+'" value="'+E(value??'')+'" '+attributes+'></label>';
const tick=(name,label,checked,attrs='')=>'<label class="key-tick"><input type="checkbox" id="'+name+'" '+(checked?'checked':'')+' '+attrs+'> '+E(label)+'</label>';
const value=(root,k)=>root.querySelector('#'+k).value.trim();
const checked=(root,k)=>root.querySelector('#'+k).checked;
const actions=(op,text)=>'<div class="dialog-actions">'+btn('close','取消')+btn(op,text,'check','primary')+'</div>';

export function reachForm(profile){
  const seats=profile.seats;
  return `<div class="key-page"><p>每行是一只插头，勾选它能碰到的其他板座。两方向可分别填写，未勾选表示依据线长、固定点或隔板确认不可达。</p>
  <div class="row mt8">${btn('key-far','全部不可达','','sm')+btn('key-near','全部可达','','sm')+btn('key-same','仅同板可达','','sm soft')}</div>
  <div class="key-scroll mt"><table class="key-reach"><thead><tr><th>从插头 ↓ 到座 →</th>${seats.map(s=>'<th>'+E(s.port)+'</th>').join('')}</tr></thead><tbody>
  ${seats.map((s,i)=>'<tr><th>'+E(s.port)+'</th>'+seats.map((t,j)=>i===j?'<td class="self">原座</td>':
    '<td><label><input type="checkbox" id="reach-'+i+'-'+j+'" data-near="'+(t.port.split('/')[0]===s.port.split('/')[0])+'" aria-label="'+E(s.port+' 可达 '+t.port)+'" '+(s.reach.includes(t.port)?'checked':'')+'></label></td>').join('')+'</tr>').join('')}
  </tbody></table></div><p class="footnote">软件不会根据 PCB 上的直线距离推断线缆可达性。缺少依据时按全部可达复核。</p></div>${actions('key-reach-save','按可达范围复算')}`;
}
export function readReach(profile,modal){
  const next=structuredClone(profile);
  for(const [i,s] of next.seats.entries())s.reach=next.seats.filter((t,j)=>i!==j&&checked(modal,'reach-'+i+'-'+j)).map(t=>t.port);
  return next;
}
function optionsFor(t,n){
  const parts=connectorOptions(n).filter(q=>q.kind==='crimp');
  const current=socketSpec(t.port,n,{family:t.family});
  const variants=parts.filter(k=>current.group?current.group===k.group:k.id===current.family).map(k=>socketSpec(t.port,n,{family:k.id}));
  return {current,parts,variants};
}
function seatFields(t,n){
  const {current,variants}=optionsFor(t,n);
  return `<div class="key-fields">
   ${select('key-mate','现有线壳料号',Object.fromEntries(variants.map(v=>[v.mate,v.mate])),t.housing)}
   ${select('key-contact','压接端子',{'':'待确认',...Object.fromEntries(current.contacts.map(x=>[x.part,x.part]))},t.contact??'')}
   ${input('key-awg','线规 AWG',t.awg,'type="number" min="10" max="40"')}
   ${input('key-od','绝缘外径 mm',t.od,'type="number" min="0" step="0.1"')}</div>
   <p class="mt">允许选用的目标板座</p><div class="row">${variants.map(v=>tick('allow-'+v.family,v.model+' · '+(v.key??v.short),t.allowed.includes(v.family))).join('')}</div>
   <p class="footnote mt8">${E(current.defense)}。当前板端 ${E(current.model)}，配套 ${E(current.mate)}。<a href="${E(current.source)}" target="_blank" rel="noopener noreferrer">核对原厂图纸</a></p>`;
}
export function seatForm(j,i){
  const t=j.profile.seats[i],n=t.cavities.length,{parts}=optionsFor(t,n),bound=!!j.models;
  return `<p>${E(t.port)}　·　${E(j.report.current.seats[i].plug)}　·　${n} 针　${bound?'板端料号取自三站原理图。':'板座与线壳均由装配清单声明。'}</p>
  <div class="key-fields mt">
  ${select('key-family','已装板座',Object.fromEntries(parts.map(p=>[p.id,p.name])),t.family,'data-control="key-family:'+i+'" '+(bound?'disabled':''))}
  ${select('key-pin1','PCB 俯视针 1 方向',{top:'朝上',bottom:'朝下'},t.pin1,bound?'disabled':'')}
  ${input('key-bcost','更换板座成本',t.boardCost,'type="number" min="0"')}
  ${input('key-pcost','更换线壳成本',t.plugCost,'type="number" min="0"')}</div>
  <div id="key-dependent" class="mt">${seatFields(t,n)}</div>
  <div class="row mt">${tick('key-lb','锁定板座，不能换型',t.lockBoard)}${tick('key-lp','锁定线壳，不能换型',t.lockPlug)}</div>
  <div class="key-fields mt">${input('key-cav','按线壳第 1 至 '+n+' 孔填写板端针号',t.cavities.join(','),bound?'disabled':'')}</div>
  <p class="footnote mt8">成本使用相同的非负整数单位，默认每件 1。按同系列同针数更换机械键。针 1 在板上的朝向不会改变腔位映射。不同粗细的线混装时请逐芯另核。</p>
  ${actions('key-seat-save:'+i,'保存并复算')}`;
}
export function changeFamily(profile,modal,i){
  const t=profile.seats[i],n=t.cavities.length,family=value(modal,'key-family');
  if(family===t.family){modal.querySelector('#key-dependent').innerHTML=seatFields(t,n);return;}
  const current={port:t.port,family};
  const {variants}=optionsFor(current,n);
  modal.querySelector('#key-dependent').innerHTML=seatFields({...current,allowed:variants.map(v=>v.family),
    housing:socketSpec(t.port,n,{family}).mate},n);
}
export function readSeat(profile,modal,i){
  const next=structuredClone(profile),t=next.seats[i];
  const fetch=k=>value(modal,'key-'+k);
  const number=(k,allowBlank=false)=>{
    const s=fetch(k);if(!s&&allowBlank)return undefined;
    if(!s||!/^\d+(\.\d+)?$/.test(s))throw Error('请输入非负数值');
    return Number(s);
  };
  t.family=fetch('family');t.pin1=fetch('pin1');t.housing=fetch('mate');t.contact=fetch('contact')||undefined;
  t.awg=number('awg',true);t.od=number('od',true);t.boardCost=number('bcost');t.plugCost=number('pcost');
  t.lockBoard=checked(modal,'key-lb');t.lockPlug=checked(modal,'key-lp');
  t.cavities=fetch('cav').split(/[,，]/).map(x=>x.trim());
  const {variants}=optionsFor(t,profile.seats[i].cavities.length);
  t.allowed=variants.filter(v=>checked(modal,'allow-'+v.family)).map(v=>v.family);
  return next;
}

export function importForm(j){
  const data={project:j.project,profile:j.report.profile};
  return `<div class="docs"><p>可导入整机页导出的 system.json，再选择需要联检的板座。也可导入此页的组合包或编辑下方 JSON。导入后按自定义装配重新核对，不继承专业版实读凭证。</p>
  <div class="row">${btn('key-import','从文件导入','up')+btn('key-system','使用当前整机','overview','soft')+btn('key-file:assembly.json','下载组合包','down')}</div>
  <textarea id="key-json" aria-label="防错座组合包" spellcheck="false">${E(JSON.stringify(data,null,2))}</textarea></div>${actions('key-use','作为新装配复核')}`;
}
export function portForm(project){
  const ends=cableEnds(project);
  return `<p>请选择 2–64 只端子座。腔位按板端针号 1 到 N 推定，使用其他编号时请在组合包里提供 cavities。起始值仅为备选，压接件和线径要继续核实。选中的插头先按全部相互可达处理。</p>
  <div class="key-fields mt">${ends.map((t,i)=>{
    const n=t.pins.length,parts=connectorOptions(n).filter(c=>c.kind==='crimp');
    const standard=t.pins.every((_,j)=>t.pins.includes(String(j+1)));
    return select('key-port-'+i,t.port+' · '+t.plug+' · '+n+' 针',{'':standard?'不纳入检查':'需提供孔位表',...Object.fromEntries(parts.map(c=>[c.id,c.name]))},'',!standard||!parts.length?'disabled':'');
  }).join('')}</div>${actions('key-ports-save','载入选中的板座')}`;
}
export function readPorts(project,modal){
  const seats=cableEnds(project).flatMap((t,i)=>{
    const family=value(modal,'key-port-'+i);if(!family)return [];
    const spec=socketSpec(t.port,t.pins.length,{family});return [{port:t.port,family,housing:spec.mate}];
  });
  return {project:normalizeSystem(project),profile:{schema:keyingSchema,title:project.title,seats}};
}
