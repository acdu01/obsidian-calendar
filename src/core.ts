export type Hue = 'blue' | 'green' | 'gold' | 'violet' | 'gray';
export const colors: Hue[] = ['blue', 'green', 'gold', 'violet', 'gray'];
export type Dates = { plan: string; due: string; color: Hue };
export interface Task extends Dates {
  path: string;
  line: number; // whole-note tasks use -1
  text: string;
  raw: string;
  done: boolean;
  legacy?: boolean;
}
export interface Period {
  start: string;
  end: string;
}
export interface Options {
  periods: Period[];
  visible: boolean;
  predict: boolean;
  length: number;
  duration: number;
  monday: boolean;
  view: 'month' | 'week';
}
export const defaults: Options = {
  periods: [],
  visible: true,
  predict: true,
  length: 28,
  duration: 5,
  monday: false,
  view: 'month',
};
export const empty: Dates = { plan: '', due: '', color: 'blue' };
export function validDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(s)) return false;
  const d = Date.parse(s);
  return Number.isFinite(d) && iso(d) === s;
}
export const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export const add = (s: string, days: number) => iso(Date.parse(s) + days * 86400000);
export function today() {
  const now = new Date();
  return iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}
export function monthShift(s: string, n: number) {
  const d = new Date(s);
  const m = d.getUTCMonth() + n,
    y = d.getUTCFullYear();
  return iso(Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
}
export function grid(s: string, opt: Options) {
  const week = opt.view === 'week';
  const first = week ? s : s.slice(0, 7) + '-01';
  const shift = (new Date(first).getUTCDay() + (opt.monday ? 6 : 0)) % 7;
  const count = week
    ? 7
    : Math.ceil((shift + new Date(add(monthShift(first, 1), -1)).getUTCDate()) / 7) * 7;
  return Array.from({ length: count }, (_, i) => add(first, i - shift));
}

export function validatePeriods(ranges: Period[]) {
  const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
  for (const [i, p] of sorted.entries()) {
    if (!validDate(p.start) || !validDate(p.end) || p.end < p.start)
      throw Error('Check the start and end dates.');
    if (i && p.start <= sorted[i - 1].end)
      throw Error('These ranges overlap. Edit the existing range instead.');
  }
  return sorted;
}
// Only the next interval is projected. Never feed estimates back into the history.
export function estimate(o: Options): Period | null {
  if (!o.visible || !o.predict || !o.periods.length) return null;
  const periods = validatePeriods(o.periods).slice(-7);
  const gaps = periods
    .slice(1)
    .map((r, i) => (Date.parse(r.start) - Date.parse(periods[i].start)) / 86400000)
    .sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const length =
    gaps.length >= 2 ? Math.round((gaps[mid] + gaps[Math.floor((gaps.length - 1) / 2)]) / 2) : o.length;
  const last = periods[periods.length - 1];
  const start = add(last.start, length);
  if (start <= last.end || !validDate(start)) return null;
  return { start, end: add(start, o.duration - 1) };
}
export const inside = (day: string, p: Period | null) => !!p && p.start <= day && day <= p.end;
export function occurrences(t: Task, day: string) {
  if (t.plan === day && t.due === day) return 'both';
  if (t.plan === day) return 'plan';
  if (t.due === day) return 'due';
  return null;
}

const prefix = /^(\s*(?:>\s*)*)(?:([-*+]|\d+[.)])([ \t]+))?/;
const box = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\](?:[ \t]+|$)/;
const legacy = /\(t\.d\.\)/i;
const field =
  /\[(planned|scheduled|due|tc-color)::[ \t]*([^\]\r\n]*)\]|(📅|⏳)[ \t]*(\d{4}-\d{2}-\d{2})/giu;
const hasCode = (s: string) => s.replace(/`+[^`]*`+/g, (v) => ' '.repeat(v.length));
const tail = /([ \t]+\^[\w-]+)?[ \t]*$/;

function info(body: string) {
  const safe = hasCode(body);
  const fields = Array.from(safe.matchAll(field))
    .filter((m) => !m[1] || !body.slice(m.index!, m.index! + m[0].length).includes('`'))
    .map((m) => {
      const key = m[1]?.toLowerCase();
      const kind: keyof Dates =
        key === 'tc-color' ? 'color' : key === 'due' || m[3] === '📅' ? 'due' : 'plan';
      return {
        kind,
        value: (m[2] ?? m[4]).trim(),
        index: m.index!,
        match: m[0],
        tag: m[1],
        emoji: m[3],
      };
    });
  const parsed = { ...empty };
  for (const f of fields) {
    if (f.kind === 'color') {
      if (colors.includes(f.value as Hue)) parsed.color = f.value as Hue;
    } else if (validDate(f.value)) parsed[f.kind] = f.value;
  }
  return { fields, parsed };
}
export function readTask(path: string, line: number, raw: string): Task | null {
  const check = raw.match(box);
  if (!check && !legacy.test(hasCode(raw))) return null;
  const body = raw.slice((check ?? raw.match(prefix))![0].length);
  const { parsed, fields } = info(body);
  let text = body;
  for (const f of fields.reverse()) text = text.slice(0, f.index) + text.slice(f.index + f.match.length);
  text = text
    .replace(tail, '')
    .replace(legacy, '')
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
    .trim();
  if (!text) return null;
  if (!check && /^~~.*~~$/.test(body.trim())) return null;
  return { ...parsed, path, line, raw, text, done: !!check && check[2] !== ' ', legacy: !check };
}
export function scan(path: string, data: string): Task[] {
  const tasks: Task[] = [];
  let fence = '',
    header = false,
    comment = '';
  const lines = data.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i];
    if (i === 0 && /^\uFEFF?---\s*$/.test(s)) {
      header = true;
      continue;
    }
    if (header) {
      if (/^(---|\.\.\.)\s*$/.test(s)) header = false;
      continue;
    }
    const trimmed = s.replace(/^\s*(?:>\s*)*/, '');
    if (fence) {
      if (trimmed.startsWith(fence) && !trimmed.split(fence[0]).join('').trim()) fence = '';
      continue;
    }
    if (comment) {
      if (s.includes(comment)) comment = '';
      continue;
    }
    const marker = trimmed.match(/^(`{3,}|~{3,})/);
    if (marker) {
      fence = marker[1];
      continue;
    }
    if (/^(%%|<!--)/.test(trimmed)) {
      const close = trimmed.startsWith('%%') ? '%%' : '-->';
      if (!trimmed.slice(2).includes(close)) comment = close;
      continue;
    }
    if (!s.includes('[') && !legacy.test(s)) continue;
    const t = readTask(path, i, s);
    if (t) tasks.push(t);
  }
  return tasks;
}
export function checkbox(raw: string, done: boolean) {
  if (box.test(raw)) return raw.replace(box, (m) => m.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'));
  const m = raw.match(prefix)!;
  const text = raw.slice(m[0].length);
  if (!text.trim() || /^(?:#{1,6}\s|`{3,}|~{3,}|\[[^\]]\]\s|---\s*$)/.test(text))
    throw Error('Choose a plain text or task line, or use Schedule current note.');
  return m[1] + (m[2] ? m[2] + m[3] : '- ') + (done ? '[x] ' : '[ ] ') + text;
}
export function setDates(raw: string, dates: Dates) {
  for (const d of [dates.plan, dates.due]) if (d && !validDate(d)) throw Error('Invalid calendar date.');
  const { fields, parsed } = info(raw);
  const changed = new Set((['plan', 'due', 'color'] as const).filter((k) => dates[k] !== parsed[k]));
  let result = raw;
  for (const f of fields.reverse()) {
    if (!changed.has(f.kind)) continue;
    if (
      fields.filter((other) => other.kind === f.kind).length > 1 ||
      (f.kind === 'color' ? !colors.includes(f.value as Hue) : !validDate(f.value))
    )
      throw Error('Conflicting task fields. Edit this task in the original note.');
    const val = dates[f.kind];
    const clear = !val || (f.kind === 'color' && val === 'blue');
    const value = clear ? '' : f.emoji ? f.emoji + ' ' + val : '[' + f.tag + ':: ' + val + ']';
    const start = clear && result[f.index - 1] === ' ' ? f.index - 1 : f.index;
    result = result.slice(0, start) + value + result.slice(f.index + f.match.length);
    changed.delete(f.kind);
  }
  const tags = { plan: 'planned', due: 'due', color: 'tc-color' };
  const suffix = [...changed]
    .filter((k) => dates[k] && !(k === 'color' && dates[k] === 'blue'))
    .map((k) => ' [' + tags[k] + ':: ' + dates[k] + ']')
    .join('');
  return result.replace(tail, (m) => suffix + m);
}
export function updateLine(data: string, task: Task, change: (s: string) => string) {
  const rows = data.split('\n');
  const match = (s: string) => s.replace(/\r$/, '') === task.raw;
  let n = task.line;
  if (n < 0 || !match(rows[n] ?? '')) {
    const indices = rows.flatMap((s, i) => (match(s) ? [i] : []));
    if (indices.length !== 1)
      throw Error('Source changed. Reopen the task to avoid editing the wrong line.');
    n = indices[0];
  }
  if (!scan(task.path, data).some((t) => t.line === n)) throw Error('Task is no longer editable here.');
  rows[n] = change(task.raw) + (rows[n].endsWith('\r') ? '\r' : '');
  return rows.join('\n');
}
export function noteTask(path: string, fm: Record<string, unknown> | undefined): Task | null {
  if (!fm || fm['tc-task'] !== true) return null;
  const plan = fm['tc-planned'],
    due = fm['tc-due'],
    color = fm['tc-color'] as Hue;
  return {
    path,
    line: -1,
    text: path.split('/').pop()!.replace(/\.md$/i, ''),
    raw: '',
    done: fm['tc-done'] === true,
    plan: validDate(plan) ? plan : '',
    due: validDate(due) ? due : '',
    color: colors.includes(color) ? color : 'blue',
  };
}
