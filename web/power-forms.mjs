import {btn,E,opts} from './ui.mjs';
import {inspectSystem} from '/src/system.mjs';
import {powerSchema} from '/src/power.mjs';
import {connectorOptions,terminal} from '/src/connectors.mjs';
import {parseJSON} from '/src/netlist.mjs';

const table=(head,rows)=>`<div class="table-wrap pwr-table"><table><thead><tr>${head.map(name=>'<th>'+E(name)+'</th>').join('')}</tr></thead>
  <tbody>${rows}</tbody></table></div>`;
const row=items=>'<tr>'+items.map(item=>'<td>'+item+'</td>').join('')+'</tr>';
const field=(id,label,value,number=true)=>`<input type="${number?'number':'text'}" data-pwr="${E(id)}" aria-label="${E(label)}" value="${E(value??'')}" ${number?'step="any"':''}>`;
const editor=(name,body)=>`<section class="pwr-form-part"><h3>${E(name)}</h3>${body}</section>`;
const byId=(modal,key)=>modal.querySelector('[data-pwr="'+key+'"]');
const num=(m,key,optional=false)=>{
  const x=byId(m,key);
  if(optional&&!x.value&&!x.validity.badInput)return undefined;
  if(!Number.isFinite(x.valueAsNumber))throw Error('请填写 '+x.getAttribute('aria-label'));
  return x.valueAsNumber;
};
function collect(c,returns=null){
  const grounds=returns&&new Set(Object.values(returns));
  const power=c.networks.filter(n=>n.pins.some(id=>['supply','load'].includes(c.pins[id].role)||
    (grounds?grounds.has(id):c.pins[id].role==='gnd')));
  const nodes=new Set(power.flatMap(n=>n.pins));
  return {wires:c.wires.filter(t=>t.b&&nodes.has(t.a)),contacts:c.contacts.filter(t=>nodes.has(t.a))};
}
export const canScan=project=>collect(inspectSystem(project)).wires.length<=128;
export function powerTemplate(project){
  const c=inspectSystem(project),{wires,contacts}=collect(c);
  const fill=(rows,make)=>Object.fromEntries([...new Set(rows.map(t=>t.cable))].map(k=>[k,make()]));
  return {schema:powerSchema,title:'自有装配 · 待填写线束参数',
    returns:Object.fromEntries(c.budgets.flatMap(b=>[b.source,...b.loads.map(t=>t.pin)]).map(id=>[id,''])),
    cables:fill(wires,()=>({lengthMm:null,awg:null,temperatureC:null,endsMohm:[null,null]})),
    cores:{},mating:fill(contacts,()=>({mohm:null})),signals:[],watch:[]};
}
export function parameterView(j){
  const s=j.profile,c=inspectSystem(j.system),{wires}=collect(c),pins=Object.values(c.pins);
  const cables=Object.entries(s.cables??{}),matings=Object.entries(s.mating??{}),refs=Object.entries(s.returns??{});
  const cableRows=cables.map(([k,b],i)=>{
    const put=(suffix,name,x)=>field('wire-'+i+'-'+suffix,k+' '+name,x);
    return row(['<b>'+E(k)+'</b>',put('mm','长度 mm',b.lengthMm),put('awg','AWG',b.awg),put('od','绝缘外径 mm',b.odMm),put('dcr','20 °C 线阻',b.dcr20),
      put('temp','导体温度',b.temperatureC),put('a','A 端电阻',b.endsMohm?.[0]),put('b','B 端电阻',b.endsMohm?.[1]),put('max','电流上限',b.maxMa)]);
  }).join('');
  const contactRows=Object.entries(s.terminals??{}).map(([port,t],i)=>row([E(port),E(t.family),E(t.contact),
    field('rate-'+i,port+' 额定值使用比例',t.usePct)])).join('');
  const groundRows=refs.map(([key,v],i)=>{
    const candidates=pins.filter(p=>p.role==='gnd'&&p.unit===c.pins[key]?.unit);
    const list=Object.fromEntries([['','请指定本板参考针'],...candidates.map(t=>[t.id,t.id+' · '+t.net])]);
    return row([E(key),E(c.pins[key]?.net??'端点不存在'),
      `<select data-pwr="ref-${i}" aria-label="${E(key+' 本板回流针')}">${opts(list,v)}</select>`]);
  }).join('');
  const mateRows=matings.map(([id,v],i)=>row([E(id),field('mate-'+i+'-r',id+' 插合电阻',v.mohm),
    field('mate-'+i+'-i',id+' 固定插合限流',v.maxMa)])).join('');
  const active=j.report?.nominal?.branches?.filter(t=>t.kind==='wire')??wires;
  const checks=(ids,name)=>active.map((w,i)=>`<label class="pwr-chip"><input type="checkbox" data-pwr="${name}-${i}" ${ids.includes(w.id)?'checked':''}><span>${E(w.id)}</span></label>`).join('');
  return `<p class="footnote">本地编辑，不改原生工程。AWG 取标准退火铜参考值，填写 20 °C 线阻后优先使用指定值。端接要分别填写 A、B 两端。单芯上限留空时不判断该项。</p>
    <div class="pwr-form"><label class="field mt">工况名称${field('title','工况名称',s.title,false)}</label>
    ${editor('每束参数 · 单程长度和每根导体的阻值',cables.length?table(['线束','长度 mm','AWG','外径 mm','20 °C mΩ/m','温度 °C','A 端 mΩ','B 端 mΩ','上限 mA'],cableRows):'<p>当前配置使用逐芯参数。</p>')}
    ${Object.keys(s.cores??{}).length?'<div class="message pending mt8">以下逐芯声明会覆盖对应的线束默认项，可在配置文件中调整。'+E(Object.keys(s.cores).join('、'))+'</div>':''}
    ${contactRows?editor('触点设计上限 · 额定值使用比例',table(['板座','系列和键','压接件','使用比例 %'],contactRows)+
      '<p class="footnote">由你按设计要求选择大于 0 且不超过 100% 的比例。原厂表值取决于总孔数和实际线规。更换系列请在触点选型中一并核对两端。</p>'):''}
    ${matings.length?editor('固定插合 · 各针独立计阻',table(['插合','每针对应 mΩ','上限 mA'],mateRows)):''}
    ${editor('逐一断开的容错目标','<div class="pwr-checks">'+checks(s.watch??[],'watch')+'</div><p class="footnote">每次只断开选中的一根。'+(j.scan?'其他线芯仍会单独排查，结果不计入目标。':'可选线芯较多，仅重放指定目标。')+'</p>')}
    ${editor('另测同时断开','<div class="pwr-checks">'+checks(j.open,'open')+'</div><p class="footnote">所有选中线芯一起断开。留空则不追加组合试验。</p>')}
    <details ${j.report?'':'open'}><summary>本板参考地 · ${refs.length} 项</summary>${table(['供电、负载或信号针','本板网名','参考地针'],groundRows)}</details>
    <p class="footnote mt">选用独立地、隔离电源或非共地接口时，请按实物核对参考针。未声明的寄生回流不参与计算。</p></div>
    <div class="dialog-actions">${btn('close','取消')}${btn('pwr-save','更新参数并复核','check','primary')}</div>`;
}

export function readParameterView(j,modal){
  const s=structuredClone(j.profile),c=inspectSystem(j.system),{wires}=collect(c);
  s.title=byId(modal,'title').value;
  for(const [i,k] of Object.keys(s.returns??{}).entries()){
    s.returns[k]=byId(modal,'ref-'+i).value;
    if(!s.returns[k])throw Error(k+' 请指定本板回流参考针');
  }
  for(const [i,t] of Object.values(s.terminals??{}).entries())t.usePct=num(modal,'rate-'+i);
  const needed=collect(c,s.returns);
  for(const [i,k] of Object.keys(s.cables??{}).entries()){
    if(!needed.wires.some(w=>w.cable===k)){delete s.cables[k];continue;}
    const read=(suffix,opt=false)=>num(modal,'wire-'+i+'-'+suffix,opt);
    const awg=read('awg',true),odMm=read('od',true),dcr20=read('dcr',true),maxMa=read('max',true);
    if(awg===undefined&&dcr20===undefined)throw Error(k+' 请指定 AWG 或 20 °C 线阻');
    s.cables[k]={lengthMm:read('mm'),...(odMm===undefined?{}:{odMm}),...(awg===undefined?{}:{awg}),...(dcr20===undefined?{}:{dcr20}),
      temperatureC:read('temp'),endsMohm:[read('a'),read('b')],...(maxMa===undefined?{}:{maxMa})};
  }
  for(const [i,k] of Object.keys(s.mating??{}).entries()){
    if(!needed.contacts.some(w=>w.cable===k)){delete s.mating[k];continue;}
    const maxMa=num(modal,'mate-'+i+'-i',true);
    s.mating[k]={mohm:num(modal,'mate-'+i+'-r'),...(maxMa===undefined?{}:{maxMa})};
  }
  const active=j.report?.nominal?.branches?.filter(t=>t.kind==='wire')??wires;
  const ids=k=>active.filter((w,i)=>byId(modal,k+'-'+i).checked).map(w=>w.id);
  s.watch=ids('watch');
  return {profile:s,open:ids('open')};
}

function currentPorts(j){
  const wires=j.report.nominal.branches.filter(x=>x.kind==='wire');
  const counts=new Map(j.system.boards.flatMap(b=>b.ports.map(p=>[b.id+'/'+p.ref,p.pins.length])));
  const cables=new Set(wires.map(x=>x.cable));
  return [...new Set(j.system.harnesses.filter(h=>cables.has(h.id)).flatMap(h=>[h.from,h.to]))].map(port=>{
    const n=counts.get(port);
    const options=connectorOptions(n).filter(f=>['BNI','PSI'].includes(f.group)).flatMap(f=>f.contacts.map(c=>{
      const board=terminal('J51',n,{family:f.id,contact:c.part});
      return {key:f.id+'|'+c.part,family:f.id,contact:c.part,
        label:board.short+' · '+board.model+' · '+c.part+' · AWG '+(c.gauges?.join('/')??c.awgMin+'–'+c.awgMax)};
    }));
    return {port,n,options};
  });
}

export function terminalView(j){
  const ports=currentPorts(j),active=j.profile.terminals;
  const unsupported=ports.filter(p=>!p.options.length);
  const note=j.boundModels?'已保留端子防呆中的板座与压接件。可以调整两端各自的设计使用比例，换型请回到端子防呆。':unsupported.length?'尚无完整通流表的板座　'+unsupported.map(p=>p.port+'（'+p.n+' 针）').join('、')+'。本次不按其他针数估算。':
    '各端分别选实际板座与压接件，填写设计使用比例。必须覆盖供电与回流的两端。只改变当前供电复核副本，未替换原理图或 PCB。';
  const rows=ports.map(({port,n,options},i)=>{
    const c=active?.[port],v=c?c.family+'|'+c.contact:'';
    const items=Object.fromEntries([['','请选择板座和压接件'],...options.map(x=>[x.key,x.label])]);
    return row(['<b>'+E(port)+'</b>',n,`<select class="pwr-seat-select" ${j.boundModels?'disabled':''} data-pwr="terminal-${i}" aria-label="${E(port)} 板座和压接件">${opts(items,v)}</select>`,
      field('pct-'+i,port+' 设计使用比例',c?.usePct)]);
  }).join('');
  const wires=j.report.nominal.branches.filter(x=>x.kind==='wire');
  const insulation=wires.map((w,i)=>row([E(w.id),E(w.a)+' → '+E(w.b),E(w.awg??'须补填'),
    field('ins-'+i,w.id+' 绝缘外径 mm',w.odMm)])).join('');
  return `<p class="message ${unsupported.length?'pending':'pass'}">${E(note)}</p>
    <div class="pwr-form">${editor('板端和线端 · 按总孔数筛选',table(['接口','针数','系列、机械键、板座与压接件','使用比例 %'],rows))}
    ${unsupported.length?'':editor('逐芯核对绝缘外径',table(['线芯','针脚','AWG','绝缘外径 mm'],insulation))}
    <p class="footnote mt">只使用 JST BNI 和 PSI 单排规格表已有的线规。使用比例须大于 0 且不超过 100%，由设计者确定。线规有变化时，请同时更新线束参数和线阻。</p>
    </div><div class="dialog-actions">${btn('close','取消')}${active&&!j.boundModels?btn('pwr-unrate','停用触点检查') :''}
    ${unsupported.length||!ports.length?'':btn('pwr-rate-save','按逐针上限复核','check','primary')}</div>`;
}
export function readTerminalView(j,modal){
  const profile=structuredClone(j.profile);
  profile.terminals=Object.fromEntries(currentPorts(j).map(({port,options},i)=>{
    const chosen=options.find(x=>x.key===byId(modal,'terminal-'+i).value);
    if(!chosen)throw Error(port+' 请选择板座与压接件');
    return [port,{family:chosen.family,contact:chosen.contact,usePct:num(modal,'pct-'+i)}];
  }));
  for(const [i,w] of j.report.nominal.branches.filter(x=>x.kind==='wire').entries()){
    const odMm=num(modal,'ins-'+i);
    if(odMm!==w.odMm){
      profile.cores??={};
      profile.cores[w.id]={...profile.cores[w.id],odMm};
    }
  }
  return profile;
}

export function fileView(j,type){
  const stock=type==='stock',v=stock?j.stock:j.profile;
  return `<p class="footnote">${stock?'限定每个线束分组可更换的芯线、备料、两端压接件和裕量要求。示例型号是拟选物料，未从工程自动识别。':
    '可导入 boardlink-power/1 清单，调整逐芯参数、信号阈值和本板参考地。保留当前装配，读取后重新核对。'}</p>
    <div class="row between mt mb"><label class="pwr-upload">${E(stock?'选择备料清单':'选择供电配置')}<input type="file" accept=".json,application/json" data-pwr="upload"></label>
    ${v?btn('pwr-file-out:'+type,'导出当前清单','down','sm'):''}</div>
    <label class="field mt">${E(stock?'备料清单':'供电配置')} · JSON<textarea data-pwr="editor" rows="16" spellcheck="false">${E(v?JSON.stringify(v,null,2):'')}</textarea></label>
    <div class="dialog-actions">${btn('close','取消')}${btn('pwr-use:'+type,stock?'校验并搜索换线方案':'导入并重新计算','check','primary')}</div>`;
}
export function listenUpload(modal){
  const input=byId(modal,'upload'),area=byId(modal,'editor');
  input.onchange=async()=>{
    const file=input.files?.[0];if(!file)return;
    area.value='';input.setCustomValidity('');
    try{
      if(file.size>1024*1024)throw Error('配置文件不能超过 1 MiB');
      const data=parseJSON(await file.text(),'清单');
      area.value=JSON.stringify(data,null,2);input.setCustomValidity('');
    }catch(e){input.setCustomValidity(e.message);input.reportValidity();}
  };
}
export function readPowerFile(modal){
  const text=byId(modal,'editor').value;
  if(text.length>1024*1024)throw Error('配置文本过长');
  return parseJSON(text,'清单');
}
