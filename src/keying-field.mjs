import {identifySeat,keyingSchema,checkSeat} from './keying-sites.mjs';

export const keyScenarios=Object.freeze({
  installed:'分站安装',service:'三只插头同台检修',bench:'四只插头同台检修',locked:'同台检修，旧线壳固定'
});
export function fieldModels(bus){
  return Object.fromEntries(bus.stations.flatMap(s=>s.ports.map(t=>[t.port,t.model])));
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
