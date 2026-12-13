// Launching new agents with pircd on (docs/design.md, section 4,
// "Launching"): pircd does it for every pi of the computer, and a pi
// connected directly, or on a self-hosted relay, does it for itself, with
// the same code and the same setting, "launch" in host.json:
//
//   "auto"     beside the pi's group, in its Rex session, herdr
//              workspace or tmux session, in that order; else in a
//              background session "pirc", in Rex when a Rex server
//              answers, else in tmux; else nothing, saying why (the
//              default)
//   "rex"      beside the pi's Rex session, else in the Rex session "pirc"
//   "tmux"     beside the pi's tmux session, else in the session "pirc"
//   "herdr"    beside the pi's herdr workspace only
//   a command  ["argv", ...] or {"command": [...], "label", "description",
//              "timeout", "requests"}: run with the request's name as its
//              first argument, before the setting's own, and the request
//              as JSON on standard input
//
// What launching beside a group needs comes from the pi in it (a
// LaunchReport, local.proto): its multiplexer's socket and pane, the
// command that runs pi now, its PATH, SHELL and settings.
//
// The command's interface is fixed: fields may be added, never removed or
// changed; a break would be "v": 2, with 1 kept.
import { execFile, spawn as spawnChild, type ChildProcess, type SpawnOptions } from "node:child_process";
import { userInfo } from "node:os";

import { LAUNCH_ENV, launchFolder, onPath, STARTED_MS } from "./launch.ts";
import { herdrSession, tmuxFields } from "./place.ts";
import { rexBackground, rexBin, rexNewTab, rexServer, rexStarted, REX_BACKGROUND, type RexAt } from "./rex.ts";

export const BACKGROUND_SESSION = "pirc";
export const COMMAND_TIMEOUT_MS = 5_000;
// The requests a command can be sent; one not listed in its setting never is.
export const COMMAND_REQUESTS = ["launch"] as const;
const TMUX_MS = 5_000;
// How long whether a Rex server answers is taken as known, for describing.
const REX_KNOWN_MS = 30_000;

export type LaunchSetting =
  | { kind: "auto" | "rex" | "tmux" | "herdr" }
  | { kind: "command"; command: string[]; label: string; description: string; timeoutMs: number; requests: string[] };

/** host.json's "launch", or why it cannot be used. */
export function parseLaunch(v: unknown): LaunchSetting | { problem: string } {
  if (v === undefined || v === null || v === "auto") return { kind: "auto" };
  if (v === "rex" || v === "tmux" || v === "herdr") return { kind: v };
  const argv = (a: unknown) => (Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === "string") && (a[0] as string).length > 0 ? (a as string[]) : undefined);
  const text = (t: unknown, max: number) => (typeof t === "string" ? t.replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, max) : "");
  const direct = argv(v);
  if (direct) return { kind: "command", command: direct, label: "command", description: "", timeoutMs: COMMAND_TIMEOUT_MS, requests: ["launch"] };
  if (typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const command = argv(o.command);
    if (!command) return { problem: 'host.json "launch": "command" must be a list of strings, the program first' };
    const timeout = typeof o.timeout === "number" && o.timeout > 0 ? o.timeout * 1000 : COMMAND_TIMEOUT_MS;
    const requests = Array.isArray(o.requests) ? o.requests.filter((r): r is string => typeof r === "string") : ["launch"];
    return { kind: "command", command, label: text(o.label, 64) || "command", description: text(o.description, 120), timeoutMs: timeout, requests };
  }
  return { problem: 'host.json "launch" must be "auto", "rex", "tmux", "herdr", a command, or {"command": [...]}' };
}

/** What a pi reports for launching beside it (local.proto, LaunchReport). */
export interface Report {
  // The pi's block, by the server's address and IDs, with its session's and
  // tab's labels; only when the pi runs in it (rex.ts, rexHere).
  rex?: { server: string; block: string; sessionId: string; session: string; window: string };
  tmux?: { socket: string; pane: string; session: string; window: string };
  herdr?: { socket: string; pane: string; workspace: string };
  command: string[];
  path: string;
  shell: string;
  env: Record<string, string>;
  tmuxTmpdir?: string;
  // REX_SERVER, when set: the Rex server a background session opens on,
  // else Rex's default one.
  rexServer?: string;
}

/** One launch: the folder (checked), the window's name, and the request's ID. */
export interface LaunchRequest {
  cwd: string;
  name: string;
  launchId: string;
}

/** How a new agent opens, for the announcement: or why it cannot. */
export interface Described {
  // SessionAnnouncement.launcher, launcher_label, launcher_description.
  name: string;
  label: string;
  description: string;
  // SessionAnnouncement.launcher_unavailable, with name empty.
  unavailable?: string;
}

type Method =
  | { kind: "rex-beside"; rex: NonNullable<Report["rex"]> }
  | { kind: "rex-background"; rex: string }
  | { kind: "tmux-beside"; tmux: NonNullable<Report["tmux"]> }
  | { kind: "herdr-beside"; herdr: NonNullable<Report["herdr"]> }
  | { kind: "background"; tmux: string }
  | { kind: "command" }
  | { kind: "none"; why: string };

export type Run = (cmd: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string>;
const runTool: Run = (cmd, args, env) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { env, timeout: TMUX_MS, encoding: "utf8" }, (err, out, stderr) => (err ? reject(new Error((stderr || err.message).trim().split("\n")[0])) : resolve(out))),
  );

export interface LaunchingOptions {
  // HOME and LANG for the new pi, and the folder the command runs in.
  home?: string;
  lang?: string;
  log?: (line: string) => void;
  run?: Run;
  spawn?: (cmd: string, args: string[], o: SpawnOptions) => ChildProcess;
  wait?: (ms: number) => Promise<void>;
  // Whether a program is on a PATH (launch.ts, onPath).
  find?: (name: string, path: string) => string | undefined;
  // Whether a Rex server answers changed what describe() says.
  onChange?: () => void;
}

export class Launching {
  private queue: Promise<unknown> = Promise.resolve();
  private toldBackground = false;
  private toldRex = false;
  private readonly home: string;
  // Whether a Rex server answers, by Rex's command and server: when last
  // asked, and the answer.
  private readonly rexUp = new Map<string, { at: number; up: boolean; asking?: Promise<boolean> }>();

  constructor(private readonly o: LaunchingOptions = {}) {
    this.home = o.home ?? userInfo().homedir;
  }

  private find(name: string, path: string): string | undefined {
    return (this.o.find ?? onPath)(name, path);
  }

  // rex: Rex's command when a Rex server answers, for a background session.
  private method(s: LaunchSetting, r: Report | undefined, rex: string | undefined): Method {
    if (s.kind === "command") return s.requests.includes("launch") ? { kind: "command" } : { kind: "none", why: 'the command in host.json "launch" takes no launch request' };
    const auto = s.kind === "auto";
    if ((auto || s.kind === "rex") && r?.rex) return { kind: "rex-beside", rex: r.rex };
    if ((auto || s.kind === "herdr") && r?.herdr) return { kind: "herdr-beside", herdr: r.herdr };
    if (s.kind === "herdr") return { kind: "none", why: 'no pi here runs in herdr, which host.json "launch" names' };
    if ((auto || s.kind === "tmux") && r?.tmux) return { kind: "tmux-beside", tmux: r.tmux };
    if (s.kind !== "tmux" && rex) return { kind: "rex-background", rex };
    if (s.kind === "rex") return { kind: "none", why: 'no Rex server answers here, which host.json "launch" names: start Rex, or set "launch" in host.json' };
    const tmux = this.find("tmux", r?.path || process.env.PATH || "");
    if (!tmux) return { kind: "none", why: this.rexCommand(r) ? 'tmux is not installed and no Rex server answers: start Rex or install tmux, or set "launch" in host.json' : 'tmux is not installed: install it, or set "launch" in host.json' };
    return { kind: "background", tmux };
  }

  // Whether a background session could open in Rex: the setting allows it
  // and nothing nearer comes first.
  private mayRexBackground(s: LaunchSetting, r: Report | undefined): boolean {
    if (s.kind !== "auto" && s.kind !== "rex") return false;
    return !r?.rex && !(s.kind === "auto" && (r?.herdr || r?.tmux));
  }

  private rexCommand(r: Report | undefined): string | undefined {
    return rexBin({ PATH: r?.path || process.env.PATH || "" }, (n, p) => this.find(n, p));
  }

  private rexKey(rex: string, r: Report | undefined): string {
    return `${rex}\0${r?.rexServer ?? ""}`;
  }

  // Asks whether a Rex server answers, once at a time per command and
  // server; a change from what was known is told (onChange).
  private askRex(rex: string, r: Report | undefined): Promise<boolean> {
    const key = this.rexKey(rex, r);
    const known = this.rexUp.get(key);
    if (known?.asking) return known.asking;
    const run = this.o.run ?? runTool;
    const asking = run(rex, [...rexServer(r?.rexServer), "whoami", "--json"], this.toolEnv(r))
      .then(() => true, () => false)
      .then((up) => {
        this.rexUp.set(key, { at: Date.now(), up });
        if (known && known.up !== up) this.o.onChange?.();
        return up;
      });
    this.rexUp.set(key, { at: known?.at ?? 0, up: known?.up ?? false, asking });
    return asking;
  }

  // As known for describing, asking again when not known lately.
  private rexKnown(s: LaunchSetting, r: Report | undefined): string | undefined {
    if (!this.mayRexBackground(s, r)) return undefined;
    const rex = this.rexCommand(r);
    if (!rex) return undefined;
    const known = this.rexUp.get(this.rexKey(rex, r));
    if (!known) {
      // Not known yet: told once asked.
      this.rexUp.set(this.rexKey(rex, r), { at: 0, up: false });
      void this.askRex(rex, r);
    } else if (!known.asking && Date.now() - known.at > REX_KNOWN_MS) void this.askRex(rex, r);
    return known?.up ? rex : undefined;
  }

  // As it is now, for a launch.
  private async rexNow(s: LaunchSetting, r: Report | undefined): Promise<string | undefined> {
    if (!this.mayRexBackground(s, r)) return undefined;
    const rex = this.rexCommand(r);
    return rex && (await this.askRex(rex, r)) ? rex : undefined;
  }

  /** How a new agent beside this report's pi opens; groupName is its group as the place names it. */
  describe(s: LaunchSetting | { problem: string }, r: Report | undefined, groupName = ""): Described {
    if ("problem" in s) return { name: "", label: "", description: "", unavailable: s.problem };
    const m = this.method(s, r, this.rexKnown(s, r));
    switch (m.kind) {
      case "command":
        return { name: "command", label: s.kind === "command" ? s.label : "command", description: s.kind === "command" ? s.description : "" };
      case "rex-beside": {
        const group = groupName || m.rex.session;
        return { name: "rex", label: "new Rex tab", description: group ? `a tab in Rex session ${group}` : "" };
      }
      case "rex-background":
        return { name: "rex", label: "new Rex session", description: `a tab in Rex session ${REX_BACKGROUND}` };
      case "herdr-beside":
        return { name: "herdr", label: "new herdr tab", description: groupName ? `a tab in herdr workspace ${groupName}` : "" };
      case "tmux-beside":
        return { name: "tmux", label: "new tmux window", description: `a window in tmux session ${groupName || m.tmux.session}` };
      case "background":
        return { name: "tmux", label: "new tmux session", description: `a window in tmux session ${BACKGROUND_SESSION}` };
      case "none":
        return { name: "", label: "", description: "", unavailable: m.why };
    }
  }

  /** What the new pi gets on top of a bare environment (the command's "env"). */
  env(r: Report, launchId: string): Record<string, string> {
    const out: Record<string, string> = {};
    if (r.path) out.PATH = r.path;
    if (r.shell) out.SHELL = r.shell;
    out.HOME = this.home;
    const lang = this.o.lang ?? process.env.LANG;
    if (lang) out.LANG = lang;
    for (const [k, v] of Object.entries(r.env)) if (/^(PI|PIRC)_/.test(k) && k !== "PIRC_TOKEN" && k !== LAUNCH_ENV && k !== "PI_CODING_AGENT") out[k] = v;
    // The Rex server the pi named, so that the new pi's background
    // sessions open there too; in Rex, its own server replaces it.
    if (r.rexServer) out.REX_SERVER = r.rexServer;
    out[LAUNCH_ENV] = launchId;
    return out;
  }

  /**
   * Opens a new pi, one launch at a time; resolves once it has opened, or
   * rejects with why not, in words for the person.
   */
  launch(s: LaunchSetting | { problem: string }, r: Report, req: LaunchRequest): Promise<void> {
    const next = this.queue.then(() => this.launchNow(s, r, req));
    this.queue = next.catch(() => {});
    return next;
  }

  private async launchNow(s: LaunchSetting | { problem: string }, r: Report, req: LaunchRequest): Promise<void> {
    if ("problem" in s) throw new Error(s.problem);
    const folder = launchFolder(req.cwd, this.home);
    if ("problem" in folder) throw new Error(folder.problem);
    if (!r.command.length) throw new Error("no pi here has said how to run pi: start one, or /reload one");
    const m = this.method(s, r, await this.rexNow(s, r));
    const env = this.env(r, req.launchId);
    switch (m.kind) {
      case "none":
        throw new Error(m.why);
      case "command":
        return this.command(s as Extract<LaunchSetting, { kind: "command" }>, r, { cwd: folder.path, name: req.name, env });
      case "rex-beside":
        return this.rexBeside(m.rex, folder.path, r.command, env, req.name, r);
      case "rex-background":
        return this.rexBackground(m.rex, folder.path, r.command, env, req.name, r);
      case "herdr-beside":
        return this.herdr(m.herdr, folder.path, r.command, env, req.name);
      case "tmux-beside":
        return this.tmux(["-S", m.tmux.socket], m.tmux.pane, folder.path, r.command, env, req.name, r);
      case "background":
        return this.background(m.tmux, folder.path, r.command, env, req.name, r);
    }
  }

  // The tools' own environment: the pi's PATH, never a $TMUX or Rex
  // variable of pircd's; Rex's server is always named (rexServer), or its
  // default found from HOME and XDG_RUNTIME_DIR.
  private toolEnv(r: Report | undefined): NodeJS.ProcessEnv {
    const e: NodeJS.ProcessEnv = { PATH: r?.path || process.env.PATH || "/usr/bin:/bin", HOME: this.home };
    if (r?.tmuxTmpdir) e.TMUX_TMPDIR = r.tmuxTmpdir;
    else if (process.env.TMUX_TMPDIR) e.TMUX_TMPDIR = process.env.TMUX_TMPDIR;
    if (process.env.XDG_RUNTIME_DIR) e.XDG_RUNTIME_DIR = process.env.XDG_RUNTIME_DIR;
    return e;
  }

  // A new tab in the pi's Rex session, found from its block, wherever the
  // block is now, left in the background.
  private async rexBeside(at: NonNullable<Report["rex"]>, cwd: string, command: string[], env: Record<string, string>, name: string, r: Report): Promise<void> {
    const run = this.o.run ?? runTool;
    const e = this.toolEnv(r);
    const rex = this.rexCommand(r);
    if (!rex) throw new Error("Rex's command is not on the PATH of the pi in Rex");
    const block = await rexNewTab(run, rex, e, at.server, at.block, { cwd, command, env, name });
    await rexStarted(run, rex, e, at.server, block, () => (this.o.wait ?? sleep)(STARTED_MS));
  }

  // A tab in the background session "pirc" on the Rex server that
  // answers, made if missing.
  private async rexBackground(rex: string, cwd: string, command: string[], env: Record<string, string>, name: string, r: Report): Promise<void> {
    const run = this.o.run ?? runTool;
    const e = this.toolEnv(r);
    const { block, server } = await rexBackground(run, rex, e, r.rexServer, { cwd, command, env, name });
    if (!this.toldRex) {
      this.toldRex = true;
      this.o.log?.(`new agents open in Rex session ${REX_BACKGROUND}: Rex shows it among its sessions`);
    }
    await rexStarted(run, rex, e, server, block, () => (this.o.wait ?? sleep)(STARTED_MS));
  }

  // A new window after the pi's, in its tmux session and server.
  private async tmux(server: string[], pane: string, cwd: string, command: string[], env: Record<string, string>, name: string, r: Report): Promise<void> {
    const run = this.o.run ?? runTool;
    const e = this.toolEnv(r);
    const tmux = this.find("tmux", e.PATH!) ?? "tmux";
    const window = (await run(tmux, [...server, "display-message", "-p", "-t", pane, "#{window_id}"], e)).trim();
    if (!window) throw new Error("tmux did not say which window pi is in");
    const opened = (await run(tmux, [...server, "new-window", "-d", "-a", "-P", "-F", "#{pane_id}", "-t", window, ...named(name), ...folder(cwd), ...vars(env), "--", ...command], e)).trim();
    await this.started(tmux, server, opened, e);
  }

  // A window in the background session "pirc" on the person's default
  // tmux server, made if missing.
  private async background(tmux: string, cwd: string, command: string[], env: Record<string, string>, name: string, r: Report): Promise<void> {
    const run = this.o.run ?? runTool;
    const e = this.toolEnv(r);
    const target = `=${BACKGROUND_SESSION}`;
    let exists = true;
    try {
      await run(tmux, ["has-session", "-t", target], e);
    } catch {
      exists = false;
    }
    const opened = exists
      ? (await run(tmux, ["new-window", "-d", "-P", "-F", "#{pane_id}", "-t", `${target}:`, ...named(name), ...folder(cwd), ...vars(env), "--", ...command], e)).trim()
      : (await run(tmux, ["new-session", "-d", "-P", "-F", "#{pane_id}", "-s", BACKGROUND_SESSION, ...named(name), ...folder(cwd), ...vars(env), "--", ...command], e)).trim();
    if (!this.toldBackground) {
      this.toldBackground = true;
      this.o.log?.(`new agents open in tmux session ${BACKGROUND_SESSION}: tmux attach -t ${BACKGROUND_SESSION} shows them`);
    }
    await this.started(tmux, [], opened, e);
  }

  // A pi that does not start closes its window, or leaves it dead.
  private async started(tmux: string, server: string[], pane: string, e: NodeJS.ProcessEnv): Promise<void> {
    if (!pane) return;
    const run = this.o.run ?? runTool;
    await (this.o.wait ?? sleep)(STARTED_MS);
    // A pane that has gone answers for no pane, or another: its own ID
    // comes back only while it is there.
    let dead: string;
    try {
      const [id, ...rest] = (await run(tmux, [...server, "display-message", "-p", "-t", pane, "#{pane_id} #{pane_dead} #{pane_dead_status}"], e)).trim().split(" ");
      dead = id === pane ? rest.join(" ") : "1";
    } catch {
      dead = "1";
    }
    if (dead.startsWith("1")) {
      const status = dead.split(" ")[1];
      throw new Error(`pi closed as soon as it started${status ? `, with status ${status}` : ""}; start pi by hand in that folder to see why`);
    }
  }

  // A new tab in the pi's herdr workspace, not focused.
  private async herdr(at: NonNullable<Report["herdr"]>, cwd: string, command: string[], env: Record<string, string>, name: string): Promise<void> {
    const h = herdrSession(at.socket);
    const timer = setTimeout(() => h.close(), TMUX_MS);
    try {
      // The pane's workspace now: a pane moved keeps its first ID.
      const { pane } = (await h.ask("pane.current", { caller_pane_id: at.pane })) as { pane?: { workspace_id?: string } };
      const workspace = pane?.workspace_id || at.workspace;
      if (!workspace) throw new Error("herdr did not say which workspace pi is in");
      await h.ask("layout.apply", { workspace_id: workspace, ...(name ? { tab_label: name } : {}), focus: false, root: { type: "pane", cwd, command, env } });
    } finally {
      clearTimeout(timer);
      h.close();
    }
  }

  // The person's own command: the request's name as its first argument,
  // the request as JSON on standard input, in a process group of its own,
  // judged by its exit.
  private command(s: Extract<LaunchSetting, { kind: "command" }>, r: Report, req: { cwd: string; name: string; env: Record<string, string> }): Promise<void> {
    const group = r.rex
      ? { kind: "rex", server: r.rex.server, session: r.rex.session, sessionId: r.rex.sessionId, block: r.rex.block, window: r.rex.window }
      : r.tmux
      ? { kind: "tmux", socket: r.tmux.socket, session: r.tmux.session, window: r.tmux.window }
      : r.herdr
        ? { kind: "herdr", socket: r.herdr.socket, workspace: r.herdr.workspace }
        : null;
    const input = JSON.stringify({ v: 1, cwd: req.cwd, command: r.command, env: req.env, name: req.name, group }) + "\n";
    const spawn = this.o.spawn ?? spawnChild;
    const env: Record<string, string> = { PATH: r.path || process.env.PATH || "/usr/bin:/bin", HOME: this.home };
    for (const k of ["USER", "LANG", "TMPDIR", "PIRC_CONFIG"]) if (process.env[k]) env[k] = process.env[k]!;
    return new Promise((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = spawn(s.command[0]!, ["launch", ...s.command.slice(1)], { cwd: this.home, env, detached: true, stdio: ["pipe", "ignore", "pipe"] });
      } catch (e) {
        return reject(new Error(`the launch command could not be run: ${(e as Error).message}`));
      }
      let err = "";
      let done = false;
      let kill: NodeJS.Timeout | undefined;
      const finish = (e?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        // Its standard error may be held open by what it started.
        child.stderr?.destroy();
        if (e) reject(e);
        else resolve();
      };
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (d: string) => {
        if (err.length < 4096) err += d;
      });
      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
      child.on("error", (e) => finish(new Error(`the launch command could not be run: ${e.message}`)));
      child.on("exit", (code, signal) => {
        clearTimeout(kill);
        if (code === 0) return finish();
        if (code === 126 || code === 127) return finish(new Error(`the launch command could not be run (status ${code})`));
        const line = err.trim().split("\n")[0]?.trim();
        finish(new Error(line ? line.slice(0, 300) : signal ? `the launch command was ended by ${signal}` : `the launch command failed with status ${code}`));
      });
      const timer = setTimeout(() => {
        signalGroup(child, "SIGTERM");
        kill = setTimeout(() => signalGroup(child, "SIGKILL"), 1000);
        kill.unref();
        finish(new Error("the launch command did not finish"));
      }, s.timeoutMs);
    });
  }
}

function signalGroup(child: ChildProcess, sig: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, sig);
  } catch {
    // Gone already.
  }
}

// tmux expands formats in a name: a # is doubled to stay one. A name
// given turns its automatic renaming off for that window.
function named(name: string): string[] {
  return name ? ["-n", name.replaceAll("#", "##")] : [];
}

// tmux expands formats in a start folder too, where #(...) runs a
// command: a # is doubled to stay one.
function folder(cwd: string): string[] {
  return ["-c", cwd.replaceAll("#", "##")];
}

function vars(env: Record<string, string>): string[] {
  return Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * This process's own report: what launching beside it needs, with its
 * group named. Rex comes first, when this process runs in it.
 */
export async function ownReport(env: NodeJS.ProcessEnv, command: string[], tmuxAt: () => Promise<{ session: string; window: string } | undefined>, herdrWorkspace: () => Promise<string | undefined>, rexAt: () => Promise<RexAt | undefined> = async () => undefined): Promise<Report> {
  const rex = await rexAt().catch(() => undefined);
  const r = envReport(env, command, rex);
  if (r.rex) return r;
  if (r.herdr) r.herdr.workspace = (await herdrWorkspace().catch(() => undefined)) ?? "";
  else if (r.tmux) {
    const at = await tmuxAt().catch(() => undefined);
    r.tmux.session = at?.session ?? "";
    r.tmux.window = at?.window ?? "";
  }
  return r;
}

/**
 * What the environment says of where this process runs, without asking
 * tmux or herdr: enough to choose a method and describe it. Rex's block
 * counts only once found to run this process (rexHere), and then alone.
 */
export function envReport(env: NodeJS.ProcessEnv, command: string[] = [], rex?: Pick<RexAt, "server" | "block" | "sessionId" | "session" | "window">): Report {
  const r: Report = { command, path: env.PATH ?? "", shell: env.SHELL ?? "", env: {} };
  for (const [k, v] of Object.entries(env)) if (v !== undefined && /^(PI|PIRC)_/.test(k) && k !== "PIRC_TOKEN" && k !== LAUNCH_ENV && k !== "PI_CODING_AGENT") r.env[k] = v;
  if (env.TMUX_TMPDIR) r.tmuxTmpdir = env.TMUX_TMPDIR;
  if (env.REX_SERVER) r.rexServer = env.REX_SERVER;
  if (rex) r.rex = { server: rex.server, block: rex.block, sessionId: rex.sessionId, session: rex.session, window: rex.window };
  else if (env.HERDR_ENV === "1" && env.HERDR_SOCKET_PATH && env.HERDR_PANE_ID) r.herdr = { socket: env.HERDR_SOCKET_PATH, pane: env.HERDR_PANE_ID, workspace: "" };
  else if (env.TMUX && env.TMUX_PANE) r.tmux = { socket: env.TMUX.split(",")[0]!, pane: env.TMUX_PANE, session: "", window: "" };
  return r;
}

/** This process's tmux session and window, as its server names them now. */
export async function tmuxAt(env: NodeJS.ProcessEnv, run: Run = runTool): Promise<{ session: string; window: string } | undefined> {
  if (!env.TMUX || !env.TMUX_PANE) return undefined;
  const [session = "", window = ""] = await tmuxFields(env, env.TMUX_PANE, ["session_name", "window_name"], run);
  return { session, window };
}

/** This process's herdr workspace, by ID. */
export async function herdrAt(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  if (env.HERDR_ENV !== "1" || !env.HERDR_SOCKET_PATH || !env.HERDR_PANE_ID) return undefined;
  const h = herdrSession(env.HERDR_SOCKET_PATH);
  const timer = setTimeout(() => h.close(), TMUX_MS);
  try {
    const { pane } = (await h.ask("pane.current", { caller_pane_id: env.HERDR_PANE_ID })) as { pane?: { workspace_id?: string } };
    return pane?.workspace_id;
  } finally {
    clearTimeout(timer);
    h.close();
  }
}
