import {
  add,
  colors,
  Dates,
  empty,
  estimate,
  grid,
  inside,
  monthShift,
  occurrences,
  Options,
  Task,
  today,
  validatePeriods,
} from './core';

type Handler = () => void | Promise<void>;
type Target = {
  text: string;
  dates: Dates;
  save: (d: Dates, title: string) => Promise<void>;
  creating?: boolean;
  heading?: string;
};
export interface Host {
  tasks(): Task[];
  options: Options;
  persist(options: Options): Promise<void>;
  notice(message: string): void;
  create(text: string, dates: Dates): Promise<void>;
  update(t: Task, patch: Partial<Dates> & { done?: boolean }): Promise<void>;
  jump(t: Task): void;
  dialog(title: string, body: (el: HTMLElement, close: () => void) => void): void;
  clock?: string;
}
const fmt = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(day).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
const short = (day: string) => fmt(day, { month: 'short', day: 'numeric' });
const label = (day: string) => fmt(day, { month: 'short', day: 'numeric', weekday: 'short' });
function node<K extends keyof HTMLElementTagNameMap>(to: HTMLElement, tag: K, cls = '', text = '') {
  const n = to.ownerDocument.createElement(tag);
  n.className = cls;
  if (text) n.textContent = text;
  to.append(n);
  return n;
}
function btn(to: HTMLElement, text: string, name: string, run: Handler, cls = '') {
  const b = node(to, 'button', cls, text);
  b.type = 'button';
  b.title = name;
  b.setAttribute('aria-label', name);
  b.onclick = () => void run();
  return b;
}
function pressed(b: HTMLButtonElement, active: boolean) {
  b.setAttribute('aria-pressed', String(active));
  return b;
}
function ico(b: HTMLElement, kind: string) {
  const icons: Record<string, string> = {
    show: 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
    hide: 'M3 3L21 21 M9 5Q17 3 22 12L19 16 M5 7L2 12Q9 22 16 18',
    left: 'M15 5L8 12L15 19',
    right: 'M9 5L16 12L9 19',
    edit: 'M4 16L17 3L21 7L8 20L3 21Z M14 6L18 10',
    plus: 'M12 5V19 M5 12H19',
    calendar: 'M4 5H20V21H4Z M4 10H20 M8 3V7 M16 3V7 M8 15L11 18L16 13',
    cycle: 'M21 12a9 9 0 1 1-9-9 M16 4L20 8 M16 8L20 4',
  };
  const svg = b.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = svg.ownerDocument.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[kind]);
  svg.append(path);
  b.prepend(svg);
}
function dayInput(to: HTMLElement, text: string, value: string) {
  const lab = node(to, 'label', 'tc-field', text);
  const n = node(lab, 'input');
  n.type = 'date';
  n.value = value;
  n.min = '1000-01-01';
  n.max = '9999-12-31';
  return n;
}
function saveButton(to: HTMLElement, title: string, action: () => Promise<void>) {
  const err = node(to, 'div', 'tc-error');
  err.setAttribute('role', 'alert');
  const button = btn(
    to,
    title,
    title,
    async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        await action();
      } catch (e) {
        err.textContent = (e as Error).message;
      } finally {
        button.disabled = false;
      }
    },
    'tc-submit mod-cta',
  );
  return button;
}
export function schedule(host: Host, target: Target) {
  host.dialog(target.heading || (target.creating ? 'New task' : 'Schedule task'), (el, close) => {
    const body = node(el, 'div', 'tc-form');
    const name = target.creating ? node(body, 'input', 'tc-name') : null;
    if (name) {
      name.placeholder = 'Task name';
      name.maxLength = 400;
      name.setAttribute('aria-label', 'Task name');
      name.value = target.text;
    } else node(body, 'div', 'tc-subject', target.text);
    const dates = node(body, 'div', 'tc-fields');
    const plan = dayInput(dates, 'Plan to work', target.dates.plan);
    const due = dayInput(dates, 'Due', target.dates.due);
    const hint = node(body, 'small', 'tc-muted');
    const update = () => {
      hint.textContent =
        plan.value && due.value && plan.value > due.value
          ? 'Planned after the deadline.'
          : !plan.value && !due.value
            ? 'No dates selected. This task goes to the inbox.'
            : '';
    };
    plan.oninput = due.oninput = update;
    update();
    let color = target.dates.color;
    const swatches = node(body, 'div', 'tc-swatches');
    const paint = () =>
      Array.from(swatches.querySelectorAll('button')).forEach((b, i) => pressed(b, color === colors[i]));
    for (const hue of colors) {
      const b = btn(
        swatches,
        '',
        hue,
        () => {
          color = hue;
          paint();
        },
        'tc-swatch tc-' + hue,
      );
      node(b, 'i');
    }
    paint();
    const save = saveButton(body, target.creating ? 'Add task' : 'Save', async () => {
      if (name && !name.value.trim()) throw Error('Enter a task name.');
      if (!plan.checkValidity() || !due.checkValidity()) throw Error('Check both dates.');
      await target.save({ plan: plan.value, due: due.value, color }, name?.value.trim() || target.text);
      close();
    });
    body.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing && (e.target as HTMLElement).tagName === 'INPUT') {
        e.preventDefault();
        save.click();
      }
    };
    (name ?? plan).focus();
  });
}
function log(host: Host, selected: string) {
  host.dialog('Period markers', (el, close) => {
    const form = node(el, 'div', 'tc-form');
    const opts = host.options;
    let periods = opts.periods.map((p) => ({ ...p }));
    node(
      form,
      'p',
      'tc-muted',
      'Saved in this vault’s plugin settings. Sync or backups may copy them. Hiding markers only changes the display.',
    );
    const list = node(form, 'div', 'tc-history');
    const draw = () => {
      list.replaceChildren();
      for (const p of periods.slice().reverse()) {
        const row = node(list, 'div', 'tc-between');
        node(row, 'span', '', p.start + ' – ' + p.end);
        btn(row, 'Remove', 'Remove ' + p.start, () => {
          periods = periods.filter((r) => r !== p);
          draw();
        });
      }
    };
    draw();
    const dates = node(form, 'div', 'tc-fields');
    const start = dayInput(dates, 'Start', selected);
    const end = dayInput(dates, 'Last logged day', selected);
    start.onchange = () => {
      if (start.value > end.value) end.value = start.value;
    };
    const predictions = node(form, 'label', 'tc-switch');
    const check = node(predictions, 'input');
    check.type = 'checkbox';
    check.checked = opts.predict;
    predictions.append(' Estimate next period');
    const nums = node(form, 'div', 'tc-fields');
    function number(title: string, n: number, limit: number) {
      const i = node(node(nums, 'label', 'tc-field', title), 'input');
      i.type = 'number';
      i.required = true;
      i.min = '1';
      i.max = String(limit);
      i.value = String(n);
      return i;
    }
    const interval = number('Cycle length in days', opts.length, 365);
    const duration = number('Days to mark', opts.duration, 60);
    node(
      form,
      'small',
      'tc-muted',
      'With three or more logged starts, the estimate uses the median of up to six recent start intervals. Otherwise it uses your cycle length. Planning estimate only.',
    );
    async function finish(addEntry: boolean) {
      if (!interval.checkValidity() || !duration.checkValidity())
        throw Error('Enter positive whole numbers within the limits.');
      const next = addEntry ? [...periods, { start: start.value, end: end.value }] : periods;
      if (addEntry && end.value > (host.clock || today()))
        throw Error('Only log days that have occurred.');
      await host.persist({
        ...host.options,
        periods: validatePeriods(next),
        length: Number(interval.value),
        duration: Number(duration.value),
        predict: check.checked,
      });
      close();
    }
    saveButton(form, 'Log range and save', () => finish(true));
    saveButton(form, 'Save without new dates', () => finish(false)).className = 'tc-submit';
  });
}

export class Panel {
  day: string;
  inbox = false;
  limit = 30;
  private drag?: { task: Task; field: 'plan' | 'due' };
  private focus = '';
  constructor(
    public el: HTMLElement,
    public host: Host,
  ) {
    el.classList.add('tc-root');
    this.day = host.clock || today();
    this.render();
  }
  revealDates(dates: Dates) {
    const next = dates.plan || dates.due;
    if (next && this.day !== dates.plan && this.day !== dates.due) this.day = next;
    this.inbox = !next;
    this.render();
  }
  private setDay(day: string) {
    this.day = day;
    this.inbox = false;
    this.limit = 30;
    this.focus = day;
    this.render();
  }
  private async run(callback: Handler) {
    try {
      await callback();
    } catch (e) {
      this.host.notice((e as Error).message);
    }
  }
  render() {
    const { el, host, day } = this;
    const opt = host.options,
      week = opt.view === 'week',
      days = grid(day, opt);
    const now = host.clock || today(),
      forecast = estimate(opt);
    const tasks = host.tasks();
    const backlog = tasks.filter((t) => !t.plan && !t.due && !t.done);
    const perDay = new Map<string, Task[]>();
    for (const t of tasks)
      for (const d of new Set([t.plan, t.due])) {
        if (!d) continue;
        if (!perDay.has(d)) perDay.set(d, []);
        perDay.get(d)!.push(t);
      }
    const on = (date: string) => perDay.get(date) ?? [];
    const set = (delta: Partial<Options>) => this.run(() => host.persist({ ...host.options, ...delta }));
    const y = el.scrollTop;
    el.replaceChildren();
    const bar = node(el, 'div', 'tc-between tc-top');
    const tabs = node(bar, 'div', 'tc-tabs');
    for (const mode of ['month', 'week'] as const) {
      const text = mode === 'month' ? 'Month' : 'Week';
      pressed(
        btn(tabs, text, text, () => {
          this.inbox = false;
          return set({ view: mode });
        }),
        mode === opt.view,
      );
    }
    const tools = node(bar, 'div', 'tc-tools');
    if (opt.visible)
      ico(
        btn(tools, '', 'Period settings and history', () => log(host, day)),
        'cycle',
      );
    ico(
      btn(tools, '', opt.visible ? 'Hide private markers' : 'Show private markers', () =>
        set({ visible: !opt.visible }),
      ),
      opt.visible ? 'show' : 'hide',
    );
    const head = node(el, 'div', 'tc-between tc-nav');
    node(
      head,
      'strong',
      '',
      week ? short(days[0]) + ' – ' + short(days[6]) : fmt(day, { month: 'long', year: 'numeric' }),
    );
    const nav = node(head, 'div', 'tc-tools');
    const shift = (n: number) => this.setDay(week ? add(day, 7 * n) : monthShift(day, n));
    ico(
      btn(nav, '', 'Previous ' + opt.view, () => shift(-1)),
      'left',
    );
    btn(nav, 'Today', 'Today', () => this.setDay(now));
    ico(
      btn(nav, '', 'Next ' + opt.view, () => shift(1)),
      'right',
    );
    const cal = node(el, 'div', 'tc-grid');
    for (const d of days.slice(0, 7)) node(cal, 'span', 'tc-dow', fmt(d, { weekday: 'short' }));
    for (const d of days) {
      const entries = on(d).filter((t) => !t.done);
      const recorded = opt.visible && opt.periods.some((p) => inside(d, p));
      const predicted = !recorded && inside(d, forecast);
      const description = recorded ? ' · Logged period' : predicted ? ' · Estimated period' : '';
      const key = label(d) + description;
      const b = pressed(
        btn(cal, '', key, () => this.setDay(d), 'tc-cell'),
        d === day,
      );
      b.dataset.date = d;
      if (d === now) b.setAttribute('aria-current', 'date');
      if (!week && d.slice(0, 7) !== day.slice(0, 7)) b.classList.add('tc-out');
      const num = node(b, 'span', 'tc-number', String(Number(d.slice(-2))));
      if (recorded || predicted) num.classList.add(recorded ? 'tc-recorded' : 'tc-predicted');
      const dots = node(b, 'span', 'tc-dots');
      const marks = entries.flatMap((t) => [
        ...(t.plan === d ? [{ kind: 'plan', color: t.color }] : []),
        ...(t.due === d ? [{ kind: 'due', color: t.color }] : []),
      ]);
      for (const m of marks.slice(0, 3)) node(dots, 'i', 'tc-dot tc-' + m.kind + ' tc-' + m.color);
      if (marks.length > 3) node(dots, 'span', '', '+');
      b.title = [
        key,
        ...entries
          .slice(0, 7)
          .map(
            (t) =>
              (occurrences(t, d) === 'both' ? 'Plan & due' : t.due === d ? 'Due' : 'Plan') +
              ' · ' +
              t.text,
          ),
        ...(entries.length > 7 ? ['+' + (entries.length - 7) + ' more'] : []),
      ].join('\n');
      b.setAttribute('aria-label', key + ', ' + entries.length + ' open');
      b.ondragover = (e) => {
        if (this.drag) {
          e.preventDefault();
          b.classList.add('tc-drop');
        }
      };
      b.ondragleave = () => b.classList.remove('tc-drop');
      b.ondrop = (e) => {
        b.classList.remove('tc-drop');
        if (!this.drag) return;
        e.preventDefault();
        const { task, field } = this.drag;
        this.drag = undefined;
        void this.run(async () => {
          await host.update(task, { [field]: d });
          this.setDay(d);
        });
      };
    }
    const key = node(el, 'div', 'tc-key');
    for (const [cls, txt] of [
      ['tc-dot tc-plan tc-blue', 'Plan'],
      ['tc-dot tc-due tc-blue', 'Due'],
      ...(opt.visible
        ? [
            ['tc-circle tc-recorded', 'Period'],
            ...(opt.predict ? [['tc-circle tc-predicted', 'Estimate']] : []),
          ]
        : []),
    ]) {
      const item = node(key, 'span');
      node(item, 'i', cls);
      item.append(txt);
    }
    const toolbar = node(el, 'div', 'tc-between tc-toolbar');
    const inbox = pressed(
      btn(toolbar, 'Inbox  ' + backlog.length, 'Unscheduled tasks', () => {
        this.inbox = !this.inbox;
        this.limit = 30;
        this.render();
      }),
      this.inbox,
    );
    inbox.classList.add('tc-inbox');
    const create = () =>
      schedule(host, {
        text: '',
        creating: true,
        dates: { ...empty, plan: this.inbox ? '' : day },
        save: (dates, title) => host.create(title, dates),
      });
    ico(btn(toolbar, 'Add task', 'Add task', create, 'tc-add'), 'plus');
    if (this.inbox) {
      node(el, 'div', 'tc-label', 'Unscheduled');
      for (const t of backlog.slice(0, this.limit)) this.row(t, '');
      if (!backlog.length) node(el, 'div', 'tc-empty', 'No unscheduled tasks');
      if (backlog.length > this.limit)
        btn(el, 'Show more', 'More tasks', () => {
          this.limit += 30;
          this.render();
        });
    } else {
      const sections = week ? days : [day];
      for (const d of sections) {
        const group = on(d);
        if (week && !group.length && d !== day) continue;
        const heading = node(el, 'div', 'tc-between tc-label');
        const title = btn(heading, label(d), label(d), () => this.setDay(d));
        if (d === day) title.classList.add('tc-current');
        if (opt.visible && opt.periods.some((p) => inside(d, p)))
          node(heading, 'span', 'tc-period-label', 'Logged');
        else if (inside(d, forecast)) node(heading, 'span', 'tc-period-label', 'Estimate');
        for (const t of group.sort((a, b) => Number(a.done) - Number(b.done))) this.row(t, d);
        if (!group.length) node(el, 'div', 'tc-empty', 'No tasks for this day');
      }
    }
    el.scrollTop = y;
    if (this.focus) {
      el.querySelector<HTMLButtonElement>('button[data-date="' + this.focus + '"]')?.focus({
        preventScroll: true,
      });
      this.focus = '';
    }
  }
  private row(t: Task, d: string) {
    const { host } = this;
    const row = node(this.el, 'div', 'tc-row tc-' + t.color + (t.done ? ' tc-done' : ''));
    const role = occurrences(t, d);
    const field = d && role === 'due' ? 'due' : 'plan';
    row.draggable = true;
    row.ondragstart = (e) => {
      this.drag = { task: t, field };
      e.dataTransfer?.setData('application/x-task-calendar', field);
    };
    row.ondragend = () => {
      this.drag = undefined;
    };
    const box = node(row, 'input');
    box.type = 'checkbox';
    box.checked = t.done;
    box.setAttribute('aria-label', 'Complete ' + t.text);
    box.onchange = () =>
      void this.run(async () => {
        box.disabled = true;
        try {
          await host.update(t, { done: box.checked });
        } catch (e) {
          box.checked = t.done;
          box.disabled = false;
          throw e;
        }
      });
    const jump = btn(row, '', 'Open ' + t.path, () => host.jump(t), 'tc-jump');
    node(jump, 'span', 'tc-task', t.text);
    const meta = node(jump, 'span', 'tc-meta');
    const source = t.path.split('/').pop()!.replace(/\.md$/i, '');
    const desc = d
      ? role === 'both'
        ? 'Plan + due'
        : role === 'plan'
          ? 'Plan' + (t.due ? ' · Due ' + short(t.due) : '')
          : 'Due'
      : t.legacy
        ? '(t.d.)'
        : 'Inbox';
    node(meta, 'span', 'tc-kind', desc);
    if (t.line !== -1) meta.append(' · ' + source);
    ico(
      btn(
        row,
        '',
        'Edit dates and color for ' + t.text,
        () =>
          schedule(host, {
            text: t.text,
            dates: t,
            save: async (dates) => {
              await host.update(t, dates);
              this.revealDates(dates);
            },
          }),
        'tc-edit',
      ),
      'edit',
    );
  }
}
