import test from 'node:test';
import assert from 'node:assert/strict';
import {treeLayout} from '../src/tree.mjs';
import {assembleRig} from '../src/rig.mjs';
import {rigLibrary} from '../src/library.mjs';
import {adapterLibrary} from '../src/adapter-io.mjs';
import {insertAdapter} from '../src/adapter.mjs';

test('转接板形成第二条中继链，五个节点与四个连接在一幅图内且互不遮挡',()=>{
  const s=insertAdapter(assembleRig(rigLibrary(),'sealed'),'H2',adapterLibrary()[0]).project;
  const {nodes,links,width,height}=treeLayout(s);
  assert.equal(nodes.length,5);assert.equal(links.length,4);
  for(const n of nodes){
    assert.ok(n.x>=0&&n.y>=0&&n.x+n.width<=width&&n.y+n.height<=height);
    for(const other of nodes)if(other!==n)assert.ok(n.x+n.width<=other.x||other.x+other.width<=n.x||
      n.y+n.height<=other.y||other.y+other.height<=n.y);
  }
  for(const link of links)assert.ok(link.x<link.toX);
  const get=id=>nodes.find(x=>x.id===id);
  assert.ok(get('CTRL').x<get('HUB').x&&get('HUB').x<get('ADP').x&&get('ADP').x<get('DRV').x);
  assert.equal(get('ADP').cy,get('DRV').cy);
  assert.deepEqual(links.map(x=>x.h),s.harnesses);
});

test('存在环、并联、孤立或超出可读尺寸时保留完整逐口表示',()=>{
  const system=edges=>({boards:[...new Set(edges.flat())].map(id=>({id})),harnesses:edges.map(([from,to])=>({from,to,wires:[{}]}))});
  assert.equal(treeLayout(system([['A','B'],['B','C'],['C','A']])),null);
  assert.equal(treeLayout(system([['A','B'],['A','B'],['B','C']])),null);
  assert.equal(treeLayout(system([['A','B'],['D','C'],['C','D']])),null);
  assert.equal(treeLayout(system([['A','B'],['B','C'],['C','D'],['D','E']])),null);
  assert.equal(treeLayout(system([['A','B'],['C','B']])),null);
  assert.equal(treeLayout(system([['A','B'],['A','C'],['A','D']])).links.length,3);
});
