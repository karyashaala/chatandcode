# Design mode

Design mode gives an agent a place to make web page designs and keeps every
version it makes, so you can look at any of them beside the chat. It is a beta
and off by default.

## Turn it on

Open **Settings → Labs**, choose a machine, and turn on **Design mode**. Then
open a project's **Designs** page (right-click the project in the sidebar, or use
the command palette) and choose **New design**. Describe what you want in the chat
that opens.

## See the versions

Each design chat has a **Design** button in its header (or **Show design** in the
command palette). It opens a panel beside the chat that shows the newest
version of the page. Pick an older version from the version menu to look at it;
when the agent finishes a new version, the panel switches to it. In the desktop
app, **Open in browser** opens the shown version in the built-in browser.

The Designs page lists every design in the project. Opening one there opens its
chat with the panel.

## Things to know

- The agent is told to work only in its design's folder inside `.design/`,
  which is gitignored, so designs stay out of your commits. To keep them in
  git, delete `.design/.gitignore`.
- A new version appears only when a turn finishes, not while the agent is still
  working.
- In a Git project, if a turn changed files outside its design's folder, the
  chat marks it with a warning. Projects without Git are not checked.
- Deleting a design chat asks whether to delete its design files too, when
  your connection is allowed to change files on that machine.
- Turning design mode off hides the Design button and the Designs menu items;
  existing design chats keep working.
