/** JLCEDA Pro 2.0 JSON reader. Keep only data needed for connection checks. */
export const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });
export function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function clean(value, label, max = 180, blank = false) {
  if (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
    throw new Error(label + ' 必须是文字或数字');
  }
  const s = String(value).trim();
  if ((!blank && !s) || s.length > max || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)) {
    throw new Error(label + ' 为空、过长或含有控制字符');
  }
  return s;
}

export function parseJSON(text, label = '文件') {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(label + ' 不是有效的 JSON。请导出嘉立创专业版 JLCEDA 格式，或选择板间通配置。');
  }
}

export function readNetlist(input) {
  const data = typeof input === 'string' ? parseJSON(input, '网表') : input;
  if (!record(data) || !(record(data.components) || Array.isArray(data.components))) {
    throw new Error('未找到 components。请选择 JLCEDA 原理图网表 JSON。');
  }
  const components = [], warnings = [], refs = new Set();
  for (const [key, comp] of Object.entries(data.components)) {
    const ref = comp?.props?.Designator ?? comp?.designator ?? comp?.Designator;
    if (ref == null || !String(ref).trim()) {
      warnings.push('已跳过未标注位号的器件 ' + clean(key, '器件编号'));
      continue;
    }
    const designator = clean(ref, '位号', 80);
    const pins = comp.pinInfoMap ?? comp.pins;
    if (!(Array.isArray(pins) || record(pins)) || !Object.keys(pins).length) {
      warnings.push(designator + ' 无可识别针脚，已跳过');
      continue;
    }
    const seen = new Set(), rows = [];
    for (const [index, pin] of Object.entries(pins)) {
      if (!record(pin)) throw new Error(designator + ' 的针脚记录格式无效');
      const number = clean(pin.number ?? pin.pinNumber ?? pin.props?.['Pin Number'] ??
        (Array.isArray(pins) ? '' : index), designator + ' 针号', 64);
      if (seen.has(number)) throw new Error(designator + ' 的针号 ' + number + ' 重复，无法唯一匹配');
      seen.add(number);
      const net = clean(pin.net ?? pin.netName ?? '', '网络名', 512, true);
      rows.push({ number, net, role: 'unknown', voltage: null, required: null });
    }
    if (refs.has(designator)) throw new Error('位号 ' + designator + ' 重复，请分板或整理多单元器件后再导入');
    refs.add(designator);
    rows.sort((a,b) => natural.compare(a.number,b.number));
    components.push({ ref: designator, pins: rows });
  }
  if (!components.length) throw new Error('网表没有带位号和针脚的器件，请检查 pinInfoMap 或 pins。');
  const rank = ref => /^(?:J|P|CN|CON|H|X)\d/i.test(ref) ? 0 : 1;
  components.sort((a,b) => rank(a.ref) - rank(b.ref) || natural.compare(a.ref, b.ref));
  return { version: clean(data.version ?? 'unknown', '网表版本', 60), components, warnings };
}

/** A declaration may include the expected net to invalidate stale pin assignments. */
export function selectBoard(netlist, { name, ref, declarations = {}, source }) {
  const component = netlist.components.find(c => c.ref === ref);
  if (!component) throw new Error('网表中找不到位号 ' + ref);
  if (!record(declarations)) throw new Error('declarations 应为按针号索引的对象');
  const nums = new Set(component.pins.map(p => p.number));
  for (const n of Object.keys(declarations)) {
    if (!nums.has(n)) throw new Error(ref + '.' + n + ' 不存在，请检查接口声明');
  }
  const pins = component.pins.map(p => {
    if (!Object.hasOwn(declarations, p.number)) return { ...p };
    const d = declarations[p.number];
    if (!record(d)) throw new Error(ref + '.' + p.number + ' 的声明格式错误');
    if (d.net !== undefined && d.net !== p.net) {
      throw new Error(ref + '.' + p.number + ' 的实际网络为 ' + (p.net || '空') +
        '，与声明 ' + d.net + ' 不符，请重新核对改版后的声明');
    }
    return { ...p, role: d.role ?? 'unknown', voltage: d.voltage ?? null, required: d.required ?? null,
      ...(d.logic!=null?{logic:d.logic}:{}),...(d.service!=null?{service:d.service}:{}),
      ...(d.maxMa!=null?{maxMa:d.maxMa}:{}),...(d.drawMa!=null?{drawMa:d.drawMa}:{}) };
  });
  return { name: clean(name, '板名', 100), ref: component.ref, pins, ...(source ? {source} : {}) };
}
