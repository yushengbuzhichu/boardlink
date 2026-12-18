import {currentContact} from './contact-current.mjs';
import {identifySeat,keyingSchema,checkSeat,keyingInput} from './keying-sites.mjs';

export const keyScenarios=Object.freeze({
  installed:'分站安装',service:'三只插头同台检修',bench:'四只插头同台检修',locked:'同台检修，旧线壳固定'
});
export function fieldModels(bus){
  return Object.fromEntries(bus.stations.flatMap(s=>s.ports.map(t=>[t.port,t.model])));
}

// A power handoff is a new model, never proof of an engineering change.
// Keep the original harness length, current limits, temperatures and returns.
export // Handoff from selected connector application into power page.
function powerForSeats(project,selection,power,usePct,models){
  const ctx=keyingInput(project,selection,{models}),profile=structuredClone(power);
  profile.terminals={};
  const seats=new Map(ctx.seats.map(t=>[t.port,t]));
  for(const [id,wire] of Object.entries(profile.cables)){
    const h=ctx.project.harnesses.find(x=>x.id===id&&x.kind!=='mating');
    checkSeat(h,id+' 供电线束与装配不一致');
    const ends=[h.from,h.to].map(port=>{
      const seat=seats.get(port);
      checkSeat(seat?.fits&&seat.permitted,port+' 请核对板座、配套线壳与允许型号');
      const {family,awg,od,contact}=seat.board.choice;
      checkSeat(contact&&Number.isFinite(od)&&Number.isInteger(awg),port+' 缺少压接件、线规或绝缘外径');
      checkedLine(wire,awg,od,port);
      for(const w of h.wires){
        const core=profile.cores?.[h.id+':'+w.id];
        if(core)checkedLine({...wire,...core},awg,od,h.id+':'+w.id);
      }
      const spec={family,contact,usePct};
      currentContact(port,seat.board.count,spec,{awg,odMm:od});
      profile.terminals[port]=spec;
      return {awg,od};
    });
    checkSeat(ends[0].awg===ends[1].awg&&ends[0].od===ends[1].od,id+' 两端的线规或外径不同');
    wire.odMm=ends[0].od;
  }
  return profile;
}
function checkedLine(w,awg,od,where){
  checkSeat(w.awg===awg,where+' 线规与供电配置不一致，请核对真实线材');
  checkSeat(w.odMm===undefined||w.odMm===od,where+' 外径与供电配置不一致');
}

export function verifySeatModels(profile,models,reference){
  checkSeat(profile?.terminals,'须保留防错座移交的触点声明');
  for(const [port,model] of Object.entries(models)){
    const t=profile.terminals[port],expected=reference[port];
    checkSeat(t&&t.family===expected.family&&t.contact===expected.contact,
      port+' 请保留选定的板座 '+model+' 与压接件，换型需回到端子防呆');
  }
}

// Only the demonstration supplies reach assumptions and crimp data.
// Board-side part numbers are always identified from the station netlists.
export function fieldSeats(bus,scenario='installed'){
  checkSeat(Object.hasOwn(keyScenarios,scenario),'未知三站防错座工况');
  const models=fieldModels(bus),ports=['CTRL/J2','LINE/J1','LINE/J2','END/J1'];
  checkSeat(Object.keys(models).length===4&&ports.every(k=>Object.hasOwn(models,k)),'内置防错座工况仅适用于原始三站');
  const groups=({installed:[[0],[1,2],[3]],service:[[0,1,2],[3]],bench:[[0,1,2,3]],locked:[[0,1,2],[3]]})[scenario];
  return {schema:keyingSchema,title:'温度采集 · '+keyScenarios[scenario],seats:ports.map((port,i)=>{
    const part=identifySeat(port,6,models[port]);
    checkSeat(part.group==='BNI','内置压接参数仅适用于 BNI 六针板座');
    const reach=groups.find(g=>g.includes(i)).filter(k=>k!==i).map(k=>ports[k]);
    return {port,family:part.family,housing:part.mate,pin1:'bottom',reach,
      contact:'SBNI-01T-P0.5',awg:22,od:1.6,
      lockBoard:scenario!=='bench'&&i!==2,lockPlug:scenario==='locked'||scenario!=='bench'&&i!==2};
  })};
}
