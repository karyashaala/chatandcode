# CLI reference (`chatandcode`)

The `chatandcode` command runs and manages ChatAndCode servers, background services, remote access, threads, workflows, and diagnostics. Run `chatandcode --help` or `chatandcode <command> --help` for full flags.

See [Install ChatAndCode](./install.md#command-line) for installation (`curl -fsSL https://chatcode.ca/install.sh | sh`, `irm https://chatcode.ca/install.ps1 | iex`, or `npx chatandcode@latest`).

## Running and connecting

| Command                                    | Description                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `chatandcode [path]` / `chatandcode start` | Start a foreground server and open the web app (optionally in a project directory).                                                       |
| `chatandcode serve`                        | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                              |
| `chatandcode app [path]`                   | Open a directory as a project/thread in the running desktop app.                                                                          |
| `chatandcode up`                           | Interactive setup for remote access (ChatAndCode Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `chatandcode connect`                      | Manage ChatAndCode Connect (`chatandcode connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).            |
| `chatandcode status`                       | Show how other devices can reach this host (`--json`).                                                                                    |
| `chatandcode pair`                         | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                             |

## Background service and updates

| Command                        | Description                                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatandcode service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `chatandcode update [version]` | Update `chatandcode` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                           |
| `chatandcode install`          | Install this version as the `chatandcode` command. To install the background service, run `chatandcode service install`.                            |
| `chatandcode uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.chatandcode/userdata` and `service.env`).                               |

## Threads, projects, and workflows

| Command                | Description                                                                                                                                                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatandcode thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `settle`, `unsettle`, `list`; supports `--wait`, `--json`, `--worktree`, `--local`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-chatandcode-thread). |
| `chatandcode project`  | Manage projects on the host (e.g. `chatandcode project add <path> --track <folder>`).                                                                                                                                                                                |
| `chatandcode workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                                                               |

## Environments, auth, themes, and policy

| Command                   | Description                                                                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatandcode environment` | Name this environment on every device (`chatandcode environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `chatandcode auth`        | Manage pairing codes, sessions, and ChatAndCode Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`).                                |
| `chatandcode theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                            |
| `chatandcode policy`      | Validate, inspect, sign, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`, `sign`).                                        |

## Diagnostics and maintenance

| Command                     | Description                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `chatandcode doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `chatandcode browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `chatandcode browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `chatandcode trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `chatandcode triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the ChatAndCode triage playbook.           |
| `chatandcode feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
