# Scheduled Scripts for Orca

Run Python scripts on a schedule from Orca’s macOS sidebar. See what’s running for the current project and bot, switch to all schedules in one click, and inspect the output from a particular run. macOS `launchd` runs the scripts, so Orca can be closed. No AI provider or API key is needed.

[Install](#install) · [Create a schedule](#create-a-schedule) · [Read run history](#read-run-history) · [Schedule from an agent](#schedule-from-an-agent) · [Releases](https://github.com/Prakashmaheshwaran/scheduled-scripts/releases)

![Illustrated sidebar preview: a scoped schedule list with one failed script and one running script](assets/overview.png)

## Install

Requires macOS, Orca **1.4.247 or newer**, and a Python interpreter for the scripts you want to run. In **Settings → Plugins → Add plugin → From a Git URL**, enter `https://github.com/Prakashmaheshwaran/scheduled-scripts`. Alternatively:

```sh
orca plugin install Prakashmaheshwaran/scheduled-scripts --json
```

Review Orca’s approval prompt. The trusted worker runs under your macOS account; `workspace:read` lets it identify the focused workspace’s project. [Check the Orca directory listing status.](https://www.onorca.dev/plugins/prakashmaheshwaran/scheduled-scripts)

## Create a schedule

1. Open **Schedules → New schedule**. Browse for a `.py` file or paste its absolute path.
2. Choose **Every day**, **Weekdays**, **Every hour**, or **Custom cron**. For hourly jobs, enter the **minute past the hour**: `15` means 09:15, 10:15, and so on. Times use your Mac’s local clock.
3. Check **Interpreter and tags**. For a script with dependencies, select its environment by entering the full path to its `bin/python`. Click **Save schedule**.

![Illustrated schedule form for a daily script at 09:00 with interpreter and tags summarized](assets/setup.png)

Use **Bulk add** to select several files, share one schedule and override interpreters individually. Nothing runs until you enable the batch. If registration fails for some files, only those files remain in the form for retry.

### Custom cron

Choose **Custom cron** to type a five-field expression: minute, hour, day of month, month, weekday. The form explains the expression in words before you save it.

```text
*/15 9-17 * * 1-5   every 15 minutes, 09:00–17:59, Monday to Friday
0 3 1 * *           03:00 on the first of every month
0 9 * * mon,wed,fri 09:00 on Monday, Wednesday and Friday
@daily              the same as 0 0 * * *
```

Steps (`*/15`), ranges (`9-17`), lists (`1,15`), month and weekday names (`jan`, `mon`), `7` for Sunday, and `@hourly`, `@daily`, `@weekly`, `@monthly`, `@yearly` are accepted. When both day of month and weekday are restricted, either one matching starts the job, as in cron. Seconds are not supported. `launchd` needs one trigger per matching minute, so an expression that would need more than 1,000 triggers (such as every minute from 09:00 to 17:59 on weekdays) is refused with the count.

## Find and manage scripts

- **Current project & bot** returns to the focused project and its associated bot. In a shared workspace, choose the bot under **Filters**; Orca remembers your choice. If the workspace has no known target, the selectors open instead.
- **All schedules** includes other projects, other bots and older untagged jobs. Open **Filters** to search by name or path, show failures, or change the sort order. Tags organize the list; they are not access controls.
- Select a script row for **Run now**, **Pause** or **Resume**, **Run history**, and **Edit**. **More** contains its full path, **Duplicate**, **Launcher / legacy log**, and **Remove**. **← Back to schedules** returns to your filtered list.

## Read run history

**Running** has a green indicator. In **Run history**, a green check marks success and a red indicator marks failure. Each completed run shows its start time, duration and exit code. **View output** expands the last 8 KiB of that run’s combined stdout and stderr directly beneath it. The panel shows the 50 most recent runs; that display limit does not delete older logs.

![Illustrated script detail showing the return button, failed status, and failed and successful history rows](assets/failure.png)

Schedules created in v0.1 retain their combined output under **More → Launcher / legacy log**. Edit and save one to start recording individual runs.

## Schedule from an agent

From a local checkout with Node.js, use the same scheduling logic as the sidebar. Pass the calling project and bot’s stable IDs when known. Omit either filter to broaden a list, or both to list everything.

```sh
node src/agent.mjs create --script /absolute/task.py --python /absolute/venv/bin/python \
  --cadence weekdays --time 09:00 --project-id "$PROJECT_ID" --bot-id "$BOT_ID"

node src/agent.mjs create --script /absolute/task.py --python /usr/bin/python3 \
  --cadence custom --time "*/15 9-17 * * 1-5"

node src/agent.mjs list --project-id "$PROJECT_ID" --bot-id "$BOT_ID"
```

## How execution works

Scripts run in their containing directory without an interactive shell. The macOS user must be logged in. Calendar events missed during sleep may coalesce into one run on wake; next-run times in the sidebar are estimates.

Enabled jobs live in `~/Library/LaunchAgents`; logs, history and paused jobs stay in `~/Library/Application Support/Orca Scheduled Scripts`. No telemetry or remote service is used. Pausing or removing a running job stops it. Removing a schedule deletes its history and logs, never the Python file. Remove schedules before uninstalling if you want them to stop.

## Future plans

Support runtimes other than Python. The runner is already generic — it calls a program with a file path — so this is mostly labels and defaults:

- Name the fields **Script** and **Interpreter**, not "Python script" and "Python interpreter".
- Infer the interpreter when a file is picked: `.sh` / `.bash` → `/bin/bash`, `.zsh` / `.command` → `/bin/zsh`, `.rb` → `/usr/bin/ruby`, `.pl` → `/usr/bin/perl`, `.applescript` / `.scpt` → `/usr/bin/osascript`, `.swift` → `/usr/bin/swift`, `.py` → `/usr/bin/python3`.
- Read the first line: an absolute `#!` path wins over the extension default. Paths through `/usr/bin/env` are skipped, because launchd's `PATH` is `/usr/bin:/bin:/usr/sbin:/sbin`.
- For JavaScript and TypeScript, leave the interpreter blank and ask for the path to `node`, `bun` or `tsx`; macOS ships none of them, so a guess would only fail later.
- Optional: run an executable file directly when it has an absolute shebang.
- Rename the request field `python` to `interpreter`, reading existing plists positionally so saved schedules keep working.

Nothing else changes: launchd registration, run history, cron expressions and project or bot tags stay as they are. Until this lands, any program works if you type its absolute path into the interpreter field.

