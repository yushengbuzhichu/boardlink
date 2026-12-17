import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { snapshot, copyProject, digest } from '../src/eda.mjs';

const input = fileURLToPath(new URL('../examples/eda/driver-v2/BL-driver-v2.eprj3',import.meta.url));
test('只对选定的目录工程建清单，包括空变体文件', async () => {
  const before = await snapshot(input);
  assert.equal(Object.keys(before.files).length,5);
  assert.equal(before.files['sch/Interface/Interface.evar'],digest(''));
  assert.match(before.sha256,/^[0-9a-f]{64}$/);
  assert.deepEqual(await snapshot(input),before);
});
test('拒绝把读取副本放进源工程', async () => {
  await assert.rejects(copyProject(input,dirname(input)),/原工程目录之外/);
  await assert.rejects(snapshot('boardlink.txt'),/eprj3/);
});
