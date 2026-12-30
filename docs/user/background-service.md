# Running ChatAndCode in the background

Run ChatAndCode as a background user service on Linux, macOS, or Windows so your host stays reachable without keeping a terminal open.

## Manage the service

Install the `chatandcode` CLI first ([Command line](./install.md#command-line)), then run these commands on the host machine:

| Task                                    | Command                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------- |
| Set up access from other devices        | `chatandcode up`                                                            |
| Check how other devices reach it        | `chatandcode status`                                                        |
| Install and start (or repair)           | `chatandcode service install`                                               |
| Check status and log path               | `chatandcode service status`                                                |
| Update to a newer release               | `chatandcode update`                                                        |
| Restart                                 | `chatandcode service restart`                                               |
| Stop and remove from startup            | `chatandcode service uninstall`                                             |
| Remove service, launcher, and downloads | `chatandcode uninstall` (keeps `~/.chatandcode/userdata` and `service.env`) |

- Pairing codes are never written to logs; run `chatandcode pair` or `chatandcode up` on the host to connect a device.
- `chatandcode update` asks before restarting (pass `--yes` in scripts). Pin a version with `chatandcode update 0.0.42`, switch tracks with `--channel nightly`, or downgrade with `--allow-downgrade`.

## Local network access

With ChatAndCode Connect on, your signed-in desktop and mobile apps connect directly over your LAN or Tailscale when they can reach the host there, and through ChatAndCode Connect otherwise. There is nothing to turn on. A Linux virtual machine opens only Tailscale by itself, because its other network can belong to a hosting provider. If it is on your own LAN, run `chatandcode up --lan`. Direct connections use plain HTTP, so on a network you don't trust, add `CHATANDCODE_HOST=127.0.0.1` to `service.env` to keep every connection inside ChatAndCode Connect. Hosted `app.chatcode.ca` always uses ChatAndCode Connect.

To pair devices over your LAN or tailnet without ChatAndCode Connect, run `chatandcode up --lan` (sets `CHATANDCODE_LAN=true` in `service.env`), or `chatandcode up --no-lan` to stop. `CHATANDCODE_HOST` overrides `CHATANDCODE_LAN`.

## Configure the service environment

Add `KEY=VALUE` entries to `service.env` in your ChatAndCode home directory (`~/.chatandcode/service.env` by default). Values are literal (quote spaces or `#`; no shell expansion) and survive installs and updates.

```dotenv
CHATANDCODE_PORT=3773
CHATANDCODE_HOST=127.0.0.1
```

- `PATH`, `CHATANDCODE_HOME`, `CHATANDCODE_BOOT_SERVICE_UNIT`, and `CHATANDCODE_SERVICE_LAUNCHER_CONTEXT` cannot be overridden here.
- Run `chatandcode service restart` after editing (and `chmod 600 ~/.chatandcode/service.env` if it holds secrets).

## Platform support

- **Linux**: Requires systemd user services with lingering enabled so ChatAndCode starts at boot and survives logout.
- **macOS**: Starts at login, stops at logout. Keep the Mac logged in and awake for unattended access. If agents can't read Desktop/Documents/Downloads, grant Full Disk Access to the `chatandcode` path in `~/Library/LaunchAgents/ca.chatcode.chatandcode.service.plist`. That path stays the same across updates, so the grant carries over; a service installed by an older version moves to it on its next update and needs the grant once more.
- **Windows**: Runs windowless via Task Scheduler (`chatandcode-<domain>-<user>`) while signed in and auto-restarts on exit. Lock the screen instead of signing out for unattended access.

> Note: Signing out of ChatAndCode Connect does not stop or uninstall the background service.

## Keep the server responsive under memory pressure (Linux)

On Linux, agents run at lower priority than the server, but heavy memory use can still trigger the OOM killer. Run as your normal user:

```sh
chatandcode service protect
```

It previews system changes, asks for confirmation and `sudo`, and optionally protects Tailscale and SSH too. Run `chatandcode service restart` for OOM-killer protection to take effect, or `chatandcode service protect --undo` to remove it.

When the host is in trouble, the sidebar (or a pill at the bottom of the thread
list on mobile) says so: **Low on memory** (this can happen before
memory runs out), **Almost out of disk space** (where ChatAndCode keeps its data and
worktrees), **Machine overloaded** (work waiting for a CPU), or **Disk I/O waits**
(some tasks are waiting for disk reads or writes).
A machine that is merely busy shows nothing. With several machines in trouble,
one notice covers them all. On Linux the warning names the agents using the most
memory or CPU, and you can force stop one there to free the machine for the
rest. Their threads also show a warning icon in the thread list.

You can hide the notice until the problem clears, for an hour, or until tomorrow
(on mobile, swipe the pill away to hide it until the problem clears). Hiding
lasts only on that device, and a different problem always shows. A notice hidden
until the problem clears also shows again if the problem comes back later, or if
no device was connected to that machine for a while. The thread warning icons
stay. A machine running an older ChatAndCode
can't tell when a problem clears, so there only the timed choices are
offered and a swipe hides the pill for an hour.

## Troubleshooting

Run `chatandcode service status` on the host to see the log path and health checks:

| Status                                 | Fix                                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `linger-disabled`                      | Run `sudo loginctl enable-linger "$(id -un)"` (or `ssh -t your-server '...'`), then retry setup as your normal user. Never run ChatAndCode as root. |
| `linger-unavailable`                   | Check `loginctl show-user "$(id -un)" --property=Linger` and verify `systemd-logind`.                                                               |
| `user-manager-unavailable`             | Run `systemctl --user status` in a login session to verify systemd user support.                                                                    |
| `service-disabled` / `service-stopped` | Check the log and `systemctl --user status chatandcode.service`, then run `chatandcode service install`.                                            |
| `restart-pending`                      | Run `chatandcode service restart` to switch to the newly installed version.                                                                         |

For ChatAndCode Connect issues, see [ChatAndCode Connect troubleshooting](./t3-connect-troubleshooting.md).

## Reclaim database space

ChatAndCode automatically prunes old internal history while keeping conversations. To keep large databases small, turn on **Settings → Labs → Delete old tool calls** on each machine. Once its database passes 1 GiB, ChatAndCode then permanently deletes tool calls, their output and reasoning that nobody has needed for a while:

- **Subagents:** after 2 days without activity. The parent thread keeps the prompt and the answer.
- **Other threads:** after 30 days without activity.
- **Compacted threads:** 2 days after a compaction, long tool input and output from before it goes. The calls stay with the start and end of a long input, and commands keep the last 2,000 characters of their output.

Messages, answers, plans, failed steps, checkpoints, rendered pages, side chats and anything a live fork still shows stay. Turning it off stops the deletion but does not bring anything back. The provider's own session files are separate and are not changed.

With or without it, very long tool input and output is shortened when it is saved.

ChatAndCode returns freed space to the disk in the background while you keep working. With 1 GiB or more to return, that takes minutes to a few hours. To get it back at once, use **Reclaim** in **Settings → Maintenance** on any client. ChatAndCode on that machine goes offline for a few minutes, and running agents stop. Databases from older versions never shrink on their own until you do this once.

For manually started servers (or CLI use), stop any hand-started server or desktop app and run:

```sh
chatandcode doctor          # Interactive repair (auto-stops/restarts a background service)
chatandcode doctor --dry-run
chatandcode doctor --fix    # Non-interactive recommended repairs
```

- Needs free disk space of ~2× active data size (in `TMPDIR`/`/var/tmp` and beside the database). Large databases can take over an hour.
- `chatandcode doctor` optionally offers to remove the legacy pre-0.1.0 `state.sqlite` backup only when all active projects and threads exist in the current database (`--fix` never deletes it automatically).
