import {terminal} from './connectors.mjs';
import {fields,requireValue as need} from './power-wire.mjs';

// JST first-page specifications, in mA per contact with all circuits loaded.
// Only exact single-row keys and tabulated AWG columns are admitted.
// https://www.jst-mfg.com/product/pdf/eng/eBNI.pdf
// https://www.jst-mfg.com/product/pdf/eng/ePSI.pdf
const tables={
  BNI:{gauges:[20,22,24],ratings:{2:[4000,3000,3000],3:[4000,3000,2000],6:[4000,3000,2000]}},
  PSI:{gauges:[16,18,20,22,24,26],ratings:{2:[12000,10000,8000,5000,4000,3000],
    3:[11000,9000,7000,5000,4000,3000],4:[10000,8000,6000,5000,4000,3000]}}
};

export const contactScope='按声明板座的总孔数和逐芯 AWG 查 JST 全回路通流表。设计上限按用户给定的额定值使用比例计算。供电与回流逐针复核，信号、散热和温升另验。同束同节点并联总流超过组内最小单触点表值时暂停采用，须另做均流与裕量验证。';

export function ratedContactMa(group,n,awg){
  const table=Object.hasOwn(tables,group)?tables[group]:null;
  if(!table||!Number.isInteger(n)||!Object.hasOwn(table.ratings,n))return null;
  return table.ratings[n][table.gauges.indexOf(awg)]??null;
}
export function currentContact(port,count,config,wire){
  fields(config,['family','contact','usePct'],port+' 电流核对');
  const {family,contact,usePct}=config;
  need(typeof contact==='string'&&contact.length,port+' 需填写实际压接件');
  need(Number.isFinite(usePct)&&usePct>0&&usePct<=100,port+' 额定值使用比例须大于 0 且不超过 100%');
  need(Number.isInteger(wire.awg)&&Number.isFinite(wire.odMm),port+' 核对端子电流需逐芯明确 AWG 和绝缘外径 odMm');
  let spec;
  try{spec=terminal('J51',count,{family,contact,awg:wire.awg,od:wire.odMm});}
  catch(err){throw Error(port+' 端子规格或线材不匹配，'+err.message.replace(/^J51\s*/,''));}
  const ratedMa=ratedContactMa(spec.group,count,wire.awg);
  need(ratedMa!==null,port+' 该系列、总孔数与线规的组合没有已核实的全回路通流表值');
  return {port,count,model:spec.model,group:spec.group,family,contact,mate:spec.mate,source:spec.source,
    awg:wire.awg,odMm:wire.odMm,usePct,ratedMa,limitMa:ratedMa*usePct/100};
}
export function rateEnds(ends,wire){
  return ends.map(({port,count,family,contact,usePct})=>currentContact(port,count,{family,contact,usePct},wire));
}

export function assignTerminals(project,edges,settings){
  const counts=new Map(project.boards.flatMap(b=>b.ports.map(p=>[b.id+'/'+p.ref,p.pins.length])));
  const ports=new Map(project.harnesses.map(h=>[h.id,[h.from,h.to]])),used=new Set();
  for(const e of edges)if(e.kind==='wire'){
    e.terminals=ports.get(e.cable).map(port=>{
      need(Object.hasOwn(settings,port),'启用端子核对后需提供全部供电和回流线端，缺少 '+port);
      used.add(port);
      return currentContact(port,counts.get(port),settings[port],e);
    });
  }
  need(used.size>0&&used.size===Object.keys(settings).length,'存在多余或未接入供电回路的端子声明');
}

// Parallel wires in one harness have the same oriented voltage difference
// (identical nodes at both ends). For these only, their peak currents occur
// together. Never add independent maxima from unrelated voltage differences.
export function reviewContacts(branches){
  const contacts=[],groups=new Map(),issues=[],parallel=[];
  for(const w of branches){
    if(!w.terminals)continue;
    for(const [i,t] of w.terminals.entries()){
      const marginMa=t.limitMa-w.peakMa,over=marginMa< -1e-7;
      const id=i?w.b:w.a;
      contacts.push({...t,pin:id,core:w.id,peakMa:w.peakMa,marginMa,status:over?'conflict':'pass'});
      if(over)issues.push({id,code:'CONTACT_OVERLOAD',core:w.id,marginMa});
    }
    const group=JSON.stringify([w.cable,w.from,w.to]);
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push(w);
  }
  for(const wires of groups.values()){
    if(wires.length<2)continue;
    const peakMa=wires.reduce((sum,w)=>sum+w.peakMa,0);
    const ratedMa=Math.min(...wires.flatMap(w=>w.terminals.map(t=>t.ratedMa)));
    const review=peakMa>ratedMa+1e-7,cores=wires.map(w=>w.id);
    parallel.push({cores,peakMa,ratedMa,review});
    if(review)issues.push({id:cores.join(' + '),code:'CONTACT_SHARING_REVIEW',peakMa,ratedMa});
  }
  const weakest=contacts.reduce((a,b)=>!a||a.marginMa>b.marginMa?b:a,null);
  return {contacts,parallel,issues,weakest};
}
