/** Condense a CLI run into a public, path-free receipt, checking it against
 * a fresh offline replay. Only built-in demonstration boards are accepted. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {loadSystem,samplePath} from '../src/system-io.mjs';
import {snapshot} from '../src/eda.mjs';
import {loadAdapters} from '../src/adapter-io.mjs';
import {insertAdapter,reviewAdapters} from '../src/adapter.mjs';
import {traceSystem} from '../src/system.mjs';

const [input,output]=process.argv.slice(2);
if(!input)throw Error('用法　node scripts/verify-adapter.mjs 输出目录/report.json [新记录.json]');
const r=JSON.parse(await readFile(input,'utf8')),a=r.adapter;
const {project}=await loadSystem('sealed'),samples=await loadAdapters();
const ref=reviewAdapters(project,'H2',samples);
const model=insertAdapter(project,'H2',samples.find(x=>x.id==='bridge-6'));
const strip=s=>({...s,boards:s.boards.map(({source,...board})=>board)});
assert.deepEqual(strip(r.prior),strip(project));assert.deepEqual(strip(r.project),strip(model.project));
assert.deepEqual(r.before.findings,ref.base.findings);assert.deepEqual(r.current,model.current);
assert.deepEqual(a.accepted,['bridge-6']);assert.equal(a.applied.adapter,'bridge-6');
assert.deepEqual(a.oldWires,ref.oldWires);assert.deepEqual(a.target,ref.target);
assert.equal(a.candidates.length,samples.length);
const proofs=[];
function proof(id,p,hash){
  assert.ok(p.consistent&&p.sessionClosed&&p.sourceUnchanged);
  assert.equal(p.before.sha256,hash);assert.deepEqual(p.after,p.before);
  assert.match(p.version,/^[.0-9a-z-]+$/i);assert.match(p.mode,/^[A-Z_]+$/);
  proofs.push({id,version:p.version,mode:p.mode,sourceUnchanged:true,consistent:true,sessionClosed:true,sha256:hash});
}
for(const id of ['control-8','hub-3','motor-v2','sense-5','motor-v1']){
  const p=a.assemblyProofs[id];assert.equal(p.offlineMatch,true);
  proof(id,p,(await snapshot(samplePath(id))).sha256);
}
const items=[];
for(const [i,s] of samples.entries()){
  const current=a.candidates[i],expected=ref.candidates[i];
  assert.ok(current.live);
  for(const k of ['id','checks','order','status','counts','findings','reason','projectSha256'])assert.deepEqual(current[k],expected[k]);
  proof(s.id,current.proof,s.projectSha256);
  items.push({id:s.id,status:current.status,checks:current.checks,order:current.order,
    conflicts:current.findings?.map(f=>f.code),reason:current.reason});
}
const receipt={run:'adapter sealed --harness H2 --use bridge-6 --native',createdAt:new Date(r.createdAt).toISOString(),
  scope:'8 份工程实读与存档重算等价。仅验证设计，无实体插合或上电试验。',
  proofs,original:{counts:r.before.counts,conflicts:r.before.findings.map(f=>f.code)},target:a.target,candidates:items,
  after:r.current.counts,oldWires:a.oldWires,preserved:a.applied.lockedPreserved,
  path:traceSystem(r.project,'CTRL/J10.1','DRV/J30.2')};
assert.equal(receipt.preserved,true);
if(output)await writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
console.log('通过　'+proofs.length+' 份原生工程与独立离线复查完全相符，封胶 H2 保留 6 芯及其锁定状态。');
