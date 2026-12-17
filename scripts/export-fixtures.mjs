/** Re-export the original four interface fixtures from a running JLCEDA desktop.
 * Drop project/session IDs and BOM data. Keep the actual pin map unchanged.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject } from '../src/eda.mjs';
import { readNetlist } from '../src/netlist.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(process.argv[2] || 'reports/native-' + Date.now());
await mkdir(out,{recursive:true});
for (const id of ['controller','driver-v1','driver-v2','sensor']) {
  const file=join(root,'examples','eda',id,'BL-'+id+'.eprj3');
  const {text,proof}=await readProject(file,{work:join(out,'copies')});
  const {version, components}=JSON.parse(text);
  const clean={version,components:Object.fromEntries(Object.entries(components).map(([k,c]) => [
    k,{props:{Designator:c.props.Designator},pinInfoMap:c.pinInfoMap}
  ]))};
  const a = readNetlist(text), b = readNetlist(clean);
  if (JSON.stringify(a)!==JSON.stringify(b) || a.components.length!==2 ||
    !a.components.every(c=>c.pins.length===4 && c.pins.every(p=>p.net))) {
    throw new Error(id+' 没有得到预期的两个四针器件，已停止导出');
  }
  await writeFile(join(out,id+'.json'),JSON.stringify(clean,null,2)+'\n',{flag:'wx'});
  await writeFile(join(out,id+'.proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
  console.log(id, a.components[0].ref, a.components[0].pins.map(p=>p.net).join(' / '),
    '只读校验',proof.sourceUnchanged,'会话已关闭',proof.sessionClosed);
}
