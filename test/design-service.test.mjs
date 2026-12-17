import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync,crc32} from 'node:zlib';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {serve} from '../src/server.mjs';
import {digest} from '../src/eda.mjs';
import {packageZip} from '../src/zip.mjs';
import {assembleRig} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';

function unpack(bytes){
  const end=bytes.length-22;
  assert.equal(bytes.readUInt32LE(end),0x06054b50);
  const count=bytes.readUInt16LE(end+10),files=new Map();
  let pos=bytes.readUInt32LE(end+16);
  assert.equal(pos+bytes.readUInt32LE(end+12),end);
  for(let i=0;i<count;i++){
    assert.equal(bytes.readUInt32LE(pos),0x02014b50);
    const l=bytes.readUInt32LE(pos+42),n=bytes.readUInt16LE(pos+28);
    const name=bytes.subarray(pos+46,pos+46+n).toString();
    assert.equal(bytes.readUInt32LE(l),0x04034b50);
    assert.equal(bytes.readUInt16LE(l+8),8);
    assert.equal(name,bytes.subarray(l+30,l+30+n).toString());
    const start=l+30+n;
    const content=inflateRawSync(bytes.subarray(start,start+bytes.readUInt32LE(pos+20)));
    assert.equal(content.length,bytes.readUInt32LE(pos+24));
    assert.equal(crc32(content),bytes.readUInt32LE(l+14));
    assert.equal(crc32(content),bytes.readUInt32LE(pos+16));
    assert.ok(!files.has(name));files.set(name,content);
    pos+=46+n;
  }
  assert.equal(pos,end);
  return files;
}

test('本机生成只接收设计数据，ZIP 不收集相邻文件，草稿不授予原生接入权限',async t=>{
  const work=await mkdtemp(join(tmpdir(),'boardlink-zip-'));
  const {origin,server}=await serve({work});
  t.after(()=>server.close());
  const post=(body,h={})=>fetch(origin+'/api/design',{method:'POST',headers:{'Content-Type':'application/json',
    'X-Boardlink':'local',Origin:origin,...h},body:JSON.stringify(body)});
  const good={draft:true,project:assembleRig(rigLibrary(),'sealed'),harness:'H2',traceWidth:20,
    connectors:{J51:{family:'xa',awg:24,od:1.2,contact:'SXA-001T-P0.6'},J52:'mkds:bottom'}};
  for(const connectors of [[],null,'xh',{J53:'xa'},{J51:'unknown'},{J51:{family:'ph',awg:22}},
    {J52:{family:'xa',contact:'other'}},{J51:{family:'xh',path:'example'}}])
    assert.equal((await post({...good,connectors})).status,400);
  for(const body of [null,{},[],{...good,out:'other'},{...good,work:'here'},{...good,order:[1,2]},
    {...good,command:'other'},{...good,traceWidth:42},{...good,draft:'true'}])assert.equal((await post(body)).status,400);
  assert.equal((await post(good,{Origin:'https://example.org'})).status,403);
  const res=await post(good);assert.equal(res.status,200);
  const result=await res.json(),zip=Buffer.from(result.archive,'base64');
  assert.equal(result.archiveSha256,digest(zip));
  const files=unpack(zip);
  assert.ok(files.has(result.report.entry));assert.equal(result.report.status,'draft');
  assert.equal(result.adapter,undefined);
  assert.equal(result.report.connectors.J51.wireCheck,'dimensions-checked');
  assert.equal(result.report.connectors.J52.pin1,'bottom');
  assert.equal(result.report.connectorPads,undefined);
  assert.match(files.get('connectors.csv').toString(),/"MKDS 1,5\/6-5,08"/);
  assert.match(files.get('index.html').toString(),/SXA-001T-P0\.6/);
  assert.deepEqual((await (await fetch(origin+'/api/data')).json()).local,[]);
  for(const [file,content] of files)assert.equal(content.includes(work),false,file);
  const sums=files.get('SHA256SUMS').toString().trim().split('\n');
  assert.equal(sums.length,files.size-1);
  for(const row of sums){
    const [sha,file]=row.split('  ');
    assert.equal(digest(files.get(file)),sha);
  }
});
test('不打包外部路径、大小写冲突、UNC 路径或未列文件',()=>{
  for(const k of ['../a','A:/file','a\\b','/a','//share','test/a.','a/../b']){
    assert.throws(()=>packageZip({[k]:'bad'}));
  }
  assert.throws(()=>packageZip({Test:'1',test:'2'}));
  const files=unpack(packageZip({'project/a.evar':'','test.json':'板间通','image.png':Buffer.from([0,255])}));
  assert.equal(files.get('test.json').toString(),'板间通');
  assert.equal(files.get('project/a.evar').length,0);
  assert.deepEqual(files.get('image.png'),Buffer.from([0,255]));
});
