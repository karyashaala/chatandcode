# Working with threads

## Start a thread

Choose **New thread** and a project. On web or desktop, Shift-click to use the current project. Mobile reuses the last project unless you turn off **Settings → General → Use last project**.

Threads in one checkout share files and a branch. Choose **New worktree** for isolation, or **New thread in this worktree** in the branch toolbar to share one. On web and desktop, Shift-click several models in a new Git thread to give each the same prompt in its own worktree.

Press `Cmd/Ctrl+Enter` to send and open another draft or, from an idle thread, advance to the next thread. Add Shift if that's already your send shortcut.

### Start without a project

Pick **No project** (`mod+alt+n` on web or desktop). **Turn into project** keeps the scratch folder in place. Use [Git actions](./source-control.md#show-git-actions) → **Initialize Git** for version control. Deleting the thread leaves its folder under `~/.chatandcode/scratch`. Scratch threads aren't available inside a Git-managed ChatAndCode data directory.

## Chat and Code

On web and desktop, the **Chat | Code** switch at the top of the sidebar shows your
chats or your code threads, one side at a time. Each side shows how many live
threads it holds, and a dot on the other side means something there is working or
has an unread reply. Each side remembers the thread or draft you last had open:
switching back reopens it, and the app starts on the side you left. Press
`mod+shift+1` for Chat and `mod+shift+2` for Code. On Usage, the same keys choose the period.

Start a chat with **New chat** at the top of the Chat side or in the command palette.
Chats stay out of project lists. The switch appears once a connected server supports
chats; update an older server to get it.

### Chat and Work

- **Chat** answers questions with web search and page reading as its only tools. It runs on Claude and reads images, text, PDF, Word (.docx), PowerPoint (.pptx) and Excel (.xlsx) files you attach, subject to attachment limits. It doesn't load your computer's Claude Code instructions, memory, skills, plugins or MCP servers.
- **Work** uses the same providers and tools as code threads and normally runs in the Chats folder that Work chats share.
- Pick Chat or Work when you start a chat; the mode stays fixed after the first message. A chat that a Work chat's agent starts on the same machine is also Work, unless you ask for Chat. Tasks it delegates on that machine also keep Work mode.
- Scheduled tasks in Chats that start a new chat run as Chat, on Claude, in the Chats folder. A task that continues an existing chat keeps that chat's mode. Chats can't move into a project or to another machine yet, and project threads can't move into Chats.

## Move or repair a thread

Choose **Move to project…** on an idle thread. The conversation and link follow you. Files stay behind. [Moving between machines](./remote-access.md#continue-a-thread-on-another-machine) can transfer files too.

For a missing workspace, restore it and choose **Check again**, **Choose folder** for a worktree, or **Continue without project** for an empty folder. **Change project folder** affects every thread using that project folder.

## Find and organize work

- Search by title, branch, PR, project or message with `Cmd/Ctrl+K` or mobile thread search. Quote an exact phrase. Missing results? On web or desktop check **Projects → All environments** beside Search. Drag the left window edge to restore a hidden sidebar.
- **Copy reference** prefers the PR. Use **Copy link** (**Copy thread** on mobile) for the conversation or **Copy other → Thread ID** for scripts.
- Pin or drag threads to reorder them. On mobile swipe right to pin or unpin, or use **Arrange threads**. Sending a message in a pinned thread unpins it until you pin it again; scheduled tasks and messages from agents leave the pin in place. **Settings → General → Working section** moves busy threads out of Active until they finish or need you. **Boring sidebar (group by project)** disables this and manual thread ordering.
- Enable **Settings → Labs → Thread groups** on each machine. From the thread menu choose **Add to group**, **Move to group** or **Remove from group** (long-press → **More** on mobile). Use the group menu to start a thread, edit or ungroup. Reopen a settled member to find a fully settled group. Joining an entirely snoozed group can snooze the new member too.

### Next thread that needs you

On web and desktop, press `mod+alt+]` or choose **Go to next thread that needs you** in the
command palette to open the next thread on the current Chat or Code side that is waiting for you.
Threads waiting on an approval, an answer, or a guest come first, then finished, failed, or
plan-ready work you have not opened yet. Press it again to move on; it wraps around. Threads
inside collapsed sections count too. Change the shortcut in **Settings → Keybindings**.

### Pinned section (beta)

Turn on **Settings → Labs → Pinned section** to show a **Pinned** header above your pinned threads
and an **In play** header above the rest of your active threads. The switch is saved separately on
each device. Both fold like **Working**, but start open; a folded section still lists the thread
you have open. The **In play** header appears only while you have pinned threads, and not while
threads are grouped by project.

On web and desktop, pinned rows have no Settle button on hover, because settling a thread also
removes its pin. Settle a pinned thread from its menu instead.

## Settle, snooze, and archive

Use the thread menu. On web and desktop, `mod+z` undoes a change while the notice is visible.

- **Snooze** until a preset time, **Custom…** or **Indefinitely**. Work continues. Input requests, errors and messages can wake it early. Expand **Snoozed** in the sidebar and choose **Wake thread**. Edit presets in **Settings → Threads → Snooze options**.
- **Settle** keeps the thread searchable. Reopen from **Settled** or send a message. Idle terminals close and [settle actions](./t3-json.md) can run. Check [worktree cleanup](./project-settings.md#storage-cleanup) before leaving uncommitted work.
- **Archive** removes it from search and blocks messages, including scheduled tasks. Restore in **Settings → Archive**.

On web and desktop, drag from **Settle**, **Un-settle** or **Wake** across several rows. Press `Esc` to cancel.

![Dragging down from one thread's Settle button selects the threads below it; releasing settles all of them and the Settled count goes up](./images/drag-to-settle.webp)

## Link a pull request

Open PRs matching the branch link automatically. Right-click a PR link on web or desktop to link or unlink it. By default, seven idle days or a merged or closed PR can settle a thread. Other open linked PRs prevent PR-based settlement. Active work and pending input block automatic settlement.

Change the rules in **Settings → Threads** or choose the thread title → **Auto-settle behavior → Never**. See [PR watching](./source-control.md#linked-pull-requests-and-watching).

## Resume after a usage limit

Choose **Resume** in an empty composer after reset. If the provider gives a reset time, choose **Resume at reset** or **Snooze until reset**. Set defaults in **Settings → Threads**. Choose **Cancel auto-resume** to stop retries.

- **Delegated work** can wait up to five minutes for a known quota reset. For longer waits, the parent receives the limit and reset time. Settling or archiving the parent prevents automatic retries of its local subagents. A **Resume at reset** choice on the child still applies. Cancel a task you’ve replaced so it stays stopped.
- **Workflow steps** follow the workflow’s retry policy. You can still choose **Resume at reset** on a specific step.

## Side chats

On web or desktop send `/side <question>` or `/btw <question>`, or select reply text and choose **Ask in side chat**. The side chat shares the parent's folder, permissions and starting context. Find it under **Side chats** in thread details or above the mobile composer. Choose **Add to chat** to bring back results. Deleting or archiving the parent also affects its side chats.

![The right panel, highlighted, open beside a thread. Its + button opens a new tab: Browser, Terminal, Files, Diff, Pull request, Linked items, Device, or Side chat](./images/right-panel.webp)

Side chats and [subagents](./subagents.md) open beside the thread. Cmd/Ctrl-click to open in the main view. Change the default in **Settings → Chat**. For a separate desktop window enable **Settings → Labs → Thread pop-out windows** and choose **Pop out into window** from the thread menu.
