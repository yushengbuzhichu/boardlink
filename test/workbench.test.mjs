import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {serve} from '../src/server.mjs';
import {fieldSeats} from '../src/keying-field.mjs';
import {assessBus} from '../src/rs485-review.mjs';
import {root,rigLibrary} from '../src/library.mjs';
import {assembleRig} from '../src/rig.mjs';
import {auditSystem,systemCSV,systemHTML,batchCSV} from '../src/system-report.mjs';
import {normalizeSystem} from '../src/system.mjs';
import {loadSystem} from '../src/system-io.mjs';
import {readNetlist,selectBoard} from '../src/netlist.mjs';

test('所有工作台模块均可解析，含 Worker 在内的浏览器依赖必须能通过本地服务获取',async t=>{
  const {server,origin}=await serve();
  t.after(()=>server.close());
  const scripts=(await readdir(join(root,'web'))).filter(name=>name.endsWith('.mjs'));
  const routes=new Set(scripts.map(name=>'/'+name));
  for(const path of routes){
    const res=await fetch(origin+path);
    assert.equal(res.status,200,path);assert.match(res.headers.get('content-type'),/javascript/);
    const code=await res.text();
    const check=spawnSync(process.execPath,['--check','--input-type=module'],{input:code,encoding:'utf8',windowsHide:true});
    assert.equal(check.status,0,path+' '+check.stderr);
    for(const [,url] of code.matchAll(/\bfrom\s*['"]([^'"]+\.mjs)['"]/g)){
      const target=new URL(url,origin+path);
      assert.equal(target.origin,origin);routes.add(target.pathname);
    }
  }
  assert.ok(routes.has('/src/power-plan.mjs')&&routes.has('/src/resilience.mjs')&&routes.has('/worker.mjs'));
});

test('Web 与命令行共享同一套模块，双板、整机与转接板的离线输入和原生画布齐全',async t=>{
  const {server,origin}=await serve({projects:[join(root,'examples/eda/controller/BL-controller.eprj3')]});
  t.after(()=>server.close());
  assert.equal(server.address().address,'127.0.0.1');
  const get=path=>fetch(origin+path);
  const data=await (await get('/api/data')).json();
  assert.deepEqual(data.local,[{id:'local-1',label:'本地工程 1'}]);
  assert.deepEqual(data.connect.field.ids,['field-master','field-end']);
  assert.doesNotMatch(JSON.stringify(data.connect),/\.eprj3|netlists\/|\\\\/);
  assert.equal(data.connect.drive.profile.left.signals[1].contacts,2);
  assert.equal(JSON.stringify(data).includes(root),false);
  for(const key of ['system','keys']){
    assert.deepEqual(data.panel[key],JSON.parse(await readFile(join(root,'examples/field/panel-'+key+'.json'),'utf8')));
  }
  for(const key of ['rover','stock']){
    const expected=JSON.parse(await readFile(join(root,'examples/system/power',key+'.json'),'utf8'));
    assert.deepEqual(data.power[key],expected);
  }
  for(const key of ['system','power','stock']){
    const expected=JSON.parse(await readFile(join(root,'examples/field/pump-'+key+'.json'),'utf8'));
    assert.deepEqual(data.power.pump[key],expected);
  }
  const ids=[...Object.keys(data.rig.netlists),...Object.keys(data.lib.netlists),...data.adapters.map(a=>a.id)];
  assert.equal(ids.length,14);
  const busStations=Object.fromEntries(Object.entries(data.bus.stationIds).map(([unit,key])=>[key,data.bus.kit.netlists[unit]]));
  ids.push(...Object.keys(busStations));
  assert.equal(new Set(ids).size,17);
  assert.deepEqual(Object.values(busStations).map(x=>x.components.length),[30,29,29]);
  assert.equal(data.adapters.length,3);assert.ok(data.adapters.every(a=>!a.stale&&!a.live));
  for(const id of ids){
    const kit=data.rig.netlists[id]??data.lib.netlists[id]??busStations[id]??data.adapters.find(a=>a.id===id).schematic;
    assert.ok(readNetlist(kit).components.length>=2);
    for(const type of ['schematic','pcb']){
      const img=await get('/evidence/'+id+'/'+type+'.png');
      assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');
      assert.equal(Buffer.from(await img.arrayBuffer()).subarray(1,4).toString(),'PNG');
    }
  }
  for(const file of ['engine','system','campaign','diagnosis','report','rig','samples','netlist','system-report','adapter','tree',
    'dc','power-wire','contact-current','power','power-plan','power-review','power-html','resilience','resilience-report','rs485','rs485-review','rs485-html','rs485-joint',
    'bridge','pin-map','connect','connect-report','contact-matching','interfaces','continuity','inspection','incoming-sheet','incoming-report',
    'keying-plan','keying-sites','keying-field','keying-replay','keying','keying-report']){
    const p='/src/'+file+'.mjs',res=await get(p);
    assert.equal(res.status,200);assert.equal(await res.text(),await readFile(join(root,p),'utf8'));
  }
  for(const p of ['/','/app.mjs','/logo.svg','/style.css','/overview.mjs','/worker.mjs','/pair.mjs','/lab.mjs','/native.mjs','/dialogs.mjs',
    '/connect.css','/connect.mjs','/connect-forms.mjs','/inspection.css','/inspection.mjs','/inspection-view.mjs',
    '/power.mjs','/power-forms.mjs','/power.css','/resilience.mjs','/bus.css','/bus.mjs','/bus-forms.mjs','/keying.css','/keying.mjs','/keying-forms.mjs']){
    const res=await get(p);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
    assert.match(res.headers.get('content-security-policy'),/connect-src 'self'/);await res.arrayBuffer();
  }
});

test('本地服务只接收当前页面的显式操作，不公开工程路径或源码目录',async t=>{
  const {server,origin}=await serve();
  t.after(()=>server.close());
  const headers={'Content-Type':'application/json','X-Boardlink':'local',Origin:origin};
  const post=(p,body,h=headers)=>fetch(origin+p,{method:'POST',headers:h,body:JSON.stringify(body)});
  for(const path of ['/src/eda.mjs','/src/server.mjs','/src/keying-service.mjs','/src/keying-build.mjs','/src/keying-io.mjs','/package.json','/examples/boards.json','/evidence/other/pcb.png']){
    assert.equal((await fetch(origin+path)).status,404);
  }
  assert.equal((await post('/api/native',{id:'not-a-listed-id'})).status,400);
  assert.equal((await post('/api/native',{id:'controller',ref:'J1'})).status,400);
  assert.equal((await post('/api/native',{id:'controller',adapter:true})).status,400);
  assert.equal((await post('/api/native',{id:'bridge-6',adapter:'true'})).status,400);
  assert.equal((await post('/api/native',{id:'bridge-6',file:'sample.eprj3'})).status,400);
  for(const item of [{id:'field-master',interfaces:'yes'},{id:'field-master',station:'yes'},{id:'controller',station:true},
    {id:'field-master',station:true,project:'other.eprj3'},{id:'field-relay',station:true,adapter:true}])
    assert.equal((await post('/api/native',item)).status,400);
  const data=await (await fetch(origin+'/api/data')).json(),bus=assessBus(data.bus.kit).current.bus;
  const profile=fieldSeats(bus,'service'),valid={id:1,profile};
  const fake=structuredClone(profile),rotated=structuredClone(profile),wrong=structuredClone(profile);
  fake.seats[2].family='bni-c';
  rotated.seats[0].pin1='top';
  wrong.seats[0].housing='BNIRP-06V-C-E';
  assert.equal((await post('/api/keying',valid,{})).status,403);
  for(const item of [{...valid,path:'other.eprj3'},{...valid,work:'another'},{...valid,report:{status:'pass'}},
    {id:1,profile:{...profile,project:'external'}},{id:1,profile:fake},{id:1,profile:rotated},{id:1,profile:wrong},
    {id:1,profile:data.panel.keys},{id:1,profile:fieldSeats(bus,'bench')},{id:1,profile:fieldSeats(bus,'locked')},
    {id:1,profile:fieldSeats(bus,'installed')},...[0,1.5,'1',2,17].map(id=>({id,profile}))]){
    const res=await post('/api/keying',item);
    assert.equal(res.status,400);assert.match((await res.json()).error,/防错座/);
  }
  assert.deepEqual((await (await fetch(origin+'/api/data')).json()).local,[]);
  assert.equal((await post('/api/pick',{file:'external'})).status,400);
  assert.equal((await post('/api/doctor',{},{})).status,403);
  assert.equal((await post('/api/doctor',{},{...headers,Origin:'https://example.org'})).status,403);
  assert.equal((await post('/api/other',{})).status,404);
});

test('导出的整机报告包含真实故障路径、复查前后、线芯和装配等效数据',async()=>{
  const {project,baseline}=await loadSystem('v2');
  const r=auditSystem(project,{baseline,harness:'H2',apply:true});
  assert.equal(r.before.counts.conflict,3);assert.equal(r.current.status,'pass');
  assert.equal(r.repair.minMoves,4);
  assert.deepEqual(normalizeSystem(r.project),r.project);
  const csv=systemCSV(r),html=systemHTML(r);
  assert.equal(csv.split('\r\n').length,21);
  assert.match(html,/改线前的故障路径/);assert.match(html,/POWER_SHORT/);assert.match(html,/HUB\/J21.1/);
  const b=auditSystem(baseline,{batch:true,diagnostics:true,hidden:['HUB']});
  assert.equal(batchCSV(b.campaign).split('\r\n').length,74);
  assert.equal(b.replay.correct,126);assert.match(systemHTML(b),/拆接/);
});
test('板端声明保留逻辑电平，导出整机文本编码用户提供的网名',()=>{
  const parsed=readNetlist({components:[{designator:'J1',pins:[{number:'1',net:'SIG'}]}]});
  const logic={lowMax:.3,highMin:2.8};
  const b=selectBoard(parsed,{name:'A',ref:'J1',declarations:{'1':{role:'tx',logic}}});
  assert.deepEqual(b.pins[0].logic,logic);
  const rig=assembleRig(rigLibrary(),'v1');
  rig.boards[0].ports[0].pins[0].net='=1+1<img src="x">';
  const r=auditSystem(rig);
  assert.match(systemCSV(r),/"'=1\+1/);
  assert.doesNotMatch(systemHTML(r),/<img src/);
  assert.match(systemHTML(r),/&lt;img/);
});

test('本机随机端口落在 Fetch 禁用表时重新分配，用户显式端口不被擅自更换',async()=>{
  const {listenLocal}=await import('../src/server.mjs');
  const {EventEmitter}=await import('node:events');
  const create=ports=>Object.assign(new EventEmitter(),{
    bound:null,closed:[],listen(port,host,cb){
      assert.equal(host,'127.0.0.1');assert.equal(port,0);this.bound=ports.shift()??6000;cb();
    },
    close(cb){this.closed.push(this.bound);this.bound=null;cb();},
    address(){return {port:this.bound};}
  });
  const server=create([6000,6667,10080,47123]);await listenLocal(server,0);
  assert.deepEqual(server.closed,[6000,6667,10080]);assert.equal(server.bound,47123);
  assert.equal(server.listenerCount('error'),0);
  const stuck=create([]);await assert.rejects(listenLocal(stuck,0),/分配/);assert.equal(stuck.bound,null);
  assert.equal(stuck.closed.length,12);assert.equal(stuck.listenerCount('error'),0);
  await assert.rejects(serve({port:6666}),/浏览器不允许/);
});
