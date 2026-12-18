import {E,icon,pick,btn,section} from './ui.mjs';
import {ROLES} from '/src/engine.mjs';
import {connectorLike} from '/src/interfaces.mjs';

const letters={left:'A',right:'B'};
const text=(v,len=80)=>v.length>len?v.slice(0,len-1)+'…':v;
const titles={supply:'输出上限 / mA',load:'负载峰值 / mA'};
const roles=Object.fromEntries(Object.entries(ROLES).filter(([k])=>!['nc','unknown'].includes(k)));
const numberField=(k,t,v,attrs='step="any"')=>`<label class="field">${E(t)}<input id="lc-${k}" type="number" value="${E(v??'')}" ${attrs}></label>`;
const signalLine=(a,i,k)=>`<div class="lc-signal"><div><b>${E(a.ref+'.'+a.number)}</b>　<code>${E(a.net)}</code>
  <small>${E(ROLES[a.role])}${a.service?' · '+E(a.service):''}　${a.contacts??1} 个触点${a.voltage?'　'+E(a.voltage.join('–'))+' V':''}${(a.maxMa??a.drawMa)!=null?'　'+E(a.maxMa??a.drawMa)+' mA':''}</small></div>
  <div class="row tight">${btn('link-edit:'+k+':'+i,'编辑','edit','sm ghost')+btn('link-drop:'+k+':'+i,'','minus','sm ghost','aria-label="不要求此功能"')}</div></div>`;

export function selectSources(s,w,choices){
  const one=k=>{
    const side=w.spec[k],source=w.sources[k],id=w.ids[k],count=source?.netlist.components.length;
    const opts={'':'请选择已读取的工程或导入网表',...choices};
    if(id&&!Object.hasOwn(opts,id))opts[id]=side.name+' · 本地网表';
    return `<section class="panel lc-source"><div class="row between"><h2><span class="lc-letter">${letters[k]}</span>${E(side.name||letters[k]+' 板')}</h2>
        <span class="lc-meta">${count?E((source.proof?'CLI 已读':'已载入')+' · '+count+' 个器件'):'等待选择'}</span></div>
      <label class="field mt">板名<input data-control="link-name:${k}" maxlength="100" value="${E(side.name)}"></label>
      <label class="field mt8">工程或网表${pick('link-source:'+k,opts,id??'',letters[k]+' 端输入')}</label>
      <div class="row mt8">${btn('link-upload:'+k,'导入网表','up','sm soft')+
      (s.data.canPick?btn('link-pick:'+k,'选 .eprj3 工程','chip','sm',s.edaBusy?'disabled':''):'')+
      (id&&!id.startsWith('file-')?btn('link-live:'+k,'专业版重读','refresh','sm',s.edaBusy?'disabled':''):'')}</div>
      ${id?.startsWith('local-')?`<label class="field mt8">多原理图工程填写图名<input data-lc-sheet="${k}" value="${E(s.sheets[id]??'')}" placeholder="单张原理图可留空"></label>`:''}
      ${source?`<div class="row between mt"><b>要接通的功能 · ${side.signals.length}</b>
        ${btn('link-edit:'+k+':new','添加功能','plus','sm soft')}</div>
        <div class="lc-signals">${side.signals.map((p,i)=>signalLine(p,i,k)).join('')||'<p class="footnote mt8">选择器件引脚，声明要引出的电源、回流和信号。</p>'}</div>
        <details class="lc-ports"><summary>${side.refs?'已指定 '+side.refs.length+' 个候选接口':'自动识别候选接口'}　·　手动选择</summary>
          <p class="footnote">非标准位号可以手选。选中后只查勾选的连接器，清空恢复自动识别。</p>
          <div class="lc-ref-list">${source.netlist.components.map((c,i)=>`<label><input type="checkbox" data-control="link-ref:${k}:${i}" ${side.refs?.includes(c.designator)?'checked':''}>
            ${E(c.designator)} <small>${c.pins.length} 针${connectorLike(c.designator)?' · 自动':''}</small></label>`).join('')}</div></details>`:
        '<div class="lc-empty">'+icon('chip',32)+'<p>支持嘉立创专业版工程和 JLCEDA 原理图网表。载入后再选择功能。</p></div>'}
      </section>`;
  };
  return `<div class="lc-form-head mb"><label class="field">互联任务名称<input data-control="link-title" maxlength="160" value="${E(w.spec.title)}"></label></div><div class="lc-grid">${one('left')}${one('right')}</div>
    <div class="lc-submit"><div><b>找出能接通全部功能的插座</b><p>只比较同一板内的真实网络。两块板可以使用不同网名和针号。</p>
    <label class="checkline mt8"><input type="checkbox" data-control="link-external" ${w.spec.externalReturn?'checked':''}> 已独立确认外部回路，允许本次不带回线</label></div>
    <div class="row">${btn('link-file:kit','保存工作文件','down','',w.sources.left&&w.sources.right?'':'disabled')+
      btn('link-run','查找接口并配线','arrow','primary',w.wait||!w.sources.left||!w.sources.right?'disabled':'')}</div></div>`;
}

export function signalEditor(netlist,form){
  const parts=netlist.components,part=parts[form.index],pins=part.pins;
  const item=pins.find(p=>p.number===form.number)??pins[0];
  const refOptions=Object.fromEntries(parts.map((p,i)=>[i,p.designator+' · '+text(p.name||p.pins.length+' 针',40)]));
  const pinOptions=Object.fromEntries(pins.map(p=>[p.number,p.number+' · '+text(p.net||'未接网络',46)]));
  const volts=['supply','load','tx','rx','out','in'].includes(form.role),logic=['tx','rx','out','in'].includes(form.role);
  return `<p>选一个能确定功能的器件引脚。软件沿实际同网关系寻找插座，不跨越电阻、保险丝或转换器。</p>
  <div class="form-grid mt">
  <label class="field">参考器件${pick('link-part',refOptions,form.index,'参考器件')}</label>
  <label class="field">针号与网络${pick('link-pin',pinOptions,item.number,'参考引脚')}</label></div>
  <div class="message mt8"><b>${E(part.designator+'.'+item.number)}　→　${E(item.net||'空网络')}</b>
  <p>${E(part.name?'器件名 '+part.name+'，将随功能声明一起核对。':'请根据器件资料核实此脚用途。')}</p></div>
  <div class="form-grid mt">
    <label class="field">电气功能${pick('link-role',{'':'请选择用途',...roles},form.role??'','电气功能')}</label>
    ${numberField('contacts','本次至少占用的触点数',form.contacts??1,'min="1" max="64" step="1"')}
    <label class="field">功能标识<input id="lc-service" value="${E(form.service??'')}" maxlength="80" placeholder="如 M_CMD，两端相同"></label>
    ${Object.hasOwn(titles,form.role)?numberField('current',titles[form.role],form.current):''}
    ${volts?numberField('low','电压下限 / V',form.low)+numberField('high','电压上限 / V',form.high):''}
    ${logic?numberField('lowMax','逻辑低最大 / V',form.lowMax)+numberField('highMin','逻辑高最小 / V',form.highMin):''}
  </div>
  <p class="footnote mt">${volts?'电源填工作范围。单端信号填输出高电平范围或输入允许范围。':''} 同类信号较多时，在两端用同名功能标识区分通道。并联电源只填整条电源轨的电流。</p>
  <div class="dialog-actions">${btn('close','取消')+btn('link-keep','保存功能','check','primary',form.role&&item.net?'':'disabled')}</div>`;
}
export function newSignal(netlist,row){
  const parts=netlist.components;
  const index=row?parts.findIndex(c=>c.designator===row.ref):0;
  if(index<0)throw Error('已找不到原有参考器件，请重新选择');
  return {index,number:row?.number??parts[index].pins[0].number,role:row?.role??'',contacts:row?.contacts??1,service:row?.service??'',
    current:row?.maxMa??row?.drawMa,low:row?.voltage?.[0],high:row?.voltage?.[1],lowMax:row?.logic?.lowMax,highMin:row?.logic?.highMin};
}
export function readSignal(modal,form){
  for(const name of ['contacts','service','current','low','high','lowMax','highMin']){
    const input=modal.querySelector('#lc-'+name);if(!input)continue;
    if(!input.validity.valid)throw Error('请检查数值范围');
    form[name]=name==='service'?input.value.trim():input.value===''?null:input.valueAsNumber;
  }
  return form;
}
export function finalizeSignal(netlist,f){
  const c=netlist.components[f.index],p=c.pins.find(p=>p.number===f.number);
  if(!p?.net||!Object.hasOwn(roles,f.role)||!Number.isInteger(f.contacts)||f.contacts<1||f.contacts>64)
    throw Error('请确认参考器件、用途和触点数');
  const row={ref:c.designator,number:p.number,net:p.net,role:f.role,contacts:f.contacts};
  if(c.name)row.model=c.name;
  if(f.service)row.service=f.service;
  if(['supply','load','tx','rx','out','in'].includes(f.role)){
    if((f.low==null)!==(f.high==null)||f.low>f.high)throw Error('请完整填写从低到高的电压范围，或两项同时留空');
    if(f.low!=null)row.voltage=[f.low,f.high];
  }
  if(Object.hasOwn(titles,f.role)&&f.current!=null){
    if(f.current<0||f.current>1e7)throw Error('请检查电源电流范围');
    row[f.role==='supply'?'maxMa':'drawMa']=f.current;
  }
  if(['tx','rx','in','out'].includes(f.role)&&(f.lowMax!=null||f.highMin!=null)){
    if(f.lowMax==null||f.highMin==null||f.lowMax>=f.highMin)throw Error('逻辑低电平上限须小于高电平下限，请完整填写或同时留空');
    row.logic={lowMax:f.lowMax,highMin:f.highMin};
  }
  return row;
}
