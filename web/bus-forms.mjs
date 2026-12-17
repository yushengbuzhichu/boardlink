import {E,btn,pick} from './ui.mjs';
import {parseJSON} from '/src/netlist.mjs';
import {portableKit,readingSchema} from '/src/rs485-kit.mjs';
import {probeRows} from '/src/rs485-export.mjs';

const input=(id,label,value,opts='')=>`<label class="field">${E(label)}<input id="${id}" value="${E(value??'')}" ${opts}></label>`;
const footer=(op,label)=>`<div class="dialog-actions">${btn('close','取消')}${btn(op,label,'refresh','primary')}</div>`;
const val=(modal,id)=>modal.querySelector('#'+id).value.trim();
const number=(modal,id)=>{
  const v=val(modal,id);
  if(v===''||!Number.isFinite(Number(v)))throw Error('请完整填写数值，包括 0 在内');
  return Number(v);
};
const checked=(id,value,label)=>`<label class="checkline"><input id="${id}" type="checkbox" ${value?'checked':''}>${E(label)}</label>`;
const tick=(m,id)=>m.querySelector('#'+id).checked;
const data=(v)=>JSON.stringify(v,null,2);

export function kitEditor(kit){
  return `<p>编辑本次副本。可粘贴命令行导出的 kit.json，内含各站 JLCEDA 网表、引脚定义、线束与可选的供电、测阻参数。无法从此处填写本机工程路径。</p>
    <p class="footnote mt8">修改后重新核对所有输入，同时解除原生工程关联、旧读数和返工结果。</p>
    <textarea aria-label="便携包 JSON" class="mt" id="bus-json" rows="18" spellcheck="false">${E(data(kit))}</textarea>
    ${footer('bus-use-json','重新载入并验证')}`;
}
export const readKit=m=>portableKit(parseJSON(val(m,'bus-json'),'便携包'));

export function editParameters(kit,bus){
  const c=kit.config,m=kit.meter;
  const props=[['ohm','标称值 Ω'],['resistorPct','终端容差 %'],['loopPct','线阻容差 %'],['meterPct','示值误差 %'],['absoluteOhm','附加误差 Ω'],['maxCount','最多 2 或 3 只']];
  const stations=c.stations.map((s,i)=>{
    const t=bus.terms.rows.find(a=>a.id===s.id),f=s.feed;
    return `<div class="bus-form-block"><h3>${E(s.id+' · '+s.name)}</h3><div class="bus-fields">
      ${f?.voltage?input('bus-low-'+i,'电压下限 V',f.voltage[0])+input('bus-high-'+i,'电压上限 V',f.voltage[1]):''}
      ${f&&['load','supply'].includes(f.role)?input('bus-ma-'+i,f.role==='load'?'最大需求 mA':'供电上限 mA',f.role==='load'?f.drawMa:f.maxMa):''}</div>
      <div class="row mt8">${[...t.known,...t.omitted,...t.unknown].filter(k=>k.kind!=='external').map((a,k)=>
        checked('bus-fit-'+i+'-'+k,a.fitted,'装配 '+a.ref+' · '+(a.ohm===null?'阻值未知':a.ohm+' Ω'))).join('')}
        ${m?checked('bus-access-'+i,(m.access??bus.topology.path).includes(s.id),'测点可达'):''}</div></div>`;
  }).join('');
  const cables=c.cables.map((h,i)=>`<div class="bus-form-block">
    <h3>${E(h.id+' · '+h.from+' → '+h.to)}</h3><div class="bus-fields">
    ${input('bus-len-'+i,'单程 m',h.lengthM)}${input('bus-loop-'+i,'信号对往返 Ω',h.loopOhm)}
    ${input('bus-data-'+i,'合规数据对，逗号分隔',h.dataPairs?.join(',')??'')}</div>
    <div class="table-wrap mt8"><table><thead><tr><th>芯号</th><th>A 针</th><th>B 针</th><th>绞对</th><th>锁定</th></tr></thead><tbody>
    ${h.wires.map((w,j)=>{
      const key=i+'-'+j,leg=(x,t)=>`<input class="bus-cell" id="bus-${x}-${key}" aria-label="${E(h.id+' '+w.id+' '+t)}" value="${E(w[x]??'')}">`;
      return `<tr><td>${E(w.id)}</td><td>${leg('a','A 针')}</td><td>${leg('b','B 针')}</td><td>${leg('pair','绞对')}</td><td><div class="row tight">
      ${checked('bus-la-'+key,w.lockA,'A')}${checked('bus-lb-'+key,w.lockB,'B')}</div></td></tr>`;
    }).join('')}</tbody></table></div></div>`).join('');
  return `<p>这是当前装配记录。B 针留空表示断芯。锁定用于约束后续自动换位。绞对、外接件与实装信息请按实物核实。</p>
  <p class="footnote">单程长度同步到本束的供电参数。请另外填写信号对往返电阻，程序不会按长度猜测。保存后旧读数不会沿用。</p>
  <h3 class="mt">站点与装配</h3>${stations}
  <label class="field mt">外接并联终端（JSON 数组，空数组表示无外接件）<textarea id="bus-ext" rows="3" spellcheck="false">${E(data(c.external??[]))}</textarea></label>
  <h3 class="mt">线束与物理绞对</h3>${cables}
  ${m?'<h3 class="mt">断电测阻模型</h3><div class="bus-fields">'+props.map(([k,label])=>input('bus-model-'+k,label,m[k])).join('')+'</div>':''}
  ${footer('bus-save','按新参数复算')}`;
}

export function readParameters(kit,bus,modal){
  const out=structuredClone(kit),c=out.config,m=out.meter;
  if(m)m.access=[];
  for(const [i,s] of c.stations.entries()){
    const t=bus.terms.rows.find(a=>a.id===s.id),f=s.feed;
    if(f?.voltage)f.voltage=[number(modal,'bus-low-'+i),number(modal,'bus-high-'+i)];
    if(f&&['load','supply'].includes(f.role))f[f.role==='load'?'drawMa':'maxMa']=number(modal,'bus-ma-'+i);
    const omitted=[...t.known,...t.omitted,...t.unknown].filter(k=>k.kind!=='external')
      .filter((_,k)=>!tick(modal,'bus-fit-'+i+'-'+k)).map(a=>a.ref);
    if(omitted.length||s.unfitted)s.unfitted=omitted;
    if(m&&tick(modal,'bus-access-'+i))m.access.push(s.id);
  }
  c.external=parseJSON(val(modal,'bus-ext'),'外接终端');
  if(!Array.isArray(c.external))throw Error('外接终端需要数组');
  for(const [i,h] of c.cables.entries()){
    const length=number(modal,'bus-len-'+i);
    if(length!==h.lengthM){
      h.lengthM=length;
      if(out.power?.cables?.[h.id])out.power.cables[h.id].lengthMm=length*1000;
      for(const [id,e] of Object.entries(out.power?.cores??{}))if(id.startsWith(h.id+':')&&e.lengthMm!==undefined)e.lengthMm=length*1000;
    }
    if(val(modal,'bus-loop-'+i))h.loopOhm=number(modal,'bus-loop-'+i);
    else delete h.loopOhm;
    const pairs=val(modal,'bus-data-'+i);
    if(pairs)h.dataPairs=pairs.split(/[,，]/).map(t=>t.trim());else delete h.dataPairs;
    for(const [j,w] of h.wires.entries()){
      const key=i+'-'+j;
      w.a=val(modal,'bus-a-'+key);w.b=val(modal,'bus-b-'+key)||null;
      w.pair=val(modal,'bus-pair-'+key)||null;
      w.lockA=tick(modal,'bus-la-'+key);w.lockB=tick(modal,'bus-lb-'+key);
    }
  }
  if(m)for(const k of ['ohm','resistorPct','loopPct','meterPct','absoluteOhm','maxCount'])m[k]=number(modal,'bus-model-'+k);
  return out;
}

export function meterForm(view,observations){
  const m=view.survey,rows=probeRows(view.bus,m).filter(t=>t.allowed);
  return `<div class="message pending">${E(m.scope)}</div><p class="mt">填写 Ω 数值，已确认开路请填 open。留空表示未测。录入后会同时检查各站读数能否由同一组参数解释。</p>
    <div class="row mt">${pick('bus-reading-kind',{simulation:'模拟读数',bench:'用户自录读数'},observations?.source??'simulation','读数来源')}</div>
    <div class="bus-fields mt">${rows.map((t,i)=>input('bus-ohm-'+i,t.positive+' ↔ '+t.negative,observations?.readings[t.id]??'','placeholder="未测"')).join('')}</div>
    ${footer('bus-read-save','联合检查读数')}`;
}
export function readMeter(view,modal){
  const entries=probeRows(view.bus,view.survey).filter(t=>t.allowed).flatMap((t,i)=>{
    const x=val(modal,'bus-ohm-'+i).toLowerCase();if(!x)return [];
    if(x!=='open'&&!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(x))throw Error(t.id+' 请填写欧姆值或 open');
    return [[t.id,x==='open'?x:Number(x)]];
  });
  if(!entries.length)throw Error('请至少录入一站，或返回后清空读数');
  return {schema:readingSchema,source:modal.querySelector('[data-control="bus-reading-kind"]').value,readings:Object.fromEntries(entries)};
}

export function linkForm(s,j){
  const names=Object.fromEntries([...s.data.local.map(t=>[t.id,t.label]),
    ...s.data.bus.kit.config.stations.map(t=>[s.data.bus.stationIds[t.id],t.name+' · 内置工程'])]);
  return `<p>仅列出本次服务已授权的 .eprj3 与内置总线板。先在 EDA 联动页添加工程，再将它绑定到下方站点。每站网表和器件型号必须与输入一致。</p>
    <div class="bus-fields mt">${j.kit.config.stations.map((t,i)=>'<label class="field">'+E(t.id+' · '+t.name)+pick('bus-link-'+i,{'':'未绑定',...names},j.links[t.id]??'',t.id+' 原生工程')+'</label>').join('')}</div>
    <div class="dialog-actions">${btn('goto:eda','添加本地工程','plus')}${btn('bus-bind-save','保存绑定','link','primary')}</div>`;
}
export const readLinks=(j,modal)=>Object.fromEntries(j.kit.config.stations.flatMap((t,i)=>{
  const id=modal.querySelector('[data-control="bus-link-'+i+'"]').value;return id?[[t.id,id]]:[];
}));
