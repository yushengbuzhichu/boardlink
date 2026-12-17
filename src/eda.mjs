import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, lstat, mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, relative, isAbsolute } from 'node:path';
import { readNetlist, parseJSON } from './netlist.mjs';
import { editorViews } from './eda-assets.mjs';

const posix = s => s.replaceAll('\\','/');
const suffixes = new Set(['.ecfg','.esch2','.epcb2','.epan2','.evar','.esym2','.efoo2','.eblob','.eblock','.esim2']);
const sections = new Set(['sch','pcb','panel','block','simulation','sim','symbol','footprint','lib','blob']);
export const digest = value => createHash('sha256').update(value).digest('hex');
async function hashFile(path) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}

/** Hash the selected index and design documents. Never traverse sibling projects, links or backups. */
export async function snapshot(index) {
  index = resolve(index);
  const base = dirname(index);
  if (extname(index).toLowerCase() !== '.eprj3' || !(await lstat(index)).isFile()) {
    throw new Error('请选择实际的 .eprj3 目录工程索引文件');
  }
  const files = [basename(index)];
  async function collect(dir, depth) {
    if (depth > 24) throw new Error('工程子目录过深');
    for (const d of await readdir(dir, {withFileTypes:true})) {
      if (d.name.startsWith('.')) continue;
      const file = join(dir, d.name);
      if (!depth && !sections.has(d.name.toLowerCase())) continue;
      if (d.isSymbolicLink()) throw new Error('工程内含链接或联接点，无法安全创建独立副本');
      if (d.isDirectory()) await collect(file, depth+1);
      else if (d.isFile() && suffixes.has(extname(d.name).toLowerCase())) files.push(posix(relative(base,file)));
    }
  }
  await collect(base,0);
  if (!files.some(f => f.toLowerCase().endsWith('.esch2'))) {
    throw new Error('工程缺少原理图。请保留索引旁的 sch 文件夹和完整工程目录。');
  }
  const hashes = {};
  for (const f of files.sort()) hashes[f] = await hashFile(join(base, f));
  return { files:hashes, sha256:digest(JSON.stringify(hashes)) };
}

export async function copyProject(index, work = join(tmpdir(),'boardlink')) {
  const original = resolve(index);
  const base = dirname(original);
  const rel = relative(base, resolve(work));
  if (!rel || (!/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel))) throw new Error('请将工作副本放到原工程目录之外');
  const before = await snapshot(original);
  const meta = parseJSON(await readFile(original,'utf8'),'工程索引');
  if (meta.format !== 'folder' || !meta.profile) throw new Error('只支持嘉立创 EDA 专业版 .eprj3 目录工程');
  const schematics = Object.values(meta.profile.schematics ?? {});
  if (!schematics.length) throw new Error('索引中缺少原理图');
  await mkdir(work,{recursive:true});
  const root = await mkdtemp(join(resolve(work),'read-'));
  for (const file of Object.keys(before.files)) {
    const target = join(root,file);
    await mkdir(dirname(target),{recursive:true});
    await copyFile(join(base,file),target);
  }
  const path = join(root,basename(original));
  if ((await snapshot(path)).sha256 !== before.sha256) throw new Error('工程副本与原文件不一致，请先保存工程再重试');
  return { original, path, before, schematics:schematics.map(s=>s.name) };
}

export async function executable() {
  const explicit = process.env.BOARDLINK_EDA;
  if (explicit) {
    if (!isAbsolute(explicit)) throw new Error('BOARDLINK_EDA 须指向客户端的绝对路径');
    await access(explicit);
    return explicit;
  }
  const win = process.platform === 'win32';
  const roots = (process.env.PATH ?? '').split(win?';':':').filter(p => isAbsolute(p));
  if (win) for (const p of [process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA,
    'D:/Program Files (x86)','D:/Program Files']) {
    if (p) for (const k of ['lceda-pro','easyeda-pro']) roots.push(join(p,k));
  }
  for (const name of ['lceda-pro','easyeda-pro']) {
    for (const root of roots) {
      const path = join(root, name + (win?'.exe':''));
      try { if ((await lstat(path)).isFile()) return path; } catch { /* Try next install root. */ }
    }
  }
  throw new Error('未找到嘉立创 EDA 专业版 CLI。请启动桌面版并配置 BOARDLINK_EDA，或使用导出的网表。');
}

export function invokeCLI(binary, args, code, timeout = 65000) {
  return new Promise((fulfill,reject) => {
    const proc = execFile(binary,args,{windowsHide:true,encoding:'utf8',timeout,maxBuffer:96*1024*1024},(err,stdout) => {
      let response;
      try { response = JSON.parse(stdout.replace(/^\uFEFF/,'').trim()); }
      catch {
        reject(new Error(args[0]+' 未返回有效的 CLI 应答，请核对版本和桌面端连接。')); return;
      }
      if (err || !response.ok) {
        reject(new Error(args[0]+' 失败 ['+(response.error?.code ?? err?.code ?? '?')+'] '+
          (response.error?.message ?? '请检查当前编辑器状态'))); return;
      }
      fulfill(response.value);
    });
    proc.stdin?.on('error',()=>{});
    proc.stdin?.end(code ?? '');
  });
}

// This function is serialized. Only fixed source is evaluated by the editor.
// All file paths and names are passed as data through --args.
async function editorRead() {
  const {path, schematic} = __CLI__.args;
  let ready = false;
  const start = Date.now();
  while (Date.now()-start < 65000) {
    const state = await eda.dmt_Project.getReadyState(path);
    const active = await eda.dmt_Project.getReadyState();
    if (state === 'failed' || active === 'failed') throw Error('工程加载失败');
    if (state==='ready' || active==='ready') {
      ready = await eda.dmt_Project.waitForReady(state==='ready' ? path : undefined,15000);
      if (ready) break;
    }
    await new Promise(done=>setTimeout(done,400));
  }
  if (!ready) throw Error('工程未在时限内就绪');
  const sheets = await eda.dmt_Schematic.getAllSchematicsInfo();
  const selected = sheets.filter(s=>s.name===schematic);
  if (selected.length!==1 || !selected[0].page?.[0]?.uuid) {
    throw Error('无法唯一识别原理图或图页，请核对工程索引');
  }
  const tab = await eda.dmt_EditorControl.openDocument(selected[0].page[0].uuid);
  if (!tab || !(await eda.dmt_EditorControl.waitForDocumentReady(tab,60000))) throw Error('图页未就绪');
  const synced = await eda.sch_Document.waitForAllDocsConsistent({timeoutMs:60000});
  if (!synced?.ok) throw Error('原理图一致性等待失败');
  const text = await eda.sch_Netlist.getNetlist('JLCEDA');
  if (!text || !JSON.parse(text)?.components) throw Error('编辑器没有返回 JLCEDA 网表');
  const views=__CLI__.args.views;
  if (views?.ref) {
    const components=Object.values(JSON.parse(text).components).filter(c=>c.props?.Designator===views.ref);
    if (components.length!==1)throw Error('位号不存在或不唯一，请先核对网表');
    const pins=Object.values(components[0].pinInfoMap??components[0].pins??{});
    const chosen=pins.find(p=>String(p.number)===String(views.number));
    if(!chosen)throw Error('原理图中没有该针号');
    if(views.expectedNet!==undefined && chosen.net!==views.expectedNet)throw Error('网表已变化，网络名与检查记录不一致，请重新读取');
    views.expectedNet=chosen.net??'';
  }
  const assets=views?await editorViews(selected[0],tab,views):undefined;
  return {text,assets, version:eda.sys_Environment.getEditorCurrentVersion(), pages:selected[0].page.length, consistent:true};
}

export async function doctor(binary) {
  binary ??= await executable();
  const check = await invokeCLI(binary,['doctor']);
  if (!check?.connected || !check.versionMatch) throw new Error('请启动嘉立创 EDA 专业版，并确认 CLI 和运行中的客户端版本一致。');
  const {mode} = await invokeCLI(binary,['mode','query']);
  return {version:check.bridgeVersion, mode};
}

export async function readProject(index, options = {}) {
  const binary = await executable();
  const env = await doctor(binary);
  const copy = await copyProject(index, options.work);
  const schematic = options.schematic ?? (copy.schematics.length === 1 ? copy.schematics[0] : null);
  if (!schematic || !copy.schematics.includes(schematic)) {
    throw new Error('请选择唯一的原理图 --schematic，可选项为 '+copy.schematics.join('、'));
  }
  const path = posix(copy.path);
  const opened = await invokeCLI(binary,['open','--headless','true','--path',path],undefined,120000);
  if (!opened?.sessionId || !opened.headless || posix(opened.path ?? '') !== path) {
    throw new Error('编辑器返回的会话或工程路径与独立副本不一致，已中止读取');
  }
  const sid = String(opened.sessionId);
  let result, after;
  try {
    const script = editorViews.toString()+'\nreturn await (' + editorRead.toString() + ')();';
    const budget=options.views?360000:220000;
    result = await invokeCLI(binary,['invoke','--session',sid,'--timeout',String(budget),
      '--args',JSON.stringify({path,schematic,views:options.views}),'--code-file','-'],script,budget+15000);
    if (!result?.consistent || !result.text) throw new Error('编辑器未返回完整的读取结果');
    readNetlist(result.text);
  } finally {
    try {
      const closed = await invokeCLI(binary,['session','close','--session',sid,'--destroy']);
      if (closed === false || closed?.ok === false) throw new Error('专用会话关闭失败');
    } finally {
      after = await snapshot(copy.original);
      if (after.sha256 !== copy.before.sha256) throw new Error('运行期间原始设计文件发生变化，本次结果作废');
    }
  }
  return { text:result.text, views:result.assets, proof:{...env, editor:result.version, pages:result.pages,
    consistent:true, sessionClosed:true, before:copy.before, after, sourceUnchanged:true}, work:dirname(copy.path) };
}
