# PiRC design

Status: **draft**. Sections marked **Open** are not decided; everything else
is a proposal until the table below says it is decided.

## 1. What PiRC is

Remote control for pi sessions. A person runs pi on one or more machines; PiRC
lets them see and drive those sessions from a phone, and later from a browser
or a desktop app: read the conversation as it streams, send prompts and images,
and do what they would otherwise do at the terminal -- switch model, rename,
compact, start a new session, fork or clone it, resume a past one, reload
pi's resources, check cost.

**In scope**

- Remote control of interactive pi sessions, one person's or one team's.
- Clients on iOS and Android first; web and desktop later.
- A relay that clients and hosts each register with once, instead of pairing
  every client with every host.

**Out of scope**

- Agent-to-agent messaging or any agent mesh.
- Running or supervising pi sessions on the host (daemons, schedulers, a
  desktop IDE). PiRC attaches to pi sessions; it does not own them. Keeping a
  session alive across a closed terminal is the job of Rex, tmux or
  similar. A client may stop a pi, and open a new one beside a running pi
  (section 4), but Rex, tmux, herdr or the person's own command owns the
  new window. Nothing
  of PiRC's runs without a pi unless the person turns it on. pircd, the
  computer's one endpoint on a hosted relay, is on unless turned off, and
  runs only with a pi: a background process a pi starts and that exits
  when the last pi has gone (section 4, "pircd"). The launcher, which the
  person turns on at the machine to start agents with no pi running
  (section 4), is a daemon, and so the exception, off unless turned on:
  with pircd on, a login item that keeps pircd running; with pircd off, a
  pi kept in a tmux window.
- Agents other than pi.

## 2. Decisions

| Topic | State | Decision |
|---|---|---|
| Name | decided | PiRC; domain pirc.dev |
| Hosting | decided | a public repository on GitHub, in its own organisation, `pirc-dev`, one repository for every part, since a change usually spans several (section 12, step 15) |
| Scope | decided | section 1 |
| Upstream relationship | decided | a new project, not a fork; adapted code is attributed (section 11) |
| Licence | decided | open source by part, the copyright Justino Ltd's: MIT for the extension, the code it shares with clients, the push gateway and the rest of the tree, since they run on other people's machines or are meant to be reused; AGPL-3.0 for the relay and the web app, which run as services; GPL-3.0 for the mobile app, so that only the copyright holder can safely publish it in Apple's store; the names under a trademark policy (section 12, step 15). Adapted MIT code keeps its notice and is listed in `NOTICE` |
| Distribution | decided | releases are signed tags, each with its notes from `CHANGELOG.md` (section 12, step 15). The extension is a pi package: on npm as `pirc-extension`, published by a GitHub Action from each release's own extension archive, checked byte for byte against its `SHA256SUMS`, through npm's trusted publishing, with provenance and no token kept anywhere, so that pi's package gallery lists it and an install needs no `git`; and in its own public repository, `pirc-dev/pirc-extension`, whose default branch moves only at releases, so that an install without a tag runs released code. The docs lead with npm, git second. pi counts the two installs as different packages and loads both, which would lose the `/pirc` command, so the copy pi loads second does nothing but say which install to `pi remove` (`extension/src/copies.ts`). The relay and the web app are released on GitHub for self-hosters to download, and as container images for amd64 and arm64 on ghcr.io/pirc-dev, built by a GitHub Action from each release's own archives, checked against its `SHA256SUMS`, with provenance, with a Compose file with Caddy (`docker/`), so that self-hosting needs neither certificates by hand nor Node. The Compose file wakes phones through the publisher's push gateway, as the relay's own settings do (`SECURITY.md`), and says how to turn it off. Any part can also be built from any commit (`sh/build.sh`, section 12, step 9) |
| Session identity | proposed | section 4 |
| Where a session runs | decided | the extension announces the terminal pi runs in (Rex session and tab, herdr workspace and tab, tmux session and window, in that order where several are present), detected built in or given by another pi extension through `pirc:place`; clients title a session by pi's name for it, else its first message, else its folder, and list them below the Rex session, tmux session or herdr workspace, the most recent first, each under its window's or tab's name; clients stop a pi, and open a new one beside a running pi through its Rex, herdr or tmux; with pircd on, pircd launches by the `launch` setting (Rex, herdr or tmux beside the group, a background session `pirc` in Rex when a Rex server answers, else in tmux, or a command of the person's own), and the `pirc:launcher` event, through which another extension gave code to launch with, is retired; with pircd off it still works as before (section 4) |
| Starting agents with no pi running | decided | an opt-in launcher, turned on at the machine: with pircd on, `"launcher": true` in host.json, a login item per account folder that runs pircd from login, which never idles out and announces the computer's `starts_agents` session, and runs on only to launch if pircd is turned off after; with pircd off, a pi with no conversation kept in a tmux window; other methods are the person's own command (`launch`); no updates of its own unless the person asks (section 4) |
| The endpoint on a hosted relay | decided | the computer, not each pi: its pis share the keys already, so a channel per pi isolates nothing and costs a handshake, a channel slot and a relay connection per pi. pircd, one process per account folder and computer, started by a pi, holds the computer's relay connection and one channel per client; pis talk to it over a Unix socket only the person's user can open, with no token or encryption of its own, since anything that can open it can read the keys. On unless turned off (section 4, "pircd") |
| Account model | decided | one relay is one account; the relay registers clients and hosts, and every client sees every host (section 5) |
| Relay visibility | decided | plaintext payloads in the first version; envelope and payload kept apart, the relay never reads or logs payloads; end-to-end encryption arrives with a hosted relay (section 5.1) |
| Transport security | decided | TLS by default; plaintext only by an explicit relay setting, for networks that already encrypt (section 5.1) |
| Host enrolment, revocation | decided | a one-time token, or approval of a host that connects without one, by the relay's operator or by any registered client; renaming, removing and issuing tokens from any client too, since a client can already run anything on every host (sections 5.3, 5.5) |
| Clients | decided | PiRC's own web and mobile apps; the Remote Pi app is not supported (section 10) |
| Protocol definition | decided | one schema, types generated per language (section 7) |
| Transport | decided | WebSocket, every party dialling out to the relay (section 7) |
| Extension language | decided | TypeScript: pi's extension API and types are TypeScript |
| Web app | decided | PiRC's first own client, a web app with a backend for the browser (BFF) that is an ordinary client of the relay, deployed on its own; passkey sign-in; for self-hosting only (`docs/web.md`, section 12, step 12). The hosted relay gets a web client that is its own client of the relay (section 12, step 13) |
| Mobile app | decided | an Ed25519 key per phone, on that phone only; released by Face ID or the PIN, on by default; a second, read-only key for notifications; recent chats kept on the phone; a core first (joining, the list and the chat, prompt, stop, questions, notifications); the Native look (section 12, step 13) |
| Client toolkit | decided | React and TypeScript for the web app. Flutter for the mobile app, with `web/core` ported to Dart and kept in step by test cases both run; nothing is adapted from Remote Pi's (section 12, step 13) |
| Notifications on phones | decided | a push that carries nothing wakes the phone, which reads the session list from the relay and writes its own notification from the notice the host put in the announcement; pushes go through a gateway at pirc.dev, open to every relay (section 12, step 13) |
| Relay language | decided | Go (section 9) |
| Schema and encoding | decided | Protocol Buffers, binary frames, with the Buf toolchain (section 7) |
| Images in pi's terminal | decided | a client's images are shown in pi's own chat, after their message, as pi draws a tool's images, by a custom entry that does not reach the model or clients (section 8) |
| Claude Code sessions | open | experimental, opt-in: a plugin that works with Claude Code (`claude-code/`, built by `sh/build.sh claude-code`), which the person installs from its own public marketplace repository, `pirc-dev/pirc-claude` (published by `sh/publish-plugin.sh`), and which appears to pircd as one more pi, so relay, clients and protocol are unchanged; each person runs their own unmodified Claude Code with their own account, and PiRC never handles Claude credentials. Whether it ships with PiRC's releases, and how clients present a session that refuses pi-only actions, is not decided |
| Codex sessions | open | experimental, opt-in: a Codex plugin (`codex/`, built by `sh/build.sh codex`), which the person installs from its own public marketplace repository, `pirc-dev/pirc-codex` (published by `sh/publish-plugin.sh`), and whose hook Codex asks them to trust; its SessionStart hook starts a bridge that is a client of Codex's own app server (JSON-RPC in a WebSocket on the server's Unix socket) and appears to pircd as one more pi, sharing the stand-in for pi with the Claude Code bridge (`extension/src/agent/`), so relay, clients and protocol are unchanged. Approvals go to the terminal and every client at once and the first answer wins, as Codex itself decides. A session is given no terminal place, since Codex's app server runs hooks with whichever terminal's environment started it. Each person runs their own unmodified Codex with their own login, and PiRC never handles its credentials. Whether it ships with PiRC's releases is not decided |
| Other agents: full support | decided | every agent PiRC supports is supported fully: what the person can do in that agent's own terminal they can do from PiRC, in that agent's own terms (its effort levels, its approval options, its plans, diffs and subagents), rather than PiRC offering only what all agents share. The stand-in for pi is how the Claude Code and Codex sessions started; it cannot carry what pi lacks, so full support needs the protocol to carry each agent's own features |
| Model persistence | decided | a model chosen remotely is the session's: resuming the session brings it back, but pi's default for new sessions is unchanged, since the extension API cannot change it (section 8) |
| Session model for every agent | decided | one agent-neutral session model, `pirc.v2alpha1` (`session.proto`), that every agent's adapter fills and every client draws, so a new agent needs only its adapter: the agent's own options, settings and requests carried as it words them, what only the person at the computer can do marked so, pircd the host that keeps each session's state, and version 4 of the local link carrying it (section 7, "The session model") |

## 3. Background: Remote Pi

[Remote Pi](https://github.com/jacobaraujo7/remote_pi) (MIT, Jacob Moura) does
the same job and is the reason for most of the choices here. Its extension
identifies an agent by its display name, so two sessions in one folder
collide and a rename moves the conversation to a new room; each host pairs
with each client by QR code; its agent mesh makes up about half of the
extension; and its protocol types are hand-written in three languages, so
every protocol change is three changes. PiRC therefore identifies a session
by pi's session ID (section 4), has clients and hosts register once with a
relay (section 5), leaves agent meshes out (section 1), and defines its
protocol once (section 7). Nothing is adapted from it (section 11).

## 4. Identity

Proposed:

- **A session is identified by pi's session ID**, not by its name or folder.
  pi keeps the ID across resume: opening a session file takes the ID from the
  file's header; IDs are UUIDv7. A session's start time is the header's
  `timestamp`, written once. Both confirmed by running pi.
- **A pi process can change session.** `/new`, `/resume`, `/fork` and `/clone`,
  at the terminal or through PiRC, replace the process's session with another
  ID (`session_shutdown`, then `session_start` with `reason` `new`, `resume` or
  `fork` and the previous session file). The extension ends one session on the
  relay and announces the other, and the announcement says which session it
  replaced, so a client can follow a process from session to session.
- **A pi process has an instance ID**: random, made when the extension's module
  is first evaluated, so it survives session changes (pi re-runs the
  extension's factory on a replacement but does not re-evaluate its module).
  Every announcement carries it.
- **The name is display only**: `getSessionName()`, followed through pi's
  `session_info_changed` event. Renames, by the person or by an extension, cost
  nothing: no new room, no lost conversation.
- **Every announcement carries the session's latest notice** (for
  notifications, section 12, step 13): what a client that
  notifies would tell the person of. The extension raises one when a turn
  ends, other than by an abort (`FINISHED`, with the reply's text, or
  `FAILED`, with the error), and when pi starts showing a question
  (`QUESTION`, its title and message; one already showing when the session
  started raises none). The reply and the question are made plain text
  first, since a notification shows no markup: the marks of headings, quotes, lists, rules
  and tables dropped, a link and an image as their text, emphasis and code
  without their marks, a heading followed by a colon. The text has runs of
  whitespace made one space and is cut to 120 Unicode code points, "…" included, so that no character is
  split; the client writes the title and the rest. Its number is the time
  it was raised, in milliseconds, one past the last if the clock went back,
  so it goes up across pi processes too (a restart, or `/resume` back to
  the session), where a counter would start again and a phone that keeps
  the last number it showed would miss what came next. Each process raises
  notices for its own turns only. The extension keeps a session's notice,
  as it keeps its sequence numbers, when it comes back to it in the same
  process, and across a reload of the extension.
- **A host** is one machine running the extension, with its own key, stored
  at a configurable path and written once, atomically, at enrolment. Every pi
  process on the host runs its own copy of the extension and opens its own
  connection to the relay under the host key; the relay's unit is the
  triple (host key, session ID, instance ID). There is no daemon (section 1), unless the person starts the proposed launcher (section 4).
- **A client** is one app install or browser, with its own key.
- **An account** groups the hosts and clients of one person (see section 5).

Within this:

- **A forked or cloned session: the client follows the process.** `/fork` and `/clone` keep the pi process and move it to a new
  session, as `/new` and `/resume` do; a client lists live processes, so
  the fork continues in the same entry, showing the new session, and the
  parent is no longer live unless another process resumes it, or a client
  resumes it from the list of past sessions.
- **Fork and clone from a client.** Two actions, as
  pi's own commands: `Fork` before one of the user's messages, named by its
  entry ID, which leaves that message out, and `Clone` of the session as it
  is. They run through PiRC's commands `/pirc:fork <entry>` and
  `/pirc:clone`, as `NewSession` runs through `/pirc:new` (section 8), and
  are answered the same way, when pi shuts the old session down (reason
  `fork`). The extension checks first everything pi's fork would refuse,
  since pi exits on its error (section 8). pi does not hand an extension the
  forked message's text, but a client has it: the web app puts it back in
  its input box, as pi's terminal does (pi puts it in its own editor too).
  The web app offers a fork from tapping one of the user's messages, and
  Clone in the session's actions.
- **Past sessions and resume from a client.** A client
  asks a live session for the sessions pi has saved (`ListPastSessions`), as
  pi's `/resume` lists them: those started in the session's folder by
  default, or every folder's when asked, newest change first, the session
  itself left out, cut to fit one frame. Each carries its file's path, pi's
  session ID, folder, name, first prompt, times and message count. `Resume`
  names one by path and moves the process to it, through `/pirc:resume
  <path>`, answered when pi shuts the old session down (reason `resume`);
  the session is announced with origin `RESUME`. Only a session that list
  would hold is taken, since pi exits on most errors its switch meets
  (section 8). Resuming a session from another folder moves pi to that
  folder, as pi's `/resume` does. A session open in another pi process may
  be resumed too, and is then shown open twice (above). The web app has
  Resume in the session's actions: this folder's sessions, with a switch to
  every folder's.
- **Reload from a client.** `Reload` does what pi's
  `/reload` does: pi reads its extensions, skills, prompt templates,
  themes and context files again, and the session carries on, as at the
  terminal (section 12, step 5: requests meanwhile get `BUSY`, and the
  session is announced again when it is back). It runs through
  `/pirc:reload` and is answered `Accepted` when pi shuts the session down
  for the reload, as a replacement is answered when its shutdown comes,
  not when the reload is done: after an update the new code takes the
  session over, and what the old code waits for is not handed across.
  The web app has Reload in the session's actions.
- **pi's session tree from a client.** pi's `/tree`
  moves a session to another point of its tree, in the same file: at one
  of the user's messages, to just before it, and pi puts its text back in
  its editor; at any other entry, to just after it. What it leaves stays in
  the file as a branch, to come back to. `NavigateTree` names an entry,
  and with `summarize` pi first summarises the branch left, with its
  default instructions, as a branch summary entry at the new point, which
  clients show as a card, as they show a compaction (pi's text starts with
  a preamble of its own, kept: it is what the model reads). `ListTree`
  gives the branches: the current one first, then every other path to an
  entry with nothing after it, newest first, each by its first prompt
  after it leaves the current branch, its last message, its time and its
  message count; one with no message of its own there (a model change made
  after going back) is left out. It runs through `/pirc:tree <entry>
  [summarize]`, since `navigateTree()` is open only to command handlers, and
  is answered when the command has run, not by a shutdown: the session
  stays. It is refused `BUSY` while the agent works (pi refuses an
  extension's move then, where its own `/tree` stops the turn first) or
  compacts; while pi summarises, the session is announced compacting, as
  pi counts a branch summary as compacting; a prompt sent meanwhile is
  held, as one sent during a compaction is (section 8).
  Any move in the tree, a client's or one made at pi's terminal, is
  broadcast as a `BranchChanged` event, and a client asks for history
  again, since the conversation it has is no longer the session's. The web
  app offers going back, with or without a summary, beside the fork from
  tapping one of the user's messages, and puts the message back in its
  input box; Branches in the session's actions lists the others, to switch
  to one, again with or without a summary. Custom instructions for the
  summary are not offered yet.
- **Where a session runs.** People run pi in Rex, tmux, herdr, or other
  multiplexers, and there the names they gave their windows and tabs are
  what tells one agent from another; a folder and a model do not. The
  announcement carries a `place`:
  - **Structured**: the multiplexer (`rex`, `tmux`, `herdr`, or another an
    extension names), the group (Rex session, tmux session, herdr
    workspace), the window (Rex tab, tmux window, herdr tab) and the pane's
    label, each with its number where it has one; or **a display string**
    alone, for a place whose structure the extension does not know.
  - **Built in**, detected from the environment, Rex first, then herdr,
    then tmux, since herdr can run inside tmux and is then the nearer:
    - **Rex** by `REX_BLOCK`, the block's ID, and `REX_SERVER`, its
      server's address where set (else Rex's default server). Every call
      goes through Rex's own command (the one in `REX_BIN_DIR`, else `rex`
      on the `PATH`) with autostart off and the server named, since Rex
      otherwise falls back to its default server when the one named does
      not answer, or starts one. pi counts as in Rex only when its block is
      on that server and the block's program is pi or one of pi's
      ancestors (`rex block call ... process`, then `ps`): a tmux or herdr
      server started inside Rex passes `REX_BLOCK` on to everything it
      runs, long after, and pi there is in tmux or herdr. That is found once
      per process, either way; then one `rex session inspect` on the
      block's ID gives the session's label, the tab's label and number
      (from 1, as Rex counts), and the block's label where its tab holds
      several. Rejected: `REX_BLOCK` alone (the case above opens new agents
      in the wrong place), and the session's or tab's name as the address
      (a rename would lose it; Rex's IDs stay).
    - **herdr** by `HERDR_ENV` (its socket: `pane.current` for the pane's
      workspace and tab, then their labels, each request on a connection
      of its own, since herdr answers one per connection and then closes
      it).
    - **tmux** by `$TMUX_PANE` (one `tmux display-message` for the names).
    Other multiplexers (zellij, wezterm, kitty) are left to extensions.
  - **Given by another pi extension**, through pi's inter-extension events:
    `pirc:place` with fields replaces the built-in detection for that
    process until the next event, an empty place shows nothing (the way to
    turn it off), and `null` hands back to the built-in detection. So the
    customisation lives in extensions, not in PiRC's configuration: a few
    lines in a person's own extension, or in herdr's pi integration upstream.
  - **When it is checked**: on activity only (the session starting or
    changing, a prompt, a turn starting or ending, a reconnect, a request from
    a client), never on a timer, and announced only when it changed. An idle
    session whose window is renamed shows the old name until it next does
    something; an extension that gives the place can update it whenever it
    likes.
  - **Names and windows.** A Rex tab, tmux window or herdr tab can
    hold several panes, each with its own pi, so it cannot name a session.
    Clients title a session by pi's own name for it (`/name`, `--name`, or
    an extension's), else by the first line of its first message, as pi's
    own session list does, else by its folder; the extension announces
    that first line (`first_prompt`), since a client's history can start
    later. The web app lists a host's sessions by Rex session, tmux
    session or herdr workspace, the most recent first, each with its window's or tab's name
    above its own. Rejected: a heading over a window's sessions in the
    terminal's order, which reads as naming only the first; pi's name on
    a line under the window's (the window would still look like the
    session's name).
  - **The latest message.** Under its name a list shows the session's
    latest message, the person's or a finished reply, and when it was
    written. The extension announces it (`latest_message`), so that a
    client lists every session with it without fetching each one's
    history, which a list of many would have to do over as many channels;
    a client keeps finding it in the history of a host that does not.
  Rejected: a display string only (clients could not group), a setting in
  `host.json` for a custom command (customisation belongs in extensions),
  polling every few seconds (a loop in every pi process for a rare case),
  tmux hooks (they would change the person's tmux configuration).
- **Stopping and starting agents.** A client can end
  a pi process, and open a new pi beside one that runs, so that agents are
  started and stopped from a phone; it works on any machine with a
  connected pi, and how the new pi opens can be changed per process.
  - **Stop** (`Stop`): the pi stops itself, with pi's own `shutdown()`, as
    quitting it at its terminal does; refused while pi is working. It is
    answered first, then pi exits a moment later; a client counts the
    session ending before the answer as stopped. A window whose command was
    pi closes; a shell it ran from stays. A pi that no longer answers
    cannot be stopped this way: that would need another pi on the machine,
    left for later.
  - **Launch, beside a running pi** (`Launch`): the client asks a pi to
    open another in its own Rex session, herdr workspace or tmux session,
    which it can reach (its Rex server by its address, herdr through its
    socket, its tmux server through `$TMUX`), so machines that mix
    terminals need no setting. With pircd off, a machine with no connected
    pi offers nothing, and a pi outside a multiplexer has no launcher.
    With pircd on, pircd launches instead ("pircd", "Launching" below),
    also with no group: in a background Rex or tmux session.
    Rejected: choosing any terminal on a machine; opening a Terminal or
    iTerm window on macOS, which needs the automation permission and has
    no Linux counterpart.
  - **The launchers**, built in, in the place's order: Rex, a new tab in
    the session that holds pi's block now, in the background (`rex window
    new -s <block> --shell=none --focus=false`, the command run directly,
    as tmux runs it), on pi's server by its address, the block asked for
    again at each launch, so that a session renamed or a tab moved since
    changes nothing; offered only once pi is found in its block, as for
    the place. herdr, a new tab in pi's workspace, not focused (its
    `layout.apply`, checked against herdr 0.9.5), each request on a
    connection of its own, since herdr closes a connection after one
    answer. tmux, a new window after pi's, in the background (`new-window
    -d -a`, on the window of `$TMUX_PANE`); Rex has no such position, and
    a new tab goes last. Nothing is built in for a plain terminal
    emulator, which has no general way to open a window.
  - **Given by another extension**, with pircd off only, the way
    `pirc:place` gives the place: `pirc:launcher` with `{ name, launch({
    cwd, command, env, name }) }` replaces the built-in launcher for that
    process, `false` turns launching off, and `null` hands back. The
    announcement says the launcher's name (`launcher`), and clients offer
    a new agent only where a pi has one. With pircd on the event is
    retired and ignored: launching is pircd's, and a method of one's own
    is a command (`launch`), which also reaches a container or another
    machine.
  - **The new pi** runs this pi's own runtime and entry point (pi from the
    `PATH` if that cannot be found), with no arguments: a new session.
    Whatever it runs may have been upgraded under the running pi: the
    runtime (Homebrew replaces the libraries an old Node needs, which
    then dies at once) or pi (which an old runtime may refuse). So the
    command is the first of these that answers `pi --version`: this pi's
    runtime and entry point; the runtime of that name on the `PATH` (a
    link such as `/opt/homebrew/bin/node`, which follows upgrades) with
    the entry point; the entry point alone, its first line naming the
    runtime; pi from the `PATH`. Each is given by full path, since the new
    terminal's `PATH` can differ. When none does, the launch fails at once
    (`PI_FAILED`) with why this pi's own did not. The standalone
    launcher's saved command is looked at the same way each time it is
    used. In Rex and tmux, a new pi whose window has closed or died two
    seconds after opening also fails the launch, with its status when the
    multiplexer kept it (Rex keeps a block whose program failed at once,
    with its exit, for the person to read), rather than the client waiting
    for it to connect. It gets this pi's `PI_*` and `PIRC_*` variables, so
    that it uses the same agent folder and relay, but not `PIRC_TOKEN`,
    nor `PI_CODING_AGENT`, which pi sets for what it runs, and
    `PIRC_LAUNCH`, the request's ID, which it announces (`launch_id`) so
    that the client that asked opens its chat once it connects. It gets
    `REX_SERVER` too: in Rex, the address of the server it opened on,
    which Rex does not set in its terminals, so that the new pi finds its
    block there; elsewhere, the one this pi names, so that its own
    background sessions open on the same Rex server. Rex keeps a
    terminal's variables with it, saved to disk, and gives them again when
    it restores the terminal; none of these is a secret.
  - **The folder**: the client offers the pi's own first, then those of the
    machine's other live and saved sessions (from `ListPastSessions`), or a
    path typed in; a leading `~` is the home directory, and one that is
    not an existing folder is refused (`INVALID`). A past session is
    resumed from the new pi's menu, not at launch.
  - **The window's name**: the client names the new Rex tab, tmux
    window or herdr tab (`Launch.name`), by default after the folder's
    last part, which the person can change; tmux would otherwise name it
    after its command, `node` where pi runs under node. Naming it turns
    tmux's automatic renaming off for that window, as naming a window by
    hand does; an empty name leaves it to the terminal. Rex takes a label
    as it is, with nothing expanded, set once the tab is open (`rex window
    rename -- <id> <name>`), so that a name starting with `-` is never
    read as an option. A launcher from another extension gets the name to
    use or ignore.
- **Starting agents on a machine with no pi running.** Beside a running
  pi is the only way above, so a machine whose last pi has exited could
  never get a new agent from a client. The launcher, opt-in, does it, like
  `claude remote-control` in server mode, kept in pi's way of doing
  things: no configuration language beyond a few settings. No client can
  turn it on.
  - **With pircd on**, the launcher is a setting, `"launcher": true` in
    host.json, which `/pirc launcher on` writes and `off` removes; pis
    install or remove a login item to match ("pircd", "The launcher"
    below). pircd then runs from login, never idles out, and announces the
    computer's `starts_agents` session. Turning pircd off afterwards
    keeps it: that pircd runs on only to launch.
  - **With pircd off**, the launcher is a pi running the extension with
    `--pirc-launcher` and `--no-session`: no conversation and no model
    calls; it announces `starts_agents` and takes only `launch`,
    `check_folder` and `list_past_sessions`. It connects under the
    machine's host key, as every pi there does, so that no new enrolment
    is needed, and it is never listed as a session. It is off unless the
    person starts it at the machine: by hand, or through a launchd agent
    or systemd user unit, which `/pirc launcher on` in pi (or `node
    launcher.js enable` from a shell) installs and `off` (`disable`)
    removes. The unit runs `node launcher.js run`, which looks every 15
    seconds for the launcher's window and makes it if missing: the
    platform's service manager keeps that loop, and the loop keeps the pi.
  - **The built-in method** opens the new pi, with pircd on, in a tab of
    a Rex session named `pirc` when a Rex server answers, which Rex's app
    shows ("Launching" below); otherwise, and with pircd off, in a window
    of a tmux session named `pirc`, made if missing, on the person's
    default tmux server, so that `tmux attach -t pirc` shows it; herdr's, a tab in a workspace of
    that name, where herdr runs. The new pi is the launcher's own pi with
    `PIRC_LAUNCH`, as above, so the client that asked opens its chat once
    it connects, and from then on it is an ordinary session in its group.
  - **Other methods** are, with pircd on, a command of the person's own
    (`launch`, "pircd", "Launching" below), and with pircd off, pi
    extensions using `pirc:launcher`, so that a method (pi in a container,
    a central command on the machine, another machine over ssh) can be
    shared. A method has a label and a one-line description ("new tmux window", "a window in
    tmux session pirc"), announced as `launcher_label` and
    `launcher_description` for clients to show as they are; the built-in
    ones take the line from the place; the folder and request ID
    reach it as arguments, never through a shell string. The first version
    offers one method per machine, the one the machine makes its default;
    clients choose between named methods only once a second real one
    exists.
  - **Where a new agent opens** is where the person asked: + on a group
    opens beside it, as above; + on a machine's line, or New agent on a
    list, opens beside the machine's most recent group, and in the
    launcher's method only when the machine has no group a pi could open
    one in. The launcher's method is the last entry under Change, after
    the groups. The sheet names the method's label ("Opens in laptop · new
    tmux session"), with no "Beside" line.
  - **A machine with no agents** stays in the list while its launcher is
    connected: one row the whole width of the list, at least 44 points
    tall on iOS and 48 dp on Android ("No agents yet · Start one", with
    +), whose page says "No agents running" and "Start one on laptop."
    above a New agent button. A machine with neither stays hidden, as now.
    The word "launcher" is not shown: clients say "Start one", or "Can't
    start one: offline since 14:02" while it is away, beside a + drawn dimmed but
    still tappable, which says why, the reason in its accessibility label
    too ("Start an agent on laptop, unavailable: offline since 14:02").
  - **The folder**: the machine's live and saved sessions' folders, as
    now, from the launcher when no pi runs, the most recent ticked first.
    A typed path stays, on every client and machine, behind "Other
    folder…" at the end of the list: the machine checks it (`CheckFolder`,
    answered as `Launch` would take the folder) about 300 ms
    after the last keystroke ("Checking…", the last answer kept meanwhile,
    Start off until it answers), says "No such folder" in the sheet, keeps
    a trailing slash, and on phones the field has no autocorrection,
    capitals or spelling check. A method may refuse folders of its own.
  - **Errors** come back at once and readable (no tmux and no Rex
    server, no such folder, a method that failed), never only as the 45-second note. No push says an
    agent started, since its chat opening says it, and the launcher sends
    no pushes of its own; a launched agent notifies as any session does.
  - **Updates.** The launcher installs no code by itself, as pi does not:
    pi says a new version is out and the person runs `pi update`. A daemon
    that can start processes and updated itself from npm unattended would
    hand whoever takes the package every machine that runs it. Instead:
    the launcher restarts itself once a newer extension is installed,
    which costs nothing, since it has no conversation and the agents it
    started run on in their terminal; it asks npm for the newest release
    every six hours, for an install from npm only, sending nothing about
    the machine, and announces one newer than its own as
    `update_available` (a pre-release is never offered over a release),
    and a
    machine's page says when a newer one is out ("PiRC 0.4.1 is available
    on laptop · run `pi update`", with the changelog), with no push; one
    too old for the relay or clients shows "Update PiRC on laptop to start
    agents" rather than failing. Updating by itself is the person's
    choice, asked once by `/pirc launcher on` (`--auto-update` from a shell), no unless chosen:
    yes adds a daily `pi update` of PiRC's package only: run by the unit
    with pircd off, and by the launcher's pircd with it on, which then
    restarts into the newer install as any pircd does.
- **pircd**, the computer's one endpoint on a hosted relay (section 2, "The
  endpoint on a hosted relay"). It holds the computer's relay connection
  and channels, and does all launching, with the launcher on or off. On
  unless `"pircd": false` is in host.json (or `PIRC_PIRCD=0`), which keeps
  every pi connecting directly, as stays supported for good;
  `PIRC_PIRCD=1` turns it on whatever host.json says. On by default
  because one relay connection and one channel per client for the whole
  computer cost less than one of each per pi, and it comes back from a
  lost relay as pis connecting directly do; a relay without host
  endpoints still gets the pis connecting directly.
  - **Losing the relay** (a laptop asleep, a network gone, the relay
    restarting) is pircd's alone: it logs in again, waiting longer between
    tries up to 30 seconds, and announces again every session it carries, while its
    pis stay connected to it and do nothing. A relay that stops answering
    is noticed by pircd's pings, every 25 seconds, within two of them.
  - **A message on a closed channel.** The relay closes a channel when
    its client goes or it times out, and tells pircd; pieces pircd sent
    before that reached it are answered "no such channel", naming none.
    That is expected and loses nothing anyone waits for: pircd counts
    them and logs one line a second at most, saying so.
  - **One per account folder and computer**: its files are named by a short
    hash of the account folder's real path, so two accounts never share one
    and a symlinked folder is not two. The socket is in
    `/run/user/<uid>/pirc/<id>/` when that runtime folder is the person's,
    else `/tmp/pirc-<uid>/<id>/`, and on macOS in the per-user temporary
    folder; the rest (`pircd.pid`, `start.lock`, `instance`, `pircd.log`)
    in `~/.local/state/pirc/pircd/<id>/`, or `~/Library/Application
    Support/pirc/pircd/<id>/`, with `~` the home folder in the user
    database. `pircdSocketDir` and `pircdStateDir` in host.json move them,
    for setups the defaults do not suit (a container, a home folder shared
    over NFS): those are left to the operator, not detected. The folders
    are 0700 and the person's own, checked each time; one that is not is
    refused, as tmux refuses its own.
  - **Started by a pi**: a pi in a hosted account connects to the socket,
    and if nothing answers takes `start.lock`, starts pircd detached with a
    clean environment (on Linux in a systemd user scope of its own when a
    user manager runs, so closing the terminal that started it does not
    end it), and connects once it listens. Node has no lock the system
    releases on death, so `pircd.pid` and `start.lock` name a process by
    its ID, start time and boot, and are made by linking, which fails if
    the name exists; one whose process is gone is cleared, by one process
    at a time (under a guard beside it, `<name>.clear`), which moves it
    aside and looks at it again before removing it, so that two processes
    that both found it stale never remove what one made in its place.
  - **Its life**: it exits about a minute after the last pi has gone
    (`pircdIdleSeconds`). A pi that sees it crash starts another after a
    random moment; one that gets no answer to three pings, three seconds
    apart, takes the lock and kills it only if `pircd.pid` still names it,
    so that two pis never kill a replacement. pircd lets go of a pi that
    answers no ping three times in 15-second turns. Every 10 seconds it
    keeps its socket's times fresh against cleaners, binds again if the
    socket was removed, and stops when turned off (telling its pis to
    connect directly), when the account folder changes (telling them to
    start none), or when a different build is installed where it runs from
    (telling them to connect again, which starts the new one). After three
    failed starts in a row a pi connects directly, says so, and tries pircd
    again every minute; so too after a pircd that could not start (its
    account files unreadable) tells it to connect directly while pircd is
    still on.
  - **The local link** (`proto/pirc/local/v1alpha1/local.proto`): framed
    messages, a version range in the pi's hello and the highest version
    both speak in pircd's welcome, which names the account and signing key
    it serves; a pi whose own account files name another refuses it.
  - **Carrying the pis** (local version 2): a pi sends pircd its sessions'
    announcements, unsealed, their ends and its broadcasts; pircd logs in
    as the computer's host endpoint (`Hello.host_endpoint`, its own
    instance), seals and announces each session under the pi's instance,
    and passes clients' requests to the pi that runs the session named,
    which answers through it. At each login and newer list it announces
    every session again. It asks a push for a notice newer than the last
    pushed, and tells the pi, which keeps that number across a restart of
    pircd. Its requests to a pi are numbered from its start time in
    milliseconds times 65,536, so a pi's late reply to the pircd before
    never answers a request of this one. A pi at version 1 keeps its own
    relay connection. A pi whose
    connection closes keeps its sessions two seconds, for a `/reload`
    across versions to connect again under its instance; after that
    pircd sends `InstanceGone`, which ends them and closes the channels
    scoped to it.
  - **A relay without host endpoints** (no `Welcome.host_endpoints`):
    pircd tells its pis to connect directly, as without pircd, and keeps
    running for their life, only to launch: with the launcher on it
    announces its `starts_agents` session on its own connection, as a pi
    announces its own.
  - **Stopping**: when the last pi has gone, or the computer left or was
    removed from its account, pircd logs out, so every session ends at
    once. When it restarts (a new build, a signal), or the account folder
    now holds another account, it only closes: the relay keeps the
    sessions ten seconds and holds clients' opens, and the pis, connecting
    to the new pircd, announce them again, so none leaves the list. When
    a pi joins or leaves an account it tells pircd, which looks at the
    folder at once. The list file is written by pircd, or by a pi without
    one.
  - **Channels** (`channel.proto`): one per client, to pircd's instance,
    showing every pi's sessions, each frame naming its pi
    (`SessionFrame.instance_id`). Announcements go to every channel; a
    session's broadcasts only to channels watching it (`Watch`,
    `Unwatch`, at most eight at once, a ninth ending the channel); answers
    to the asker. Sessions with something queued take turns a whole frame
    at a time, so one session's large reply does not hold back another's.
    A request is passed on only while the channel's queue has room for its
    answer (64 held at most). Past about 4 MiB of one session's broadcasts
    queued for a slow client, those not yet started are dropped and the
    client sent `Resync`, to ask its history again; another Resync within
    the next minute waits twice as long, up to a minute. A channel an older
    client opened by a pi's instance (`OpenChannel.requested_instance_id`)
    is scoped to that pi, streams without watches, and closes, as before,
    past 4 MiB queued. A request that names no pi is for the channel's
    scope, else for pircd's own session: an older client never names one,
    and starts agents through it; one for any other session is answered
    SESSION_GONE. A pi connected directly keeps its channels as they were
    before pircd: one queue in the order sent, requests passed on at once,
    closed past 4 MiB queued. `cases/channel/` holds cases clients check
    against.
  - **Launching** (local version 3). Each pi reports to pircd, when it
    connects, what launching beside it needs (`LaunchReport`): its Rex
    block (the server's address, the block's and session's IDs, and the
    session's and tab's labels for words), or herdr's socket and pane, or
    its tmux server socket and pane, one at most, in the place's order;
    the command that runs pi now (the first of the commands above that
    answers), its `PATH` and `SHELL`, its `PI_*` and `PIRC_*` settings,
    `TMUX_TMPDIR`, and `REX_SERVER`. The Rex fields came within version 3,
    as fields a pircd before them ignores: it takes such a pi as in no
    multiplexer, and opens its new agents in the background session, until
    a pi starts the newer pircd. pircd groups pis by Rex server and
    session ID, so that a renamed session stays one group.
    pircd answers `launch` and `check_folder` itself (a folder check reads
    only the file system) and passes `list_past_sessions` to the pi that
    runs the session named, since pi lists past sessions only through a
    running pi; with the launcher on and no pi running, it imports pi's own
    package from the pi command it would launch with and lists through its
    `SessionManager`, or answers that past sessions need a pi running. A
    launch beside a group uses the most recent report of that group; one
    with no group (the `starts_agents` session) the most recent report, or
    the launcher's saved settings, with pircd's clean environment, which
    has no `TMUX` and no `REX_*`, so the background session never opens in
    a tmux or Rex server pircd happened to start from: the Rex server is
    the one the report names (`REX_SERVER`, or the launcher's saved
    one), else Rex's default, found from `HOME` and `XDG_RUNTIME_DIR`. A pi at version 2 or below reports
    nothing and launches beside itself, as without pircd. The same launch
    code runs in pis connected directly while pircd is on.
    - **The `launch` setting** in host.json: `"auto"` (the default),
      `"rex"`, `"tmux"`, `"herdr"`, or a command. `auto` opens beside the
      group in its Rex session, herdr workspace or tmux session, in that
      order; otherwise in a background session `pirc`: in Rex when a Rex
      server answers, as a new tab, the session made if missing and found
      by its label, which Rex shows among its sessions on every device
      connected to that server; else, if tmux is installed, in a window of
      a background tmux session `pirc` on the person's default tmux server
      (`TMUX_TMPDIR` honoured), made if missing, which `tmux attach -t
      pirc` shows, as pircd's log says (tmux expands formats in a window's
      name and its folder, where `#(...)` runs a command: a `#` in either
      is doubled); otherwise it does not launch, and the announcement's
      `launcher_unavailable` says why (start Rex or install tmux, or set
      `launch`), for clients to show "new agent" unavailable with it.
      `"rex"` opens beside the pi's Rex session, else in the background
      Rex session, and otherwise does not launch, saying that no Rex
      server answers; never in tmux. `"tmux"` and `"herdr"` pass Rex by.
    - **Rex before tmux, for the background session**, because Rex keeps
      its sessions across a restart of its server and resumes pi in them
      by itself, where tmux loses them; because its sessions show in Rex's
      app wherever the person connects to that server, where tmux's need
      `tmux attach`; and because a person with a Rex server running has
      chosen it. Only a server that answers counts, asked with autostart
      off: PiRC never starts one, which would hold agents in a server the
      person did not start and no window shows. Whether one answers is
      asked again at each launch, so a launch goes where it says then; for
      the announcement, the answer is kept 30 seconds, asked in the
      background, and a change announced again (the pi's sessions, or
      pircd's own). The command that runs pi has no part in it: a pi
      already in Rex opens beside itself.
    - **A command of the person's own**, its interface fixed: fields may
      be added, never removed or changed; a break is `"v":2`, with v1
      kept. `"launch": {"command": [...], "label": "...", "description":
      "...", "timeout": 5, "requests": ["launch"]}`, or the argv alone. It
      is sent only the requests its setting lists, `launch` alone by
      default, so one written today is never sent a request added later.
      pircd runs it with the request as its first argument and one JSON
      object on standard input, then closes it (a broken pipe is
      ignored): `{"v":1, "cwd", "command", "env", "name", "group"}`, with
      `group` `null` when the client named none, else `{"kind":"rex",
      "server", "session", "sessionId", "block", "window"}`,
      `{"kind":"tmux", "socket", "session", "window"}` or `{"kind":"herdr",
      "socket", "workspace"}`. `env` is what the new pi needs on a bare
      environment: `PATH` and `SHELL` as the reporting pi has them, `HOME`,
      `LANG`, the `PI_*`/`PIRC_*` settings, `REX_SERVER` where the pi
      names one, and `PIRC_LAUNCH`; no `TERM`. The command
      starts `command` in `cwd` with `env` added and exits 0, or not 0
      with one line on standard error, which the clients show; it may
      refuse a folder that way. It runs with pircd's clean environment and
      the reporting pi's `PATH`, in the home folder, in a process group of
      its own, judged by its exit, not its output closing. Exit 126 or 127
      shows as "the launch command could not be run". After `timeout`
      seconds (5 by default) the group gets SIGTERM, SIGKILL a second
      later, and the launch fails. Launches run one at a time. The built-in
      methods go through the same code.
    - **A launch counts** when a session carrying its `launch_id` is
      announced in the account within 30 seconds, wherever that pi
      connects, so a command may start pi in a container or over ssh.
    - **A launch runs once** per client and request ID. pircd keeps each
      launch's answer, and the launches under way, for ten minutes in
      `launches.json` in its state folder: a repeat gets the answer, or
      waits for the launch under way; after a restart of pircd, a launch
      the pircd before began and never answered counts if its pi is
      announced within the 30 seconds, and is otherwise answered that it
      may have started an agent. A launch whose new pi is announced
      already is not run. A pi that has not reported yet launches beside
      itself, and pircd keeps its answer too.
  - **The launcher** (`"launcher": true`). The login item follows
    `"launcher"` in host.json alone, never what a pi's environment says
    of pircd: a pi installs it while the setting is on and removes it
    while it is off (`/pirc launcher off`), under the item's lock
    (`host.json.service.lock`), so that two pis never change it at once.
    With pircd turned off, the item stays and its pircd runs on only to
    launch: it announces the computer's `starts_agents` session, and the
    pis connect directly. One item per account folder,
    named with the same hash as pircd's folders (`dev.pirc.pircd.<id>`, a
    launchd agent; `pirc-pircd-<id>.service`, a systemd user unit),
    passing `PIRC_CONFIG`. It runs `/usr/bin/env node` with the `PATH`
    saved in host.json when the launcher was turned on, so an upgraded
    Node does not stop it. The service manager restarts pircd only after
    a failed exit (`KeepAlive` with `SuccessfulExit` false and
    `ThrottleInterval` 1; `Restart=on-failure`, `RestartSec=1`,
    `StartLimitIntervalSec=0`, and on systemd 254 and later
    `RestartSteps` and `RestartMaxDelaySec`): pircd exits 75 to be started
    again (a newer install, another account) and 0 to stay down (the
    launcher turned off). Stopping it stops only pircd (`KillMode=process`,
    `AbandonProcessGroup`): a tmux server it started, with the agents in
    it, goes on; Rex's server is never pircd's to start. With the setting on, a pi that finds no pircd starts the
    service rather than pircd itself; the service's pircd asks a
    pi-started one to stand down, waits up to 10 seconds for it, and
    otherwise exits 75 to be tried again. `PIRC_SERVICE_MANAGER=none`
    keeps pis away from the service manager (a container with none), and
    pircd is then started by pis as with the launcher off. The launcher's
    pircd never idles out, runs the daily `pi update` when chosen, asks
    npm for a newer release as the launcher pi does, and announces its own
    `starts_agents` session (`pircd-<instance>`, under pircd's instance)
    for clients that list a machine by it. On macOS, replacing the item
    waits for launchd to let go of the old job before loading the new one,
    and tries again a few times; starting it loads an item whose file is
    there but which launchd does not have.
  - **Moving from the launcher before pircd.** Its supervisor never
    reloads its own code, so the new code that does run does the move: a
    pi with pircd on (the `--pirc-launcher` pi included) that finds the
    old item (`dev.pirc.launcher`, `pirc-launcher.service`) installed and
    `launcher.json` beside its own host.json, under the item's lock,
    installs pircd's item with the settings `/pirc launcher on` would save
    from it (keeping the old launcher's choice of updates), then writes
    them into host.json with `"launcher": true`, and removes the old item
    last, closing the old launcher pi's window (`=pirc:=launcher`), so
    older apps never see two launchers. An install that fails leaves the
    old launcher as it was.
  - **host.json written by several processes**: each write rereads the
    file, changes its own keys and replaces it by rename, under a lock
    (`host.json.lock`) made and cleared as `start.lock` is, held for that
    alone, never across a service manager's commands. pircd waits for it
    without holding up its pis. The writes pis made before pircd (the
    relay, a removal) go ahead without it when it cannot be taken.
  - **On a self-hosted relay** pircd runs only with the launcher on, and
    only to offer the `starts_agents` session; the pis keep their own
    connections and launch beside themselves with the same launch code
    and setting.
  - `/pirc status` shows it; `/pirc pircd restart` replaces it with one
    from this pi's own install (with the launcher on, by reinstalling and
    restarting its item).
- How a client shows **one session open in two pi processes**. pi has no lock
  on session files. Run: two processes appending to one file
  leave it valid line by line, but each writes its own branch from the same
  parent and sees only its own; reopening the file follows the branch written
  last, and the other survives only as a side branch in pi's tree. PiRC shows
  them as two live entries (distinct instance IDs, same session ID), marked
  as open twice; prompting either is allowed.

## 5. Registration and trust

The model comes in two stages.

- **Self-hosted relay, first.** Open source; a person (or a team) runs their
  own relay, on a private network such as WireGuard or Tailscale or on a
  server of their own. **One relay is one account.** Clients and hosts each
  register with the relay once, each with its own key, and every registered
  client sees every session on every registered host. There are no other
  tenants.
- **Hosted relay, later.** A relay offered to others (possibly at pirc.dev)
  holds many accounts. It brings multi-tenancy, end-to-end encryption and
  device-signed registration (below), none of which the first version needs.

The questions, as settled:

1. **What the relay may see.** First version: **payloads in plaintext**. The
   protocol keeps a routing envelope (account, host, session ID, instance ID, frame type,
   size) apart from the payload from the start, and **the relay never reads
   or logs payloads**: a hard rule of its code, so no relay feature comes to
   depend on plaintext and no debug log holds a prompt. What the relay needs
   for the session list (names, folders, models) travels as payload: the host
   publishes an opaque announcement per session, and the relay stores the
   latest one and replays it to clients without reading it, so a hosted relay
   will not see session names either. End-to-end encryption between client and
   host arrives with the hosted relay, as `docs/e2e.md` decides: a Noise
   channel between each client and each pi process, announcements sealed to
   each client, and an account whose list only the account's phone can
   change.

   **Transport security**: TLS is the relay's default. Plain `ws://` is an
   explicit relay setting, for networks that already encrypt (WireGuard,
   Tailscale), so they need no second layer. Plaintext is not limited to
   private addresses: the explicit setting is enough.

   Reasons: on a relay you run yourself the operator is you, so end-to-end
   encryption protects little there; and users of overlay networks want no
   second layer of encryption. A self-hosted relay on a rented server
   reached over the internet is still covered by TLS.
2. **What an account is.** On a self-hosted relay, the relay itself: its list
   of registered client and host keys. **The relay approves registrations**
   and hosts trust its list. That is sound only because the relay is the
   person's own. On a hosted relay, the relay must not be able to add keys to
   an account (it could add its own and read everything once payloads are
   encrypted), so there the account becomes a **device-signed list**: a short
   list of device keys with a counter, each version signed by the account's
   phone; the relay stores and serves it but cannot forge it (`docs/e2e.md`,
   section 3).
3. **How a host enrols.** Either way works:
   - **With a token.** The relay operator issues a one-time token (a relay
     command), and the host's extension is configured with the relay URL and
     that token on first run, then authenticates with its own key.
   - **By approval.** The extension is configured with the relay URL only.
     It logs in with its key and no token; once the challenge proves it
     holds the key, the relay records a request (the key, the label and
     software it gave, the address it came from, below) and answers
     `APPROVAL_PENDING`. The host asks again every 10 seconds, its footer
     reading "awaiting approval". The operator lists the requests
     (`pirc-relay pending`) and approves one by its key
     (`pirc-relay approve <key>`, at least 16 characters of it) or
     rejects it; the host's next attempt logs in.

   Enrolment decides which account a host belongs to, and so whose clients
   show its sessions and send it prompts; host keys already stop one host
   passing for another. A token proves that by having been delivered to the
   host; approval proves it by the operator comparing the key in the
   request with the one the host shows (`/pirc status`). The label proves
   nothing: it is whatever the host claims. Only hosts can ask: a client
   without a token is refused as before.

   **Reusable client tokens**: `add-client --reusable`, from
   the relay's command only, gives a token that up to `--max-uses` apps
   (20 by default) can join with until it expires, each registered as its
   label with a number (`reviewers-1`, `reviewers-2`, numbered on past any
   key so labelled already), and `pirc-relay revoke <label>` ends it,
   leaving the apps it let in to be removed by those labels, after it. It
   exists for store review, which wants sign-in details that are
   "reusable" and work at any time, for several reviewers and devices:
   each store gets a link of its own, so that what each store's reviewers
   did can be told apart, and one revoked alone if abused. A label is
   needed, and no other live token may share it, since it is how the
   token is named. Tokens a client asks for (5.3, the web app's "Add an
   app") stay one-time. Every app such a token lets in is a full client,
   which on an ordinary relay could approve a computer of its own; so a
   relay can be **closed to hosts** (`--closed-to-hosts`): none asks for
   approval, and clients get no host tokens, leaving the operator's
   `add-host` the only way in for a computer. A relay whose links are
   given to strangers, such as one for store review, is closed so.

   Anyone who can reach the relay can make a request, so they are bounded:
   16 at once (more are refused with `RATE_LIMITED`; a token still
   enrols), each dropped a day after its host last asked, rewritten at most
   once a minute however often the host asks, and logged once. A flood of
   requests can therefore crowd out a real one, but not grow the registry
   or the log, and the token path stays open. Rejecting drops the request;
   a host that keeps connecting asks again, and so does a host whose key was
   removed, which is acceptable since a key costs nothing to make, so a
   block list would stop nobody. (The extension stops asking once its key
   is removed; below.)

   **The address** a request records, and the relay logs, is the
   connection's own. A TCP router the operator listed
   (`PIRC_RELAY_PROXY_PROTOCOL_FROM`), one that passes TLS through
   unopened, must open each connection with a PROXY protocol v2 header,
   and the client's address in it stands as the connection's; a header
   from anyone unlisted closes the connection. Behind a proxy the
   operator listed (`PIRC_RELAY_TRUSTED_PROXIES`) it is
   the rightmost `X-Forwarded-For` entry that is not itself a listed proxy,
   shown as "<client> via <proxy>". The caps per address count an IPv6
   address by its /64, which one network holds whole. Entries further left were written by
   the client, and a header from anyone unlisted is ignored: trusted from
   any source, the header would let any peer that reaches the relay
   directly, or on the same private network as its proxy, claim any
   address. The list is empty by default. The address decides nothing,
   since approval goes by key; it only helps the operator recognise a
   request.

   Reasons: enrolling becomes "install, then approve" rather than carrying a
   token to the host, which suits section 5.7's "must be easy", and the
   relay half (pending keys, their limits, the protocol's answer) is what
   approval on a client needs too.

   **Approval on the client.** Any
   registered client may list the hosts waiting, and approve or reject
   one, as the relay's command does: one relay is one account, and a
   client can already run anything on every host (section 6), so a
   narrower right to approve would protect nothing. In the relay's
   protocol, a client watches the list (`WatchPendingHosts`), which the
   relay sends at once and again whenever it changes, found on its
   rereading of the registry every second, so a request expiring or
   decided on the command line is sent too; it approves, under a label of
   its own or the one the host gave, or rejects, by the whole key
   (`ApproveHost`, `RejectHost`), answered with the request's ID
   (`HostDecided`, or `Error`); the relay logs who decided. The web app
   shows each waiting host above the session list ("<label> asks to
   join") and, in a sheet, its whole key beside a word to compare it with
   `/pirc status` on that machine, the address and software it came with,
   and a name for it. With the hosted relay,
   accepting a host becomes the account's phone signing the next version
   of the device list with the host's keys in it (`docs/e2e.md`).

   **Managing devices on the client.** Any registered client may also rename, remove and invite devices, hosts and
   clients alike, for the same reason: a client that can already run
   anything on every host gains nothing it could not get by other means.
   All of it is in the relay's protocol,
   beside approval, so that the mobile app gets it as the web app does;
   the relay logs which client did each.
   - **The list.** A client watches the registered keys (`WatchKeys`): each
     key's role, label, when it was added, whether it is connected and,
     for a client, whether it is registered for push and has a read-only
     key (section 7), sent
     at once and again whenever it changes, as the waiting hosts are.
     Without it a client would see a host only through its sessions, so
     one offline or with none could be neither renamed nor removed. The
     web app shows them as two sections of Settings, Hosts and Clients,
     each online or not, its own server first among the clients as "This
     web app"; the hosts waiting to join stay
     above the session list, where they are noticed.
   - **Renaming** (`RenameKey`, by the whole key, a label of at most 128
     bytes; `pirc-relay label KEY-PREFIX NAME` on the command line). The
     label changed is the relay's, which clients show; the host's own is
     only what it asks with. The relay takes a host's label when it logs
     in, so on rereading the registry it updates connected hosts and sends
     their live sessions again (`SessionUpdated`) under the new name.
   - **Removing** (`RemoveKey`, by the whole key), as `pirc-relay remove`
     does: the key's connections close at once (section 5.5). The relay
     refuses to remove the key that asks, so that a client cannot cut
     itself off; the web app's server holds one key for every browser,
     which this protects too. A host removed while its pi runs would ask
     to join again within seconds, so the extension stops asking once the
     relay closes it as revoked, its footer saying it was removed, until
     `/pirc enrol` is run there again. The relay closes a removed key's
     connections with WebSocket status 1008 and the reason "key
     revoked", which the shared relay connection takes as final for any
     peer; the extension also records the removal in its configuration
     file, so that a pi started later does not ask either. An extension
     older than this asks to join again. The web app's sheet for a device
     offers removal below renaming, but not for its own server, and asks
     first, saying what removing does.
   - **Tokens** (`IssueToken`: role, label, lifetime; answered with the
     token once, the relay keeping only its hash as now). A client's token
     is shown as a link and QR code carrying the relay's URL and the token,
     valid for 15 minutes as the command's are by default; the mobile app
     joins by scanning it from another client (section 5.4). A host's is
     shown as the `/pirc enrol <relay-url> <token>` line to copy, for a
     machine where nobody will compare keys. A client never stores a
     token it was given. `IssueToken` takes a lifetime
     of at most 24 hours, 15 minutes when unset, and is answered by
     `TokenIssued` with the token and when it expires. The link is
     `pirc://join?relay=<relay-url>&token=<token>`, both URL-encoded: a
     scheme of the app's own works for any
     self-hosted relay with no domain to set up, and once the app is
     installed a phone's camera opens it there; without the app, scanning
     it does nothing. The relay URL given is the one the web app's server
     reaches the relay by, which must therefore be one the new device
     can reach too. The web app's "Add a host" and "Add an app" sheets,
     below each section, ask an optional name, then show the line or
     the QR code and link once, with when it expires.

     On the command line too, for a self-hoster's first
     phone, which has no other client to invite it: `pirc-relay
     add-client --url <relay-url>` (or `PIRC_RELAY_URL`) prints the same
     link on stdout, and on stderr its QR code, drawn in Unicode half
     blocks, black on white from the 256-colour palette's fixed cube so
     that a camera reads it on a dark terminal, with the standard's quiet
     zone, then when it expires; `add-host --url` prints the `/pirc enrol`
     line. Without `--url` both print the token alone, since
     scripts and tests read it so. The code is rsc.io/qr's (BSD-3-Clause),
     at level M; it always uses mask 0, as do the terminal QR codes of
     qrterminal and whatsmeow, which phones read.

     Opened from outside the app: both apps register
     the `pirc` scheme (Android's intent filter for `pirc://join`, iOS's
     URL type), so the phone's camera, or a link tapped elsewhere, opens
     the app with it. It lands on the join screen asking "Join this
     relay?", naming the relay's host, with Join and Cancel, as an invite
     link to a group does in a messaging app, and joins only when the
     person taps Join, so that no page or app can join the phone to a
     relay of its choosing; Cancel (or Android's back) leaves the join
     screen as it is. At first the link was put in the field as if
     pasted, with "Join with the link" under it, which read as a link
     that had not worked. On a phone that has joined already, the app
     says so and changes nothing, since it joins one relay. A link opened
     while the app runs replaces the one asked about. Flutter's own deep linking
     is off, and the app keeps the link nowhere (Android keeps the
     intent that started the app with its task in Recents, readable by
     the system only); its saved state marks the link the app was started
     with as offered, since an activity made again after its process went
     gets that link again, and a link that comes before the app asks is
     held for it, the newest winning.

     Following the relay to a new address: the phone's keys and chats
     are kept under the relay's address, and a second join link is
     refused while joined, so without this a moved relay would leave
     reinstalling as the only way out (section 5.5). Settings shows the relay's
     address, and "Change address" takes a new one, checked as a join
     link's is. The phone logs in there with the main key it has, no
     token; only once the relay answers it as one of its own (a ready
     login, which another relay, not knowing the key, refuses) are both
     keys kept under the new address, the address saved, and the old
     keys dropped. Otherwise it says why and connects to the old address
     again. The protocol is unchanged.

     Leaving the relay (the relay's half is `LeaveRelay`, from relay
     0.3.12): Settings' "Leave this relay" asks first,
     saying plainly when the relay lists this phone as its only app,
     since after it leaves only `pirc-relay add-client` lets anyone back
     in. The relay's KeyChanged, or its closing with 1000 "left", is the
     phone's cue to drop what `_removed` drops (keys, kept chats, drafts,
     the address) and go back to joining. When the relay cannot be asked
     (unreachable, no answer in 10 seconds, or a relay before 0.3.12,
     which answers the unknown frame with INVALID and no request id), the
     app asks again whether to leave this phone only, saying that its
     entry stays on the relay's list until another client or `pirc-relay
     remove` takes it off; nothing is left half done without that tap. A
     join link to another relay, opened while joined, offers "Leave … and
     join this one?": the leave, then the join with the link at once,
     that tap being the yes to both; a failure (the relay out of reach)
     is said on the join screen's question, to try again. A link to the
     same relay is refused.

   With the hosted relay, adding and removing become versions of the device
   list that the account's phone signs, and names are sealed by it.
4. **How a client joins.** The relay issues a one-time registration link or
   code, asked for on the command line or by another client (section 5.3);
   the client registers its own key with it.
5. **Revocation.** The relay operator, or any client but the one removed
   (section 5.3), removes a key from the relay's list; the relay refuses
   its connections and drops it from routing.

   **Leaving, and a relay that moves** (from 0.3.12). The relay refuses a
   client removing its own key, and the app refuses a second join link
   while joined. Each is sound alone, but together they would leave a
   phone whose relay moved no way to follow it but reinstalling the app.
   So:
   - A client may leave: `LeaveRelay`, a message of its own, takes the
     key that sends it off the registry, with its read-only key and its
     push registration. The relay answers it, then closes that connection
     with 1000 "left", and the key's other connections as revoked. It is
     not a field on `RemoveKey`, which still refuses the key that asks:
     the web app's server holds one key for every browser, and it never
     sends `LeaveRelay` (no route leads to it, tested in
     `web/test/server.test.ts`). It has no recorded exchange in `cases/`:
     those are played by `web/core`, which must not send it.
   - A host follows the relay by `/pirc enrol <url>`, as before; the web
     app's server by `pirc-web enrol <url>` with no token, which saves the
     address once the relay lets its key in.
   - The app has Settings → Relay → Change address and Leave this relay,
     as section 5.3 says.
   - An end-to-end test moves the relay to another port, and pi and the
     web app follow it (`web/test/e2e.ts`).
   A decision that ties a device to some state (a relay, a
   key, an address) also says how a person changes it, undoes it, or
   leaves.
6. **One person or several.** One account per relay; anyone registered sees
   everything. Several accounts, and any sharing or permissions, come with the
   hosted relay.
7. **Self-hosting** is the primary way to run PiRC and must be easy: a relay
   running with TLS in minutes, and the extension installed as a pi package. A
   hosted relay is a later product, not part of the first version.

## 6. Security

- **A client can run anything on every host.** A prompt reaches an agent with
  tools that run with the user's permissions. Registering a client is granting
  a shell on every registered host; a lost phone is a lost shell until it is
  revoked.
- **A self-hosted relay is trusted completely** in the first version: whoever
  controls it can read every session and add keys. That is acceptable only
  because it is the person's own (section 5).
- **Keys** live at configured paths, never in a particular installation's
  secret store; the relay's key registry is a file to back up.
- **No payload logging** on the relay.
- **The web app's server** holds one client key for every browser,
  and reads every payload. A browser gets in only by a passkey, made through
  a one-time link from the server's command line and asked for again after
  30 minutes idle; every request and stream checks the session cookie and
  the `Origin` (`docs/web.md`).
- **Push for the mobile app** (section 12, step 13):
  the publisher's push gateway, a third party even to a self-hosted relay,
  learns which relay woke which phone and when, and nothing about
  sessions. The relay holds each phone's push handle, so whoever controls
  it can wake that phone, but only with the fixed text. A phone logs in
  while locked to fetch the session list, with a second key that the
  relay allows nothing else; its main key is
  released only after Face ID or the device's PIN.
- **Accepted**: a session reference can collide with one under a forged
  short host key, but it still reaches only the real session.
- **Open**: a cap on connections per key; marking a removed host that asks
  to join again; checking a key file's mode when it is loaded.

## 7. Protocol

**Transport: WebSocket.** Every pi process and every client dials out to the
relay, so nothing listens on hosts or phones and NAT does not matter;
`wss://` by default, `ws://` when the relay is set for plaintext (section
5.1). It works in browsers (the later web client), on iOS, Android and Dart.
Rejected: gRPC streaming
(awkward in browsers, HTTP/2 not needed), WebTransport or QUIC (immature on
iOS), MQTT (a broker to run).

**Schema and encoding: Protocol Buffers**, one message per binary WebSocket
frame, not gRPC. One `.proto` definition; Go (relay), TypeScript (extension,
relay client, web app) and the mobile app's language are generated from it with the Buf
toolchain: `buf generate`, and `buf lint` and `buf breaking` in CI, since
self-hosters will run mixed versions. Protocol Buffers' standard JSON form is
used for logging and replay in development. The envelope is its own message
with the payload as `bytes`: the relay decodes only the envelope and its
control frames and passes payloads through, so end-to-end encryption later
changes nothing for it. Libraries as chosen: Go
`google.golang.org/protobuf` v1.36.12, TypeScript `@bufbuild/protobuf` and
`protoc-gen-es` 2.16.0, Dart `protobuf` 6.1.0 and `protoc_plugin` 25.1.0, Buf
CLI 1.74.0.

Alternatives considered:

- **FlatBuffers**: official Go, TypeScript and Dart support; its zero-copy
  reads buy nothing for frames of a few kilobytes, at the cost of builder APIs
  and weaker JSON debugging.
- **Cap'n Proto**: good in Go, but patchy in TypeScript and essentially absent
  in Dart.
- **MessagePack, CBOR**: schemaless; typed code would need a second schema
  language and its generators, weakest in Dart.
- **JSON with JSON Schema or TypeSpec**: easiest in TypeScript, but Dart only
  through third-party generators and TypeSpec has no Dart emitter.
- **Avro, Thrift, Bebop, SBE**: weak or no Dart support, fading or niche.

Message groups:

- **Envelope**: account, host, session ID, instance ID, frame type, size,
  and whether an announcement is one to push for; everything else is
  payload (section 5.1, section 12, step 13). The last is
  `SessionAnnounce`'s `push`: the host sets it when
  the announcement's notice (section 4) is one it has not yet sent with
  `push`, marking it sent only once the frame has gone out, so that a
  notice raised while the relay was out of reach is pushed with the first
  announcement after reconnecting, and a repeat of the same notice is not.
  The relay never passes it on to clients.
- **Push registration** (section 12, step 13): a client
  registers with `RegisterPush`, giving the push gateway's handle for its
  phone, at most 1 KiB and opaque to the relay, and unregisters with
  `UnregisterPush`; each is answered by `PushChanged`, or an `Error` with
  the request ID (`INVALID` for no handle or one too long,
  `PERMISSION_DENIED` from a host). One registration per client key:
  registering again replaces it. It is stored with the key in the
  registry, so a restart keeps it and removing the key deletes it; the
  registered keys list says which clients are registered (section 5.3),
  but no client is sent a handle, and the relay logs a registration by
  the key's label, without the handle. `pirc-relay list` shows it too.
  Every client is treated alike: the web app's server, which notifies its
  browsers itself, never registers.
- **Live Activity** (section 12, step 13): beside the wake, a client may
  show a running session on the phone's lock screen and in the Dynamic
  Island. It registers the activity's push handle for one session with
  `RegisterActivity` and removes it with `UnregisterActivity`; each is
  answered by `ActivityChanged`, or an `Error` with the request ID
  (`INVALID` for no handle or one too long, `SESSION_NOT_FOUND` for a
  session that is not live, `PERMISSION_DENIED` from a host). The handle
  belongs to the session, is held only in memory, never in the registry,
  and dies with the session, since an activity belongs to a running
  session and not to a key; registering again replaces it. The session's
  host sends its state with `ActivityUpdate`, a status and a detail of at
  most 64 and 512 bytes, and the relay ends the activity when the session
  ends. The relay passes the content to the push gateway and the gateway
  to Apple without reading either, as the relay does not read a payload,
  so the content's shape is a contract between the extension and the app
  alone; a handle the gateway no longer knows is dropped, as a wake
  handle is (`docs/gateway.md`).
- **The read-only key** (section 12, step 13): a client,
  under its own key, registers a second key with `RegisterReadKey`,
  answered by `KeyChanged`; one per client, registering another replacing
  it and closing the old one's connections as revoked. It logs in as a
  client with no token, and `Welcome` says `read_only`; it may then send
  only `SubscribeSessions`, everything else refused `PERMISSION_DENIED`
  with the connection left open. It is stored with its client in the
  registry and goes with it. Nothing proves the client holds it, so it may
  be no other registered key, either way round: `RegisterReadKey` is
  refused `INVALID` for any client's or host's own key or another client's
  read-only key, and a read-only key is refused `PERMISSION_DENIED` when it
  logs in with a token or as a host, and is never approved; otherwise a
  login with it would be ambiguous. The registered keys list does not show
  it apart and does not count it as its client online, but says that the
  client has one (`read_key`); `pirc-relay list` shows it in a READ
  column.
- **Handshake**: protocol version on every connection, from extension and
  client; self-hosters will run mixed versions.
- **Session lifecycle and presence**: announced (with the session it replaced,
  if any), ended, renamed; host and session online state; the per-session
  announcement the relay replays.
- **Conversation**: history on attach, then streaming of assistant text,
  thinking, tool calls and results, with a tool's images; user prompts with
  images. A tool's images are shrunk by pi's own resizing to at most 2000 px
  a side and 2 MiB, and to their share of a frame, the result waiting up to
  five seconds for it; one not shrunk goes as a placeholder
  (`toolimages.ts`). A turn ID shared
  by live streaming and replayed history, so a client can join the two; a
  per-session sequence number, so a reconnecting client detects gaps.
  History from an entry: a client that has a chat
  already, a phone's kept one or one caught up after a gap or a
  reconnect, gives its last saved item's entry ID (`HistoryRequest`'s
  `after_entry_id`; a chat item's own ID is not always it, its `entryId`
  is), and the extension answers with only the items after that entry's,
  `History.from_entry` set: the client keeps its chat up to that entry and
  appends them, dropping what it had after it (items not yet saved).
  When the entry is not on the session's branch (it moved in its tree),
  more than `limit` items follow it, or they do not fit one message, the
  answer is the usual last `limit` items, which replace the chat. Entry
  IDs rather than sequence numbers, which start again with a new pi
  process. `web/core` asks so whenever its chat has a saved item
  (`cases/exchanges/history-after.json`).
- **Actions**: requests with IDs and idempotency, so a retry after a reconnect
  never sends a prompt twice. Most of pi's calls return nothing (section 8), so
  a reply means "confirmed by the corresponding pi event", with a timeout.
  A prompt to an idle session is accepted once pi echoes it or starts its run,
  and answered `TIMEOUT` after 30 seconds without either; a prompt sent
  mid-run (queued by pi), an abort or an extension command is accepted once
  handed to pi, and a prompt sent while pi compacts is accepted at once and
  held by the extension until the compaction ends (section 8). A repeat of a request whose answer was an error after which
  nothing ran (`BUSY`, `TIMEOUT`, `PI_FAILED`, `INVALID`, `SESSION_GONE`) is
  run again rather than answered from the cache.
  The actions besides prompt and abort (step 8): list models, set the model,
  set the thinking level, compact, new session, fork, clone, list past
  sessions, resume, reload, move in the session tree, list its branches,
  rename, stats (cost and context use) and list commands. The session's
  cost and context use are also in its announcement (for the session
  list, `web.md` section 5), sent again after each of pi's
  messages (a run's every step) and on a move in the session tree, which
  costs a few hundred bytes to every client subscribed to the relay each
  time, less than the reply's own deltas; Stats keeps the token counts,
  which only the chat shows. A change is broadcast as an event before
  its `Accepted`, so the asker sees the new state by the time it learns of
  success, including a level pi clamped; a question is answered with its
  answer (`Models`, `Stats`, `Commands`). Compact is answered when the
  compaction ends, and the announcement shows the session compacting
  meanwhile (an abort stops it); a new session is answered by the old session as pi commits to
  it, before that session ends. Compact and new session are refused
  `BUSY` while the agent works, since pi would abort the turn, and while
  pi compacts or the session is being replaced; the extension marks the
  session compacting or being replaced when it takes the request, since
  pi's own hooks come later and a second request could slip in between.
  pi's built-in commands and PiRC's own (`/pirc`, `/pirc:new`) are refused
  as prompt text: the first would reach the model as text, the second
  would let a client re-point the host or bypass those checks.
- **Requests a session takes**: each host updates its extension when the
  person running it chooses, so a client may meet an extension that does
  not know a request; such a request would be answered with no request
  ID, and the client would wait 45 seconds for a `TIMEOUT` that misleads.
  So the announcement lists the requests the
  session takes, by their field names in `SessionMessage`, built from the
  extension's own table of them, so the list cannot drift from the code;
  a client refuses at once, `INVALID`, one the session does not list, and
  can leave out an action it does not offer. An announcement without the
  list is from an older extension, and a client sends as it did before.
  And every request carries its ID twice, in its body and beside it,
  where an extension that finds no body it knows still reads it, and
  answers `INVALID` with it.
- **Errors**: a fixed taxonomy, timeouts included.
- **Limits**: a maximum frame size; images travel inline.

**`v1alpha2`, the hosted relay's** (`docs/e2e.md`):
`proto/pirc/v1alpha2`, with the relay's frames in `relay.proto`; what
devices sign and seal for each other gets a file of its own with step 14,
stage 5's part 3. `session.proto`
stays `v1alpha1`: what changes is how its bytes travel, inside each
client's Noise channel. The registration frames of `v1alpha1`
(`ApproveHost`, `RenameKey`, `RemoveKey`, `IssueToken`, `RegisterReadKey`)
have no counterpart; the list, the join and sign-up take their place.
A self-hosted relay speaks only `v1alpha1`, a hosted one only
`v1alpha2`. Until the first public release of the hosted relay (step 14,
stage 7), `v1alpha2` may change incompatibly, as `v1alpha1` may.

### The session model

`pirc.v2alpha1` (`proto/pirc/v2alpha1/session.proto`) describes a coding
agent's session whatever the agent, so that a later agent needs only its
adapter: no change to the clients, the relay or pircd.

- **State from events.** A session's state (`SessionState`) is what its
  events give, applied in order: its conversation as items upserted whole
  by id, streamed text appended, and the list cut back (`Truncate`) or
  replaced (`Replace`) when the agent rewinds, compacts or moves in its
  tree; everything else (info, settings, queue, actions, panels, children,
  commands, usage) small and replaced whole. Item ids are the agent's own,
  so they survive a restart of pircd. `cases/v2alpha1/session/` holds what
  every implementation must give.
- **The agent's terms.** Options, settings and commands are the agent's
  own, as it words them; a setting says whether it is the session's or the
  agent's saved default for new sessions, and a client never changes a
  saved default without saying so. What only the person at the computer
  can do (Claude Code's plan approval, its permission mode outside a
  prompt) is marked `at_computer`: shown, not offered.
- **Open values.** Kinds, states and outcomes that may grow are numbers,
  not enums, as in `account.proto`; an item or request of a kind a client
  does not know carries a title and text to show instead.
- **Children.** Subagents, teammates and background shells are children
  of the session, with their own state, stop and messages; a subagent's
  items carry its id.
- **Adapters.** Version 4 of the local link (`local.proto`) carries the
  model: a manifest naming the agent and how to launch it, each session
  whole when the adapter connects, then its events, and clients' commands
  with their replies.
- **The web client.** On a channel whose computer serves the model, the
  web app holds each session's state itself (`web/core/hosted/model.ts`)
  and runs pircd's derivation in the browser, so today's views and
  requests work unchanged while the session's own parts are read from the
  state (`web/core/model.ts`): the agent and its words, why it waits or
  stopped, its requests in its terms, its settings, actions, limits,
  children, queue and notices, and its tool calls as it describes them.
  What today's protocol cannot say (a setting, an action, a child's stop
  or message, a queued message's change, a form with a secret field, a
  launch of another agent) goes as the model's own command, under a fresh
  idempotency key. A secret is sent once and dropped from the page; it is
  never carried as today's answer. A request closed other than by this
  device's answer is told in a line above the box for a short while, as
  the state keeps only open requests. A setting the agent takes only at
  the computer, and an action not available now, is shown with why, not
  offered. Settings shown are the session's own; the agent's saved
  defaults are not changed from the page.

## 8. What pi allows

Verified against pi 1.0.0 (`@earendil-works/pi-coding-agent`); the behaviour
marked *run* was observed with a probe extension in an interactive pi. `pi` is the extension API object, `ctx` the context passed to
event handlers; neither may be used after its session is replaced.

| Feature | How |
|---|---|
| Switch model | `pi.setModel()`: `false` without credentials for the provider, otherwise records a model change in the session file (so resuming the session restores it) and fires `model_select`; it never changes the default for new sessions, which only pi's `/model` picker does (`setModel(model, { persist: true })`, not offered to extensions). It also re-applies the thinking level for the new model. Models from `ctx.modelRegistry.getAvailable()` (those with credentials) |
| Thinking level | `pi.setThinkingLevel()`, `pi.getThinkingLevel()`; levels `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. pi clamps the level to what the model supports (upward first; a model without reasoning allows only `off`) and fires `thinking_level_select` only when the level in effect changes |
| Rename | `pi.setSessionName()`, `pi.getSessionName()`, `session_info_changed` |
| Compact | `ctx.compact({ onComplete, onError })`. It aborts a running turn first, then fails with "Nothing to compact" or "Already compacted" when there is nothing to do |
| Context use | `ctx.getContextUsage()` |
| Cost | summed by PiRC from the session's entries as pi's own `getSessionStats()` does (assistant messages, tool results, compaction and branch summaries, usage entries), which extensions cannot call |
| Send a prompt, steer, follow up | `pi.sendUserMessage()`; always pass `deliverAs`: *run*, text sent without it while the agent is streaming is dropped without an error reaching the caller |
| Extension commands, skills, prompt templates | `pi.getCommands()` lists them (no built-ins); `pi.sendUserMessage(text, { expandPromptTemplates: true })` runs them. The option defaults to `false` |
| Abort | `ctx.abort()` |
| Streaming | events `agent_start/end`, `turn_start/end`, `message_start/update/end`, `tool_execution_start/update/end` |
| New session, fork, resume, tree, reload | **command handlers only** (below) |

**Session control is command-only.** `newSession()`, `fork()`,
`switchSession()`, `navigateTree()` and `reload()` exist only on the context pi passes to a
registered command's handler ("command-only because calling them from
lifecycle handlers can deadlock the runtime", `docs/extensions.md`). A remote
request arrives in a socket callback, where they are unavailable. PiRC
therefore registers internal commands (for example `/pirc:new`) and dispatches
them with `pi.sendUserMessage("/pirc:new", { expandPromptTemplates: true })`,
which pi routes to the command before any turn. Remote Pi's extension met the
same limits. *Run*:

- Dispatch from a socket callback works, idle or while the agent is streaming;
  command names may contain `:`. The command does not appear in the
  transcript.
- `sendUserMessage` resolves once the command is dispatched, before the
  replacement finishes, so completion is confirmed by `session_start`.
- A replacement runs: `session_shutdown` (`reason`, `targetSessionFile`), the
  extension's factory again in the same module, `session_start` (`reason`
  `new`, `resume` or `fork`, `previousSessionFile`), then `withSession`. The
  old `pi` and `ctx` throw "stale after session replacement" from
  `withSession` on. So the extension keeps its relay connection in module
  scope, opened on the first `session_start`, and rebinds it to the newest
  `pi` and `ctx` on every `session_start`.
- A replacement while the agent is streaming aborts the turn in progress.
- **pi exits on any error an extension's `fork()` meets**: its interactive
  mode treats one as fatal ("Failed to fork session: ...") even when the
  handler catches it (*run*), whereas an ordinary error thrown by
  a command handler does not. pi 1.0.0's fork throws for an unknown entry,
  for a fork before anything but a user message, and for a session not
  written to disk yet (pi writes the file with the first reply; a new
  session has entries, its model and thinking level, but no file). PiRC
  checks all three before calling it (`forkProblem`); what it cannot check
  (another extension's `session_before_fork` throwing, a failed write)
  remains.
- **The same holds for `switchSession()`** (`/resume`), but for one error:
  a session whose folder no longer exists makes pi ask at its terminal
  which folder to use instead. PiRC takes only a session pi lists, and
  refuses one whose folder is gone (`resumeProblem`). Read from pi 1.0.0's
  code, not run: a folder pi does not trust yet, holding project resources,
  makes pi ask at its terminal whether to trust it, so a client's resume
  there waits for someone at the terminal and is answered `TIMEOUT`.
- **pi gives extensions no way to list saved sessions.** `SessionManager`
  has static `list` and `listAll`, which `/resume` uses, but the extension
  cannot import pi's code: pi's loader runs only `loader.js`, which imports
  the bundle through Node, where pi's package does not resolve. The context's
  session manager is a `SessionManager`, so the extension calls them through
  its class (`ctx.sessionManager.constructor`), and answers `PI_FAILED` if a
  pi lacks them (*run*, pi 1.0.0).
- **A client's files.** pi's prompts take only text and images, so a
  file sent with a prompt (`Prompt.attachments`) reaches pi as a path,
  and pi reads it with its own tools. The bytes come first, in
  `AttachmentChunk`s that no frame outgrows, in order; the extension
  writes them straight to a file in a directory of the session's own,
  under `<tmpdir>/pirc-attachments-<uid>/`, which must be the user's and
  closed to others (0700, files 0600), outside any repository. The file
  keeps its name, without a directory. The prompt's text then ends with a
  line per file, `[pirc attachment] <path> (<type>, <n> bytes)`, which
  History reads back as `UserMessage.attachments` (name, type and size,
  never the bytes) and leaves out of the text. One client's files on
  their way to a session come to 10 MiB at most: the piece that crosses
  that fails its file, and a prompt naming a file that failed, is missing
  or came short is refused INVALID with why. A file with no piece or
  prompt for two minutes is dropped. A piece at offset 0 starts its file
  afresh; a retry that names a file the session saved already, with no
  pieces, gets that file. A session's files go when it ends, and any a
  day old when the extension starts (`attachments.ts`). Clients send
  files only to a session whose requests include `attachment_chunk`.
- **A client's images in pi's own chat.** pi's terminal draws only the
  text of a user message (`getUserMessageText` keeps its text parts), and
  images only in tool results, so a photo sent from a phone would show
  nowhere at pi's terminal.
  After a client's prompt with images, the extension appends a custom
  entry, `pirc:photos`, naming the user message's entry, and draws it with
  its own renderer (`registerEntryRenderer`, `photos.ts`). The renderer
  reads the images from that message, so nothing is stored twice, and
  draws each with pi-tui's `Image`, as pi draws a tool's images: where the
  terminal shows none (in tmux, in a terminal pi does not know), that is
  pi-tui's own line, `[Image: [image/jpeg] 1200x1200]`, and so it is with
  pi's `terminal.showImages` off; the width is `terminal.imageWidthCells`
  (both from `pi.getSettings()`). Images typed at pi's terminal are left as
  pi shows them. Custom entries never reach the model
  (`sessionEntryToContextMessages` gives none for them, pi 1.0.0 and
  1.3.0), nor clients: History, the session tree and turn IDs read only
  messages, compactions and branch summaries, though a prompt stopped
  before its reply leaves the entry at the end of its branch, so a branch's
  `leaf_id` can be one, which `NavigateTree` takes. pi's `/tree` hides
  them by default. *Run*: in Ghostty the photo shows
  right after its message, live and on resume (pi 1.0.0 and 1.3.0 from
  source, 1.0.0 from the published package); in tmux, pi-tui's line, also
  after `/reload` and `/pirc:clone` (both versions, from the package). Under herdr 0.9.3 in Ghostty it shows too: herdr sets
  `TERM_PROGRAM=herdr`, which pi does not know, but its panes inherit
  `GHOSTTY_RESOURCES_DIR` from the terminal that started herdr's server,
  and pi takes kitty's protocol from that. A herdr server started
  otherwise needs `PI_IMAGE_PROTOCOL=kitty` in pi's environment, with which
  it showed as well.
- **pi saves a message only after the extensions' `message_end`
  handlers** have run (`_emitExtensionEvent`, then `appendMessage`). An
  entry appended from that handler is saved before the message, and on
  resume pi draws it above. The photo entry is appended once the message is
  saved (at the next event, or 10 ms after, as the extension already waits
  for an entry ID), while the message is still the session's last entry;
  pi then draws it after the message, on resume in the file's order and
  live where it is appended, or before a reply that already streams.
- **An entry's renderer cannot ask pi to redraw.** Kitty's protocol takes
  only PNG, and pi converts other images first (`convertToPng`), which is
  asynchronous. The extension starts the conversion at the message's
  `message_end`; a PNG ready after pi drew the entry is drawn by setting
  the extension's footer status again as it is, which always redraws
  (`Host.redraw`). Converting first and appending after was considered
  and dropped: the append would follow an await, by when pi may have
  saved more, and the photo would land after that.
- **pi draws a chat before the extension has its session** when it
  replaces the session (`/resume`, `/fork`, `/clone`, `/new`, and PiRC's
  own) and on `/reload` (`renderBeforeBind`), and drops an entry whose
  renderer gives it nothing. So the renderer gives every photo entry a
  component that finds its message only when drawn, through whichever load
  of the extension has the session, drawing nothing until then; the
  extension redraws once it has the session. pi takes the renderer of the
  first load that registered one.
- **pi-tui is pi's own, from `pi-parts.js`.** The bundle cannot import
  pi's packages by name (above). pi's loader resolves them for a file with
  a static import of one; a file with none, such as `loader.js`, Node
  imports itself, where they do not resolve (*run* with pi 1.0.0's
  bundled build, the extension given as a package folder, as pi installs
  one; given `loader.js` itself as the file, pi's loader takes it either
  way). `loader.js` stays as it is: given static imports, pi's loader
  would also take over its import of the bundle, which ignores the URL's
  query, and an update would not run until pi restarted. So the published package has a first entry,
  `pi-parts.js`, which imports pi-tui and pi's package whole and leaves
  pi-tui and `convertToPng` on `globalThis` for the bundle, at every load,
  `/reload` included: the very modules pi draws with. pi's bundled build
  gives extensions the pi-tui inside its bundle, which holds pi's measured
  cell size, its image settings and, in fullscreen, where each kitty image
  is placed. pi loads a package's entries in order, each awaited. Failing
  that, the bundle imports them by name, which works from source, then
  from the running pi's install, found from pi's entry point (`pi.ts`): a
  copy of pi-tui of its own, which draws the photo but knows none of that,
  and `dist/utils/image-convert.js`. The log says which (`photos:`); what
  could not be loaded pi's screen says once a process, plainly. Without
  pi-tui no entry is drawn; without the conversion, a non-PNG image under
  kitty is pi-tui's line.
- **`reload()` tells its caller nothing.** It runs pi's `/reload`, which
  declines with a warning on pi's screen while the agent streams or pi
  compacts, and shows a failure there too, catching it: the call returns
  either way. PiRC refuses a reload while the agent works or compacts
  (`BUSY`), and answers when `session_shutdown` comes with reason
  `reload`, else `TIMEOUT`; a failure after that shows only at pi's
  terminal. *Run* (pi 1.0.0): the session stays, is announced
  again, and takes prompts after.
- **`navigateTree()` keeps the session** and returns once the move is
  made, summary included; `session_tree` comes before it returns. Unlike
  fork, its errors are thrown to the command handler, which catches them,
  and pi carries on. While the agent streams it throws ("Wait for the
  current response to finish"), where pi's own `/tree` aborts the turn
  first. From an extension, pi re-renders its chat and puts a user
  message's text in its editor if that is empty, as its `/tree` does.
  *Run* (pi 1.0.0) in the extension's end-to-end test.

**Replies are events.** Only `setModel` returns a result. `sendUserMessage`,
`compact`, `setSessionName` and `setThinkingLevel` return nothing, and
`sendUserMessage` reports errors through the runner's error listeners rather
than by throwing. An action is confirmed by the event it causes:
`agent_start` or the echoed user message, `session_compact`,
`session_info_changed`, `model_select`, `thinking_level_select`,
`session_start`. pi refuses a prompt while it compacts, with no model
selected, or without credentials for the model by throwing from a promise no
extension sees (`agent-session.js`, `prompt()`); its own screen shows the
error. PiRC answers the second itself (`PI_FAILED`) and the third by the
timeout. A prompt sent while pi compacts, from `session_before_compact` until
`session_compact` or `session_compact_failed`, is accepted and held, as pi's
own terminal holds what is typed meanwhile ("Queued message for after
compaction"; extensions cannot add to that queue). When the compaction
ends, finished, failed or cancelled, the held prompts go to pi in order,
each as the steer or follow-up it was sent as, after pi's hook has returned,
since pi clears its compaction only then. Into a run still going (pi
compacts mid-run when the context fills) they all go at once; to an idle
pi the first starts a run and the rest follow once it has started, since pi
queues only what comes mid-run, or after 30 seconds if it never does. They
are dropped if the session ends first; the client sees it end. Refusing
such a prompt `BUSY` instead would leave it to the person to send again
once pi had finished. *Run* (pi 1.0.0) in the extension's end-to-end test.

**Not possible: pi's built-in slash commands.** pi has 24 (`settings model
tree thinking scoped-models export import share bug copy name session changelog
hotkeys fork clone trust login logout new compact resume reload quit`; its docs
add `/llama` when the llama.cpp router is configured), and they run only in its
terminal interface; no API dispatches them. PiRC maps the useful ones to the
calls above as typed actions. Some have no remote meaning (`hotkeys`, `login`,
`settings`). The rest are refused when a client sends them as prompt text
(`INVALID`, naming the action to use where there is one), since pi would
otherwise send them to the model; the list is copied into the extension,
because pi does not export it. A text such as `/cost`, which is no pi
command, reaches the model as pi's own terminal would send it.

**Answering another extension's dialogs, through pi's internals.** `ctx.ui.select`, `confirm`, `input` and `editor` are blocking
calls answered by pi's own interface, and pi's API gives another extension
only `ui_prompt_start` and `ui_prompt_end` (kind and title). But pi 1.0.0
gives every extension the same, writable `ui` object, so PiRC wraps its
methods (`extension/src/questions.ts`): each dialog still shows in the
terminal, and is announced to clients as a question (`Question` in the
session's announcement); whichever answers first wins. A client's answer
(`Answer`) closes the terminal's dialog through the `signal` pi's dialogs
take, as Escape would, and the extension gets the client's answer instead.
`editor()` takes no signal, so an editor, and a `custom()` dialog, are only
shown to clients, as what the session waits for. The wrapping keeps pi's
own methods on the object, so a newer load of the extension (`/reload`)
wraps them, not the older load's wrappers; it is redone when pi makes a new
`ui` object. Where it fails (a pi whose object cannot be changed),
questions go unanswered from clients and `/pirc status` says so. Chosen
over showing questions only, or waiting for pi to add a hook, because a
session stuck on a question is the case a phone most needs to handle; the
reliance on pi's internals is the cost, and the tests pin it. A question
asked before a run starts (in `before_agent_start`, say) holds the prompt
that started it: the prompt's deadline waits while a question is asked,
in the extension and in the web app's server. A question also notifies
(`web.md`, section 6).

**A note with the answer, and Dismiss that stops.**
Tested on pi 1.5.2 with an extension asking from `tool_call`, as
pi-automode does: a dismissed confirm was the same as No (the model
carried on); a message sent after answering No reached the model a step
late, after it had already answered the refusal, while one queued before
the answer arrived with the tool's result in the next model call; and
`abort()` closed a question only when the asking extension had passed
pi's signal, leaving the turn hung otherwise. So `Answer` carries an
optional `note`, sent in the same message: while a turn runs, the
extension queues it as a steer (`sendUserMessage`, `deliverAs: "steer"`)
before giving the answer, so the model reads the result and the note in
one step; with no turn running (a command's question), it is sent as a
prompt after the answer. A note goes with an option or a confirm's answer,
not with an input's text (the answer itself) nor with `dismissed`.
`dismissed` now means "close the question and stop": the extension gives
the asking extension what Escape would (false for a confirm, nothing
otherwise) and then aborts the turn, if one runs, so it works whether or
not the extension passed the signal, and on a command's question. pi 1.5
ends such a turn as stopped; pi 1.0.0 records it as a failed model call
("This operation was aborted"), which clients show as such. A question
asked before the run (in `before_agent_start`) holds up a run not yet
started: pi 1.5 counts it as busy and the abort stops it as it starts,
but pi 1.0.0 drops an abort made then, so the extension, which knows a
prompt is on its way from pi's `input` event (after commands, before
`before_agent_start`), stops that run itself as it starts, if it starts
within 5 seconds of the dismiss. Clients
show an answerable question in place of the composer, with the note field
(`web.md`, section 3), and name its dismiss for what it does: "Dismiss and
stop", since a bare "Dismiss" reads as closing the question alone.

**pi's notifications, in the chat.** Extensions tell the person things
through `ctx.ui.notify` (info, warning, error), which only pi's terminal
shows: pi-automode's "Auto mode blocked bash: …", say, would never reach a
phone. The extension wraps `notify` on the same
`ui` object as the dialogs (`questions.ts`), still calling pi's own, and
sends each as a `Notification` item, with its level, where it was shown:
after the messages before it, held back until pi has saved them. pi does
not keep notifications in the session file, so the extension keeps a
session's latest 200 while its process runs, and History puts each after
the entry that came before it; a reload of the extension, or pi
restarting, forgets them. Clients show an info quietly and a warning or
an error in its colour. A client that does not know the item leaves it
out.

**Other extensions' messages, in the chat.** An extension can put a
message of its own in the conversation (`pi.sendMessage`), which pi
shows and keeps in the session: a background agent's result
(pi-subagents), search results (pi-web-access), a proposed plan (plan
mode). Each one it marks to show is an `ExtensionMessage` item, with the
extension's name for its kind (`customType`) and its text, in live
events and History alike; one marked not to show stays out, as in pi's
terminal. pi tells extensions of such a message only when it goes
through a run: one sent while pi is idle, the usual case for a
background agent's result, is saved with no event an extension sees. So
the extension wraps the session manager's `appendCustomMessageEntry`,
which saves every one (`extension/src/extmessages.ts`), as it wraps the
`ui` object, and sends the item after the messages before it, as it
does a notification. Where wrapping fails, they reach clients only with
History, and `/pirc status` says so. *Run* (pi 1.5.2) in the
extensions' end-to-end test.

**Other extensions' widgets and status texts.** Extensions pin small
live panels above or below pi's input (`ctx.ui.setWidget`), such as the
model's todo list (rpiv-todo) or running agents (pi-subagents), and put
short texts in pi's footer (`setStatus`), such as "plan mode". The
extension wraps those two methods too (`extension/src/widgets.ts`): pi
still shows each, and clients get all of them as they stand, as an
`ExtensionUi` event when they change, at most every half second, and in
History. They are not part of the conversation. Their text is sent
without the terminal's colours. A widget its extension draws itself is
drawn as pi would draw it on a terminal 60 columns wide, and looked at
again every second while shown, since it redraws without telling. PiRC
leaves out its own. Where clients place them is up to each client.

**One extension's questionnaire, answered from clients.** The
`ask_user_question` tool of rpiv-ask-user-question lets the model ask
the person up to four questions, each with options it wrote and a line
on each, and waits. It draws its own dialog (`custom()`), which a client
could only show as waiting, but it announces each questionnaire on pi's
event bus and takes answers there from other extensions, by a contract
it publishes as stable (its `events.ts`: `rpiv:ask-user:prompt`,
`:blocked`, `:answer`, `:answer-result`). So the extension asks the
questionnaire of clients as a `Question` of kind `QUESTIONNAIRE`, its
questions in `items`, and its own dialog is not asked as well. A
client's `Answer` carries a reply for each question (options, the
person's own words, a note) and a note for the whole; the extension
checks it, gives it on the bus, and answers with the verdict, which the
asking extension gives at once. The first answer wins, in the terminal
or from a client; Dismiss cancels it and stops the turn, as for any
question. Of the thirty pi packages most downloaded, what most show is
covered by the general paths (dialogs, notifications, messages,
widgets), and this one is where a phone matters most. An older version,
or none, leaves the question unanswerable from clients, said so on an
answer. *Run* (pi 1.5.2, rpiv-ask-user-question 2.16.0) in the
extensions' end-to-end test, which otherwise uses a stand-in for it.

**Questionnaires drawn by pi-tui-kit, answered by key.** pi-plan-mode's
`plan_mode_question` asks one to three questions through
@narumitw/pi-tui-kit's questionnaire dialog, and announces nothing. The
extension knows such tools by name (`tuikit.ts`): when one starts, its
call's arguments give the questions, asked of clients as a
`QUESTIONNAIRE` in place of the dialog. A client's answer is given as
the person would give it in the terminal: as keys to the dialog, which
pi's `custom()` hands to the extension that wraps it. Closing the
dialog from outside is no answer, since the kit takes it as abandoned.
The keys are PiRC's own, which the keybindings it hands the dialog read
as the actions they stand for (down, choose, submit, a note), whatever
keys the person has bound. They assume the dialog as it opened, so a
key from the terminal makes the questionnaire the terminal's, and a
client's answer is then refused; so is one the dialog does not finish
with, leaving it to the terminal. The kit's note per question takes the
questionnaire's note on the last one. This is the kit's internals:
only the versions checked (0.75) are answered, any other shown only.
The kit's menus are dialogs too (its `runMenu`), each screen a
`custom()`. One PiRC knows by what it draws, pi-plan-mode's "Proposed
plan ready. What next?" once a plan is complete, is asked as a `SELECT`
of the choices that act at once (Implement here, Save for later, Stay in
Plan mode, Discard plan and exit), chosen by the same keys; the two that
open screens of their own (Start fresh and implement, Export plan…) are
the terminal's. It is known by its title and every item, in order, in
its drawn lines, read once as it opens, and only for a screen taking the
whole view where the tools known to use the kit load a version checked;
any other dialog is shown as waiting, as before. The plan itself reaches
clients as `plan_mode_complete`'s result, its Markdown. *Run* (pi 1.5.2,
pi-plan-mode 0.63.4, pi-tui-kit 0.75.1) in the extensions' end-to-end
test, when given pi-plan-mode: questions, the plan, and Implement here
chosen from a client.

**What a tool's result says beyond its output** (`ToolResult`):
how long it ran, from pi's `durationMs` on the result where pi records it
(its agent core from 1.4), else timed by the extension from
`tool_execution_start` to the end, live only; a command's exit status,
read from the line pi's bash tool appends to a failure's output
("Command exited with code N"), 0 when it succeeded, none when it timed
out or was stopped, since pi keeps the code itself only for programmatic
callers; and an edit's unified diff, from the `patch` in pi's edit
details.

**Tool approval** is possible (a `tool_call` handler can block a call), but the
pi session waits while a phone decides. Not in the first version.

**Lifecycle rules for the extension**: open the relay connection on the first
`session_start`, not when the extension loads, and keep it for the life of the
process; on `session_shutdown`, end that session on the relay (idempotently);
do nothing outside interactive mode (`ctx.mode === "tui"`), so `pi -p` runs
never appear as sessions.

pi's RPC mode (`--mode rpc`) has much of this as commands, `get_session_stats`
included, but it drives a headless pi, not an interactive one, so it is a
reference for PiRC rather than its integration point.

## 9. Components and stack

- **Extension** (TypeScript, distributed as a pi package): loaded into every
  interactive pi session; connects the session to the relay under the host's
  key, streams events, executes actions.
- **Relay** (Go): registration, presence, routing between clients and
  sessions. The relay never reads payloads, so it needs
  only the envelope and control-frame types, which keeps the cost of a third
  language small; in return self-hosters get one static binary, and a small,
  long-running network server is what Go does best. TypeScript (one language
  for everything before the app) was the close alternative; Rust (slower to
  change, async complexity a single-user relay does not need), Dart (shares
  only with the app, which comes last) and Elixir (Phoenix presence fits, but
  no plain binary and few contributors) were rejected.
- **Web app** (TypeScript: Hono on Node for its server, React for the page):
  PiRC's first own client (`docs/web.md`). Its server, the BFF, is one
  client of the relay for every browser signed in to it.
- **Mobile app** (Flutter): after the web app; iOS and
  Android. Published under PiRC's own name, bundle IDs and icon. It talks to
  the relay itself, with the web app's client logic as its specification.
- **Push gateway** (Go, `pirc-gateway` in the relay's module, run by the
  publisher at `https://push.pirc.dev`): a small stateless service at pirc.dev that holds the app's Apple and Google push
  credentials and sends the pushes that wake phones for any relay
  (section 12, step 13; `docs/gateway.md`).

## 10. Remote Pi app compatibility

The Remote Pi app is not supported. PiRC's first client was once the
unmodified Remote Pi app (version 1.2.0+8), reached through an adapter: a
separate process, one PiRC client of the relay, that spoke the app's
protocol and showed every pi process on every registered host as a room
under one virtual host. It let the backend be used before PiRC had an app
of its own, without bending PiRC's protocol around the app. PiRC's own web
and mobile apps replace it, and the adapter is removed. Its limits are why
they exist: the app's features were fixed (no rename, past sessions, forks,
cost, notifications or extension dialogs), the adapter kept its own registry
of phone keys apart from the relay's, the app spoke only plaintext, and its
protocol needed hand-written types, the one exception to a protocol defined
once (section 7).

## 11. Reuse and attribution

PiRC is written new. Its own clients borrow nothing from Remote Pi, to be
built better rather than adapted.

Anything adapted keeps Remote Pi's MIT copyright notice ("Copyright (c) 2026
Jacob Moura") and is listed here and in a `NOTICE` file, with the upstream
commit it came from.

Nothing is adapted at present. The patched copy of the Dart package
`cryptography` (`third_party/dart-cryptography/`) and the test vectors in
`cases/e2e/` (ed25519-speccheck's, the CFRG's HPKE vector and CPace's
draft-21 vectors) went with the hosted relay's first cryptography
(step 14, stage 5); the app uses `cryptography` 2.9.0 as published on
pub.dev.

Copied unchanged, as test data: the Noise test vectors in `cases/noise/`,
which hold PiRC's Noise to answers it did not write (`docs/e2e.md`,
section 4). From cacophony
(github.com/haskell-cryptography/cacophony, `vectors/cacophony.txt` at
8ee9d41), IK and XXpsk3 with 25519, ChaChaPoly and SHA512, under the
Unlicense (public domain); from snow (github.com/mcginty/snow,
`tests/vectors/snow.txt` at 8ac60f5, version 0.10.0), IK with the same,
under MIT or Apache-2.0, taken under MIT, its notice kept in
`cases/noise/snow.LICENSE`. Each file names its source, commit and
licence, and `NOTICE` lists them.

## 12. Plan

Each step ends with something that can be seen working. Steps 1 to 13 are
built; steps 14 and 15 are not finished.

**Before building**

1. **Check pi's runtime behaviour** with a throwaway extension: the results
   are in sections 4 and 8.
2. **Choose the relay language and the schema tool**: Go, and Protocol
   Buffers with Buf (sections 7 and 9).

**Backend, provable without a phone**

3. **Protocol v0**: the `.proto` schema for everything in section 7, as
   `pirc.v1alpha1` in `proto/`, with Go and TypeScript generated from it and
   checked by `sh/check.sh`; `buf breaking` applies from `v1`.
4. **Relay v0**: WebSocket, TLS by default and plaintext by setting, login by
   key challenge, a key registry file with `add-host` / `add-client` /
   `remove` commands printing one-time tokens, routing by envelope, presence,
   stored session announcements. In `relay/`:
   - `pirc-relay serve` listens on `/v1alpha1` (and `/healthz`) and refuses to
     start without `--tls-cert`/`--tls-key` unless given `--plaintext`.
   - The registry is `<data-dir>/registry.json`, the relay's only durable
     state, written atomically under a lock file so the commands and a running
     relay can change it together; tokens are stored as SHA-256 hashes and
     expire (15 minutes by default). A token is used up only after the
     challenge proves the key.
   - The relay rereads the registry every second and disconnects removed
     keys, including one removed while its login is waiting on the
     challenge. While the file cannot be read, nobody new may log in.
   - A newer connection announcing a session takes it over from an older
     one, which is assumed dead; the relay pings every 25 seconds.
   - Limits, each refused with an error rather than ignored: a peer that
     cannot keep up with its queue (256 frames or four maximum frames of
     bytes) is disconnected, without holding up anyone else; no frame the
     relay sends exceeds the maximum it announces (the session list is split
     across frames; a frame that would be too large is refused with
     `TOO_LARGE`); 32 live sessions per connection; session announcements
     of at most 64 KiB (`TOO_LARGE`; a real one is a few hundred bytes);
     256 connections still logging in, 8 of them from any one address
     (more get HTTP 503; the address is a trusted proxy's client's, section
     5.3); 5 seconds for the first frame and 10 for the whole login; 4 KiB
     per frame before login; idle HTTP connections closed after 30
     seconds; labels, software strings and session and instance IDs of at
     most 128 bytes. The registry commands print what hosts sent (labels,
     software, addresses) quoted with escapes when it holds anything not
     printable, and `approve`, `reject` and `remove` take at least 16
     characters of a key.
   - Browser origins are not checked yet; they must be before a browser
     connects to the relay itself.
5. **Extension v0**, as a pi package: enrols the host, announces its sessions
   and session changes, streams events, history on attach, prompt and abort.
   In `extension/`, on `relay-client/` (login, keepalive and reconnection,
   for every TypeScript peer, on the `ws` library: an idle host writes
   nothing, so only pings tell it its connection died):
   - Configuration is one file, `$XDG_CONFIG_HOME/pirc/host.json` or
     `PIRC_CONFIG`: the relay URL, the key file (default `host.key` beside
     it, made once and atomically, readable by its owner only) and a label
     (default the host name). `/pirc enrol <relay-url> [token]` writes the
     relay and registers the key, or asks for approval without a token
     (section 5.3); `PIRC_RELAY` and `PIRC_TOKEN` do the same without the
     command. `/pirc status` reports, and the footer shows offline,
     awaiting approval, refused or not enrolled; online, the usual state,
     shows nothing, to spare every pi window a line.
   - One connection per pi process, on `globalThis`, since pi can load the
     extension twice into one process as separate module instances. Each
     load gets its own `pi` object, and the session is served through the
     newest, so a second load takes over rather than doubling every event.
     `/new`, `/resume` and `/fork` end the session on the relay and announce
     the next with `replaces_session_id`; `/reload` keeps it, and requests
     during it are answered `BUSY`. Sequence numbers carry on when the
     process returns to a session. Only interactive sessions (`ctx.mode`
     `tui`) appear.
   - **A reload after an update runs the new code.** Two things would keep
     the old code running until pi restarted. pi's `/reload` imports
     TypeScript afresh, but Node keeps every JavaScript module it has
     imported, so a published bundle updated in place would not be read
     again (checked with pi 1.0.0's jiti, 2.7.0, in both of pi's loading
     modes). So the package's entry is `loader.js`, the same in every
     version, which imports the bundle, `pirc.js`, by a URL carrying the
     file's modification time; it is not `index.js`, where the earliest
     versions had the bundle, so updating from them works too. And the
     connection on `globalThis` was made by the old code. So each load
     records which code made the connection: a release by its version, a
     build from source as new at every load. A load of other code takes
     over: the same instance ID, sequence numbers carrying on, so clients
     see the session continue. The old connection, still answering `BUSY`,
     is closed 2 seconds after the new one has announced (30 at most): the
     relay ends the sessions of a connection that closes, but reads each
     connection on its own, so closing at once could end the session before
     the announcement was read. The old connection is reached through
     fields every version since 0.1.0 has. Lost: replies kept for repeated
     requests, and a place another extension gave until it gives it again.
   - **Turn IDs while streaming** (verified): pi persists a message only
     after every extension's `message_end` handler has returned, but awaits
     each event before emitting the next, and stores the message object
     itself in the entry. So at the next event the extension finds the user
     message's entry by identity, and every delta of the reply carries its
     turn ID; the last message of a run is found by a short timer. Only
     user, assistant and tool result messages are waited for: pi stores
     other roles (an extension's custom message) as other kinds of entry,
     and a message not persisted within two seconds is sent without its
     entry ID rather than holding up the stream.
   - Deltas are gathered for 50 ms, tool progress sent at most every 250 ms,
     text fields cut at 256 KiB. An item too large for a frame is sent with
     its images left out (empty `data`, a placeholder for the client) and,
     if need be, its texts cut further, so nothing is dropped unseen and
     History, trimmed from the oldest end to fit one frame (`truncated`
     set), always holds the newest item. Prompts always pass `deliverAs`
     (follow-up unless the client asks to steer) and expand commands and
     templates; confirmation is as in section 7. Replies to prompts and
     aborts are kept per session, client and request (the last 1,000), and a
     repeat while the first is unanswered waits for its answer. A prompt's
     `request_id` reaches the echoed user message by matching its text, or
     its start (pi appends notes to a prompt with images), so a prompt
     template that expands loses it.
   - The relay client gives up on a login not finished in 15 seconds,
     reconnects when the relay stops reading (16 maximum frames unsent),
     cuts labels and software strings to the relay's 128 bytes, and keeps
     errors thrown by its callers' callbacks from reaching pi.
   - Tests: unit tests of the conversions, of the session and process logic
     against a fake pi (another extension's message, the persistence
     fallback, each way a prompt is confirmed or refused, oversized items,
     idempotency per session, reload, a double load), of the relay client
     (a relay silent at login, a throwing callback), and an end-to-end test
     (the real relay; interactive pi in tmux with a scripted
     OpenAI-compatible fake model; a test client) covering announcement,
     history, streaming with turn IDs and no sequence gaps, idempotency, a
     tool call, abort, a steer and a follow-up sent mid-run, a prompt with
     an image, rename, `/reload`, a relay restart, `/new` and quitting.
6. ~~**CLI client v0**~~: dropped. Step 5's end-to-end test client already
   lists, attaches, fetches history, streams, prompts and aborts against
   real pi and the real relay, and a third client would only add protocol
   surface to keep in step. A troubleshooting tool (list sessions, follow
   one) can be built from that test client when one is needed; it is not a
   plan step.

**Stock app**

7. **Adapter v0**: the Remote Pi adapter, now removed (section 10).
8. **Actions**: model, thinking level, compact, new session, rename, cost and
   context, extension commands; `/` commands (section 7; `session.proto`):
   - `ListModels` from `getAvailable()`, current from `ctx.model`, as
     `ModelInfo`. `SetModel` finds the model (`INVALID` if unknown), awaits
     `pi.setModel()` (`PI_FAILED` on `false` or a throw), announces, then
     answers. `SetThinkingLevel` sets, announces the level in effect, then
     answers. Both announce even though pi's `model_select` and
     `thinking_level_select` also do, because pi fires those only on a
     change. `Compact` marks the session compacting, calls `ctx.compact()`
     and answers from its `onComplete` (after the compaction item) or
     `onError` (`PI_FAILED`, pi's reason), or `SESSION_GONE` when the
     session ends first. `NewSession` marks the session being replaced and
     dispatches an internal `/pirc:new` command, whose handler calls
     `ctx.newSession()`; it is answered at `session_shutdown` with reason
     `new`, before the old session's end is sent, `PI_FAILED` if another
     extension cancels the switch, `SESSION_GONE` if the session ends for
     another reason, `TIMEOUT` after 30 seconds. `Rename` calls
     `setSessionName()` (`INVALID` when empty) and announces. `Stats` sums
     the session's usage as pi does and reads `ctx.getContextUsage()`;
     `ListCommands` is `pi.getCommands()` without PiRC's own. The
     announcement has `compacting`, and `Model` its display name.
   - Changes (model, thinking level, compact, new session, rename) share
     the prompt's idempotency per session, client and request; questions
     are answered afresh. A prompt naming one of pi's built-in commands is
     refused `INVALID`.
   - Tests: unit tests of each action against the fake pi (clamping, a
     failed or cancelled switch, compaction refused while working, the
     stats sum), and the extension's end-to-end test (each action against
     real pi).
9. **Self-hosting**: the relay packaged to run as a service, with
   configuration, TLS, upgrade and registry backup documented, and the
   extension installable and updatable as a pi package.
   - **Builds.** `sh/build.sh <part> <dir>` builds one part from any
     commit, versioned by the last tag with `-dev+<commit>`, reproducibly
     (Go's own VCS stamping is off), so a deployment can compare builds and
     restart only what changed. Releases are made by `sh/release.sh` into
     `dist/` (git-ignored; step 15 has what each release carries):
     - the relay as single binaries (`CGO_ENABLED=0`, `-trimpath`) for
       Linux and macOS on amd64 and arm64, the version set with
       `-ldflags -X main.version=` and shown by `pirc-relay version`
       (Go's own stamping would want `relay/vX.Y.Z` tags);
     - the extension bundled by esbuild (pinned) into one ES module for
       Node 22 (`--target=node22`), so a host needs neither pnpm nor the
       workspace. `ws` is CommonJS and `require`s Node's modules, which
       esbuild's ES output cannot, so the bundle starts with a
       `createRequire` banner (without it the bundle throws on load);
       `ws`'s optional native modules stay inside its own `try` and fall
       back to JavaScript. The version is a build-time constant
       (`--define`); run from source it is `dev`, never a silent
       `unknown`;
     - `SHA256SUMS`.

     `sh/release.sh` refuses to release from a dirty tree, and fails, never
     skips, when `go`, `pi` or `tmux` is missing: it runs the end-to-end
     tests against the built artifacts before writing the checksums. The
     harness has overrides for that (the relay binary, the extension
     package directory), and the extension test loads the staged
     `pirc-extension` directory, so it proves the manifest pi will install
     and not only the bundle.
   - **Notices.** `NOTICE` lists code adapted from other projects (section
     11) and third-party code each artifact carries, with the full notices,
     since the bundles and binaries drop the source headers. The relay: the
     Go standard library and the `golang.org/x` packages it links
     (BSD-3-Clause), coder/websocket (ISC) and Go protobuf (BSD-3-Clause,
     with its `PATENTS`). The bundles: `@bufbuild/protobuf` (Apache-2.0 and
     BSD-3-Clause; its package ships no licence file, so the texts are
     written out) and `ws` (MIT). Each artifact ships with the files that
     apply to it. The licences themselves are in step 15.
   - **Relay as a service.** `serve`'s flags also read from the environment
     (`PIRC_RELAY_LISTEN`, `PIRC_RELAY_TLS_CERT`, `PIRC_RELAY_TLS_KEY`,
     `PIRC_RELAY_PLAINTEXT`, `PIRC_RELAY_MAX_FRAME_BYTES`, besides
     `PIRC_RELAY_DATA_DIR`), flags winning; a boolean accepts only `true` or
     `false` and anything else is an error. The units live in
     `relay/service/`:
     - a systemd unit with a dedicated `pirc-relay` user,
       `StateDirectory=pirc-relay` and `PIRC_RELAY_DATA_DIR` set to it,
       sandboxing, configuration from `/etc/pirc-relay/env`, and the TLS
       certificate and key passed with `LoadCredential=`, since
       certificate stores are readable only by root;
     - a launchd daemon (`/Library/LaunchDaemons`, with `UserName`), so
       the relay runs without anyone logged in; a launchd agent would stop
       at logout. Not yet checked: that the daemon keeps running through a
       logout.

     The registry commands must run as the service's user: the lock file
     and the registry are created `0600`, and a `sudo pirc-relay add-host`
     run as root would lock the service out. So each command refuses to
     touch a data directory owned by another user, naming the owner. The
     relay takes a certificate renewed over its files at the next
     handshake, with no restart, and keeps serving the last good pair
     while the two files do not match. Given the files by systemd's
     `LoadCredential=`, which copies them at start, it needs a restart
     (a renewal hook). Peers reconnect on their own within about half a
     minute (the relay client's backoff caps at 30 s).
   - **Extension package.** Published to its own public repository,
     `pirc-extension`, holding only what pi installs: `package.json`
     (`"type": "module"`, a pi manifest pointing at the bundle, pi's
     packages as `*` peer dependencies, no other dependencies), the bundle,
     `LICENSE`, `NOTICE` and a README; and on npm (section 2). A git install
     needs `git` and `npm`, which pi uses to install a git package.
     Installed pinned to a release, `pi install git:<host>/<path>@vX.Y.Z`;
     upgraded by installing the newer tag (`pi update` never moves a pinned
     ref), after the relay. Installing without a tag follows the default
     branch, which moves only at releases, and `pi update --extensions`
     moves it whenever a release is published, which is offered only as
     "track releases", since nothing stops the extension then running
     ahead of the relay within `v1alpha1`. `sh/publish-extension.sh`
     copies a release into a checkout of that repository, commits and tags
     it.
   - **Docs.** `docs/self-hosting.md` covers:
     - installing the relay (download, user, unit) and configuring it;
     - TLS: certificate files, or a proxy terminating TLS with
       `--plaintext` behind it, listed in `PIRC_RELAY_TRUSTED_PROXIES` so
       that requests show the host's address. A self-signed or private-CA
       certificate needs `NODE_EXTRA_CA_CERTS` in pi's environment on every
       host, and the phone must trust it;
     - enrolling and removing hosts and clients, as the service's user;
     - upgrading: replace the binary and restart. While the protocol is
       `v1alpha1`, the parts are upgraded together, relay first;
     - backup and restore. Only `registry.json` is backed up (not the lock
       or temporary files beside it); it is written atomically, so a copy
       is consistent. Restore with the relay stopped: it notices a changed
       file by time and size, and an older copy re-admits keys removed
       since then. Hosts keep their keys in `~/.config/pirc`.
10. **Daily use**: PiRC used in place of Remote Pi's relay and extension,
    through the adapter, with its gaps fixed as found. pi's `/reload`
    carries a running session over from Remote Pi's extension to PiRC's: it
    fires `session_shutdown`, on which Remote Pi's extension closes its
    relay connection, and reads the package list again, installing PiRC's
    extension, without ending the conversation (checked on pi 1.0.0).
11. **Stay switched**: Remote Pi's relay and extension are no longer
    needed.

**Later**

12. **PiRC's web app** (`docs/web.md`): the session list, a session's
    history and live stream, prompt and stop, the actions of step 8, and
    the passkey sign-in, installable as an app; where sessions run, fork
    and clone, past sessions and resume, reload, pi's session tree, and
    starting and stopping agents (section 4); approving hosts, the
    devices, renaming and removing them, and tokens for new ones (section
    5.3); notifications by web push and images in prompts (`web.md`,
    section 6).
13. **PiRC's mobile app**: in Flutter (below); written new, nothing adapted
    from Remote Pi's; joining by a link or QR code from another client, and
    approving, renaming, removing and inviting devices, as the web app does
    (section 5.3); iOS and Android.

    **Notifications.** The app talks to the relay, not to the web app's
    server, which is what notifies browsers (`web.md`, section 6), so
    nothing else would notify it; and a phone is reached in the background
    only through Apple's or Google's push service, which takes pushes only
    with the app publisher's credentials, which a self-hosted relay cannot
    hold. So:
    - **The push carries nothing.** It wakes the phone, which connects to
      the relay, fetches the session list as it does on connecting, and
      writes the notification itself. Nothing about a session passes
      through Apple, Google or the publisher, encrypted or not, and no
      second encryption scheme is needed for notifications.
      - **On iOS** the push arrives with a fixed text ("A session needs
        you"), which the app's notification extension replaces within
        about 30 seconds. It cannot drop the push (without an entitlement
        Apple grants rarely), so if the phone cannot reach the relay, or
        finds nothing new, the fixed text stays and tapping it opens the
        app. That extension is a separate native program of about 24 MB:
        the Flutter code does not run in it, so the relay login, reading
        the list and writing the text are written again there in Swift,
        kept small for that reason. It is the Swift package
        `app/ios/PircNotices` (iOS 16, macOS 13), pure: `Fetch.run` logs in
        with the read-only key, reads the session list once and returns the
        notifications and the numbers shown, by the same session IDs as
        `web/core`; the extension target around it reads and writes storage
        and posts them. Its protocol types are generated with swift-protobuf
        from `proto/` (`buf.gen.swift.yaml`, `sh/notices.sh`); it passes
        `cases/notices` and reads the recorded exchanges' session lists as
        `web/core` does, and its tests log in to a Go relay. In those tests
        a fetch adds tens of KiB to the process's peak memory;
        SwiftProtobuf is about 1.2 MB of code before linking strips it. Its
        key must be readable after the phone's first unlock, so between a
        restart and that unlock every push shows the fixed text.
      - **On Android** the push is a high-priority data message, which
        the app handles in about 20 seconds and answers with a
        notification, the fixed text when it cannot reach the relay:
        Google demotes high-priority pushes that show nothing. A wake that
        finds nothing new (every notice already shown) shows nothing: it is
        rare, since the relay wakes a phone only for an announcement
        flagged push, and the fixed text then would announce nothing. An
        app the user force-stopped gets no pushes until it is opened again.
      - A self-hosted relay reachable only over a private network gives
        the fixed text whenever the phone is off it, unless the phone's VPN
        connects on demand.
    - **The host says what is worth a notification, the client writes
      it.** Each session's announcement, which the relay already stores
      and replays, carries its latest notice: a number that goes up with
      each one, its kind (a turn that ended, not an abort; a turn that
      failed; a question), and the first 120 characters of the reply,
      the error or the question, cut by the host (section 4). A client
      shows a notice whose number is past the last it showed for that
      session, which it keeps across wakes, and writes the title and text
      itself with code shared in `web/core`: the web app's server for its
      browsers, as their client, and the app for itself (on iOS, the
      extension's Swift version). One per session, a later replacing the
      earlier: on iOS the extension removes the earlier itself, since the
      push cannot be grouped by a session the gateway does not know; on
      Android by the notification's tag. If several sessions have new
      notices, it shows each. A session it has not seen before is notified
      only if its notice is later than when the client last looked, which
      the phone keeps: the session may have started while the phone slept.
      The number is the host's clock and that time the phone's, so a skew
      between them can drop or repeat one notification at the edge. The
      web app's server, always connected, takes a session it has not seen
      as not news.
    - **The relay is told which announcements to push for.** The relay
      does not read announcements, so the extension sets a flag on the
      `SessionAnnounce` frame, outside the payload, when the notice
      number went up. The relay then wakes every client registered for
      push that is not connected under either of its keys: `POST
      {gateway}/v1/wake` with `{"handle": …}`, the gateway set by
      `--push-gateway` and none by default, in the background so that no
      announcement waits for it (10 seconds to answer, no retries, at most
      8 at once). At most one wake per client every 10 seconds: one asked
      for within that window is sent at its end if the client is still not
      connected, so that a question asked just after a turn's wake, which
      the phone may have fetched and finished with, is not missed, and a
      burst sends two at most. A 404 or 410 says the handle is no longer
      valid: the relay unregisters it, unless a newer one was registered
      meanwhile, and the app registers again when next opened; anything
      else is only logged. The app closes its relay connection when it goes
      to the background, so that a phone not showing the app is woken; the
      relay would otherwise notice it gone only when a ping fails, up to 25
      seconds later. The relay learns when turns end and questions are
      asked, which the timing of the traffic already shows.
    - **A session can be muted**, on every client at once (`SetMuted`,
      kept in the session's file and announced as `notifications_muted`):
      its notices still count up, but the extension sets no push flag for
      them, so the relay wakes no phone, and every client takes them as
      shown without showing them, so that unmuting shows none of them. A
      phone's own settings silence every session or none, and iOS cannot
      drop a push it has been sent, so a mute is kept where pushes start.
    - **A session gone is not notified.** The relay forgets a session's
      announcement when its pi process disconnects, so a notice raised
      just before a laptop sleeps may be missed, or found with nothing
      new; the phone then shows the fixed text.
    - **A client registers for push with the relay**, under its key
      (`RegisterPush`, `UnregisterPush`, section 7); the registration is
      deleted when the key is removed. It holds the gateway's handle
      (below), which the app registers again whenever Apple or Google
      changes its push token.
    - **A push gateway at pirc.dev**, small, run by the publisher, holds
      the Apple and Google credentials. The app registers its push token
      with it and gets back a handle, the token encrypted with a key only
      the gateway has, saying too whether it is for Apple's test servers
      (a development build) or its real ones; it gives the handle to its
      relay. The relay sends the gateway the handle, and the gateway
      sends the empty push. It keeps nothing but counters in memory,
      limits how often each handle and each address may send, and learns
      which relay woke which phone and when. Changing its key invalidates
      every handle, and every app registers again. Open to every relay,
      self-hosted ones included, as ntfy's, Matrix's and Nextcloud's
      are, since the push carries nothing worth taking; a relay may later
      be asked to register for a free key if it is abused. The relay
      needs to reach pirc.dev (outbound HTTPS). On Android, a way around
      Google (UnifiedPush) may come later; iOS has none. `docs/gateway.md`
      has its API and how it runs: the handle is AES-256-GCM under a random
      nonce; a token is taken as gone, and the wake answered 410, only on
      Apple's 410 or 400 `BadDeviceToken` and Google's `UNREGISTERED` or an
      `INVALID_ARGUMENT` that names the token, so that a fault in the
      gateway's own message never drops registrations; wakes are limited
      by token, not by address, since a relay sends all its phones' from
      one. A platform the gateway has no credentials for answers 503,
      which a relay keeps registrations through, so that a gateway started
      without them drops none.
    - **Not notifying while another device shows the chat** is left for
      later: the app would need to say a chat is on its screen. The web
      app's server does it for its own browsers.
    - **The key a woken phone logs in with** can only read the session
      list (below; section 7).

    Rejected: the web app's server, or a server like it, notifying phones
    (a server that reads everything would stay in the app's path, and
    would have to go with end-to-end encryption); the push carrying the
    notification encrypted for each phone, as WhatsApp's are believed to
    (a second encryption scheme, signing and queueing on the host, for a
    gain only when the phone cannot reach the relay); the host sending
    pushes (each pi process would need the phones' push details and the
    gateway, and only the relay knows who is connected); the relay waking
    clients on every announcement (they change all the time while pi
    works).

    **Decisions for the app**:
    - **The web app stays as it is**: a server that reads everything, for
      self-hosting (`web.md`, section 1). The hosted relay gets, later, a
      web client that is its own client of the relay, with its own keys,
      as WhatsApp's and Element's web apps are, built on what the mobile
      app has (its own key, protocol code and state); `web/core` stays free
      of Node meanwhile. Rejected: rebuilding it so now, which brings keys
      in the browser, the relay taking browsers, and trusting the page's
      code on every load, for nothing until a hosted relay exists.
    - **The phone's key** is an Ed25519 key made on the phone: in the
      Keychain on iOS; on Android in a file encrypted with a Keystore key
      (the Keystore holds Ed25519 keys only from Android 13). On that
      phone only: never synced, never in a backup; another phone joins
      by a link or QR code. Rejected: a P-256 key in the phone's security
      chip (the Secure Enclave makes only P-256), which cannot be copied
      out, but would need the relay, the protocol and the registry to
      take a second kind of key, for a gain only against malware that
      has taken the phone over; and a synced key, which puts a shell on
      every host in Apple's or Google's cloud. The protocol has no key
      type field: one added later reads as Ed25519 when absent, and an
      older relay refuses a key of the wrong length.
    - **Face ID, a fingerprint or the device's PIN** before the app acts,
      enforced by the phone, not only by the app's screen: the key is
      stored so that the Keychain or the Keystore releases it only after
      one of them. The app unlocks it on opening, holds it while in use,
      and forgets it after a time. On by default, and can be turned off in
      the app's Settings. The hold's choices: every time, 5 minutes, 30
      minutes (the default, as the web app's sign-in), 1 hour or 4 hours,
      counted from when the app goes to the background. On Android, which
      goes there for the photo picker, the camera and the system's
      prompts, such a trip does not count unless it lasts as long as the
      hold and 5 minutes, as when the person goes home from it; iOS stays
      in front for them. Locked again, the key goes with the connection
      that logged in with it and what was open, and is asked for as on
      opening. Turning the lock off asks for the person once and keeps the
      key unprotected; turning it on keeps it protected again, which a
      phone with no passcode refuses and Android asks the person for; a
      change that fails keeps the key as it was. On Android the new key is
      written beside the old, which goes only once it is, so that the app
      killed while the prompt shows loses neither; on iOS, with no prompt
      between, the Keychain item is replaced. The read-only key is the
      same either way. Android 11 (API 30) at least, the first whose
      Keystore asks for a fingerprint, the face or the PIN at each use of a
      key; before it, a key asks at each use only for a fingerprint, or for
      any of them within a time after an unlock, with no prompt of its own.
      Rejected: a second path for Android 7 to 10. The notification
      extension needs iOS 16, as PircNotices does; the app runs from iOS 15
      without it.
    - **The key a woken phone logs in with** is a second Ed25519 key,
      registered to the same client when the phone joins, that the relay
      lets only read the session list and refuses everything else; it is
      removed with the client. It is readable from the phone's first
      unlock after a restart, by the iOS notification extension too, so a
      locked phone can fetch; a leak of it shows the session list and its
      notices, and gives no shell. With end-to-end encryption it can also
      decrypt announcements. In the relay it is a kind of key of its own,
      registered by a client with `RegisterReadKey` (section 7). A client
      counts as connected, for waking it, when either of its keys is: a
      woken phone fetches under its read-only key, and a second push in the
      middle of that would be wasted. Removing a client removes both its
      keys and its push registration. Rejected: one key readable while
      locked (Face ID would then guard only the app's screen); a
      short-lived pass from the relay (sent over the wire, and lapsing on a
      phone not opened for a while); no fetch at all (every notification
      the fixed text).
    - **What the phone keeps**: the chats opened in the last 7 days, whole,
      images as thumbnails, so that the app opens at once and fetches only
      what is new each time iOS has cut its connection (history from an
      entry, section 7); the list shows only what the relay says is live,
      as the web app's does. Stored so that it cannot be read while the
      phone is locked, in a private folder from the app's plugin, kept out
      of iCloud and Google backups, and deleted when the phone is removed
      from the relay; a chat that cannot be read while the phone is locked
      is neither lost nor written over by less. The thumbnails: a folder
      beside each chat in the private folder, a file each, protected the
      same way and deleted with the chat, and with the chat's images: the
      relay sends only what follows a kept chat, so without them its images
      would be placeholders. Drawn by the engine 288 pixels high (a
      thumbnail's 96 points at 3x), a photo as a JPEG and anything else,
      which may be transparent, as a PNG; the image itself when that is no
      smaller. JPEG by the `image` package (pure Dart, MIT), since the
      engine encodes only PNG, which for a photo is several times the
      size. A kept thumbnail opens full screen as it is, and the image
      replaces it if the relay sends it again. **Still to be checked on a
      phone**: that a kept chat's file has complete protection after it is
      saved a second time. The simulator keeps no file protection, so it
      cannot show it; the plugin's "protection" call does. Reading the
      sessions of a host that has gone away (a laptop asleep), marked
      offline, is a later feature for both apps (`roadmap.md`).
    - **A core first**: joining by a link or QR code, the Face ID lock,
      the session list and the chat live, prompt and stop, pi's questions,
      and notifications; then, as screens on the same foundations, images
      and drafts, the session's actions, the session tree, starting and
      stopping pi, then hosts and devices. Because the parts only a real
      phone tests (the connection, the background, push, keys) are proved
      first, on a small app.
    - **The Native look**, the one designed for phones (`web.md`, section
      5), with Flutter's iOS and Android widgets. Built so that another
      look is a theme, not a rewrite; Quiet, Triage or Cockpit follow if
      missed. The web app's default look is Native too, and it comes first
      in Settings' Look; a browser that chose another keeps it (`web.md`,
      section 5). What the app has, each as the web app's unless said:
      - **Each platform's own controls**, where the platforms differ;
        the rest (colours, type, cards, sheets, the list and the chat) is
        the Native look on both. On iOS and iPadOS the phone's own: pages
        that slide in from the right and back with an edge swipe, "‹
        Sessions", iOS's alerts, buttons that fade when pressed, its
        spinner, switch, search field, text selection and bounce. On
        Android Material 3's, as Flutter draws them in the look's
        colours: predictive back (the back gesture shows the page
        underneath as it is made, and can be let go of to stay), an arrow
        to go back with the page's title beside it, ✕ on a page that
        covers another, Material's dialogs (title at the start, text
        buttons at the end, a destructive one in red), ripples, its
        circular spinner, switch in the accent, a pill-shaped search
        field, Android's selection handles and menu, and lists that
        stretch at their ends. Rejected: iOS's controls on Android, as
        the app had at first, which looked foreign there and fought
        Android's back gesture with the edge swipe; a Material rewrite of
        every screen, when only the controls differ. In `lib/ui/adaptive.dart`.
      - **The connection to the relay** is a line across the top of
        every screen while it is not up, as the web app's banner: the
        list, a chat, Settings and both columns of the wide layout, so a
        chat left open does not look live when it is not. Connecting shows
        only after 1.5 seconds, since coming back to the app reconnects;
        offline and refused at once; once shown it stays until the
        connection is up, through the retries.
        The app pings the relay every 10 seconds while it is open, so that
        a connection gone silent (a phone out of signal) shows within 10 to
        20 seconds; at the relay's 25 it took up to 50.
      - **Code in replies** is highlighted by `re_highlight`, a Dart port
        of the same highlight.js, with the same common languages, and only
        a block that names its language.
      - **The session's actions**, from the chat's "…": model, thinking
        level, cost and context, compact, rename, reload, clone, resume, a
        new session and stopping pi, with the header's cost and context and
        the line under it for what an action answered. They say what PiRC
        does and name pi's command for it, never what pi, tmux or the
        computer does then: what pi keeps, and for how long, is pi's to
        say, not PiRC's. New session is Clear conversation ("Asks pi for a
        new session (/new)"; "PiRC asks this pi for a new session, the
        action of pi's /new command. The chat here then starts empty."),
        since a new session read as a new agent; Quit pi asks pi to quit
        (/quit), and the session leaves PiRC's list; Resume lists what pi
        lists for /resume. The rest follow: Compact, Reload, Clone,
        Branches and the choices on a message each say "Asks pi to …" with
        the command (/compact, /reload, /clone, /tree, /fork).
      - **pi's session tree**: tapping one of the user's messages that pi
        has saved offers going back to before it, with or without a
        summary, or a fork from there, and puts the message back in the
        composer; Branches in the session's actions lists the others, to
        switch to one, again with or without a summary.
      - **Selectable text**, as in the web app: what is read, that is
        replies with their code and tables, the user's messages, thinking,
        opened tool calls, summaries and pi's questions, and not the
        controls. A long press selects within one message, never across
        the list, with the system's handles and menu (Copy, Select all,
        Share); a tap that ends a selection only ends it, so a message's
        own tap (going back) is the next one, and a tap beside it or on
        another message ends it too, a scroll not. What is copied keeps a
        line for each paragraph, item and row, a table's cells apart by
        tabs (an empty one a space), where Flutter would run them together;
        a tool call's headings are left out. Copy under a reply and on a
        code block give the reply's Markdown and the code. A chat with
        nothing to scroll counts as at its end, as the web page's does, so
        that one made short by going back shows its end rather than a
        button to go there.
      - **A new agent beside a running pi**: + on a Rex session's, tmux
        session's or herdr workspace's line, or on a host's when its sessions are all
        in one, and New agent in the session's actions, where its pi has a
        launcher; in that pi's folder, one of the host's live or saved
        sessions', or one typed in, its window named after the folder
        unless named there. A folder in the list is only chosen when
        tapped (that pi's at first, with a tick), the name field's hint
        saying the name it gives, and Start agent under them opens the new
        pi: a tap that started one at once was taken for a choice, before
        the name. The new pi's chat opens once it connects, and
        after 45 seconds the sheet says it has not yet. The + is right
        after the host's or group's name, before its counts, so that the
        chevron is always at the end of the line, with a + or not, and the
        + reads as a new agent in that name; the name takes at most 60% of
        the line, so that a long one leaves the + in view. A sheet asking
        for text (renaming, a new agent) rises above the keyboard, where
        the web app's goes to the top.
      - **Settings**, from the button beside the list's title: this
        phone's, kept on it, the lock, how long it holds (both above) and
        notifications. Notifications have a switch of their own: off
        unregisters this phone's push at the relay, so that the relay stops
        waking it, which the phone's own Settings cannot do; on registers
        again, asking the phone first if it has not been asked, and where
        the phone refuses them the line under it says so, with a way to its
        Settings. The web app's look and keys have nothing to set here, and
        its test notification waits for a relay request to send one.
      - **Machines asking to join**: a line on the session list for each,
        and a sheet with its key, to compare with what /pirc status shows
        on it, where it asked from and what it runs, a name for it, and
        Approve or Reject; it closes once the relay no longer lists it,
        decided here, elsewhere, or expired.
      - **The relay's hosts and clients**: two sections of Settings, each
        online or not and this phone first among the clients, one tapped to
        rename, or remove after Remove? and Back; this phone's own row has
        no Remove, since the relay refuses a key's removing itself, as the
        web app's own has none. Removing the web app's server, through
        which every browser signs in, asks no more than removing any other
        client, as in the web app: neither app can tell it apart yet
        (`roadmap.md`).
      - **Adding a host or an app**, as the web app's Invite: a one-time
        token from the relay, valid for 15 minutes, shown once with its
        expiry and kept only in the sheet's state, gone when it closes; a
        host's as the /pirc enrol line, an app's as a pirc://join link and
        its QR code, drawn from the `qr` package (pure Dart, BSD-3-Clause,
        the encoder qr_flutter uses), since an encoder of our own would
        save nothing. Copied, it stays on this phone (iOS's local-only
        clipboard, cleared when the token expires) and Android marks it
        sensitive, so that the clipboard's preview hides it. While a token
        shows, the screen is kept out of the app switcher's snapshot, which
        is written to disk: Android's FLAG_SECURE, and on iOS a plain cover
        as the app goes inactive, both cleared when the token expires or
        the sheet goes, a relock included.
      - **Licences**, the last row of Settings: Flutter's page of them,
        with the app's name and its version as the build gave it, from the
        NOTICES file every build carries, which Flutter writes from the
        Dart packages and itself, and on Android the notices of the
        libraries Gradle adds, which it leaves out: written at each release
        build from the dependencies it takes, each library's licence named
        by its POM (or a parent's) with the full text kept in
        `app/android/notices/`, the two BSD parts whose copyright the POMs
        leave out given by hand (libyuv in CameraX, protobuf-lite in
        AndroidX's datastore), and the notices that Google's closed
        libraries (Play services, Firebase, ML Kit) carry inside them; a
        licence the build does not know stops it, so a new Maven dependency
        cannot go out unlisted (a library added as a file would need its
        notice added by hand; there are none). Written from the build, not
        kept as a list, so that it cannot fall behind the dependencies.
      - **A host's page and a group's**, as the web app's scopes: the name
        in a host's or group's line opens it, over the list, the rest of
        the line still folding; on it, only that host's or group's
        sessions, their counts and search, a way back to the level above,
        and New agent where they are all in one group; a chat opened from
        it goes back to it.
      - **Tables in replies**: one wider than the reply keeps its first
        column in view while the rest scroll under it, the edge that hides
        more fading what is under it, how many columns are out of sight
        (tapped, it scrolls to them), and Full screen, which opens it on a
        page of its own, where a phone turned sideways shows more.
      - **The iPad and other wide screens**: the app is built for iPad
        (both device families, every orientation, Split View and Slide
        Over), and from 700 points wide and 500 high, as the web page's
        breakpoint, the list sits in a column beside the chat or Settings,
        the chat's row marked and neither with a way back; as on the web,
        its edge drags it between 280 and 560 (380 at first, the chat
        keeping 400) and a button at the start of the chat's header hides
        it, both kept on the device. The chat's header keeps to the
        messages' column, 640 in the middle, the button and the actions in
        gutters of one width either side. Narrower (Split View, every phone,
        a phone on its side) it is as on a phone. Sheets there are at most
        512 wide, in the middle, as the web page's.
        The same rule holds by width on Android, for tablets and opened
        foldables. Crossing the width keeps what is open. The App Store
        submission therefore carries iPad screenshots, and Apple reviews it
        on an iPad. Rejected: iPhone only, which Apple does not let a later
        update undo for an app already on iPad.
      - **A hardware keyboard** (an iPad's, a tablet's), as the web page's
        keys where they fit: in the message box Return sends, Shift-Return
        makes a new line, Option (Alt)-Return queues and Esc leaves the
        box; outside a field n opens the next session waiting, / or ⌘F the
        search, ⌘, or ? Settings, and Esc stops the turn; Settings lists them
        beside the list. Return sends only while the screen's own keyboard
        is down (over 100 points of it is up: its return key is a new
        line), since some Android keyboards send their return as a key.
        Rejected: Apple's ⌘-held list of shortcuts and Android's, which
        Flutter cannot fill.
      - **A phone on its side** (landscape, under 500 points high, as the
        web page's): the chat's header is one line, the way back, the
        title, the cost and the actions, and the message box grows to three
        lines rather than six (the web page's to 100 pixels rather than
        200), so that with the keyboard up the chat keeps room. Everything
        is clear of the notch and the rounded corners: the list and
        Settings are inset by the safe area, and the chat's rows, header
        and box by it while their backgrounds reach the edges.
      - **Images**: a message's as thumbnails that open full screen, and
        pictures chosen from the phone's photos, made to fit pi's limits as
        they are picked (the platform's picker, which asks for no
        permission), or taken with the camera, as the web's file input
        offers on a phone: the composer's button asks which, the photo goes
        through the same picker at the same size and quality and the same
        checks, and Android asks for the camera as it opens, as for the
        join scanner. The camera's purpose string: "PiRC uses the camera to
        read a join code, and to take a photo you choose to send in a
        message."
      - **Drafts**: a file per chat in the private folder, for a week, the
        newest hundred.
      - **Capitals**: the composer and a question's note start each
        sentence with a capital, as a phone's own message boxes and the web
        app's do; Flutter's fields default to none. A question's typed
        answer does not: it is often a name or a path.

    **Stores and identifiers**:
    - **Reaching the relay.** A self-hosted relay on a private network
      needs the phone's VPN set to connect when needed, or notifications
      are mostly the fixed text and the app is empty away from it.
    - **Google Play**: the app is "PiRC: Pi AI Coding Agent" in the store,
      PiRC on the phone, free with a subscription (step 15), with Play app
      signing. Play checks each upload against an upload key (RSA 4096,
      PKCS12) while it signs the app with its own key. The key and its
      password are kept by the publisher outside the repository and given
      to the build as environment variables (`app/README.md`); a release
      build without them stops rather than sign with another key, since a
      first upload signed with any key would make that key the upload key.
      Every upload carries the notices of the Android libraries Gradle adds
      (Licences, above).
    - **The build number** is one counter for both stores (`pubspec.yaml`).
    - **Pushes**: the Firebase project for Android's pushes, from which the
      push gateway's credentials for Google come, and the Apple developer
      account; the push gateway runs at `push.pirc.dev`.
    - **Bundle IDs**, under the publisher's domain: `dev.pirc.app` for the
      app on iOS and Android, `dev.pirc.app.notifications` for the iOS
      notification extension; Play fixes its application ID at the first
      upload.

    **Export compliance**: the app declares `ITSAppUsesNonExemptEncryption`
    false, in the app's and the notification extension's Info.plist, so
    that App Store Connect does not ask for each build. Its encryption is
    all exempt: TLS for its connections, through the platform; Ed25519
    signatures that authenticate it to the relay; and the platform's
    Keychain and Keystore (AES-GCM on Android) for its keys at rest.
    Nothing proprietary, and no encryption of what it shows beyond the
    standard protocols. End-to-end encryption of announcements, if it
    comes, is a change to revisit this.

    **Where it lives**: `app/`, a Flutter project outside the pnpm
    workspace. Its Dart types are generated from `proto/` by
    `buf.gen.dart.yaml`, apart from `buf.gen.yaml`, so that
    `sh/generate.sh`, the relay, the web app and their deploy need no
    Dart; `sh/app.sh` generates them and runs `flutter analyze` and
    `flutter test`, which `sh/check.sh` runs when Flutter is on `PATH`
    and otherwise says it skipped. The client logic it ports from
    `web/core` is held to the same cases (`cases/`).

    **Why Flutter.** Mostly because the app is written by agents: they
    check a screen in Flutter's tests without a simulator, its toolchain is
    one and changes slowly, and its publishing has no layer between it and
    Apple's and Google's tools. What React Native would have shared is
    small. What weighed:
    - *What could be shared.* Only `web/core`, about 1,400 lines: the
      live sessions, chats, requests and their results. The page is
      React for a browser and is not reused by either. The relay
      connection (`relay-client`) is Node's and is written again for
      either. With Flutter, `web/core` is ported to Dart and kept in step
      with the TypeScript by test cases both run: recorded relay frames
      and the views they must produce.
    - *Native code either way.* iOS's notification extension is Swift
      whichever is chosen (above), and so are the key's storage and the
      push registration's glue.
    - *Agents building it.* What matters is how fast they can check their
      own work. Flutter's tests draw widgets, and compare them with saved
      images, without a simulator, and one toolchain (`flutter analyze`,
      `flutter test`) covers it; Dart and Flutter change slowly. React
      Native's tests do not draw, so seeing a screen needs a simulator, and
      its stack (React Native's releases, Expo's every few months, native
      modules) changes faster than what agents know of it. TypeScript is
      what agents know best, and the repository's other code is
      TypeScript.
    - *Publishing.* The same for both where it is hard: Apple's signing,
      provisioning and review, Google's console and review, TestFlight
      and Play internal testing; iOS builds need a Mac. Expo adds a
      layer over it (cloud builds, managed signing, updates of the
      JavaScript without a store release), which helps or gets in the
      way; Flutter builds with its own commands (`flutter build ipa`,
      `flutter build appbundle`) and uploads with Apple's and Google's
      tools or fastlane, with no hosted service of its own.
14. **Hosted relay**: multi-tenancy, end-to-end encryption and device-signed
    registration (section 5). End-to-end encryption and the device-signed
    list are in `docs/e2e.md`, built from standard parts, so that a reader
    can recognise each and need check only how it is used: libsodium
    everywhere, a Noise channel between each client and each pi process,
    one list signed only by the account's phone, `crypto_box` for what the
    relay stores, and joining by a QR code or its text. Its section 10 says
    why an earlier design, with a protocol of PiRC's own for the list and
    its keys, was set aside. Stages 1 to 3 below were built on that earlier
    design; what remains of them is said there, and stage 5 builds the
    cryptography again.

    **Decided**:
    1. **Price.** The hosted relay comes with the app's subscription: an
       account is free while any of its phones has a live subscription or
       trial, and the browsers on it are included. The app's price
       (step 15) is unchanged. 2026-11-28: there are no accounts with no
       phone, so nothing is paid on the web: a browser only joins a
       phone's account, by its QR code, at no extra cost. Before that, an
       account with only browsers was to pay on the web, through Stripe or
       a merchant of record.
    2. **Signing up and joining** are anonymous and one tap, with no email
       or password: a phone creates the account, and every other device
       joins with a QR code it shows, or the same value as text, which the
       account's phone scans or has pasted in (`/pirc join` on a machine).
       The join and the account's device list are in `e2e.md`, sections 3,
       6 and 7. Abuse is held off by:
       - App Attest or Play Integrity when a phone creates or joins an
         account, and the subscription check above, per account. These
         stop abuse only; they never stand in for the device list.
       - A hostname of its own for the relay, `relay.pirc.dev`, on a server
         apart from the site and the push gateway.
       - Caps per account and per address, sized so that the server
         in 3 holds 500 accounts.
       - A switch that closes sign-ups (new accounts then need an invite
         code), account deletion from the app, and an abuse@ address.

       Test builds need a test key, since simulators and emulators fail
       attestation.
    3. **Where it runs.** On a shared server at first, a dedicated one
       later (5). It runs release tags only, not the main branch, with an
       off-site backup every hour and an outside check that alerts when it
       stops answering. The backup is `pirc-relay backup-hosted OUT`, run
       beside the running relay: a consistent copy of `hosted.db`, the
       hosted mode's only state on disk, checked before it replaces OUT. Its availability is best effort, and the terms say
       so.
    4. **Terms and privacy.** The hosted relay's terms and its privacy
       policy are written from templates, without legal review; the
       readings below are the publisher's own, and their risk is accepted
       until advice says otherwise:
       - the EU's requirement of a representative in the Union not
         applying, under its exemption for occasional processing that is
         unlikely to risk people's rights;
       - the UK's Online Safety Act not applying, since the relay carries
         end-to-end encrypted traffic between one person's own devices and
         offers no way to share with others;
       - addresses kept in logs for 14 days;
       - the hosting provider's data processing agreement in place.

       For hosted accounts the subscription is checked, so the line in
       step 15 that the app sends PiRC nothing about the subscription holds
       for self-hosted relays only, and the privacy policy is to say so.
    5. **When it moves to a server of its own**, at the first of:
       - an abuse complaint that reaches the hosting provider;
       - more than 1 TB of traffic a month, or more than 20% of the
         shared server's CPU, sustained;
       - 500 accounts.
    6. **China mainland**: the hosted relay, with its end-to-end
       encryption, is not offered on App Store storefronts in China
       mainland; the app checks its storefront. There PiRC stays
       self-hosted only. Apple asks apps sold in China mainland to declare
       AI-generated services and features needing a Security Assessment,
       such as end-to-end encrypted messaging. PiRC offers no AI service of
       its own (it controls the user's own pi), so it declares No to both.

    7. **The hosted web client's page** is served as fixed files from
       Cloudflare Pages, apart from the relay, so that getting into the
       relay does not give anyone the page. Every client can run commands
       on every host, so whoever controls the page's code controls every
       account with a browser on it; with the page apart, that takes
       Cloudflare Pages or the publisher's deploy of it, not the relay
       (`e2e.md`, section 7).

    **The order of the build.** Each stage ends tested. The self-hosted
    product keeps shipping unchanged meanwhile (`e2e.md`, section 9), so
    until stage 6 the hosted code is kept out of every release: compiled
    out of the app by a `--dart-define`, as `PIRC_STORE` is (a switch at run
    time would be a hidden feature, which App Review refuses), and not
    registered in the extension. Until stage 7, `v1alpha2`, a computer's
    account files and the `pirc-e2e:` value may change; the first public
    release fixes them.

    0. **`e2e.md` decided**: its proposed parts taken as the design, before
       any code.
    1. **Foundations**: the `v1alpha2` messages in `proto/pirc/v1alpha2`
       (`e2e.md`, section 9), named before any code, so that `buf breaking`
       and `cases/` cover them. The cryptography of the earlier design,
       with its vectors and exchanges, is gone; stage 5 builds it again.
    2. **The relay's hosted mode**: chosen when the relay starts, refusing
       `v1alpha1` altogether, beside the self-hosted mode, whose registry
       stays as it is. It is `relay/internal/hosted` (AGPL-3.0, as the rest
       of the relay), run by `pirc-relay serve-hosted --origin wss://…`, a
       command built only with the Go build tag `hosted`, so that until
       stage 6 no release has it and the release binary links what it
       otherwise would. Hosted accounts are in a store of their own,
       `hosted.db` in the data directory, by `modernc.org/sqlite`
       (BSD-3-Clause, a translation of SQLite to Go, so the relay still
       builds with `CGO_ENABLED=0`), since the self-hosted registry is one
       JSON file rewritten whole on every change; it and its modules join
       `NOTICE` and `third_party/` when the hosted mode first ships. It
       keeps accounts, sign-up, attestation, subscriptions, the lock and
       routing within an account, with no labels anywhere, attestation and
       the subscription check behind an interface, with a test verifier.
       After `SignedUp` the phone logs in again with the account's ID,
       rather than the connection changing account. The relay stores push
       handles but wakes nobody until the app's notifications (stage 5).
       It serialises every change under one lock, store writes included,
       which is enough for a beta.
    3. **Hosts, and the client logic in TypeScript**: rebuilt on the new
       design in stage 5 (parts 3, 6 and 7). What stays:
       - the extension's release bundle is built with `PIRC_HOSTED` false
         and the hosted modules left empty (`sh/bundle.ts`), so that no
         release carries them until stage 6; from source they are on;
       - answers kept for repeats are keyed by the client's key, and only
         for requests that change something, which is all a retry can run
         twice; `Host.succeeding` hands them over across a `/reload`, both
         ways, from any version that keeps them in `replies`;
       - `/pirc join` takes the hosted relay's origin as its argument until
         the relay's domain is chosen (stage 6), which then becomes its
         default.
    4. **The stores' checks**: App Attest on a real iPhone, Play Integrity
       on a build from Play's internal track (it gives a real verdict only
       there), and the App Store Server API and the Play Developer API for
       subscriptions; and what the relay does with sandbox purchases, which
       every TestFlight and App Review purchase is, and with an account
       whose subscription lapses (TestFlight's do, within days). The checks
       are `hosted.Stores` (`relay/internal/hosted/stores.go` and the files
       beside it), turned on by `serve-hosted`'s store flags; the phone's
       side is a screen in Settings, compiled in only with `PIRC_HOSTED`
       (`app/lib/hosted/try_stores.dart`), over an `attest` channel and the
       store channel's `proof`.
       - An attestation binds framed("pirc-attest-v1alpha2", the relay's
         origin, the login's nonce, the device's key): App Attest takes
         its SHA-256 as clientDataHash, Play Integrity's classic request
         base64url of it as its nonce. So one attestation is good for one
         login of one key, with no round trip of its own, and App Attest
         makes a new key for each sign-up or join.
       - App Attest needs no capability on the App ID: a TestFlight build
         without the entitlement attests in the production environment.
         The development environment, and the stores' sandbox and test
         purchases, are taken only by a relay started with
         `--store-sandbox`, which a relay of test builds is.
       - The test attestation (`--test-attestation`, any non-empty
         bytes) is for local runs, and for a sandbox relay beside the
         stores' checks, so that scripted end-to-end runs and test builds
         from the stores share one relay. `serve-hosted` refuses it
         beside the stores' checks without `--store-sandbox`, so a relay
         that takes real purchases never takes it. An account a test
         attestation made counts as subscribed; one a store's attestation
         made has its subscription asked of the store, at sign-up and
         after, as on any relay.
       - The subscription is proved by the store, not the app: Apple's
         signed transaction (`jwsRepresentation`), checked to Apple Root
         CA - G3, then its state asked of the App Store Server API by the
         original transaction ID with an In-App Purchase key; Google's
         purchase token, asked of the Play Developer API
         (`subscriptionsv2`). A cancelled subscription counts until its
         paid time ends; grace counts; billing retry, expiry and refunds
         do not.
       - The relay keeps each account's subscriptions (store, ID, end,
         sandbox) and asks the store again daily, and hourly once one is
         past its end, logging renewals and lapses.
       - Google's side uses the Firebase project's service account, given
         the app's financial data (the purchases API) in Play Console,
         with the Play Integrity API linked to that project; Apple's an
         In-App Purchase key of its own.
       - The native `attest` code and the Play Integrity library are in
         every build, unreachable without the screen, which only a
         `PIRC_HOSTED` build has.
       - The relay closes a removed device's connection only once the
         removal is written: a close sent as soon as it was queued could
         win over the frame, and the device would never learn of its
         removal.
       - **A lapsed account**: an account whose every subscription has
         lapsed, past the stores' own grace and billing retry, is locked:
         its hosts and read-only keys are refused at login, and a client
         logs in (`Welcome`'s `locked`) only to renew, with a subscription
         the store proves (`RenewSubscription`), or to delete the account.
         A renewal unlocks it at once. Locked for 60 days, it is deleted,
         its attestation and store IDs with it. Keeping an account costs
         about 10 KB, so the deletion is for privacy, not space: the relay
         would otherwise hold, for good and in its backups, the device
         lists and store IDs of people who have left. The relay does this
         (`relay/internal/hosted/lock.go`); the app's side, a locked
         account's screen with Renew, comes with stage 5.
       - **Sandbox purchases**: the stores' sandbox and test purchases
         count only on the closed beta's relay (stage 7), since every
         TestFlight purchase is one; the public relay (stage 8) refuses
         them, but for the stores' review installs (stage 6).
    5. **The design built**: `e2e.md` in nine parts, each finished before
       the next:
       1. **Checks**, nothing merged: libsodium in Node, the three browser
          engines, the app on iOS and Android, and the notification
          extension, all giving the same bytes; folders flushed on macOS
          and Linux.
       2. **The design in, the earlier cryptography out**: `e2e.md`
          replaced (2a); then, in one change since the relay and its
          clients speak one protocol (2b), the earlier design's code and
          test files removed, and the relay's hosted mode left with
          accounts, sign-up, attestation, subscriptions, the lock and
          routing. The login challenge is verified by Go's
          `crypto/ed25519`. `/pirc
          join` and `/pirc leave` return in part 6, and the hosted end to
          end test in part 9. `extension/test/old-code.ts` checks what a
          release before the hosted relay does with `host.json`'s
          `pirc-e2e:` value, and answers kept across a `/reload` from it
          and back.
       3. **The shared pieces**: the list, its checks, the sealed
          announcement and names, in TypeScript and Dart, with test files
          every language agrees on (Swift opens a box and checks the list,
          Go checks the list).
       4. **Noise** in TypeScript and Dart over libsodium, held to the
          published vectors and run against each other.
       5. **The relay**: each account's newest list deciding whom it
          admits, channel messages routed, the sealed copies stored, the
          join's lookup. In pieces, each with its rules here: the list
          (5a), the sealed copies (5b), channels (5c), the join's lookup
          (5d), and waking phones through the push gateway (5e). The
          list's rules:
          - **The store**, `hosted.db`, holds per account only the newest
            version: its signed bytes, counter and body hash, and the
            account's phone's signing key (version 1's one device), unique
            across accounts; the names sealed to each client; the keys
            removed from the list; a row per listed device (last seen,
            push handle); attestations and subscriptions. The bytes are
            checked again (`CheckList`) whenever they are read from disk,
            and anything but accepted refuses the account's logins with
            `INTERNAL`, logged. Its layout is `PRAGMA user_version` 2;
            the relay refuses to start on a file that has tables and
            another version, saying to move it away. There is no
            migration from a file without lists: an account made before
            has no signed list and cannot be given one.
          - **Signing up** sends version 1, checked in first mode with the
            login key as the phone's: refused is `INVALID`, unsupported
            `VERSION_UNSUPPORTED`. The account's ID is SHA-256 of its body.
            A phone key that made an account is told its ID again for the
            same bytes (a lost answer, retried: Ed25519 is deterministic),
            and `CONFLICT` for others. One transaction writes the account,
            its list, the phone's device row and its attestation.
          - **Logging in**: the account's newest list must have the key, a
            device's signing key in its role (1 a computer, `HOST`; 2 a
            client), or a phone's read-only key as `READ_ONLY`. `Welcome`
            carries `list_counter`, and `list` when that is above
            `Hello.list_counter`. A read-only key's login is its phone's
            last seen. A key a version removed gets `List` with the newest,
            then `UNAUTHENTICATED` "removed" and a close, so that a device
            removed while offline learns of it; the relay keeps the removed
            keys until the account is deleted. Anything else is
            `UNAUTHENTICATED`, decided only after the challenge.
          - **A newer version** comes in `PublishList`, from any client or
            computer of the account, a locked one's clients included; not
            from a read-only key. The signature decides, not the sender: a
            device whose list is newer than `Welcome.list_counter`
            publishes it. Checked in later mode against the stored phone
            key, account ID and counter: accepted is taken, then `Done`; the
            relay's own version again is `Done`; another with its counter
            is `CONFLICT`, logged as an error, and an older one `CONFLICT`,
            each followed by `List` with the relay's; unsupported is
            `VERSION_UNSUPPORTED`, refused `INVALID`, and nothing is kept.
            The relay is upgraded before the apps whose lists it would
            refuse.
          - **Taking it**, under the server's lock and in this order: one
            transaction replaces the list and, for each device removed,
            deletes its device row, the names sealed to it and its
            attestations, and records its keys as removed, committed with
            `synchronous=FULL`; then in memory the list is replaced, the
            removed connections' sessions, channels and joins end, and
            copies sealed to removed recipients are deleted; then `Done`
            to the sender, `List` to every other connection of the
            account, removed ones included, and `Devices` to watchers;
            last, each removed connection takes no more frames, is queued
            nothing more, and closes with 1008 once its `List` has been
            written, or after five seconds.
          - **Removed** means that no device of the new version has the
            connection's key (a signing key, or a read-only key) with the
            same role and the same five keys: a device listed again with
            another role or other keys is a removal and an addition. The
            account's phone stays on every version (its signing key is
            pinned), so a change to its other keys removes only what
            changed: its old read-only key, which is recorded as removed
            and whose connections close, and the names sealed to its old
            box key. Its signing-key connections, device row and
            attestation stay.
          - **`Devices`** has one entry per device of the newest list, in
            its order, by signing key.
          - **Deleting the account** is the account's phone's alone, by its
            signing key, locked or not, as a primary device deletes an
            account and linked devices cannot. One transaction deletes
            every table's rows of it; its sessions, joins and connections
            end.
          - **Caps**, each a `Config` field: 30 versions taken an hour per
            account, counting only versions the check accepts, so that no
            device can spend the cap on frames that are not the phone's;
            64 connections per key and 512 per account at once, not
            counting removed connections waiting to close.
            The list's own caps (10 clients, 50 computers, 16 KB) are
            `CheckList`'s.

          The sealed copies' rules (5b):
          - **Announcements and notices** come in `SessionAnnounce`, only
            from a computer, for its own key and its connection's instance
            ID (a host endpoint's, below, for any instance of its key), as
            `SealedCopy` lists (`payload` is gone): `announcements`
            to the box keys of clients on the relay's newest list,
            `notices` to the notification keys of phones on it. At most 10
            of each kind, one per recipient, each 40 to 8,192 bytes (the
            largest honest copy, every field at its cap and a 128-byte
            session ID, is 6,005); a recipient twice, an 11th copy or one
            too short is `INVALID`, one too long `TOO_LARGE`, and what was
            stored stays. A copy to a key not on the list is dropped and
            the rest kept, since a computer's list may lag the relay's.
            Each announcement replaces both kinds of the session's copies
            wholly. They live in memory with the session, never in
            `hosted.db`: a relay restart loses them until each computer
            announces again.
          - **To each client**, `SessionList` and `SessionUpdated` are
            encoded per subscriber: an entry's `sealed` is the copy sealed
            to that client's box key, or empty. `SubscribeSessions` is for
            clients only.
          - **The read-only key** sends only `FetchNotices` (and `Error`);
            anything else is `PERMISSION_DENIED`. `Notices` holds every
            notice sealed to its phone's notification key, with its session
            and when the relay took it, in frames of at most the frame
            limit, `more` on all but the last.
          - **Host endpoints**: a computer may log in as one connection
            for all its pis (`Hello.host_endpoint`, with an instance ID of
            its own), and `Welcome.host_endpoints` says the relay takes
            them. It announces any instance of its key; each entry carries
            its instance (`SessionEntry.host_instance_id`, empty for a pi
            connected directly), and `DeviceStatus.host_instance_ids` lists
            a computer's connected host endpoints. It keeps the instances
            it has announced routable while connected, until it says the pi
            has gone (`InstanceGone`, which also ends its sessions of that
            instance). Any connection of a key that announces a session of
            that key takes it over, a host endpoint from its pi or the
            reverse. A direct pi still announces only its own instance.
          - **The keep**: a computer's connection that closes with sessions
            (a crash, a restart, an update, a ping dropped) keeps them, as
            they were, for 10 seconds (`Config.SessionKeep`); a connection
            of the same key that announces one takes it, and the rest end
            then. Kept sessions count toward the account's caps and keep
            it in memory. A removed device's connections keep nothing, and
            a kept session whose computer is removed ends at once. Logging
            out is a `SessionEnd` for each session, then a close.
          - **Deleted**: an announcement when its session ends (`SessionEnd`,
            the keep after its connection closed ending, its computer
            removed) or its recipient is removed. A notice stays fetchable for ten minutes after its
            session ends, so that a push sent at a turn's end still shows
            something when pi quits; the account stays in memory meanwhile.
            It goes at once with its computer's or its recipient's removal,
            and with the account.
          - **Names**: `PublishNames` only from the account's phone (its
            stored signing key), one copy per client on the list, to its box
            key, 40 to 32,768 bytes, refused and dropped as announcements
            are. Each publish replaces every copy, in `hosted.db`'s `names`
            table, `Done` once committed; each watcher's own copy is in
            `Devices.names`, at `WatchDevices`, in every `Devices` and to
            every watcher after a publish. A copy goes with its recipient's
            removal and with the account.
          - **Caps**, each a `Config` field: announcements 5 a second per
            connection, 20 at once; 32 sessions per connection and 256 per
            account; for a host endpoint, the account's 256 sessions, 256
            announcements at once and 5 a second per session it carries,
            and a frame queue and byte cap that many times the connection's,
            at most 16 times (64 MiB); 2 MiB of sealed copies in memory per account, kept
            notices included; 30 notice fetches a minute per read-only
            connection; 30 names publishes an hour per account; past each,
            `RATE_LIMITED`.

          Channels' rules (5c):
          - **Addressing**: a computer logs in with `Hello.instance_id`, its
            pi process, 1 to 128 bytes; anything else sends none. A client's
            `OpenChannel` names the computer's signing key and the instance
            ID, with IK's first message, exactly 96 bytes; the relay sends it
            to the newest connection of that key and instance in the account
            (a newer connection takes new channels; older channels last
            until their connection closes); failing one, to the newest host
            endpoint of that key that announced the instance, naming it in
            `requested_instance_id`, so that an older client's channel to a
            pi reaches it through its host endpoint. Failing that, an open
            to the instance of a kept session, or of the host endpoint that
            announced it, waits until a connection it would be routed to
            logs in or announces, and goes to that one: for the host
            endpoint's own instance, the next host endpoint; for a pi's,
            whichever connection takes the pi's session or comes back
            with its instance. It fails once no kept session it may be
            for is left; otherwise
            the relay answers `SESSION_NOT_FOUND`. Only a client opens,
            only to a computer of its own account.
          - **IDs** come from one counter for the relay's run; the client is
            answered `ChannelOpened`, and the process given the ID and the
            message only, not who opened it, which Noise's static key says.
          - **Bytes**: each `ChannelMessage` is 16 to 65,535 bytes, passed
            on unread and in order (one reader and one queue per
            connection); anything else is `INVALID`. Nothing is kept for an
            end that is gone.
          - **Ends**: either side's `CloseChannel` is passed to the other.
            The relay closes a channel, telling the ends still connected,
            when either connection goes (`SESSION_GONE`), either device is
            removed (`PERMISSION_DENIED`), the process has sent nothing 30
            seconds after the open (`TIMEOUT`), or more than 1 MiB or 64 frames
            (a quarter of the connection's frame queue) are queued toward one
            end of it (`RATE_LIMITED`): a slow reader costs one
            channel, not its connection, whose own 4 MiB queue cap still
            closes the connection.
          - **Caps**, each a `Config` field: 64 channels per client
            connection, waiting opens included, 128 per process connection,
            30 opens a minute per client connection, the 30-second wait and
            the 1 MiB queue. A waiting open counts toward the 30 only when
            sent on, and an open to a host endpoint counts as one over the
            sessions it carries, since after its restart every client
            reopens at once, and an older client one channel per pi.
          - `Attach`, `Detach` and `Routed` are gone (21, 22 and 40
            reserved): who reads a session is inside its channel. The frame
            limit is 1 MiB by default, at least 512 KiB; the largest frame
            is `PublishNames`, about 330 KB.
          The join's rules (5d):
          - **The lookup** is 8 Crockford base32 characters, upper case,
            made at random by the new device. Only the account's phone, by
            its stored signing key as a client, looks one up; another
            client's lookup is `PERMISSION_DENIED`, spends none of the
            account's or address's lookups, and leaves the wait. Each
            lookup pairs once.
          - **What the relay holds**: for a wait, the lookup, the
            connection, the attestation's result and the start; for a join,
            its ID, the lookup, the two connections and the two sides' keys,
            the steps passed, a timer and the attestation's result; of the
            steps, those a side has not answered yet, and each side's last.
          - **A side that goes**: a join outlives the connection of either
            side, or both, for two minutes, since on one phone the app left
            behind loses its connection within seconds of the switch. The
            device takes its place again by waiting under the same lookup
            with the same key (`JoinPaired` again, with the same ID); the
            phone, by logging in to the account with its key. A side that
            does not come back ends the join; a device back after its join
            ended is sent `JoinEnded`. Only the side's own key, proved at
            login, takes its place, and the steps are as unreadable to the
            relay as before.
          - **Steps lost with a connection**: a step written to a
            connection that is going may never arrive, and a side sends
            nothing while it has no connection. The steps alternate, so a
            side's next step says it has the ones before: the relay keeps
            the steps a side has not answered and sends them again when it
            comes back. The device sends its last step again on coming
            back; the relay drops a step that repeats its sender's last
            (Noise messages never repeat), and so does the device.
          - **A new lookup** from the phone while it is in a join ends that
            join (the device is sent `JoinEnded`): the phone put back in a
            join it gave up would otherwise be held in it.
          - **Steps**: one Noise message each, at most 65,535 bytes (`TOO_LARGE`,
            not counted), and at most 8 per join; the ninth ends the join
            (`INVALID`).
          - **Timeouts**: a wait ends with `TIMEOUT` after ten minutes, and
            a join paired from it ten minutes after the wait began.
          - **The attestation** of a phone joining is kept with the join and
            written for its key only when the account's phone publishes a
            version of the list that lists that key while the join is
            alive, so that a join that fails leaves nothing stored.
          - **Caps**, each a `Config` field: 4 waits per address and 1,024
            on the server, 20 lookups an hour per account and per address,
            and a connection logged in without an account and in no wait or
            join is closed after ten minutes.

          Waking phones (5e):
          - `SessionAnnounce.push` wakes the account's phones through the
            push gateway (`--push-gateway`, none by default, as the
            self-hosted relay's): `POST {gateway}/v1/wake` with the
            phone's handle, for each client on the account's newest list
            that has a stored push handle and is connected under neither
            its signing key nor its read-only key. Only the announcing
            computer's account is woken, and nothing of the sealed copies,
            the session or the account goes to the gateway. At most one
            wake per phone every 10 seconds (`WakeWindow`), and one more at
            the window's end if asked for meanwhile and the phone still
            sleeps; 8 in flight. A handle the gateway answers 404 or 410
            for is unregistered.
       6. **The computer**: its keys and list files, a channel per client,
          sealed announcements; `/pirc join` and `/pirc leave`.
          In a hosted account (6a, `extension/src/account.ts`,
          `channel.ts`, `hosted.ts`):
          - **Files**: an `account` folder beside `host.json`, only on a
            computer that has joined: `keys` (an Ed25519 seed and two
            X25519 secrets, a fresh set for each account, so two accounts,
            or a self-hosted relay and the hosted one, see unrelated keys),
            `account.json` (the account ID, the phone's key, the relay's
            origin) and `lists/<counter>`, written as `e2e.md` section 3
            says. A version is checked each time it is read, and one that
            fails is reported and skipped. A list without this computer
            stops it ("removed from the account"); two versions with one
            counter stop it too, and say so.
          - **Connecting**: the account's files decide, never `host.json`'s
            `relay`, and not at all while `PIRC_RELAY` is set. It logs in
            with `Hello.instance_id` the process's, and empty `label` and
            `software`.
          - **A channel** (`channel.proto`): the process is IK's
            responder; the client's first frame is its list, checked and
            stored before the client is looked for, and nothing is sent
            before that; the answer is `ListState` (the counter, and the
            list when newer), then the session's whole
            `SessionAnnouncement`, then the session's messages, each naming
            its session. A frame is cut into Noise messages, a flag byte
            then at most 65,518 bytes, and is at most 1 MiB and 4 KiB. Flow
            is the same both ways: each side counts the messages it takes
            (`received`, once it has taken 8 or 128 KiB), and keeps at most
            16 messages and 256 KiB in flight beyond the other's count,
            under the relay's per-channel cap; a client keeps the sum over
            its channels under its connection's cap by holding its counts
            back. The process holds up to 4 MiB more before it ends the
            channel (`RATE_LIMITED`). A reply goes to the channel its
            request came on, or, once that has closed, to the client's
            newest, so a repeat sent on a new channel while the first is
            still pending gets its answer. At most 16 channels wait for a
            client's list, and 128 in all; one waiting 30 seconds is
            closed.
          - **A newer list**, from the relay or a client's first frame
            (which is then published to the relay), closes the channels of
            clients no longer on it and seals every session again. The
            folder is also read before each channel and every ten seconds.
          - **Another process leaving or joining**: each process keeps a
            hash of the `keys` and `account.json` it opened, and checks it
            before every list it stores, at each login and with each read of
            the folder. Once it differs or is gone, the process stops
            ("left the account"), closes its channels and writes nothing more
            there, so `/pirc leave` or a new `/pirc join` in one pi reaches
            the computer's others within ten seconds. A `/reload` into code
            from before this cannot stop the hosted connection the newer
            code had; it lasts until pi exits.
          - **Sealing**: the announcement (the session's name, or its first
            prompt; its folder; the model's name; `host.json`'s label; the
            notice's text) to each client, the notice to each phone, the
            announcement's ordering value the time or one past the last, the
            notice's its own number, so that sealing it again for a newer
            list does not raise it again.
          Joining and leaving (6b, `extension/src/join.ts`, `e2e/join.ts`,
          `JoinOffer` and `JoinAccept` in `account.proto`):
          - **`/pirc join [relay-origin]`**, at pi's terminal only and not
            while `PIRC_RELAY` is set, joins the hosted relay
            (`wss://relay.pirc.dev`; the closed beta's
            `wss://hosted-test.pirc.dev` when named). It makes
            fresh keys, a 32-byte secret and a lookup, waits under the
            lookup, and shows, until the join ends, that whoever uses the
            code gets full control of the machine and that it works once
            for ten minutes (on the wall clock as well as a timer, which
            does not run while the machine sleeps), then the QR code (level M, drawn as
            `pirc-relay`'s are) and the text.
          - **The text**: `PIRC1`, the lookup, then the secret in Crockford
            base32, upper case: 65 characters. It is read in either case,
            ignoring spaces and hyphens and anything up to a `#`, so a link
            can carry it after `#`.
          - **The steps**: XXpsk3 with the phone as initiator, the secret as
            the pre-shared key and framed(`pirc-e2e-v2 join`, version 1,
            the lookup) as the prologue (three steps); the computer's
            `JoinOffer` (fourth); the phone's `JoinAccept` (fifth), sent once
            the relay has taken the version that adds the computer. An offer
            is the device and a signature over framed(`pirc-e2e-v2 join`,
            the role, the five keys, the handshake's final hash), and its
            channel key must be the static key the handshake proved. The
            computer takes the accept only if the phone's offer checks out,
            version 1 is signed by that phone and holds it as offered, and
            the newer version is signed by it for that account and holds
            this computer exactly. A wrong secret fails at the third step,
            and the code is spent. On success the account folder is written
            whole, replacing any before it, `host.json`'s `relay` is set to
            the marker, and the computer says which phone approved it.
          - `/pirc enrol` is refused while the computer is in an account.
          - **`/pirc leave`**, at pi's terminal only: the account folder is
            deleted and `host.json` keeps the marker, so no older PiRC
            connects anywhere in its place; the phone is asked to remove
            the computer too.
       7. **Joining** from the app, the web app and the terminal.

          The new device's side, shared (7a, `relay-client/join.ts`):
          - **One joining side for every device**: `DeviceJoin` takes the
            device's role and keys, its channel key as a Noise static key
            and a signing function, so a computer (`/pirc join`, which
            makes its keys with libsodium) and a browser (whose signing key
            stays in WebCrypto, not exportable, and whose channel key it
            opens from its encrypted copy, `e2e.md` section 2) run the same
            steps. The list it takes must hold it in its own role: a
            browser listed as a computer, or a computer as a client, is
            refused.
          - **`cases/e2e/join.json`**: the text made and read, the
            prologue, offers made to exact bytes and checked with the
            reason for each refusal, so that the app's Dart is held to the
            same bytes.

          The app's sides (7b, `app/lib/e2e/join.dart`,
          `app/lib/hosted/link.dart`, `app/lib/hosted/join.dart`; 7c, the
          screens in `app/lib/ui/hosted_join_screens.dart`, reached from the
          hosted account's settings once part 8 gives the app one):
          - **The account's phone adds a device** (`AddDevice`): the code
            scanned or pasted, looked up, XXpsk3 as the initiator, and the
            device's offer checked in the role it gives. A device already on
            the list, or one past the caps, is refused there. Nothing is
            signed until the person confirms, on a screen that says what the
            device will be able to do by role ("A computer: you will be able
            to control it from here"; "A new browser or app: it will have
            full control of all 4 of your computers"; "Another phone: …")
            and asks them to go on only if they hold, or sit at, the device
            showing the code. Then the version that adds it is published
            and, after `Done`, sent with version 1 and the phone's offer.
            Cancelling, or leaving the screen, ends the join at both sides.
          - **A second phone joins** (`PhoneJoin`): as `DeviceJoin`, with all
            five keys as a client and its attestation in `JoinWait`, the
            code shown as a QR code and text, ten minutes on its own clock.
          - **Tested across the languages**: the app's phone adds a
            computer and a browser running the TypeScript over the Go
            relay, and a second phone running its own Dart; a declined join,
            a wrong secret, an unknown code, a list holding the phone with
            other keys, a code past its time.
       8. **The app and the notification extension**: sign-up (the phone
          signs the first version), the list, channels, notices from the
          read-only key on both platforms, additions and removals shown,
          account deletion, the China mainland storefront check (decision
          6). Chosen at first run: a relay of one's own, as now, or the
          hosted one. The export compliance answer is looked at again
          before the first upload with this code in it.

          The account's engine, without screens (8a, `app/lib/hosted`):
          - **The phone's five keys from the two seeds the key store
            already keeps** (`keys.dart`), so that the platforms' stores
            stay as they are and each key is kept as `e2e.md` section 2
            asks: the main seed, behind Face ID or the PIN, gives the
            signing, channel and box keys; the read seed, readable from the
            first unlock, the read-only and notification keys. Each is
            libsodium's `crypto_kdf_derive_from_key` of its seed, under a
            context and number of its own.
          - **The account as the phone keeps it** (`account.dart`): its ID,
            the phone's key, the origin, this phone as listed, version 1 and
            the newest, both checked on every read; in the prefs the
            notification extension shares, never written over a newer
            version another writer kept. The account's phone's counter is a
            file of the private folder, out of backups, saved before it is
            used and never below the relay's newest.
          - **The reconnecting `v1alpha2` connection** (`connection.dart`),
            a port of `relay-client/hosted.ts`.
          - **A channel's client end** (`channel.dart`): IK's initiator,
            the list first, the computer's list state, pieces, and the
            window both ways as `channel.proto` has it. At most 8 channels
            at once, which keeps the relay's queue toward the phone at half
            its caps without holding counts back.
          - **The Client's frames from the account** (`sessions.dart`):
            the existing `Client` speaks `v1alpha1`, so the session list is
            the sealed announcements opened and checked, a channel to each
            process with a session replaces them with the whole
            announcements and carries its messages as `Routed`, and the
            devices come from the newest list. A newer list from a computer
            goes to the relay too; computers no longer listed lose their
            channels and sessions; a list without this phone ends it all as
            removed.
          - **Tested against a real computer**: the Dart phone signs up on
            the Go relay and adds the extension's `Hosted`, joined by
            `/pirc join`'s code (`extension/test/hosted-computer.ts`); the
            session is seen sealed then whole, a request is answered, an
            event comes, a version only the phone had reaches the computer
            by a channel alone and the relay from it, and a removal ends the
            session.

          The account in the app (8b1, `app/lib/hosted/setup.dart`,
          `attest.dart`, `ui/hosted_start_screen.dart`):
          - **The first screen of a hosted build**, before any paywall:
            sign up, "Add this phone to my account" (the code shown for
            the account's phone to add), or "Use my own relay" (the join
            screen of every build). A build without `PIRC_HOSTED` never
            shows it. The screen asks the relay who may sign up: while
            sign-ups need a code, "I have a code" is its one way in, since
            "Sign up" would only ask for the code too; open, both show. The
            subscription is needed with a relay of one's own as with
            PiRC's, so "Use my own relay" on a phone not subscribed
            leads to the paywall, which then offers PiRC's relay again.
          - **Sign-up in one tap**: new seeds, version 1 signed, the
            sign-up attested for its own login's nonce (App Attest or Play
            Integrity with the store's proof; a build with
            `PIRC_TEST_ATTEST` sends the test attestation, for simulators),
            then the account kept. The relay's answer must name the account
            version 1 makes. A sign-up or join that fails keeps no seed.
          - **Kept under the relay key `pirc-e2e:` and the origin**, which no
            self-hosted address can be, so a phone holds one kind of relay
            or the other. The seeds open the account only if they give the
            phone it lists.
          - **On a hosted account the phone's own subscription gates
            nothing** (D1); the account's, as the relay says it, does, with
            the locked screen in 8b2. The session list and chats run over
            8a's engine.

          The devices (8b2, `app/lib/ui/hosted_devices.dart`,
          `app/lib/app/hosted_devices.dart`, `app/lib/hosted/names.dart`):
          - **Settings lists the computers, then the phones and browsers**,
            from the newest list, online or not, under the name the
            account's phone gave each, or a computer's own name from what
            it sealed. A hosted account has no relay address to change and
            no relay to leave there.
          - **Which computers have confirmed the newest list**: each
            channel's answer says the computer's counter, and the highest a
            computer has said is kept. After a change, the account's phone
            opens one more channel to each running process, which gives it
            the version as its first frame and hears its counter back, and
            closes it; the channels in use stay. A computer that has said no
            counter as high as the newest, or none, is shown as not yet
            having confirmed the latest change, which is what a removal
            relies on (`e2e.md`, section 3).
          - **Only the account's phone adds and names.** "Add a device", in
            both sections, opens part 7's screen on the running
            connection's frames, with the counter file of the private
            folder; the version the relay took becomes the account's newest.
            A publish the relay does not answer makes the phone log in again,
            reading the newest before anything else is signed, and the
            screen says the device may have been added.
          - **The names are the phone's own**, kept beside the account and
            the only thing a publish starts from, never a copy the relay
            gives back; every client keeps the highest names ordering it has
            seen, across restarts, and refuses a lower one. A name given is
            signed with the list's counter, sealed to every client and
            published, and sealed again after each device added, so that a
            new client has them; a computer renamed shows its new name on
            its sessions at once. Another phone sees the same list and
            changes nothing.

          The account's life (8b3, `app/lib/ui/hosted_account_screens.dart`):
          - **Who pays and until when**, from each login's `Welcome`, in
            Settings' Account section; a purchase is offered only when no
            subscription carries the account on, or every one that does
            ends within a week and will not renew. A store is named only for
            a subscription the account has there, and a widget test fails
            on any mention of the other platform's store otherwise (D1).
          - **A new account starts the store's purchase first**: given up,
            or waiting for approval, no account is made; bought, the store's
            proof goes in the sign-up.
          - **A locked account** shows only its screen, over whatever was
            open: renew through this phone's store (the proof this phone
            has, or a purchase, then `RenewSubscription`; the relay then
            closes the connection and the phone logs in again, unlocked),
            or, on the account's phone, delete it. "Subscribe" in Settings
            always buys, then gives the proof, and logs in again to show the
            subscriptions the relay now has.
          - **Deleting the account**, from Settings or the locked screen, on
            the account's phone only: asked first, saying that it cannot be
            undone, that the sessions stay on the computers and in which
            stores the account's live subscriptions are to be cancelled;
            then recorded (D5), `DeleteAccount`, and once the relay has done
            it this phone's keys, account and chats go, as on a removal, the
            record last. An answer lost leaves the record: the phone asks
            again at its next login, and a login refused while it is
            recorded is taken as the deletion done.
          - **China mainland** (decision 6): the hosted relay is not offered
            on that App Store storefront (StoreKit's `Storefront.current`,
            `CHN`), nor when iOS gives no storefront, fails, or does not
            answer within three seconds (but to a simulator build, which
            has no App Store account); the app's first screen is then the
            join screen of a relay of one's own. Android's Play has no China
            mainland store.
          - **Export compliance, looked at again**: a `PIRC_HOSTED` build
            encrypts the app's own content with libsodium (Noise channels,
            `crypto_box`), which is not the exempt-only use that
            `ITSAppUsesNonExemptEncryption` false rests on (above). The
            answer for such a build is open, for the owner, before its first
            upload: most likely Yes, claiming the mass-market exemption for
            standard algorithms, with its yearly self-classification report.

          Notifications from the read-only key (8c, `app/lib/hosted/notices.dart`
          on Android, `HostedFetch` in `PircNotices` on iOS):
          - **A woken phone logs in with its read-only key**, made from the
            read seed as the app makes it (both languages held to one seed's
            keys), takes Welcome's newer list if it checks out, fetches the
            notices sealed to it, and opens each with its notification key:
            from a computer on the newest list, for its slot, with an
            ordering value above the highest seen for its session and no
            more than a day ahead. A session first seen shows only a notice
            made after the last wake, so that an install shows no old ones.
          - **What it learns is kept for the app**: a newer list, written only
            over an older one; the highest values (`hosted.notices.v1`),
            only raised. A phone taken off the account is given the newest
            list before its refusal, keeps it, and shows nothing.
          - **The account's subscription gates it, at the relay** (D1): the
            phone's own store is not asked on a hosted account; a locked
            account's read-only key is refused, and the push's fixed text
            stays.
          - **iOS's hosted path is compiled in only for a hosted build** (D3),
            under `#if PIRC_HOSTED`, which an optional
            `ios/Flutter/Hosted.xcconfig` sets (`app/README.md`); the build
            stops when that and the build's `PIRC_HOSTED` disagree.
          - **A relay cannot replay, reorder or repeat a notice**: each is
            checked against the highest seen for its session, before the
            fetch and in it; a session first seen shows a notice made up to
            five minutes before the last wake, for a computer's clock behind
            the phone's. A fetch reads at most 4,096 notices, and values
            older than 30 days are dropped from what is kept.
          - **Tested against the Go relay and a TypeScript computer** that
            ends a turn: the Dart wake shows the notice once, a later one
            again, none after a removal; the Swift wake, run by the same
            test on macOS, shows the same notice.
       9. **Removal and the end to end tests** across apps, relay and pi.

          Removal (9a, `app/lib/ui/hosted_devices.dart`,
          `app/lib/app/hosted_devices.dart`): on the account's phone a
          device's sheet offers Remove, saying first what it does by role (a
          computer's sessions end and no device of the account reaches it; a
          phone or browser loses every computer and forgets the account),
          and asking once more. The version without it is signed with the
          counter file, built on the newest read just then, published, taken
          as the newest, and the names sealed again without it; the probes
          of 8b2 give it to every running process. The phone signs one
          change of the list at a time, removals and additions alike, each
          built on the version the one before published: the relay takes any
          higher counter the phone signed, so two built on one version would
          have the second undo the first. An unanswered publish makes the
          phone log in again, and nothing more is signed until it has read
          the newest from the relay. The account's phone is on every version
          and has no Remove.
          Tested against the Go relay: a computer removed stops, saying so,
          and its session leaves every list; a second phone removed is told
          so and forgets the account; two removals at once both hold, and no
          name is kept for a device gone.

          The end to end tests (9b): a real pi in tmux with the extension
          (`extension/test/hosted-pi.ts`), joined by `/pirc join` typed at
          its terminal, the Go relay, and the app's Dart as the account's
          phone (`app/test/hosted_pi_test.dart`): the computer added by the
          code pi shows, its session seen over a channel, prompted and the
          model's reply received, the turn's notice fetched with the
          read-only key, then the computer removed as Settings removes it
          and pi saying so; pi and its tmux server end with the test
          however it ends. It runs
          with the app's tests where go, node, tmux and pi are on PATH. On
          the iOS simulator, `app/integration_test/hosted_test.dart` signs
          up with the phone's own key store and prefs against a local relay,
          opens the account again and wakes with the read-only key; it found
          that the platform's key store gives read-only bytes, which the
          account's opening wiped in place, and the in-memory store of the
          tests now gives them so too. `xcrun simctl push` posts a local
          notification that no notification extension sees, so the
          extension's own run waits for a real phone (stage 7).
          - **Found on the way**: `/pirc join` showed its text under the QR
            code, and pi cuts a widget taller than its space, so a short
            terminal lost the text a phone's terminal (Termius, Blink) needs;
            the text now comes first.

          After 9b, the relay refuses a version built on an older one it
          held or knew of (docs/e2e.md, section 3), so the one-change-at-a-time
          rule above no longer rests on the phone alone. It takes a version
          built on one it never knew, so a relay restored from an older store
          catches up from whichever device logs in first with a newer list;
          a computer now gives its own at login, as clients did, and the
          phone keeps a removal it did not hear answered and gives it at its
          next login. Tested in Go (built on an older version, or on the one
          a version taken over a gap was built on: refused, the relay's sent
          first; over a gap: taken; a store from before the hashes were kept
          seeded with each newest and its parent) and against the Go relay
          (`app/test/hosted_relay_behind_test.dart`): restored to an older
          store, the phone's newest taken as it is, and a removal the phone
          never heard taken brought back by a computer that holds it, or by
          the phone alone; and a removal made while the relay was down kept,
          nothing else signed meanwhile, and given at the next login.

       **Decisions for the app**:
       - *What gates a hosted phone* (D1): the account, as the relay
         says it, not each phone's subscription. A new account starts the
         store's trial or purchase before it is made, and the transaction
         goes in the sign-up; then `Welcome.locked` gates use and
         notifications, and on a hosted account the local paywall, the
         iOS extension's store gate and Android's wake gate do not apply.
         One subscription, through either store, covers every phone and
         browser. Every client is told the account's subscriptions at
         login (`Welcome.subscriptions`: the store, the end, whether it
         renews), shows who pays and until when, and offers a purchase
         only when none is live, or the live ones end within a week and
         will not renew, so that no one pays twice; Settings and the
         locked screen offer it then, as `RenewSubscription`. The other
         platform's store is named only when this account has or had a
         subscription there ("Paid through Google Play until 12 Dec 2027;
         manage it there" on an iPhone): a new user, or a store reviewer
         who has not bought on the other platform, reads nothing of it,
         and a widget test fails on any mention of it in the screens.
       - *A second phone* (D2) joins as every device does, by showing a QR
         code the account's phone scans, or its text pasted in; it attests
         in `JoinWait`, buys nothing, and is refused on a China mainland
         storefront as sign-up is.
       - *The iOS extension's hosted path* (D3) is compiled out of builds
         that are not hosted: the call into it sits under `#if
         PIRC_HOSTED`, set by an optional `Flutter/Hosted.xcconfig` that
         the build wrapper writes only for hosted builds.
       - *Nothing the relay says deletes anything* (D5): a removal is
         recorded and said before anything is deleted, then the secrets
         go first, the record of the removal last (on a phone: push
         registration, the extension's snapshot, the keychain's items,
         the account, chats, drafts), so that a phone stopped half-way
         finishes when opened. A removal is read only from a list the
         account's phone signed.
       - *Face ID* (D6): the settings stay as they are, with the same
         meaning. On a hosted account the keys behind Face ID (signing,
         channel and box) are used on every connection and every look at
         the session list, so they are held while the app is in the
         foreground, and only time away locks it ("Every time" asks on each
         return, never on each message); the lock switched off asks
         nothing, as now. A choice under "Ask again after", on both kinds
         of relay: "Once", asked when PiRC starts and not again until it is
         closed or the phone restarts.
       - *Caps* (D9): 10 clients and 50 computers (`e2e.md`, section 3).

       D7 (a join cut off) and D8 (the label key) belonged to the earlier
       design.

    6. **Running it**: the abuse guards (caps, the sign-up switch and
       invite codes); the relay's own domain; the server (decision 3); the
       terms and privacy policy on `pirc.dev` (decision 4), `SECURITY.md`
       on the push gateway and the relay having one operator, and the App
       Privacy answers; `abuse@`; deleting an account removes its
       attestation key IDs and store transaction IDs too, says how long
       backups keep it, and tells the person to cancel the subscription in
       the store; and a way through for the stores' reviewers: review
       installs exempt from invites and the subscription, and a demo host
       that shows a fresh join code where a reviewer can read it.
       Built so far: sign-ups open, by invite or closed, kept in the
       store and set by `pirc-relay signups-hosted` while the relay runs
       (a relay's `--signups` before any is set: invite, or open with
       `--test-attestation`); invite codes made by `pirc-relay
       invite-hosted [--review] [--uses N] [--days D] [--note T]`, listed
       and revoked by `invites-hosted`; the app asks the mode and the code
       before buying ("I have a code" asks for one while sign-ups are
       open, for a reviewer), and a review code's account skips the
       purchase; a sign-up tried again is answered with its account
       whatever the mode or the code's uses since; codes are tried only
       after the attestation, 30 an hour from one address
       (`relay/internal/hosted/invites.go`, `app/lib/hosted/setup.dart`,
       checkInvite). Tested in Go (`invites_test.go`, the commands in
       `cmd/pirc-relay/hosted_test.go`) and against the Go relay
       (`app/test/hosted_invite_test.dart`, and the screens in
       `hosted_app_test.dart`: the code asked, a wrong one said, a review
       code signing up with a store that would refuse a purchase).
       Deleting an account removes every row of it, its attestations and
       store IDs among them (`store.go`, DeleteAccount, all account
       tables), and the app's confirmation says to cancel the store
       subscription and that the relay's backups keep a deleted account
       for up to ten weeks: the production relay's backups are kept 7
       daily and 4 weekly, and the off-site copy keeps 30 daily snapshots
       of them. The production relay is `wss://relay.pirc.dev`, a VM of
       its own beside the test relay's on the shared server, refusing the
       stores' sandbox purchases, its sign-ups by invite. The app's
       built-in origin is relay.pirc.dev, for the closed beta too: since
       the production relay takes no sandbox purchase, a TestFlight
       tester signs up with a review code, which needs none.
    7. **A closed beta**: sign-ups by invite code only, on TestFlight
       (whose outside testers bring Beta App Review) and Play's internal
       track; the extension on a prerelease channel: a beta is tagged
       vX.Y.Z-beta.N, built by `sh/release.sh` as any release, published on
       GitHub as a prerelease (`sh/publish-release.sh`, notes from
       Unreleased) and to npm under the dist-tag beta, installed by
       `pi install npm:pirc-extension@beta`; latest stays on the last
       release, and the extension's own repository gets releases alone. It ends with a run start to
       finish, and what it finds is fixed before stage 8.
    8. **Open**: sign-ups opened, the apps' production releases, and the
       store listings and `pirc.dev` saying the hosted relay exists.
    9. **The hosted web client** (decision 7): the page, keys by WebCrypto
       in IndexedDB, joining by showing a QR code, served from Cloudflare
       Pages, on `web/core` and stage 5's hosted client. A browser joins a
       phone's account and never makes one (decision 1). After the phones,
       since an account's first device is a phone. In three parts:
       - **9a, joining** (built): the browser's keys and its account kept
         in IndexedDB, joining by its QR code, a removal by the phone
         noticed live or at the next login, leaving, and a browser that
         lacks what it needs told so (`web.md`, section 7). Tested in
         Chromium, Firefox and WebKit against the relay and a test phone.
       - **9b, the sessions** (built): channels to each pi process,
         sessions, history, prompts and files, names opened, on the same
         client logic and screens as the self-hosted web app, its session
         API run in the page (`web.md`, section 7).
       - **9c, the build** (built): the page as static files with a
         strict Content Security Policy, sent as a header too, built by
         `sh/build.sh web-hosted` from a signed tag; the build is
         reproducible, so what a site serves can be checked against the
         tag.

    **Open**, before the stage that needs it: who is invited to the beta
    (stage 7). The relay's domain is `relay.pirc.dev` (stage 6, above).
15. **Open**: licence, public repository, pirc.dev, store listings. For
    self-hosters first: it does not wait for the hosted relay (step 14),
    which comes after as its own release, and until then the store
    listings say plainly that the app needs a relay of one's own.

    **Decided**:
    - **Licences**, all open source, by part:
      - MIT for what runs on other people's machines or is meant to be
        reused: the extension, what it shares with the clients
        (`proto/`, `protocol/`, `crypto/`, `relay-client/`, `cases/`), the
        push gateway, and the rest of the tree (`sh/`, `test/`, `docs/`).
      - AGPL-3.0 for the relay and the web app, which run as services:
        whoever runs a changed copy for others must publish their
        changes. It does not forbid hosting; it deters it, as it does
        for Grafana and Immich, and a hosted relay of the publisher's own
        (step 14) is free to be built on it, since the publisher holds
        the copyright.
      - GPL-3.0 for the mobile app, as Blink Shell's (a paid iOS app
        whose source is public) and Signal's: anyone may build it for
        themselves, but on Apple's App Store, whose terms conflict with
        the GPL's in the Free Software Foundation's reading, only the
        copyright holder can safely publish it. No additional permission
        for Google Play services and Firebase, as Signal gives none: a
        copy conveyed to others must leave them out, and with them
        Android's notifications, while the publisher, holding the
        copyright, needs no permission for its own builds. The aim is that
        no one else publishes the apps in a public store, while private
        builds (TestFlight, an organisation's own devices) stay free; only
        a licence of PiRC's own could say exactly that, and not an
        open-source one, so GPL-3.0 is the nearest: a Play copy remains
        possible, renamed, without notifications, with its source
        published. Nor can the GPL forbid charging for a copy.
      - The names and the icon are protected by a trademark policy
        (`TRADEMARKS.md`), which does more against store copies than
        any code licence.

      Rejected: the source-available licences, the Functional Source
      License, the Business Source License and PolyForm: they come from
      companies protecting a hosted service, and the Business Source
      License's fixed terms allow anyone to redistribute, so its grant
      could not forbid a store copy. The gateway is MIT although it is a
      service, since it is of no use without the publisher's Apple and
      Google credentials; so it must not link the relay's AGPL packages,
      which a check enforces. The mobile app is a free download with a
      subscription (below).
    - **Price** (as Blink Shell's): the app is free to download, with a
      paywall until subscribed: one auto-renewing yearly subscription,
      £19.99 / $19.99, the stores pricing other countries from it, sold
      only through the stores (Apple's in-app purchase, Google Play
      Billing), since Apple requires in-app purchase for unlocking an
      app's features (guideline 3.1.1) and PiRC is neither a reader app
      nor a companion to one of the web services 3.1.3(f) names. Rejected:
      payment on the web with Stripe, as Spotify's (Spotify is a reader
      app; iOS would still need in-app purchase beside it, 3.1.3(b), and an
      account service of the publisher's to tie a web payment to a phone).
      The trial is the stores' own: an introductory free trial of 14 days
      on the subscription, started in the store's sheet, as Blink's;
      an app-counted trial was rejected, since App Review expects a
      subscription's trial set up in the store (3.1.2(a)) and an Android
      reinstall could reset it. A launch invite code (`e2e.md`, section
      on invites) gives its account the first year free instead, again
      by the stores' own offers: when the relay's CheckInvite answer
      marks the code a launch code, the app asks "Your first year free",
      with the store's renewal price under it, then on Google Play buys
      the yearly plan with the developer-determined offer the relay
      names (a free phase of a year; Play lists such an offer to every
      account, so the ordinary trial is the free offer not tagged
      "launch"), and on iOS opens the App Store's redeem page on the
      offer code the relay names, the code filled in, and asks StoreKit
      again once the person is back. Apple's own redeem sheet cannot be
      filled in, and an offer code cannot be bought from inside the app.
      A store with no such offer for the account (an empty value from
      the relay, or Play not listing it) gets the ordinary trial. While locked out, iOS notifications show
      only the fixed text and Android's none; Family Sharing is off; the
      Play build links only the privacy policy.
      The paywall offers the subscription and restoring a purchase, with
      the Terms of Use (Apple's standard licence) and the privacy policy;
      the stores handle payment, and the app learns only whether a
      subscription is active. Only the stores' builds, the publisher's,
      have the paywall; a build from source has none and opens as a
      subscribed one does. A store build is asked for at build time, by
      `--dart-define=PIRC_STORE=true` in the publisher's release builds
      (`lib/app/store.dart`); without it, as in a plain `flutter build` or
      `flutter run`, there is no subscription at all: no paywall, no
      Subscription section in Settings, and notifications not checked
      against the store: Android's wake is the app's own code, and the iOS
      notification extension, built apart from the app, reads that the
      build has none from the App Group, where the app writes it at each
      start before it connects ("store.none", cleared by a store build).
      Nothing at run time decides it, neither the signing key, the bundle
      ID nor where the app was installed from, so that a build from source
      cannot be locked by mistake. The other way, a store release that
      forgets the flag stops rather than go out unlocked: an Android app
      bundle and an iOS archive, the forms that go to the stores, are not
      built unless `PIRC_STORE` is given, true or false
      (`android/app/build.gradle.kts`, `ios/store-build.sh`), and any
      other value stops every build.
      A build under another Apple developer account, so that a self-hoster
      can build the iOS app without editing it throughout: the team, the
      bundle ID and the App Group are set once, in
      `app/ios/Flutter/Identity.xcconfig`, which both targets, their
      entitlements and their Info.plists take them from, and the Swift code
      reads them back from the Info.plist; the store build's identifiers
      are the defaults. Such a build has no notifications: the gateway
      serves only `dev.pirc.app`, with the publisher's keys, so an app
      whose bundle ID or package name is another neither asks for them nor
      registers with the gateway. None of the publisher's own builds adds
      a suffix to the ID, so none loses them.
      Built with the stores' own libraries in the app's plugin, StoreKit 2
      on iOS and Play Billing on Android, over 'dev.pirc.app/store'
      (`lib/app/store.dart`); rejected: Flutter's `in_app_purchase`, a
      layer over the details that matter here (grace, billing retry,
      pending purchases, Play's acknowledgement), and RevenueCat, whose
      service would see every purchase and an identifier for each phone.
      The store's answer is one of: allowed (the trial, paid, or in the
      store's billing grace period, which is turned on in both stores),
      a payment problem (past the grace, the store still retrying),
      ended, or never subscribed; only allowed opens the app. On iOS a
      transaction counts when StoreKit has verified it, it is not revoked,
      and StoreKit lists it among the current entitlements, which take in
      the grace period, so the app does not compare an expiry date with
      the clock; offline StoreKit answers from what it keeps on the phone.
      Allowed past its period's end is the grace after a failed payment,
      reported as not in the trial and with no end. The grace, the retry
      and whether it renews come from the store's servers, asked for at
      most 3 seconds, and are unknown offline. Any transaction at all, even
      unverified, rules out "never", so that an account that has had the
      trial is not offered it. Transactions that come outside a purchase
      (renewals, refunds, an approved Ask to Buy) are listened to from
      launch, as Apple asks, and from iOS 17 changes that bring none
      (grace, a failed payment, renewal turned off); the rest, and whatever
      happened while the app was not running, the app learns by asking
      again on coming to the front and after the store's own pages. A
      purchase may wait for approval (Ask to Buy, or a bank's own check).
      Tested against StoreKit's test store with the product as in App
      Store Connect; that store does not answer on Xcode 26.3's own iOS
      26.3 simulator (an Apple bug), so the tests run on iOS 18.6's.
      The paywall (`lib/ui/paywall_screen.dart`): in place of everything
      else while the store does not allow the phone, before joining too,
      decided with what the app loads at its start and so before the key is
      asked for, which a phone locked out is not, nor does it connect. It
      offers the store's free trial where the account can still have it
      ("Start your 14-day free trial", its terms said under the button
      before the store's sheet opens: free for the trial's days, then the
      store's price a year, renewing until cancelled), the subscription
      otherwise, "Your subscription has ended", "There's a problem with
      your payment" (whose button opens the store's page), and "Waiting
      for approval", which the store does not say and the app keeps across
      a restart, with a way to ask again (given up, as after a request
      declined, it is no longer waiting); the amount billed under the
      title, as large as anything but it; Restore, which says when there is
      nothing to restore, the Terms of Use and the privacy policy. The
      status is asked for again on coming to the front, after the store's
      sheets and pages, and when the store says something changed; allowed
      no longer, what is open closes as on locking, with nothing deleted,
      and allowed again the app opens as it would. One ask of the store
      runs at a time, and one unlock: an unlock under way when the phone
      stops being allowed (Face ID asked) does not connect, and locking
      again after the hold asks the store before Face ID. A purchase that
      never answers does not hold the paywall, since StoreKit's purchase
      may not return while the app runs (after Apple asks for the password
      twice, the subscription showing only after a restart): the store's
      saying allowed, on a change or on coming to the front, lets the phone
      in whatever the purchase is waiting for, and the paywall waits for
      the store's answer no longer than 30 seconds with the app in front,
      counted again from each of the store's sheets (its password prompts,
      Play's purchase), which take the app from the front: giving up on
      every return would let the person buy again between Apple's two
      prompts. An answer that comes after is said, unless something newer
      was begun, and a purchase's late answer changes no newer purchase's
      waiting. While it waits, its button keeps its colour and label with a
      spinner beside it, since a disabled button's fill is nearly black in
      dark mode. On iOS the purchase is confirmed in the app's scene in
      front, as Apple asks of an app with scenes, from iOS 17, and the 3
      seconds for the store's servers are kept even when their call goes
      on, which a task group, waiting for every child, would not do.
      Settings has the subscription: the trial and when it ends, when it
      renews or ends, a failed payment and the date to fix it by, and the
      store's page. Notifications while not allowed: the extension takes
      the time the app left in the App Group ("store.until": the period's
      or grace's end and 3 days, so that a renewal while the app is not
      opened does not silence them), and past it asks StoreKit itself, for
      3 seconds at most of iOS's 30; when neither allows it, nothing is
      fetched and the fixed text shows. A refund therefore stops them only
      at that time, or when the app is next opened. **Still to be checked
      on a phone**: that StoreKit answers in the notification extension.
      On Android, Play Billing 9.1 is in the plugin (`Store.kt`); Play
      Console creates a subscription only for an app whose uploaded build
      asks for the billing permission, and licence testers can then buy
      against Play from debug builds on the emulator. The app has what Play
      Billing tells the phone, and no more: whether the account has the
      subscription, active (the trial, paid, or in Play's grace) or
      suspended (on hold after the grace, the payment failed: "There's a
      problem with your payment", whose button opens Play's page for it;
      pausing is off in Play Console, since a paused one is suspended too),
      whether it renews, and the free trial, which Play offers only to an
      account that has never had the subscription, so that its absence
      tells "ended" from "never". Play gives the phone no dates, nor
      whether it is the trial: Settings says "Renews every year" or "Won't
      renew", and the paywall for an ended subscription also has Play's
      page, where a cancellation or a payment is set right. Rejected: a
      server of ours asking Google's API for each purchase's dates and
      state, which would see every subscriber, and break the privacy
      policy's word that the app sends PiRC nothing about the subscription
      (on self-hosted relays; for hosted accounts see step 14). Each
      purchase is acknowledged to Play when bought and at every status,
      since Play refunds one not acknowledged within 3 days. Play has no
      restore: the account's purchases come with each status. The paywall
      names Google Play and links only the privacy policy. Notifications
      while not allowed: the wake (`lib/push/wake.dart`) asks Play for 3
      seconds at most, and when it does not answer goes by store.until,
      which the app sets to 3 days after it last saw the subscription
      allowed; not allowed, nothing is shown, not even the fixed text.
      Review access: the stores' reviewers must get past the paywall
      without paying. Google says it cannot create accounts, make purchases
      or use free trials to review an app, and asks for access details for
      anything behind a subscription; Apple asks for a working demo. So
      while the phone is joined to PiRC's review relay,
      `wss://review.pirc.dev`, built into the app (`reviewRelay`,
      `lib/app/store.dart`) and compared exactly, it is allowed as if
      subscribed, notifications too (the wake and the iOS extension). The
      store's own answer is still asked for and kept as it is, store.until
      included; leaving that relay, or any other, has the store's answer
      again. Settings says "Review access" in the subscription's section,
      with the store's status beside it only when the store allows the
      phone. That relay runs one demo host, so whoever joins it gets only
      that demo, never their own machines: the unlock gives nothing away.
      It is keyed on the joined relay, which only a link that relay's
      operator issues can make, rather than on a code, a switch or an
      account, which could be passed on or found in the app; there is no
      other way past the paywall. A fresh install still opens on the
      paywall, which has "Join with a link" while the phone has not joined
      (the join screen, with Back to the paywall), and a pirc://join link
      opened from outside while it is up opens the join screen asking to
      join its relay, joined only on a tap. Any relay may be joined from there: one other
      than the review relay leaves the paywall up, not connected until the
      store allows the phone, which is where a lapsed subscription already
      is. Rejected: refusing other relays before paying, a second rule with
      its own error for nothing gained, since a joined phone with no
      subscription can do nothing.
    - **The public repository** is on GitHub, in an organisation of its
      own, `pirc-dev` (matching pirc.dev; `pirc` is taken), owned by
      Justino Ltd. Its tags give a clone a real version (`sh/build.sh`).
    - **One repository**, not one per licence: a change usually spans the
      schema, the extension, the relay client and both apps, the checks
      run them together (`cases/`, the end-to-end tests), and a deployment
      builds from one commit. The cost is that GitHub shows one licence per
      repository, so the root `LICENSE` and the README's first lines say
      which directories are under which licence. Revisited when the
      protocol leaves `v1alpha1`; a split then would be two repositories,
      the MIT parts and the two apps together, since the apps share
      `cases/` and the client logic.
    - **Copyright and contacts**: the copyright is Justino Ltd's
      (`LICENSE`, `NOTICE`, `web/LICENSE`), and contacts are the company's,
      on pirc.dev: support@, privacy@, security@ and github@. The company
      is named where the law requires it (a website's company disclosure, a
      privacy policy's controller, the trademark notice).
    - **No outside contributions for now**: issues are welcome, pull
      requests are not taken, as `CONTRIBUTING.md` says; opening up later
      would need a contributor agreement, since the publisher must hold
      the whole copyright to publish the apps in the stores.
    - **The extension's package repository** is on GitHub, in the same
      organisation, `pirc-dev/pirc-extension`.
    - **The adapter is retired**, and the Remote Pi app is not supported
      (section 10).

    **In order** (3 to 6 may run side by side):
    1. **This plan.**
    2. **The adapter retired** (section 10).
    3. **Licences** (above): a `LICENSE` in each AGPL and GPL directory,
       the root `LICENSE` saying which directories are under which; the
       gateway kept apart from the relay's AGPL packages; each build
       carrying its own licence, the extension package only MIT
       (`sh/build.sh`); `NOTICE`, `README.md`, `CONTRIBUTING.md` and
       `TRADEMARKS.md` to match.
    4. **A first app without another client** (roadmap, smaller item 7):
       `pirc-relay add-client --url` gives the `pirc://join` link and its
       QR code (section 5.3), so that a self-hoster's first phone joins
       without the link written by hand. App Review's relay (8) uses it
       too.
    5. **The repository ready for strangers**:
       - a README for someone meeting PiRC for the first time;
       - `CLAUDE.md`'s rule against one installation's details, naming the
         publisher's own identifiers as allowed (the Apple team, the
         Firebase project, `push.pirc.dev`);
       - the Firebase API key in `app/android/app/google-services.json`,
         public by design, restricted: it accepts only `dev.pirc.app`
         signed by Play's app-signing certificate, the upload key's or a
         development debug certificate, and only the Firebase
         Installations and FCM Registration APIs;
       - `docs/gateway.md`, `docs/web.md` and `docs/self-hosting.md`
         current, the guide in the order it is followed, from the
         downloads (6), and the relay's `env.example` setting
         `push.pirc.dev`;
       - what a self-hoster meets first behaving plainly: `pirc-web enrol`
         takes the first answer, so a relay it cannot reach, or whose
         certificate it does not trust, is reported at once with the reason
         (and, for a certificate, `NODE_EXTRA_CA_CERTS`), and a refused
         token is reported as the token's refusal, not retried with the key
         alone; the relay makes its registry when it starts, and the other
         commands refuse a directory without one, naming it (a directory
         owned by another user is refused with `--data-dir` in the example,
         since `sudo` drops `PIRC_RELAY_DATA_DIR`); the relay loads its
         certificate and takes its address before logging that it listens;
         the archives are root's, writable by their owner only; the
         commands show times with their zone; and `/pirc status` calls its
         label the name asked for, since the relay names a host by its
         token or approval. A host's one retry after a refused login, kept
         for another pi process of the host that redeemed the token at the
         same moment, brings the token again: the relay lets a registered
         key in whatever token it brings, so the race still ends logged in,
         and refuses a wrong token again, which the host then reports;
       - the tree checked for secrets and one installation's details;
       - checks on GitHub, since a visitor should see the project's state
         and outside changes may come: `sh/check.sh` on Linux with pi and
         tmux, so the end-to-end tests too, and the mobile app and the iOS
         notification extension on macOS, without the golden images, which
         GitHub's Macs draw about 3% differently.
    6. **pirc.dev**: what PiRC is, how to self-host, support, a privacy
       policy (both stores ask for its address; it covers the apps, the
       push token sent to `push.pirc.dev` and to Apple and Google, and the
       site), downloads of the relay and the web app, the source and the
       store links. An Astro site on Cloudflare Pages, at
       `https://pirc.dev`. The relay and the web app are released on
       GitHub, so that a self-hoster needs no toolchain, and the README and
       the self-hosting guide start from the download, building from
       source kept as the alternative:
       - `sh/release.sh` writes the relay's four archives
         (`pirc-relay-X.Y.Z-<os>-<arch>.tar.gz`), the web app's and the
         extension's, and runs both end-to-end tests against this
         machine's relay, the web bundle and the extension package before
         the checksums; `sh/publish-release.sh` attaches them to a GitHub
         release of a tag already pushed there, after checking the tag is
         the commit they were built from.
       - Each change adds its line under `CHANGELOG.md`'s "Unreleased";
         before tagging, a commit renames that heading to the version's,
         "X.Y.Z (date)", and leaves an empty Unreleased above it:
         `sh/release.sh` refuses to build without the version's section or
         with lines still under Unreleased, and `sh/publish-release.sh`
         makes the section the release's notes, above how to install.
       - From 0.3.7 the tag is signed with ssh (`git tag -s`), by a key in
         `allowed_signers`, and `sh/release.sh` refuses one that does not
         verify against it, with no fallback. The key need not be on the
         machine that builds the release. pirc-extension's tags stay
         unsigned (`git tag -a`); `SECURITY.md` says how to check a
         release, theirs included.
       - From 0.3.2 `sh/release.sh` signs both macOS relays with the
         team's Developer ID Application certificate (G2), with the
         hardened runtime, and has Apple notarise them in one submission,
         using rcodesign, so a release can be built on Linux. A bare
         program cannot carry a stapled ticket, so macOS looks the ticket
         up online the first time it runs a downloaded one, and asks once
         whether to open it, saying Apple found nothing malicious. The key,
         certificate and App Store Connect API key come by path from the
         environment; a release without them fails unless
         `PIRC_MACOS_UNSIGNED=1` asks to build one without, for anyone else
         building one, which `sh/publish-release.sh` then refuses to
         publish, and a snapshot signs only when they are given. A relay
         signed only as Go links it (the arm64 one ad hoc, the amd64 one
         not at all) would be refused by macOS when a browser downloaded
         it, until its quarantine mark was removed.
    7. **Store listings**: the price, Play's payments profile, Apple's Paid
       Apps Agreement with its banking and tax forms, and the EU's trader
       declaration in both stores (it publishes the trader's address,
       phone and email on the listing); each listing's text, screenshots
       (iPad's too), Play's data-safety form and content rating, Apple's
       privacy labels, age rating and support address. Needs the privacy
       policy (6). In the app, an iOS privacy manifest
       (`PrivacyInfo.xcprivacy`), which App Store submission requires for
       the app's use of `UserDefaults`: one in the app and one in the
       notification extension, since Apple reads each bundle's own; both
       declare `UserDefaults` for the App Group they share (reason
       `1C8F.1`; neither uses the standard defaults), no tracking and no
       data collected. The app reads a file's resource values, not its
       file attributes, for the plugin's "protection" check, since the
       attributes carry the file's dates and would need a reason of their
       own. The plugin is built into the app, not a framework of its own,
       so the app's manifest covers it; the other packages (Flutter, the
       scanner, the photo picker, the link opener, SwiftProtobuf) bring
       their own, and `path_provider` reaches iOS through `objective_c`,
       whose native part has none and makes none of the listed calls.
       The subscription (Price, above): the paywall, the trial and
       restoring in the app; the subscription in both stores (one
       subscription group on Apple's side), which needs the paid
       agreements, banking and tax first; App Review given a sandbox
       account's way through it. Only the store builds have the paywall,
       made with `--dart-define=PIRC_STORE=true`; a build from source has
       none, and a bundle or archive made without saying which it is stops
       (Price, above).
    8. **A relay for App Review**, with a pi session behind it, since the
       app shows nothing without a relay; its join link goes in the review
       notes. At `wss://review.pirc.dev` (Review access, above), closed to
       hosts (5.3), so that no one holding a reviewers' link can bring a
       computer of their own onto it and use the app on it unpaid, and each
       store's reviewers given a reusable link of their own (5.3), so that
       their devices are told apart. Its one demo host, in a small sample
       project reset at every start, runs locked down, since a reviewer, or
       the model, may run anything in it: nothing of its server's own nor
       of the networks it is on is reachable, only the model's provider and
       the push gateway.
    9. **Opening**: the repositories published, with what GitHub offers a
       public repository: rules refusing a deleted or rewritten master and
       a deleted, moved or rewritten release tag, secret scanning with push
       protection, Dependabot alerts and private vulnerability reporting;
       pirc.dev linking the source, the releases and the guide; then both
       apps submitted for review and released, and pi's users told.
