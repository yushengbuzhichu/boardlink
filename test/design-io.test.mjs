import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdtemp,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {digest,snapshot} from '../src/eda.mjs';
import {buildDesign,designInputs} from '../src/design-io.mjs';
import {writeNative} from '../src/native-records.mjs';
import {checkWritten} from '../src/verify-generated.mjs';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
const run=(...args)=>spawnSync(process.execPath,['bin/boardlink.mjs','design',...args],{
  cwd:root,encoding:'utf8',windowsHide:true,env:{...process.env,BOARDLINK_EDA:'relative'}});
const temp=async()=>mkdtemp(join(tmpdir(),'bl-design-'));
test('CLI 草稿不依赖客户端，进入单独新目录，退出 3，不能声明原生通过',async()=>{
  const tmp=await temp();
  for(const [k,args,order] of [['pair',['C02'],[4,3,2,1]],['system',['sealed','--harness','H2'],[2,1,4,3,5,6]],
    ['manual',['pins','--order','1,4,3,2,5','--trace','28'],[1,4,3,2,5]]]){
    const out=join(tmp,k);
    const a=run(...args,'--out',out,'--json','--draft');
    assert.equal(a.status,3,a.stderr);
    const r=JSON.parse(a.stdout);assert.equal(r.status,'draft');assert.deepEqual(r.order,order);
    assert.equal(r.checks,undefined);assert.equal(r.after,undefined);
    const page=await readFile(join(out,'index.html'),'utf8');
    assert.match(page,/尚未在专业版验证/);assert.doesNotMatch(page,/装配复核通过/);
    assert.equal((await snapshot(join(out,r.entry))).sha256,r.projectSha256);
    assert.equal(run(...args,'--out',out,'--draft').status,1);
    const sums=(await readFile(join(out,'SHA256SUMS'),'utf8')).trim().split('\n');
    for(const row of sums){
      const [sha,file]=row.split('  ');
      assert.equal(digest(await readFile(join(out,file))),sha);
    }
  }
});
test('输入失败不会生成空白交付包，专业版连接失败只保留明确标注的草稿',async()=>{
  const tmp=await temp(),out=join(tmp,'invalid');
  for(const args of [['C01'],['B01'],['B02'],['C05'],['C02','--order','1,2'],['sealed'],['pins','--order','1,1'],
    ['pins','--order','1,2','--harness','H1'],['pins','--order','1,2','--trace','29'],['C04','--native','--draft']]){
    const r=run(...args,'--out',out);assert.equal(r.status,1);await assert.rejects(access(out));
  }
  const live=run('C04','--out',out);assert.equal(live.status,1);assert.match(live.stderr,/绝对路径/);
  assert.match(await readFile(join(out,'UNVERIFIED.txt'),'utf8'),/不得视为通过/);
  await assert.rejects(access(join(out,'review.json')));
});
test('读取落盘文件时将写后漂移拦在 CLI 调用前，HTML 安全呈现输入标题',async()=>{
  const tmp=await temp(),spec={project:assembleRig(rigLibrary(),'sealed'),harness:'H2',draft:true};
  spec.project.title='<script>alert(1)</script>';
  const bundle=await buildDesign(join(tmp,'draft'),spec);
  assert.doesNotMatch(bundle.files['index.html'],/<script>/);
  assert.match(bundle.files['index.html'],/&lt;script&gt;/);
  const {generated}=designInputs(spec),folder=join(tmp,'another'),file=await writeNative(folder,generated);
  assert.ok((await checkWritten(file,generated)).written.copper.passed);
  await writeFile(join(folder,'pcb/PCB1.epcb2'),'\n',{flag:'a'});
  await assert.rejects(()=>checkWritten(file,generated),/内容已经变化/);
});
