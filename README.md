# Scheduled Scripts for Orca

Schedule Python scripts from an Orca sidebar on macOS. No AI provider or API key is needed.

Install from the plugin directory or run `orca plugin install Prakashmaheshwaran/scheduled-scripts --json` and review Orca's approval prompt. Open **Scheduled Scripts → New schedule**, choose a script, enter its Python executable (including a virtual environment's `bin/python`), and select hourly, daily, or weekdays. Times use the Mac's local clock.

**Run now** starts an enabled job; **Refresh** updates status. **View logs** reads the last 8 KiB of combined stdout and stderr. Pausing or removing a running job stops it. Removing a schedule also deletes its log, never its Python file. To change a schedule, remove and recreate it.

The trusted Node worker registers per-user `launchd` jobs in `~/Library/LaunchAgents` and stores logs and paused schedules in `~/Library/Application Support/Orca Scheduled Scripts`. Scripts run under your account in their containing directory, without an interactive shell. Use only scripts and interpreters you trust. No telemetry or remote service. Output stays on disk until removed; avoid logging sensitive data or large volumes indefinitely.

Orca can be closed, but the macOS user must be logged in. Calendar events missed during sleep can coalesce into one run on wake. The UI's next time is a local-clock estimate; macOS controls actual delivery. Status reflects the currently loaded job, and resets when reloaded. Remove schedules before uninstalling the plugin if you want them to stop.
