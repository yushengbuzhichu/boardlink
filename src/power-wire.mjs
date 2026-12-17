import {record} from './netlist.mjs';

// NBS Handbook 100, Table 10, standard annealed copper at 20 °C.
// Ω/km has the same numerical value as mΩ/m. A manufacturer's DCR
// or a measured value can replace this reference for each conductor.
const resistance=[3.277,4.14,5.21,6.56,8.28,10.4,13.2,16.6,21,26.4,33.2,41.9,
  53.2,66.6,84.2,106,135,169,214,266,340,430,532];
const section=[5.261,4.17,3.31,2.63,2.08,1.65,1.31,1.04,.823,.653,.519,.412,
  .324,.259,.205,.162,.128,.102,.0804,.0647,.0507,.0401,.0324];
export const copperTemperatureCoefficient=.00393;
export function nominalArea(awg){
  nominalDCR(awg);
  return section[awg-10];
}
export function nominalDCR(awg){
  if(!Number.isInteger(awg)||awg<10||awg>32)throw Error('线规须为 AWG 10–32 的整数');
  return resistance[awg-10];
}
export const requireValue=(ok,msg)=>{if(!ok)throw Error(msg);};
export function fields(x,list,desc){
  requireValue(record(x),desc+' 须为对象');
  for(const k of Object.keys(x))requireValue(list.includes(k),desc+' 不识别字段 '+k);
}
function between(n,a,b,what){
  requireValue(Number.isFinite(n)&&n>=a&&n<=b,what+' 须为 '+a+' 至 '+b+' 的数值');
  return n;
}
export const wireFields=['lengthMm','awg','odMm','dcr20','temperatureC','endsMohm','maxMa'];
const limit=(x,id)=>Object.hasOwn(x,'maxMa')?between(x.maxMa,.001,1e7,id+' 单芯电流上限 mA'):null;
export function conductor(x,id='线芯'){
  fields(x,wireFields,id);
  requireValue(Object.hasOwn(x,'awg')||Object.hasOwn(x,'dcr20'),id+' 缺少线规或 20 °C 导体直流电阻');
  const awg=Object.hasOwn(x,'awg')?x.awg:null;
  if(Object.hasOwn(x,'awg'))nominalDCR(awg);
  const specified=Object.hasOwn(x,'dcr20');
  const dcr20=specified?between(x.dcr20,.001,100000,id+' 20 °C 导体直流电阻 mΩ/m'):nominalDCR(awg);
  const lengthMm=between(x.lengthMm,1,1e7,id+' 单程长度 mm');
  const temperatureC=between(x.temperatureC,-50,150,id+' 导体温度 °C');
  requireValue(Array.isArray(x.endsMohm)&&x.endsMohm.length===2,id+' 须填写两端各自的接触电阻 mΩ');
  const endsMohm=x.endsMohm.map(v=>between(v,0,1e4,id+' 端接电阻 mΩ'));
  const copperMohm=lengthMm/1000*dcr20*(1+copperTemperatureCoefficient*(temperatureC-20));
  const od=Object.hasOwn(x,'odMm')?{odMm:between(x.odMm,.001,10,id+' 绝缘外径 mm')}:{};
  return {lengthMm,awg,...od,dcr20,specified,temperatureC,endsMohm,copperMohm,
    mohm:copperMohm+endsMohm[0]+endsMohm[1],maxMa:limit(x,id)};
}
export function contact(x,id){
  fields(x,['mohm','maxMa'],id);
  return {mohm:between(x.mohm,.001,1e4,id+' 固定插合电阻 mΩ'),maxMa:limit(x,id)};
}
