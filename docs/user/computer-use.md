# Computer Use

Computer Use lets agents see and use desktop apps on the computer that runs your
ChatAndCode environment. It runs through
[Cua Driver](https://cua.ai/docs/cua-driver), which ChatAndCode downloads,
checks and starts for you. Agents reach it only through ChatAndCode's own
`computer_*` tools, so every action passes ChatAndCode's approvals and blocks.

It works on macOS, Windows and Linux. It is a beta and off by default.

## Turn it on

1. Open **Settings → Labs** and turn on **Computer Use** for the environment.
   On mobile, **Settings → Labs** has a switch for each machine.
2. Open **Settings → Computer**. ChatAndCode downloads and starts desktop
   control the first time; the page shows its progress.
3. On a Mac, allow **Screen Recording** and **Accessibility** from that page.
   macOS may ask you to restart ChatAndCode afterwards.

While the Labs switch is off, nothing is downloaded or started, and agents get
no `computer_*` tools.

## Decide what agents may do

**Settings → Computer** sets a **Default permission profile** for every app,
from asking first to letting agents watch, click and type. **Per-app
overrides** change it for one app. When an agent needs an app it may not use
yet, the thread asks you above the composer.

Some things are always blocked, whatever you allow: ChatAndCode's own windows
and pages, password managers, system keychains, lock screens and privacy
settings.

Agents on other machines you linked can use this computer only after you turn
on **Allow linked environments**. When nobody is behind a turn, as in a
scheduled task or a workflow, the agent may use only apps you set to
**Always**.

## Watch or take over

Mention an app with `@` in the composer to point the agent at it. Open the
**Computer** panel from the right panel or the command palette (**Show
Computer**) to watch the app the agent drives. From there you can **Take
control**, **Hand back** or **Stop**. **Settings → Computer** lists the agent's
recent actions.

## Your own browsers

Agents can also use Chrome, Firefox or Safari with your sign-ins through the
ChatAndCode extension. That is a separate Labs switch, **Your own browsers**;
see [External browsers](./external-browser.md).
