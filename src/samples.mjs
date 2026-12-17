import { readNetlist, selectBoard } from './netlist.mjs';
import { SCHEMA, makeWires, normalizeProject } from './engine.mjs';

/** Use the actual supplied netlist for each board. No stored verdicts. */
export function makeSample(data,id) {
  const {cases,boards,netlists,sources}=data;
  if (!Object.hasOwn(cases,id)) throw new Error('示例编号无效，可选 '+Object.keys(cases).join('、'));
  const spec=cases[id];
  const get=key=>selectBoard(readNetlist(netlists[key]),{...boards[key],source:sources?.[key]});
  const left=get('controller'),right=get(spec.right);
  if (spec.inputVoltage) right.pins.find(p=>p.number==='1').voltage=spec.inputVoltage;
  return normalizeProject({schema:SCHEMA,title:spec.title,left,right,wires:makeWires(left,right,spec.order),
    ...(spec.baseline ? {baseline:{left:get('controller'),right:get(spec.baseline)}}:{})});
}
