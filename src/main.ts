import {
  App,
  Editor,
  getFrontMatterInfo,
  ItemView,
  MarkdownView,
  Modal,
  Notice,
  parseYaml,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  WorkspaceLeaf,
} from 'obsidian';
import {
  checkbox,
  Dates,
  defaults,
  empty,
  noteTask,
  Options,
  readTask,
  scan,
  setDates,
  Task,
  updateLine,
  validatePeriods,
} from './core';
import { Host, Panel, schedule } from './ui';

const viewId = 'sidebar-task-calendar';
const inbox = 'Calendar Tasks.md';
function index(path: string, data: string) {
  const tasks = scan(path, data);
  try {
    const meta = getFrontMatterInfo(data);
    if (meta.exists) {
      const whole = noteTask(path, parseYaml(meta.frontmatter));
      if (whole) tasks.unshift(whole);
    }
  } catch {
    /* Invalid YAML should not hide ordinary tasks. */
  }
  return tasks;
}

class CalendarView extends ItemView {
  panel?: Panel;
  constructor(
    leaf: WorkspaceLeaf,
    private plugin: CalendarPlugin,
  ) {
    super(leaf);
  }
  getViewType() {
    return viewId;
  }
  getDisplayText() {
    return 'Task Calendar';
  }
  getIcon() {
    return 'calendar-check';
  }
  async onOpen() {
    this.contentEl.empty();
    this.panel = new Panel(this.contentEl, this.plugin);
    this.plugin.panels.add(this.panel);
  }
  async onClose() {
    if (this.panel) this.plugin.panels.delete(this.panel);
    this.contentEl.empty();
  }
}
class Settings extends PluginSettingTab {
  constructor(
    app: App,
    private plugin: CalendarPlugin,
  ) {
    super(app, plugin);
  }
  display() {
    const el = this.containerEl,
      p = this.plugin;
    el.empty();
    new Setting(el)
      .setName('Start weeks on Monday')
      .addToggle((toggle) =>
        toggle
          .setValue(p.options.monday)
          .onChange(async (monday) => p.persist({ ...p.options, monday })),
      );
    new Setting(el)
      .setName('Show private markers')
      .setDesc('Use the eye in the sidebar to hide these quickly.')
      .addToggle((toggle) =>
        toggle
          .setValue(p.options.visible)
          .onChange(async (visible) => p.persist({ ...p.options, visible })),
      );
    new Setting(el)
      .setName('Refresh calendar')
      .setDesc('Reindex Markdown tasks after a bulk import or sync.')
      .addButton((b) => b.setButtonText('Refresh').onClick(() => p.refresh()));
    el.createEl('p', {
      text: 'New tasks go to Calendar Tasks.md. Use the command palette to schedule an existing line or an entire note. Period history stays in the plugin settings file in this vault and may be synced or backed up.',
    });
  }
}
export default class CalendarPlugin extends Plugin implements Host {
  options: Options = { ...defaults };
  panels = new Set<Panel>();
  private records = new Map<string, Task[]>();
  private versions = new WeakMap<TFile, number>();
  private pending = 0;
  private active = true;
  private loading = true;
  private readOnlySettings = false;
  tasks() {
    return [...this.records.values()]
      .flat()
      .sort(
        (a, b) =>
          Number(!!b.legacy) - Number(!!a.legacy) || a.path.localeCompare(b.path) || a.line - b.line,
      );
  }
  notice(text: string) {
    new Notice(text);
  }
  dialog(title: string, body: (el: HTMLElement, close: () => void) => void) {
    const modal = new Modal(this.app);
    modal.setTitle(title);
    modal.open();
    body(modal.contentEl, () => modal.close());
  }
  private draw() {
    window.clearTimeout(this.pending);
    for (const panel of this.panels) panel.render();
  }
  private later() {
    if (!this.loading && this.active) {
      window.clearTimeout(this.pending);
      this.pending = window.setTimeout(() => this.draw(), 100);
    }
  }
  private async readOptions() {
    try {
      const data = await this.loadData();
      const opt = { ...defaults, ...data };
      opt.periods = validatePeriods(opt.periods);
      if (
        !Number.isInteger(opt.length) ||
        opt.length < 1 ||
        opt.length > 365 ||
        !Number.isInteger(opt.duration) ||
        opt.duration < 1 ||
        opt.duration > 60
      )
        throw Error();
      this.options = opt;
      this.readOnlySettings = false;
    } catch {
      this.readOnlySettings = true;
      this.notice('Task Calendar could not read its settings. Check data.json before saving changes.');
    }
  }
  async onExternalSettingsChange() {
    await this.readOptions();
    this.draw();
  }
  async persist(options: Options) {
    if (this.readOnlySettings)
      throw Error('Settings could not be read. Check the plugin settings file.');
    await this.saveData(options);
    this.options = options;
    this.draw();
  }
  private remember(file: TFile, text: string) {
    this.versions.set(file, (this.versions.get(file) ?? 0) + 1);
    const parsed = index(file.path, text);
    if (parsed.length) this.records.set(file.path, parsed);
    else this.records.delete(file.path);
  }
  private async read(file: TFile) {
    if (file.extension !== 'md') return;
    const path = file.path,
      version = (this.versions.get(file) ?? 0) + 1;
    this.versions.set(file, version);
    try {
      const data = await this.app.vault.cachedRead(file);
      if (
        this.active &&
        this.versions.get(file) === version &&
        file.path === path &&
        this.app.vault.getAbstractFileByPath(path) === file
      ) {
        this.remember(file, data);
        this.later();
      }
    } catch {
      if (this.app.vault.getAbstractFileByPath(path))
        this.notice('Task Calendar could not read ' + path);
    }
  }
  async refresh() {
    this.loading = true;
    this.records.clear();
    const files = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < files.length && this.active; i += 10)
      await Promise.all(files.slice(i, i + 10).map((f) => this.read(f)));
    this.loading = false;
    if (this.active) this.draw();
  }
  async onload() {
    this.active = true;
    await this.readOptions();
    this.registerView(viewId, (leaf) => new CalendarView(leaf, this));
    this.addRibbonIcon('calendar-check', 'Open task calendar', () => this.show());
    this.addCommand({ id: 'open', name: 'Open calendar', callback: () => this.show() });
    this.addCommand({
      id: 'schedule-line',
      name: 'Schedule current line',
      hotkeys: [{ modifiers: ['Mod', 'Shift'], key: 'Y' }],
      editorCallback: (editor, ctx) => {
        if (ctx.file) this.fromEditor(editor, ctx.file);
      },
    });
    this.addCommand({
      id: 'schedule-note',
      name: 'Schedule current note',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return false;
        if (!checking) this.fromNote(file);
        return true;
      },
    });
    this.addCommand({
      id: 'toggle-markers',
      name: 'Toggle private markers',
      callback: async () => {
        await this.persist({ ...this.options, visible: !this.options.visible });
      },
    });
    this.addSettingTab(new Settings(this.app, this));
    this.app.workspace.onLayoutReady(() => {
      if (!this.active) return;
      const v = this.app.vault;
      this.registerEvent(
        v.on('create', (f) => {
          if (f instanceof TFile) void this.read(f);
        }),
      );
      this.registerEvent(
        v.on('modify', (f) => {
          if (f instanceof TFile) void this.read(f);
        }),
      );
      this.registerEvent(
        v.on('delete', (f) => {
          if (f instanceof TFile) {
            this.records.delete(f.path);
            this.later();
          } else void this.refresh();
        }),
      );
      this.registerEvent(
        v.on('rename', (f, old) => {
          if (f instanceof TFile) {
            this.records.delete(old);
            this.later();
            void this.read(f);
          } else void this.refresh();
        }),
      );
      void this.refresh();
      // Obsidian may still be restoring a deferred sidebar tab during a BRAT reload.
      const checkTab = window.setTimeout(() => {
        if (this.active && !this.existingTab()) void this.show();
      }, 250);
      this.register(() => window.clearTimeout(checkTab));
    });
    this.registerInterval(
      window.setInterval(() => {
        const current = new Date().toDateString();
        if (this.lastDay !== current) {
          this.lastDay = current;
          this.draw();
        }
      }, 60000),
    );
  }
  private lastDay = new Date().toDateString();
  onunload() {
    this.active = false;
    window.clearTimeout(this.pending);
  }
  private existingTab() {
    let tab: WorkspaceLeaf | undefined;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!tab && leaf.getViewState().type === viewId) tab = leaf;
    });
    return tab;
  }
  private async show() {
    const w = this.app.workspace;
    const leaf = this.existingTab() || w.getRightLeaf(false);
    if (!leaf) {
      this.notice('Open a sidebar to show Task Calendar.');
      return;
    }
    if (leaf.getViewState().type !== viewId) await leaf.setViewState({ type: viewId, active: true });
    await w.revealLeaf(leaf);
  }
  private fromEditor(editor: Editor, file: TFile) {
    const line = editor.getCursor().line,
      raw = editor.getLine(line);
    const t = readTask(file.path, line, raw);
    schedule(this, {
      text: t?.text || raw.trim(),
      creating: !raw.trim(),
      dates: t || empty,
      save: async (dates, title) => {
        if (editor.getLine(line) !== raw) throw Error('Line changed. Reopen the scheduler.');
        const original = raw.trim() ? checkbox(raw, t?.done ?? false) : raw + '- [ ] ' + title;
        const next = setDates(original, dates);
        const rows = editor.getValue().split('\n');
        rows[line] = next;
        if (!scan(file.path, rows.join('\n')).some((t) => t.line === line))
          throw Error('Choose a task line outside code, comments and frontmatter.');
        editor.setLine(line, next);
        this.remember(file, editor.getValue());
        this.draw();
        this.revealDates(dates);
      },
    });
  }
  private revealDates(dates: Dates) {
    for (const panel of this.panels) panel.revealDates(dates);
  }
  private fromNote(file: TFile) {
    const existing = noteTask(file.path, this.app.metadataCache.getFileCache(file)?.frontmatter);
    schedule(this, {
      heading: 'Schedule current note',
      text: file.basename,
      dates: existing || empty,
      save: async (dates) => {
        await this.writeNote(file, dates, existing);
        this.revealDates(dates);
      },
    });
  }
  private async writeNote(file: TFile, patch: Partial<Dates> & { done?: boolean }, old: Task | null) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const current = noteTask(file.path, fm);
      if (JSON.stringify(current) !== JSON.stringify(old))
        throw Error('Note task changed. Reopen the scheduler.');
      fm['tc-task'] = true;
      fm['tc-done'] = patch.done ?? current?.done ?? false;
      for (const [key, field] of [
        ['plan', 'tc-planned'],
        ['due', 'tc-due'],
        ['color', 'tc-color'],
      ] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        if (!value || (key === 'color' && value === 'blue')) delete fm[field];
        else fm[field] = value;
      }
    });
    await this.read(file);
    this.draw();
  }
  async create(text: string, dates: Dates) {
    if (!text.trim() || /[\r\n]/.test(text)) throw Error('Use a one-line task.');
    const row = setDates('- [ ] ' + text.trim(), dates);
    if (!readTask(inbox, 0, row)) throw Error('Enter a task name without embedded date fields.');
    const v = this.app.vault;
    const existing = v.getAbstractFileByPath(inbox);
    if (!existing) {
      const file = await v.create(inbox, '# Calendar Tasks\n\n' + row + '\n');
      await this.read(file);
    } else {
      if (!(existing instanceof TFile)) throw Error('A folder already uses the calendar inbox path.');
      const data = await v.process(existing, (old) => {
        const next = old + (old && !old.endsWith('\n') ? '\n' : '') + row + '\n';
        if (!scan(inbox, next).some((t) => t.line === next.split('\n').length - 2))
          throw Error('Check the inbox for an open code block.');
        return next;
      });
      this.remember(existing, data);
    }
    this.draw();
    this.revealDates(dates);
  }
  async update(t: Task, patch: Partial<Dates> & { done?: boolean }) {
    const v = this.app.vault,
      file = v.getAbstractFileByPath(t.path);
    if (!(file instanceof TFile)) throw Error('The source has moved. Reopen the task.');
    if (t.line === -1) return this.writeNote(file, patch, t);
    const text = await v.process(file, (old) =>
      updateLine(old, t, (raw) => {
        const checked = checkbox(raw, patch.done ?? t.done);
        return patch.done !== undefined ? checked : setDates(checked, { ...t, ...patch });
      }),
    );
    this.remember(file, text);
    this.draw();
  }
  async jump(t: Task) {
    const f = this.app.vault.getAbstractFileByPath(t.path);
    if (!(f instanceof TFile)) {
      this.notice('Source not found.');
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(f, { active: true, eState: { line: Math.max(t.line, 0) } });
    if (leaf.view instanceof MarkdownView && t.line >= 0 && leaf.view.getMode() === 'source') {
      leaf.view.editor.setCursor(t.line, 0);
      leaf.view.editor.focus();
    }
  }
}
