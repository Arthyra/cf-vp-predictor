function accessSettings({op, field, handle, value}) {
  const key = 'cf-vp-predictor:v1';
  const list = field === 'unratedVPs';
  if ((!list && field !== 'lastHandle') ||
      (list && (typeof handle !== 'string' || !handle))) return {ok:false};
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    const entries = new Map(Object.entries(saved.unratedVPs || {}));
    if (op === 'get') {
      value = list ? entries.get(handle) ?? [] : saved.lastHandle ?? '';
    }
    if (list ? !Array.isArray(value) || !value.every(x => typeof x === 'string')
             : typeof value !== 'string') return {ok:false};
    if (op === 'get') return {ok:true, value};
    if (op !== 'set') return {ok:false};
    if (list) entries.set(handle, value);
    else saved.lastHandle = value;
    saved.unratedVPs = Object.fromEntries(entries);
    localStorage.setItem(key, JSON.stringify(saved));
    return {ok:true};
  } catch {
    return {ok:false};
  }
}
