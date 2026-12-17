import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from './eda.mjs';
import { parseJSON } from './netlist.mjs';

export const root = fileURLToPath(new URL('../',import.meta.url));
export function rigLibrary() {
  const read=name=>readFileSync(join(root,'examples/system',name),'utf8');
  const spec=parseJSON(read('rig.json'));
  const netlists={},sources={};
  for(const id of Object.keys(spec.revision)){
    const input=read('netlists/'+id+'.json');
    netlists[id]=parseJSON(input);sources[id]=digest(input);
  }
  return {spec,netlists,sources};
}
export function library() {
  const text = name=>readFileSync(join(root,'examples',name),'utf8');
  const boards=parseJSON(text('boards.json')), cases=parseJSON(text('cases.json'));
  const netlists={}, sources={};
  for(const id of Object.keys(boards)) {
    const raw=text('netlists/'+id+'.json');
    netlists[id]=parseJSON(raw);
    sources[id]={type:'JLCEDA',sha256:digest(raw)};
  }
  return {boards,cases,netlists,sources};
}
