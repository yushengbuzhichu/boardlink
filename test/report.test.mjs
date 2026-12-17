import test from 'node:test';
import assert from 'node:assert/strict';
import { library } from '../src/library.mjs';
import { makeSample } from '../src/samples.mjs';
import { buildReport,toCSV,toHTML,summary } from '../src/report.mjs';
import { suggest } from '../src/engine.mjs';
test('CSV 含表头和四芯，网名不会成为公式或 HTML',()=>{
  const p=makeSample(library(),'C01');p.left.name='=SUM(1,2)';p.left.pins[0].net='<img src=x onerror="oops">';
  const r=buildReport(p),csv=toCSV(r),html=toHTML(r);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.equal(csv.trim().split('\r\n').length,5);
  assert.ok(csv.includes("'=SUM(1,2)"));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('SHA-256'));
});
test('调整前、旧版同线束、当前版本分别保留，互不覆盖',()=>{
  const p=makeSample(library(),'C04');
  const r=buildReport({...p,wires:suggest(p).wires},p);
  assert.equal(r.review.changes.resolved.length,2);
  assert.equal(r.current.status,'pass');
  assert.equal(r.baseline.status,'conflict');
  assert.ok(toHTML(r).includes('调整前'));
  assert.ok(summary(r).includes('新增冲突 无'));
});
