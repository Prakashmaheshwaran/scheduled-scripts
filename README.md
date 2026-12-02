# Scheduled Scripts for Orca

Schedule local Python scripts on macOS without writing a LaunchAgent plist. Add a folder’s worth of scripts in one batch, choose the right virtual environment for each, and see what ran, what failed, and what runs next. No AI provider or API key is needed.

[Orca directory and listing status](https://www.onorca.dev/plugins/prakashmaheshwaran/scheduled-scripts) · [GitHub releases](https://github.com/Prakashmaheshwaran/scheduled-scripts/releases) · [Report an issue](https://github.com/Prakashmaheshwaran/scheduled-scripts/issues)

![Illustrated panel preview: a scheduled daily report and a paused archive job](assets/overview.png)

## Install and schedule your first script

Requires macOS and Orca **1.4.247 or newer**. In **Settings → Plugins → Add plugin → From a Git URL**, paste `https://github.com/Prakashmaheshwaran/scheduled-scripts`. You can also install from the CLI:

```sh
orca plugin install Prakashmaheshwaran/scheduled-scripts --json
```

Review Orca's approval prompt. Open **Scheduled Scripts → New schedule**, choose a script, enter its Python executable (including a virtual environment's `bin/python`), and select hourly, daily, or weekdays. Times use the Mac's local clock.

## Manage a collection of scripts

**Project and bot scope (v0.4).** The sidebar starts in the focused workspace’s project. A local workspace inside an Orca bot home selects that bot automatically; for shared workspaces, select **Bot scope** once to remember your choice. If Orca exposes no focused project (for example, a floating chat), select the project and bot manually. **Show all schedules** temporarily clears the scope, search and status filter, including untagged jobs from earlier releases. New and bulk schedules inherit the selected IDs; edit either tag in the form. These are organizational filters, not access controls. The plugin requests `workspace:read` to resolve the focused workspace to its project.

**From a local agent session:** use the checkout’s Node entry point with explicit stable IDs from the Orca project and bot. The caller should pass its own project and bot IDs, not guess them from the script path. Omit either filter to broaden a list; omit both to include older untagged jobs.

```sh
node src/agent.mjs create --script /absolute/task.py --python /absolute/venv/bin/python \
  --cadence weekdays --time 09:00 --project-id "$PROJECT_ID" --bot-id "$BOT_ID"
node src/agent.mjs list --project-id "$PROJECT_ID" --bot-id "$BOT_ID"
```

**Edit** changes the script, interpreter, or schedule without losing its history or paused state. **Run now** starts an enabled job; **Refresh** updates status and any open history. Choose **Failed** to see schedules whose latest run failed or was interrupted. A successful retry clears the failure.

Switch between **Current project & bot** and **All schedules** directly above the list. The current-view shortcut reads the focused workspace again, so you can switch projects in Orca and return to its schedules without rebuilding filters. When no target is known, it opens the project and bot selectors. Each compact row shows the script, status and next run; selecting it opens a separate detail view. **Back to schedules** restores the list with its filters and sort. Open **Filters** for search and custom views.

**Bulk add** opens the Mac file picker. Select multiple scripts, review the shared interpreter, repeat and time, override individual interpreters or exclude files, then click **Enable**. Nothing is scheduled before confirmation. If some files fail validation or registration, successful schedules stay enabled; only the remaining files stay in the form to correct and retry.

## Inspect a failed run

![Illustrated panel preview: a failed feed check with its next scheduled run](assets/failure.png)

**Run history** shows the 50 most recent runs, including local start time, duration and exit code for completed runs. **View output** displays the last 8 KiB of that run's combined stdout and stderr. Earlier schedules from v0.1 keep working unchanged: edit and save one to start recording its future runs. **Launcher / legacy log** preserves its original combined output. Pausing or removing a running job stops it. Removing a schedule deletes its history and logs, never its Python file.

## Execution and local storage

The trusted Node worker registers per-user `launchd` jobs in `~/Library/LaunchAgents` and stores logs and paused schedules in `~/Library/Application Support/Orca Scheduled Scripts`. Scripts run under your account in their containing directory, without an interactive shell. Use only scripts and interpreters you trust. No telemetry or remote service. Output stays on disk until removed; avoid logging sensitive data or large volumes indefinitely.

Orca can be closed, but the macOS user must be logged in. Calendar events missed during sleep can coalesce into one run on wake. The UI's next time is a local-clock estimate; macOS controls actual delivery. Remove schedules before uninstalling the plugin if you want them to stop.
