import {E,icon,btn,pick,section,badge} from './ui.mjs';
import {sourceNames,offline,boardIds} from './native.mjs';
import {emptySystem,draftBoard,portMap,newHarness,matchBoard} from '/src/bindings.mjs';
import {readNetlist,clean} from '/src/netlist.mjs';
import {normalizeBoard,ROLES} from '/src/engine.mjs';
import {assembleRig} from '/src/rig.mjs';
import {normalizeSystem,inspectSystem,cablesOf} from '/src/system.mjs';
import {makeSample} from '/src/samples.mjs';
import {selectBoard} from '/src/netlist.mjs';
import {swapTarget} from './pair.mjs';

const roles={...ROLES,passive:'无源转接'};
export function createDraft(s,blank=false){
  const bindings=blank?{}:s.importRig?{...s.bindings}:boardIds(s.rigVariant);
  const system=blank?emptySystem():structuredClone(s.sys);
  return {system,bindings,uploads:{},step:'boards',source:null,editing:null,selection:[],changes:[],sourceNames:sourceNames(s.data)};
}
const locate=(system,key)=>{
  const [unit,ref]=key.split('/');
  const b=system.boards.find(b=>b.id===unit),p=b?.ports.find(p=>p.ref===ref);
  if(!p)throw Error('连接器不存在');
  return {b,p};
};
export function readable(s,d,id){
  const stored=d.uploads[id]??s.records[id]??offline(id,s);
  if(!stored)throw Error('未读到此工程。请先在「EDA 联动」中读取。');
  const parsed=readNetlist(stored.netlist);
  const summary=stored.source?.sha256??s.data.rig.sources[id]??s.data.lib.sources[id]?.sha256;
  return {parsed,sha256:summary,netlist:stored.netlist};
}
function sources(s,d){
  const registered=sourceNames(s.data),entries=[];
  for(const [k,v] of Object.entries({...Object.fromEntries(Object.entries(d.uploads).map(([k,x])=>[k,x.label])),...registered})){
    if(k.startsWith('local-')&&!s.records[k])continue;
    const label=s.records[k]?.proof?'本次实读':k.startsWith('upload-')?'本地导入':'网表回放';
    entries.push([k,v+'　/　'+label]);
  }
  return Object.fromEntries(entries);
}
function idFor(base,keys){let k=1;while(keys.includes(base+k))k++;return base+k;}
function bar(d){
  const info=d.system,unknown=info.boards.flatMap(b=>b.ports.flatMap(p=>p.pins)).filter(pin=>
    pin.role==='unknown'||!pin.net||pin.role==='supply'&&pin.maxMa==null||pin.role==='load'&&pin.drawMa==null||
    !['passive','nc','gnd','diff+','diff-'].includes(pin.role)&&!pin.voltage).length;
  return `<div class="row between mb"><div class="tabs">${Object.entries({boards:'1　添加板卡',pins:'2　声明接口',cables:'3　连接线束',review:'4　整机复查'}).map(([k,n])=>`<button data-act="draft-tab:${k}" class="${d.step===k?'on':''}">${n}</button>`).join('')}</div>
    <div class="row tight"><span class="tag">${info.boards.length} 板</span><span class="tag">${cablesOf(info).length} 束</span><span class="tag ${unknown?'pending':'pass'}">${unknown} 针缺声明或网名</span></div></div>`;
}
function boards(s,d){
  const list=sources(s,d),info=d.system;
  if(!d.source||!Object.hasOwn(list,d.source))d.source=Object.keys(list)[0];
  const input=readable(s,d,d.source);
  const {parsed}=input;
  const board=d.editing?info.boards.find(b=>b.id===d.editing):null;
  const selected=d.selection.length?d.selection:board?.ports.map(p=>p.ref)??[];
  const idx=idFor('B',info.boards.map(b=>b.id));
  return `<div class="form-grid"><label class="field">装配名称<input id="draft-title" value="${E(info.title)}" maxlength="160"></label>
    <div class="row end" style="align-self:end">${btn('draft-empty','新建空白装配','plus','sm')+btn('draft-upload','导入 JLCEDA 网表','up','sm soft')}</div></div>
    <div class="message mt">选择随包网表、刚导入的网表或已实读的工程。若要用自己的 .eprj3，请先在「EDA 联动」页读取。未确认的针脚以待确认处理。</div>
    <div class="layout two mt"><section class="flat-panel inset"><h3>${board?'重新绑定 '+E(board.id):'添加一块板'}</h3>
      <label class="field mt8">网表来源${pick('draft-source',list,d.source,'网表来源')}</label>
      <div class="form-grid mt8"><label class="field">唯一编号<input id="draft-id" value="${E(board?.id??d.formId??idx)}" ${board?'readonly':''} maxlength="60"></label>
      <label class="field">板名<input id="draft-name" value="${E(board?.name??d.formName??list[d.source].split('　/　')[0].split(' · ')[0])}" maxlength="100"></label></div>
      <h3 class="mt">参与整机检查的连接器</h3><div class="ref-picker mt8">${parsed.components.map((c,i)=>`<label class="checkline"><input type="checkbox" data-draftref="${E(c.ref)}" ${selected.includes(c.ref)||!selected.length&&i===0?'checked':''}><span><b>${E(c.ref)}</b> · ${c.pins.length} 针　<small>${E(c.pins.slice(0,4).map(p=>p.net||'未标注').join(' / '))}</small></span></label>`).join('')}</div>
      <label class="checkline mt8"><input id="draft-passive" type="checkbox">新端口为无源转接，所有针必接</label>
      ${templateSource(s,d.source)?'<label class="checkline"><input id="draft-template" type="checkbox" checked>使用随包样板经核对的接口声明</label>':''}
      <div class="row end mt">${board?btn('draft-cancel-edit','取消绑定','','sm'):''}${btn('draft-add',board?'更新绑定':'添加板卡','plus','primary')}</div></section>
      <section class="flat-panel inset">${section('装配中的板卡','可随时更换来源，核对改版后发生变化的针脚。')}
        <div class="vertical">${info.boards.map((b,i)=>`<div class="pick-source"><span class="grow"><b>${E(b.id+' · '+b.name)}</b><small>${E(b.ports.map(p=>p.ref+' ('+p.pins.length+')').join(' / '))}</small>
        <small>${E(list[d.bindings[b.id]]??'配置内嵌声明')}</small></span><div class="row tight">${btn('draft-rebind:'+i,'换源','link','sm')+btn('draft-exclude:'+i,'移出','','sm ghost')}</div></div>`).join('')||'<p>装配为空。添加两块板后就能连接线束。</p>'}</div>
        ${d.changes.length?'<div class="message pending mt">本次绑定有 '+d.changes.length+' 个针脚变化，已使改变的旧声明失效。<br>'+d.changes.slice(0,8).map(x=>E(x.pin+' '+(x.before??'—')+' → '+(x.after??'—'))).join('<br>')+'</div>':''}</section></div>
    <div class="dialog-actions">${btn('draft-tab:pins','下一步 · 核对声明','arrow','primary',info.boards.length?'':'disabled')}</div>`;
}
function templateSource(s,id){
  if(Object.hasOwn(s.data.rig.netlists,id)){
    const rig=assembleRig(s.data.rig,id==='motor-v2'?'v2':['control-9','hub-9'].includes(id)?'redundant':'v1');
    return rig.boards.find(b=>b.id===s.data.rig.spec.revision[id].id);
  }
  if(Object.hasOwn(s.data.lib.netlists,id)){
    const b=selectBoard(readNetlist(s.data.lib.netlists[id]),s.data.lib.boards[id]);
    return {ports:[{ref:b.ref,pins:b.pins}]};
  }
  return null;
}
export function addBoard(s,d,root){
  const get=id=>root.querySelector('#'+id),info=d.system;
  const src=readable(s,d,d.source),refs=Array.from(root.querySelectorAll('[data-draftref]:checked'),n=>n.dataset.draftref);
  const id=get('draft-id').value.trim(),name=get('draft-name').value.trim();
  if(!d.editing&&info.boards.some(b=>b.id===id))throw Error('板卡编号已存在，请更换');
  const old=d.editing?info.boards.find(b=>b.id===d.editing):null;
  const template=get('draft-template')?.checked?templateSource(s,d.source):old;
  const b=draftBoard(src.parsed,{id,name,refs,source:src.sha256,passive:get('draft-passive').checked,template});
  if(old){
    if(old.id!==b.id)throw Error('旧板编号不能变化');
    for(const p of old.ports)if(!refs.includes(p.ref)&&info.harnesses.some(h=>[h.from,h.to].includes(old.id+'/'+p.ref))){
      throw Error('请先在「连接线束」移出占用 '+p.ref+' 的线束');
    }
    const common=old.ports.filter(p=>refs.includes(p.ref));
    d.changes=common.length?matchBoard({...old,ports:common},src).changes:[];
    // Even when explicitly loading another sample, changes must be reviewed.
    for(const port of b.ports)for(const p of port.pins)if(d.changes.some(x=>x.pin===id+'/'+port.ref+'.'+p.number)){
      Object.assign(p,{role:'unknown',required:null,voltage:null,logic:null,drawMa:null,maxMa:null,service:''});
    }
    info.boards[info.boards.indexOf(old)]=b;
  }else{info.boards.push(b);d.changes=[];}
  d.bindings[id]=d.source;d.editing=null;d.formId=null;d.formName=null;d.selection=[];d.currentPort=id+'/'+refs[0];
}
function portsView(d){
  const ports=portMap(d.system);
  if(!ports.size)return '<div class="message">请先在添加板卡页添加至少一块板。</div>';
  if(!ports.has(d.currentPort))d.currentPort=ports.keys().next().value;
  const port=ports.get(d.currentPort),options=Object.fromEntries([...ports].map(([k,p])=>[k,k+' · '+p.name+' ('+p.pins.length+')']));
  const num=(i,k,x,f,cls='')=>`<input class="${cls}" data-prop="${k}" type="number" step="any" value="${E(x??'')}" aria-label="${E(i+' '+f)}">`;
  return `<div class="row between"><label class="field grow">端口${pick('draft-port',options,d.currentPort,'当前端口')}</label><div style="align-self:end">${btn('draft-save-pins','保存本端口','check','soft')}</div></div>
    <p class="footnote mt8">切换端口或步骤时保存所填内容。单位为 V 和 mA。电源输出填写可用上限，电源输入填写最大需求。通道标识可用于区分同电平、同方向的不同信号。</p>
    <div class="table-wrap stack-table mt"><table><thead><tr><th>针号</th><th>网络</th><th>电气角色</th><th>必接</th><th>电压下限</th><th>电压上限</th><th>电流</th><th>通道 / 电源域</th><th>低最大</th><th>高最小</th></tr></thead><tbody>
    ${port.pins.map((p,i)=>`<tr data-draftpin="${i}"><td>${E(p.number)}</td><td><code>${E(p.net||'未标注')}</code></td>
    <td>${pick('draft-role:'+i,roles,p.role,'第 '+p.number+' 针角色')}</td>
    <td>${pick('draft-required:'+i,{yes:'必接',no:'选接',unknown:'待定'},p.required===true?'yes':p.required===false?'no':'unknown','第 '+p.number+' 针必接性')}</td>
    <td>${num(p.number,'min',p.voltage?.[0],'电压下限')}</td><td>${num(p.number,'max',p.voltage?.[1],'电压上限')}</td>
    <td>${num(p.number,'ma',p.role==='supply'?p.maxMa:p.drawMa,'电流')}</td>
    <td><input data-prop="service" value="${E(p.service??'')}" aria-label="${E(p.number)} 通道" maxlength="80"></td>
    <td>${num(p.number,'lo',p.logic?.lowMax,'逻辑低最大')}</td><td>${num(p.number,'hi',p.logic?.highMin,'逻辑高最小')}</td></tr>`).join('')}</tbody></table></div>
    <div class="dialog-actions">${btn('draft-tab:boards','板卡来源','back')+btn('draft-tab:cables','下一步 · 连接线束','arrow','primary')}</div>`;
}
export function savePort(d,root){
  const rows=root.querySelectorAll('[data-draftpin]');if(!rows.length)return;
  const {b,p}=locate(d.system,d.currentPort);
  const pins=Array.from(rows,(tr,i)=>{
    const get=key=>tr.querySelector('[data-prop="'+key+'"]');
    const n=key=>{const q=get(key);if(!q.validity.valid)throw Error('无效数值');return q.value===''?null:q.valueAsNumber;};
    const [lo,hi,ma,lowMax,highMin]=['min','max','ma','lo','hi'].map(n);
    const [role,req]=Array.from(tr.querySelectorAll('select'),node=>node.value);
    const required={yes:true,no:false,unknown:null}[req];
    if((lo==null)!==(hi==null)||(lowMax==null)!==(highMin==null))throw Error('第 '+p.pins[i].number+' 针的上下限不完整');
    if(ma!==null&&(ma<0||ma>1e7||!['supply','load'].includes(role)))throw Error('第 '+p.pins[i].number+' 针的电流只可用于电源输出或输入，须为非负数');
    const pin={net:p.pins[i].net,number:p.pins[i].number,role,required,voltage:lo==null?null:[lo,hi],
      ...(lowMax==null?{}:{logic:{lowMax,highMin}}),service:clean(get('service').value,'通道',80,true),
      maxMa:role==='supply'?ma:null,drawMa:role==='load'?ma:null};
    return pin;
  });
  normalizeBoard({name:b.name,ref:p.ref,pins:pins.map(x=>({...x,role:x.role==='passive'?'unknown':x.role}))});
  p.pins=pins;
}
function cableView(d){
  const ports=portMap(d.system),info=d.system,occupied=new Set(info.harnesses.flatMap(h=>[h.from,h.to]));
  const options=Object.fromEntries([...ports].filter(([key])=>!occupied.has(key)).map(([k,p])=>[k,k+' · '+p.name]));
  const keys=Object.keys(options);
  return `<div class="message mb">每个端口只能被一条线束使用。先连接端口，再调整各芯的终点。针位被占用时交换对应两芯。</div>
    ${keys.length>=2?`<div class="row"><label class="field">编号<input id="draft-hid" style="width:80px" value="${idFor('H',info.harnesses.map(h=>h.id))}"></label>
      <label class="field grow">A 端${pick('draft-from',options,keys[0],'新线束 A 端')}</label>
      <label class="field grow">B 端${pick('draft-to',options,keys[1],'新线束 B 端')}</label>
      <label class="field">初始线序${pick('draft-order',{number:'同针号',ordinal:'依位置',reverse:'反序',empty:'全悬空'},'number','初始线序')}</label>
      <div style="align-self:end">${btn('draft-connect','建立线束','plus','primary')}</div></div>`:'<p class="footnote">可用端口不足两个。如需新接线束，请添加板卡或调整端口占用。</p>'}
    ${info.harnesses.map((h,i)=>h.kind==='mating'?`<div class="message mt"><b>${E(h.id)} · ${h.wires.length} 对固定插合</b>　${E(h.from+' → '+h.to)} ${btn('draft-disconnect:'+i,'从草稿移出插合','minus','sm')}</div>`:`<details class="message mt" ${i===info.harnesses.length-1?'open':''}><summary>${E(h.id+'　'+h.from+' → '+h.to+'　·　'+h.wires.length+' 芯')}</summary><div class="row end">${btn('draft-disconnect:'+i,'从草稿移出线束','minus','sm')}</div>
      <div class="table-wrap"><table><thead><tr><th>线芯</th><th>A 端针号</th><th>网络</th><th>B 端针号</th><th>锁定</th></tr></thead><tbody>
      ${h.wires.map((w,j)=>`<tr><td>${E(w.id)}</td><td>${E(w.a)}</td><td>${E(ports.get(h.from)?.pins.find(p=>p.number===w.a)?.net??'针号缺失')}</td>
        <td>${pick('draft-wire:'+i+':'+j,{'':'未接',...Object.fromEntries((ports.get(h.to)?.pins??[]).map(p=>[p.number,p.number+' · '+p.net]))},w.b??'','线芯 '+w.id+' 对端').replace('<select ',w.locked?'<select disabled ':'<select ')}</td>
        <td><label class="checkline"><input type="checkbox" data-control="draft-lock:${i}:${j}" ${w.locked?'checked':''}>固定</label></td></tr>`).join('')}</tbody></table></div></details>`).join('')}
    <div class="dialog-actions">${btn('draft-tab:pins','核对声明','back')+btn('draft-tab:review','下一步 · 复查','arrow','primary',info.harnesses.length?'':'disabled')}</div>`;
}
export function connectDraft(d,root){
  const value=k=>root.querySelector('[data-control="draft-'+k+'"]').value;
  const h=newHarness(d.system,{id:root.querySelector('#draft-hid').value,from:value('from'),to:value('to'),order:value('order')});
  d.system.harnesses.push(h);
}
function review(d){
  let c;
  try{c=inspectSystem(d.system);}catch(e){return `<div class="message conflict">${E(e.message)}</div><div class="dialog-actions">${btn('draft-tab:cables','调整线束','back')}</div>`;}
  return `<div class="row between"><h2>${E(d.system.title)}</h2>${badge(c.status)}</div>
    <div class="message mt ${c.status}">${c.counts.boards} 块板　·　${c.counts.cables} 条线束　·　已接通 ${c.counts.connected} / ${c.counts.wires} 芯　·　${c.counts.conflict} 项冲突　·　${c.counts.pending} 项待确认</div>
    <div class="table-wrap stack-table mt"><table><thead><tr><th>发现</th><th>判定依据</th><th>涉及端点</th></tr></thead><tbody>${c.findings.map(f=>`<tr><td>${badge(f.level,f.code)}</td><td>${E(f.detail)}</td><td>${E(f.path.map(t=>t.pin).join(' → '))}</td></tr>`).join('')||'<tr><td colspan="3">没有规则冲突或待确认项。</td></tr>'}</tbody></table></div>
    <p class="footnote mt">进入整机检查后可继续改线、定位、求解并导出。绑定的本机路径仅在此次服务中保留。导出文件包含板名、针脚与网络，分享前请检查。</p>
    <div class="dialog-actions">${btn('draft-tab:cables','返回接线','back')+btn('draft-apply','进入整机检查','check','primary')}</div>`;
}
export function draftView(s,d){
  return bar(d)+({boards:()=>boards(s,d),pins:()=>portsView(d),cables:()=>cableView(d),review:()=>review(d)})[d.step]();
}
