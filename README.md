# Task Calendar

Plan work and track deadlines in the Obsidian sidebar. Switch between a month grid and a weekly agenda. Tasks stay in the notes where you wrote them. Daily Notes and other task plugins are optional.

## Install the beta

1. Install and enable [BRAT](https://github.com/TfTHacker/obsidian42-brat) in Obsidian.
2. In BRAT settings choose **Add beta plugin** and enter `acdu01/obsidian-calendar`.
3. Select the latest version and enable **Task Calendar** under Community plugins.
4. Use **Task Calendar: Open calendar** to reopen the sidebar at any time.

For manual installs, put `main.js`, `manifest.json` and `styles.css` from a single [release](https://github.com/acdu01/obsidian-calendar/releases) in `.obsidian/plugins/sidebar-task-calendar/`. Reload Obsidian and enable the plugin. As with any beta that edits notes, keep a backup of your vault.

## Plan a task

- In an open Markdown note, put the cursor on a line and press **Ctrl Shift Y** or **Cmd Shift Y**. Change this binding under Settings → Hotkeys. The command schedules the whole line. Saving converts plain text into a checkbox and preserves existing list markers.
- Choose **Task Calendar: Schedule current note** from the command palette to schedule the note itself without changing its title. You can assign this command its own keyboard shortcut.
- Select a day and use **Add task** to append a checkbox to `Calendar Tasks.md` in the vault root. The selected day initially fills the plan field. You can clear it or choose a separate deadline.
- The **Inbox** collects open undated checkboxes and legacy `(t.d.)` lines. The calendar reads existing markers without rewriting them. Scheduling or completing a legacy line adds a checkbox.
- A hollow dot is a work day. A filled dot is a deadline. Completing a task clears both dots. Use the pencil to change dates and color. Click the task text to visit its source. Hover over a day to preview its tasks.
- On desktop, drag a task row onto a day to move that occurrence. A row with both dates on the same day moves the plan and keeps the deadline. Dragging from the inbox sets a plan. On touch devices, use the pencil instead.

## How the data is stored

The plugin indexes Markdown in the current vault. It reads standard open and completed checkboxes. Inline fields are `[planned:: YYYY-MM-DD]`, `[due:: YYYY-MM-DD]` and `[tc-color:: color]`. It also reads `scheduled`, ⏳ and 📅 dates. Whole-note scheduling reserves the properties `tc-task`, `tc-done`, `tc-planned`, `tc-due` and `tc-color`. Use **Refresh** in plugin settings after a bulk import if needed.

## Optional period markers

Select a day, then use the circular icon beside the eye to log a start and last recorded day. Remove an entry and save to delete it. To correct a range, remove it, enter the replacement, and choose **Log range and save**. Solid red outlines show logged days. Dashed outlines estimate one upcoming period.

The initial interval and duration are configurable. With at least three recorded starts the estimate uses the median of up to six recent start-to-start intervals. The duration stays configurable. Skipped entries or irregular timing can shift estimates. Use them only for planning. You can turn estimates off.

**Privacy** — The eye hides cycle markers, labels, and controls. It does not delete or encrypt data. Recorded ranges and settings live in `.obsidian/plugins/sidebar-task-calendar/data.json` inside the vault. Sync, backup, and version-control tools may copy this file depending on your settings. The plugin makes no network requests. Installing or updating via BRAT does not send your notes to this plugin repository.

## Development

Use Node.js 24 and run `npm ci` followed by `npm run build`. Copy the contents of `dist/sidebar-task-calendar/` to a test vault. To release a version, update the package and manifest versions together and merge the manifest change into `main`. The release workflow publishes the three plugin files with a matching numeric tag.
