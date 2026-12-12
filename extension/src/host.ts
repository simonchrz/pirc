// The process side of the extension: one relay connection per pi process,
// kept for the life of the process and rebound to whichever session the
// process has (docs/design.md, section 8, lifecycle rules).
import type { Ended } from "./questions.ts";
import { page } from "./model/past.ts";
import type { ListPastSessions, PastSessionsSchema } from "@pirc/protocol/v2";
import { GONE, Refused } from "./model/session.ts";
import { ModelAdapter } from "./model/adapter.ts";
import { PiModel } from "./pi/model.ts";
import { create, fromBinary, toBinary, type MessageInitShape } from "@bufbuild/protobuf";
import type { ExtensionAPI, ExtensionContext, SessionEntry, SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";

import { errorReply, ErrorCode, FrameSchema, hex, messageRequestId, sameBytes, SessionMessageSchema, type Answer, type ExtensionUi, type Frame, type Place, type Question, type SessionMessage, type SessionRef } from "@pirc/protocol";
import { loadOrCreateKey, RelayConnection, type ConnectionState, type DeviceKey } from "@pirc/relay-client";

import { load as loadE2e } from "@pirc/e2e";
import { load as loadNoise } from "@pirc/e2e/noise";
import { wsSocket } from "@pirc/relay-client/hosted-ws";
import { randomBytes } from "node:crypto";

import { RelayMode, type RelayState } from "@pirc/protocol/local";

import { accountDir, hasAccount, removeAccount, writeAccount } from "./account.ts";
import { configPath, HOSTED_MARKER, loadConfig, pircdSettings, saveRelay, saveRemoved, selfHostedPircd, type HostConfig } from "./config.ts";
import type { PiFrameKind } from "./pircd/wire.ts";
import { ComputerJoin, joinWidget, qrLines } from "./join.ts";
import { Hosted, HOSTED_PAYLOAD_BYTES, type HostedStatus } from "./hosted.ts";
import { errorText, Live, REQUESTS, type NoticeMemo, type Sink } from "./live.ts";
import { ActivityMemo, activityUpdateFrame } from "./notice.ts";
import { Uploads, type Saved } from "./attachments.ts";
import { builtInLauncher, LAUNCH_ENV, LauncherChoice, piCommand, runnable, type Launcher } from "./launch.ts";
import { envReport, herdrAt, Launching, ownReport, parseLaunch, tmuxAt } from "./launching.ts";
import { piRangeNote } from "./pi.ts";
import { detectPlace, PlaceTracker, run } from "./place.ts";
import { rexHere, type RexAt } from "./rex.ts";
import { Questions } from "./questions.ts";
import { Widgets } from "./widgets.ts";
import type { SavedMessage } from "./extmessages.ts";

const isChange = (c: string | undefined) => c !== undefined && Object.hasOwn(REQUESTS, c) && REQUESTS[c as keyof typeof REQUESTS] === "change";
// Replies to changes kept for repeats.
const IDEMPOTENCY_ENTRIES = 1000;
// Outcomes after which nothing ran, so a repeat of the request tries again
// rather than getting the same answer.
const RETRYABLE = new Set([ErrorCode.BUSY, ErrorCode.TIMEOUT, ErrorCode.PI_FAILED, ErrorCode.INVALID, ErrorCode.SESSION_GONE]);

// A host made by another version of this extension, in this process: its
// class is another module's, so it is read by the fields every version
// since 0.1.0 has.
interface Predecessor {
  instanceId?: string;
  // Absent from versions before the hosted relay.
  replies?: Map<string, unknown>;
  seqs?: Map<string, bigint>;
  // Absent from versions before notices.
  notices?: Map<string, NoticeMemo>;
  live?: { sessionId: string; lastSeq: bigint; notice?: NoticeMemo; dispose(): void };
  suspended?: { sessionId: string; lastSeq: bigint; notice?: NoticeMemo; dispose(): void };
  conn?: { stop(): void };
  // Absent from versions before hosted accounts.
  hosted?: { stop(): void };
}

// The longest a predecessor's connection is kept, for this host to take its
// session over; and how long it stays once this host has announced, since
// the relay reads each connection on its own and could otherwise see the
// old one close, ending the session, before the announcement.
const HANDOVER_MS = 30_000;
const HANDOVER_AFTER_ANNOUNCE_MS = 2_000;

/**
 * How this pi reaches the relay in a hosted account with pircd on
 * (docs/design.md, section 4): carried by pircd over the local link,
 * waiting for pircd, connected directly (pircd off, failing, older, or a
 * relay without host endpoints), or stopped (the computer left).
 */
export type PircdUse =
  | { kind: "waiting" }
  | { kind: "direct" }
  | { kind: "stopped"; why: string }
  | { kind: "carried"; send: (kind: PiFrameKind) => boolean; signingKey: Uint8Array; model?: ModelAdapter };

export class Host implements Sink {
  private config: HostConfig | undefined;
  private key: DeviceKey | undefined;
  private conn: RelayConnection | undefined;
  // Enrolling with a token on a self-hosted relay that pircd serves: this
  // pi's own connection registers the key, then hands over to pircd.
  private enrolling = false;
  // In a hosted account (account.ts) instead of conn.
  private hosted: Hosted | undefined;
  private hostedStatus: HostedStatus | undefined;
  // With pircd on: how this pi reaches the relay, and pircd's relay
  // connection as it last said.
  private pircd: PircdUse | undefined;
  private pircdRelay: RelayState | undefined;
  // Called when this pi joined or left an account, for the link to pircd
  // to be made again and pircd told.
  onAccountChanged: (() => void) | undefined;
  private joining: ComputerJoin | undefined;
  // Each connect() counts, so a hosted account still opening is dropped
  // when another connect() came since.
  private connects = 0;
  private state: ConnectionState = { kind: "stopped" };
  private live: Live | undefined;
  // A session paused by a reload, until it starts again.
  private suspended: Live | undefined;
  private previousSessionId = "";
  // A request still waiting for its outcome is "pending": a repeat of it is
  // neither run nor answered, since the first one's answer, to the same
  // client and request ID, is still to come.
  private replies = new Map<string, SessionMessage | "pending">();
  // Where each session's sequence numbers left off, for a return to it.
  private seqs = new Map<string, bigint>();
  // And each one's notice, so that one is pushed once.
  private notices = new Map<string, NoticeMemo>();
  private lastError = "";
  // Where the process runs, announced with its session; checked again on
  // activity (bind, a turn, a reconnect, a client's request).
  readonly places = new PlaceTracker(
    // Not connected, an event would be lost, leaving a gap in the sequence
    // numbers; the announcement on connecting carries the place anyway.
    () => {
      if (this.state.kind === "ready") this.live?.onAnnouncementChanged();
    },
    (e) => this.fail("place", e),
    () => detectPlace(process.env, (rex) => this.rexSeen(rex)),
  );
  // Where this process runs in Rex, as last found (rex.ts, rexHere).
  private rex: RexAt | undefined;

  // Launching with pircd on (launching.ts).
  private readonly launching = new Launching({ log: (line) => this.log(line), onChange: () => this.announceAgain() });
  // What opens a new pi beside this one; another extension can change it.
  readonly launchers = new LauncherChoice(
    () => {
      if (this.state.kind === "ready") this.live?.onAnnouncementChanged();
    },
    () => builtInLauncher(process.env, this.rex),
  );
  // The dialogs pi is showing for extensions, asked of clients too.
  readonly dialogs = new Questions(() => {
    this.live?.onQuestionsChanged();
    if (this.state.kind === "ready") this.live?.onAnnouncementChanged();
  }, (message, type) => this.live?.onNotify(message, type));
  // What other extensions show around pi's input, shown to clients too.
  readonly widgets = new Widgets(() => this.live?.onExtensionUi());
  // Why extensions' messages reach clients only with History, if they do.
  messagesProblem = "";
  // The Launch that started this process, if one did.
  readonly launchId = process.env[LAUNCH_ENV] ?? "";
  // Whether this process only starts agents (pi --pirc-launcher), set at
  // each session_start.
  startsAgents = false;
  // A newer release of the extension, when a launcher has found one.
  newerRelease = "";

  // The host this one took over from, until it is let go (HANDOVER_MS).
  private predecessor: { host: Predecessor; timer: NodeJS.Timeout; announced: boolean } | undefined;

  // Files on their way from clients, and those saved for sessions.
  private readonly uploads = new Uploads();
  // The Live Activity content last sent to a self-hosted relay, per session.
  private readonly activities = new ActivityMemo();
  private swept = false;

  constructor(
    readonly instanceId: string,
    readonly versions: { pi: string; extension: string },
  ) {}

  // A host for this process, taking over from the one another version of
  // the extension made, if any: the same instance, with sequence numbers
  // carrying on, so clients see the session continue. The old host keeps
  // its connection, and its session (answering requests BUSY, as during
  // any reload), until this one has announced: the relay ends the sessions
  // of a connection that closes, but lets a newer one take a session over.
  static succeeding(previous: unknown, instanceId: string, versions: { pi: string; extension: string }): Host {
    const p = previous as Predecessor | undefined;
    const host = new Host(p?.instanceId ?? instanceId, versions);
    if (!p) return host;
    for (const [id, seq] of p.seqs ?? []) host.seqs.set(id, seq);
    // The answers kept for repeats, so that a client's retry across a
    // /reload gets the answer and is not run again; those still pending
    // are answered by the predecessor as it is let go.
    for (const [k, v] of p.replies ?? []) if (v !== "pending" && typeof v === "object") host.replies.set(k, v as SessionMessage);
    for (const [id, n] of p.notices ?? []) host.notices.set(id, n);
    for (const live of [p.suspended, p.live]) {
      if (!live) continue;
      host.seqs.set(live.sessionId, live.lastSeq);
      if (live.notice) host.notices.set(live.sessionId, live.notice);
    }
    const timer = setTimeout(() => host.releasePredecessor(), HANDOVER_MS);
    timer.unref();
    host.predecessor = { host: p, timer, announced: false };
    return host;
  }

  private releasePredecessor(): void {
    const p = this.predecessor;
    if (!p) return;
    this.predecessor = undefined;
    clearTimeout(p.timer);
    const old = p.host;
    try {
      // Cleared first, or a reconnect would announce them again; pending
      // requests are answered as they are let go.
      const lives = [old.suspended, old.live];
      old.live = old.suspended = undefined;
      for (const live of lives) live?.dispose();
      old.conn?.stop();
      old.hosted?.stop();
    } catch (e) {
      this.fail("previous version", e);
    }
  }

  // Lets the predecessor go shortly after this host first announces.
  private announced(): void {
    const p = this.predecessor;
    if (!p || p.announced) return;
    p.announced = true;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => this.releasePredecessor(), HANDOVER_AFTER_ANNOUNCE_MS);
    p.timer.unref();
  }

  // The live session that `pi` belongs to, if it is still current.
  liveFor(pi: ExtensionAPI): Live | undefined {
    return this.live?.pi === pi ? this.live : undefined;
  }

  log(msg: string): void {
    const path = process.env.PIRC_LOG;
    if (!path) return;
    try {
      appendFileSync(path, `${new Date().toISOString()} [${process.pid}] ${msg}\n`);
    } catch {
      // Logging is best effort.
    }
  }

  fail(where: string, e: unknown): void {
    this.lastError = `${where}: ${(e as Error)?.message ?? e}`;
    this.log(this.lastError);
  }

  bind(pi: ExtensionAPI, ctx: ExtensionContext, ev: SessionStartEvent): void {
    if (!this.swept) {
      this.swept = true;
      try {
        this.uploads.sweep();
      } catch (e) {
        this.fail("attachments", e);
      }
    }
    const id = ctx.sessionManager.getSessionId();
    if (this.suspended?.sessionId === id) {
      this.live = this.suspended;
      this.live.rebind(pi, ctx);
    } else if (this.live?.sessionId === id) {
      // The extension loaded twice into this process: the second load's
      // pi takes over, and the first one's handlers find no session.
      this.live.rebind(pi, ctx);
    } else {
      if (this.suspended) this.endSession(this.suspended);
      if (this.live) this.endSession(this.live);
      this.live = new Live(pi, ctx, this, () => this.hosted?.signingKey ?? this.carrier?.signingKey ?? this.key?.publicKey ?? new Uint8Array(), this.instanceId, ev.reason, this.previousSessionId, this.versions, this.seqs.get(id), this.notices.get(id));
    }
    this.suspended = undefined;
    this.log(`session ${id} (${ev.reason})`);
    void this.places.refresh();
    if (!this.conn && !this.hosted && !this.pircd) this.connect();
    else if (this.state.kind === "ready") this.announce(this.live);
    this.showStatus();
  }

  unbind(pi: ExtensionAPI, reason: SessionShutdownEvent["reason"], targetSessionFile?: string): void {
    const live = this.liveFor(pi);
    if (!live) return;
    this.live = undefined;
    if (reason === "reload") {
      // The same session comes back with new objects; keep it announced.
      this.suspended = live;
      live.onShutdown(reason);
      return;
    }
    this.previousSessionId = live.sessionId;
    live.onShutdown(reason);
    this.endSession(live, endedOf(reason, targetSessionFile));
    if (reason === "quit") {
      this.conn?.stop();
      this.hosted?.stop();
      this.hosted = undefined;
      this.releasePredecessor();
    }
  }

  private endSession(live: Live, ended: { reason: number; replacedBy: string } = { reason: 1, replacedBy: "" }): void {
    this.seqs.set(live.sessionId, live.lastSeq);
    this.notices.set(live.sessionId, live.notice);
    live.dispose();
    try {
      this.uploads.endSession(live.sessionId);
    } catch (e) {
      this.fail("attachments", e);
    }
    const m = this.models.get(live);
    if (m) {
      // Ended on the adapter it is on, whether or not the link is up: a
      // reconnect does not bring it back.
      this.models.delete(live);
      m.model.model.ended(ended.reason, ended.replacedBy);
      m.adapter.remove(live.sessionId);
    }
    // And where it is told otherwise now, if the link fell back meanwhile.
    if (m && this.carrier?.model) return;
    if (this.carrier) this.carrier.send({ case: "sessionGone", value: { sessionId: live.sessionId } });
    else if (this.hosted) this.hosted.end(live);
    else {
      this.activities.forget(live.sessionId);
      this.conn?.send(create(FrameSchema, { body: { case: "sessionEnd", value: { session: live.ref } } }));
    }
  }

  // (Re)connects with the current configuration; token, when given, is a
  // registration token from /pirc enrol.
  connect(token?: string): void {
    const n = ++this.connects;
    this.conn?.stop();
    this.conn = undefined;
    this.hosted?.stop();
    this.hosted = undefined;
    this.hostedStatus = undefined;
    const carried = this.carrier;
    this.state = { kind: "stopped" };
    let config: HostConfig;
    try {
      config = loadConfig();
    } catch (e) {
      this.fail("config", e);
      return this.showStatus();
    }
    this.config = config;
    let joined: boolean;
    try {
      joined = hasAccount(accountDir(configPath()));
    } catch (e) {
      this.fail("account", e);
      return this.showStatus();
    }
    if (joined) {
      // With pircd on, the link to it says how to reach the relay
      // (usePircd); until it does, this pi waits.
      if (pircdSettings(configPath()).enabled && this.pircd?.kind !== "direct") {
        if (!this.pircd || this.pircd.kind === "stopped") this.pircd = { kind: "waiting" };
        if (carried) return this.usePircd(this.pircd);
        this.hostedStatus = { kind: "connecting" };
        return this.showStatus();
      }
      return this.connectHosted(n, config);
    }
    // A self-hosted relay with the session model: pircd holds this pi's
    // sessions there too, unless it says to connect directly.
    this.enrolling = !!token && selfHostedPircd(config);
    if (selfHostedPircd(config) && this.pircd?.kind !== "direct" && !this.enrolling) {
      if (!this.pircd || this.pircd.kind === "stopped") this.pircd = { kind: "waiting" };
      if (carried) return this.usePircd(this.pircd);
      return this.showStatus();
    }
    if (!selfHostedPircd(config)) this.pircd = undefined;
    // Left a hosted account: nothing to connect to.
    if (config.relay?.startsWith("pirc-e2e:")) return this.showStatus();
    if (!config.relay || config.removed) return this.showStatus();
    try {
      this.key = loadOrCreateKey(config.keyFile);
    } catch (e) {
      this.fail("host key", e);
      return this.showStatus();
    }
    try {
      this.conn = new RelayConnection({
        url: config.relay,
        role: "host",
        key: this.key,
        token: token ?? config.token,
        label: config.label,
        software: `pirc-extension/${this.versions.extension}`,
        onFrame: (f) => this.onFrame(f),
        onState: (s) => this.onState(s),
        onRegistered: () => this.log("connected with the registration token"),
        onError: (where, e) => this.fail(where, e),
      });
    } catch (e) {
      this.fail("relay", e);
      return this.showStatus();
    }
    this.conn.start();
  }

  // /pirc join, at pi's terminal: the code shown in a widget until the
  // join ends; on success the account folder replaces any before it.
  join(origin: string, ui: { setWidget(key: string, content: ReturnType<typeof joinWidget> | undefined): void; notify(message: string, type: "info" | "warning" | "error"): void }): void {
    if (process.env.PIRC_RELAY !== undefined) return ui.notify("pirc: unset PIRC_RELAY first: every PiRC on this machine reads it, older ones too", "error");
    this.joining?.cancel();
    const run = async () => {
      const [e2e, noise] = await Promise.all([loadE2e(), loadNoise()]);
      const j = new ComputerJoin({ origin, e2e, noise, open: wsSocket, random: (n) => new Uint8Array(randomBytes(n)), log: (m) => this.log(m) });
      this.joining = j;
      // The text before the QR code: a terminal on a phone (Termius,
      // Blink) has the text to copy, not a camera.
      ui.setWidget(
        "pirc-join",
        joinWidget(
          [
            "PiRC: paste this into PiRC on the account's phone, or scan the code below with it.",
            "Whoever uses it gets full control of this machine. It works once, for ten minutes.",
            j.text,
          ],
          qrLines(j.text),
        ),
      );
      try {
        const joined = await j.start();
        // The marker first: should writing the account then fail, no
        // older PiRC follows host.json to a relay meanwhile.
        saveRelay(HOSTED_MARKER);
        writeAccount(accountDir(configPath()), joined.secrets, joined.info, joined.lists);
        if (this.pircd?.kind === "stopped") this.pircd = undefined;
        this.connect();
        this.onAccountChanged?.();
        ui.notify(`pirc: joined the account, approved by '${joined.phoneName || "the account's phone"}'. If your phone does not show this computer now, run /pirc leave.`, "info");
      } catch (e) {
        if (this.joining === j) ui.notify(`pirc: not joined: ${(e as Error).message}`, "error");
      } finally {
        if (this.joining === j) {
          this.joining = undefined;
          ui.setWidget("pirc-join", undefined);
        }
      }
    };
    run().catch((e) => {
      this.fail("join", e);
      ui.notify(`pirc: not joined: ${(e as Error).message}`, "error");
    });
  }

  inAccount(): boolean {
    return hasAccount(accountDir(configPath()));
  }

  // /pirc leave: the account folder goes; host.json keeps the marker, so
  // no older PiRC connects anywhere in its place.
  leave(): string {
    this.joining?.cancel();
    const dir = accountDir(configPath());
    if (!hasAccount(dir)) return "pirc: this computer is in no hosted account";
    this.hosted?.stop();
    this.hosted = undefined;
    removeAccount(dir);
    this.connect();
    this.onAccountChanged?.();
    return "pirc: left the account. Remove this computer on the account's phone too.";
  }

  // A computer in a hosted account: never the relay host.json names, and
  // not while PIRC_RELAY is set, since every install on this machine,
  // older ones included, reads it (docs/e2e.md, section 9).
  private connectHosted(n: number, config: HostConfig): void {
    if (process.env.PIRC_RELAY !== undefined) {
      this.hostedStatus = { kind: "refused", reason: "PIRC_RELAY is set: unset it, since every PiRC on this machine reads it, older ones too" };
      return this.showStatus();
    }
    this.hostedStatus = { kind: "connecting" };
    const dir = accountDir(configPath());
    Hosted.open(dir, {
      instanceId: this.instanceId,
      computerName: config.label,
      lives: () => [this.live, this.suspended].filter((l): l is Live => l !== undefined),
      announce: (live) => this.announce(live as Live),
      request: (sessionId, clientKey, m, deliver) => this.request(sessionId, clientKey, m, deliver),
      onStatus: (s) => this.onHostedStatus(s),
      log: (m) => this.log(m),
      fail: (where, e) => this.fail(where, e),
    }).then(
      (h) => {
        if (n !== this.connects) return h.stop();
        this.hosted = h;
        h.start();
      },
      (e) => {
        if (n !== this.connects) return;
        this.fail("account", e);
        this.hostedStatus = { kind: "refused", reason: `the account files: ${(e as Error).message}` };
        this.showStatus();
      },
    );
    this.showStatus();
  }

  private get carrier(): Extract<PircdUse, { kind: "carried" }> | undefined {
    return this.pircd?.kind === "carried" ? this.pircd : undefined;
  }

  /**
   * How this pi now reaches the relay, as the link to pircd says: carried
   * (its own connection, if any, is closed, and the relay keeps its
   * sessions until pircd announces them), direct (its own connection),
   * waiting (pircd restarting: nothing, as the relay keeps the sessions),
   * or stopped.
   */
  usePircd(u: PircdUse): void {
    // After a leave, pircd's stop says nothing new.
    if (u.kind === "stopped" && !this.inAccount()) {
      this.pircd = undefined;
      // On a self-hosted relay: this pi's own connection again.
      if (!this.conn && selfHostedPircd(this.config ?? loadConfig())) return this.connect();
      return this.showStatus();
    }
    const was = this.pircd;
    this.pircd = u;
    if (this.enrolling) return this.showStatus();
    if (u.kind === "carried") {
      this.hosted?.stop();
      this.hosted = undefined;
      this.conn?.stop();
      this.conn = undefined;
      this.state = { kind: "ready", maxFrameBytes: HOSTED_PAYLOAD_BYTES + 512 };
      this.hostedStatus = this.relayStatus();
      if (this.live) this.announce(this.live);
      if (this.suspended) this.announce(this.suspended);
      void this.places.refresh();
      return this.showStatus();
    }
    if (u.kind === "direct") {
      if (!this.hosted && this.inAccount()) this.connectHosted(++this.connects, this.config ?? loadConfig());
      else if (!this.conn && !this.inAccount() && selfHostedPircd(this.config ?? loadConfig())) this.connect();
      return this.showStatus();
    }
    if (was?.kind === "carried" || u.kind === "stopped") this.state = { kind: "connecting" };
    if (u.kind === "stopped") {
      this.hosted?.stop();
      this.hosted = undefined;
      this.state = { kind: "stopped" };
      this.hostedStatus = { kind: "left" };
    } else if (!this.hosted) this.hostedStatus = { kind: "connecting" };
    this.showStatus();
  }

  /** pircd's relay connection, as it says it. */
  pircdRelayState(r: RelayState): void {
    this.pircdRelay = r;
    if (this.carrier) {
      this.hostedStatus = this.relayStatus();
      this.showStatus();
    }
  }

  private relayStatus(): HostedStatus {
    const r = this.pircdRelay;
    if (!r || r.mode === RelayMode.DIRECT) return { kind: "connecting" };
    if (r.state === "ready") return { kind: "ready" };
    if (r.state === "connecting" || r.state === "stopped") return { kind: "connecting" };
    return { kind: "offline", reason: r.reason || r.state };
  }

  /** A client's request through pircd; the reply goes back the same way. */
  carriedRequest(id: bigint, sessionId: string, clientKey: Uint8Array, message: Uint8Array): void {
    const c = this.carrier;
    if (!c) return;
    let m: SessionMessage;
    try {
      m = fromBinary(SessionMessageSchema, message);
    } catch {
      c.send({ case: "reply", value: { id, message: toBinary(SessionMessageSchema, errorReply("", ErrorCode.INVALID, "undecodable message")) } });
      return;
    }
    this.request(sessionId, clientKey, m, (reply) => {
      this.carrier?.send({ case: "reply", value: { id, message: toBinary(SessionMessageSchema, reply) } });
    });
  }

  /** pircd pushed a session's notice: it is not pushed again. */
  pushed(sessionId: string, number: bigint): void {
    for (const live of [this.live, this.suspended]) {
      if (live?.sessionId === sessionId && number > live.notice.pushed) live.notice = { ...live.notice, pushed: number };
    }
    const kept = this.notices.get(sessionId);
    if (kept && number > kept.pushed) this.notices.set(sessionId, { ...kept, pushed: number });
  }

  private onHostedStatus(s: HostedStatus): void {
    this.hostedStatus = s;
    this.log(`hosted ${s.kind}${"reason" in s ? `: ${s.reason}` : ""}`);
    this.state = s.kind === "ready" ? { kind: "ready", maxFrameBytes: HOSTED_PAYLOAD_BYTES + 512 } : s.kind === "connecting" ? { kind: "connecting" } : { kind: "offline", reason: s.kind };
    if (s.kind === "ready" && this.enrolling) {
      // Registered: pircd takes over, and its connection now gets in.
      this.enrolling = false;
      this.log("enrolled: pircd carries this pi's sessions");
      this.connect();
      this.onAccountChanged?.();
      return;
    }
    if (s.kind === "ready") {
      if (this.live) this.announce(this.live);
      if (this.suspended) this.announce(this.suspended);
      void this.places.refresh();
    }
    this.showStatus();
  }

  private onState(s: ConnectionState): void {
    this.state = s;
    this.log(`relay ${s.kind}${"reason" in s ? `: ${s.reason}` : ""}`);
    // Not asked to join again by this process or the next one, until the
    // person enrols the host again (docs/design.md, 5.3).
    if (s.kind === "refused" && s.removed && this.config) {
      const at = new Date();
      this.config = { ...this.config, removed: at.toISOString() };
      try {
        saveRemoved(at);
      } catch (e) {
        this.fail("config", e);
      }
    }
    if (s.kind === "ready") {
      // A relay that came back may have restarted and holds no activity
      // content: send it again with the announcements.
      this.activities.clear();
      if (this.live) this.announce(this.live);
      if (this.suspended) this.announce(this.suspended);
      void this.places.refresh();
    }
    this.showStatus();
  }

  statusText(): string {
    const h = this.hostedStatus;
    if (h) {
      switch (h.kind) {
        case "ready":
          return "pirc: online";
        case "connecting":
          return "pirc: connecting";
        case "stopped":
          return "pirc: off";
        case "removed":
          return "pirc: removed from the account";
        case "left":
          return "pirc: left the account, or joined another, in another pi on this computer; /pirc reconnect takes the account as it now is";
        case "conflict":
          return `pirc: the account's phone signed two lists numbered ${h.counter}; run /pirc leave and join again`;
        default:
          return `pirc: ${h.kind}`;
      }
    }
    const s = this.state;
    if (!this.config?.relay) return "pirc: not enrolled";
    // host.json's relay set to the hosted relay's marker (config.ts,
    // HOSTED_MARKER): nothing here connects to it.
    if (this.config.relay.startsWith("pirc-e2e:")) return "pirc: left the account";
    if (this.config.removed) return "pirc: removed from the relay";
    switch (s.kind) {
      case "ready":
        return "pirc: online";
      case "connecting":
        return "pirc: connecting";
      case "offline":
        return "pirc: offline";
      case "pending":
        return "pirc: awaiting approval";
      case "refused":
        return "pirc: refused";
      case "stopped":
        return "pirc: off";
    }
  }

  statusReport(): string {
    const lines = [this.statusText()];
    const c = this.config;
    const h = this.hosted;
    if (this.hostedStatus) {
      lines.push(`account ${accountDir(configPath())}`);
      if (h) lines.push(`relay ${h.info.origin}`, `key ${Buffer.from(h.signingKey).toString("base64url")}`, `list version ${h.listCounter}`);
      else if (this.carrier && this.pircdRelay) lines.push(`relay ${this.pircdRelay.origin}, through pircd`, `key ${Buffer.from(this.carrier.signingKey).toString("base64url")}`, `list version ${this.pircdRelay.listCounter}`);
      else if (this.pircd?.kind === "waiting") lines.push("waiting for pircd");
      if ("reason" in this.hostedStatus) lines.push(`relay said: ${this.hostedStatus.reason}`);
    } else if (c) {
      lines.push(`config ${c.path}`);
      if (c.relay) lines.push(`relay ${c.relay}`);
      lines.push(`key ${c.keyFile}${this.key ? ` (${Buffer.from(this.key.publicKey).toString("base64url")})` : ""}`);
      // The relay names a host by its token's label, or as approved, once
      // it has joined; this is only the name it asks for.
      lines.push(`label asked for ${c.label} (the relay's name for this machine may differ: pirc-relay list)`);
    }
    if ("reason" in this.state) lines.push(`relay said: ${this.state.reason}`);
    if (this.live) lines.push(`session ${this.live.sessionId}, instance ${this.instanceId}`);
    const range = piRangeNote(this.versions.pi);
    if (range) lines.push(range);
    if (this.dialogs.problem) lines.push(this.dialogs.problem);
    if (this.widgets.problem) lines.push(this.widgets.problem);
    if (this.messagesProblem) lines.push(this.messagesProblem);
    if (this.lastError) lines.push(`last error: ${this.lastError}`);
    if (c?.removed) lines.push(`removed from the relay ${c.removed}; to join again: /pirc enrol <relay-url> [token]`);
    if (!c?.relay) lines.push("enrol with: /pirc enrol <relay-url> [token]; without a token, approve this key in the web app or with pirc-relay approve");
    return lines.join("\n");
  }

  // Says something at pi's terminal, through the session's context.
  notify(message: string, type: "info" | "warning" | "error"): void {
    try {
      this.live?.ctx.ui.notify(message, type);
    } catch {
      // The context went stale.
    }
  }

  // The footer shows only what needs attention: online, the usual state,
  // takes no line.
  private showStatus(): void {
    const online = this.hostedStatus ? this.hostedStatus.kind === "ready" : this.state.kind === "ready" && this.config?.relay && !this.config.removed;
    try {
      this.live?.ctx.ui.setStatus("pirc", online ? undefined : this.statusText());
    } catch {
      // The context went stale; the next session shows it.
    }
  }

  // An entry of the session the extension has, through whichever load of
  // it has the session (bind): a photo's message.
  entry(id: string): SessionEntry | undefined {
    return this.live?.ctx.sessionManager.getEntry(id);
  }

  // Has pi draw its screen again, for a photo's PNG made after pi drew its
  // entry. pi gives an entry's renderer no way to ask for that, but setting
  // the footer status always redraws, so the status is set again as it is
  // (docs/design.md, section 8).
  redraw(): void {
    this.showStatus();
  }

  // Each session's model, on a link at version 4: made on its first
  // message, read whole, then added to the adapter.
  // The adapter it is on is the link's: a new link (another account) gets
  // the session added afresh.
  private models = new Map<Live, { model: PiModel; adapter: ModelAdapter; loaded: boolean }>();

  private modelOf(live: Live, adapter: ModelAdapter): PiModel {
    const m = this.models.get(live);
    if (m) {
      if (m.adapter !== adapter) {
        m.adapter.remove(live.sessionId);
        m.adapter = adapter;
        if (m.loaded) adapter.add(m.model.model);
      }
      return m.model;
    }
    const entry = {
      model: new PiModel(live, {
        sessionId: live.sessionId,
        emit: (b) => entry.adapter.emitter(live.sessionId)(b),
        saveFile: (client, name, mimeType, data) => this.uploads.saveWhole(live.sessionId, client, name, mimeType, data),
      }),
      adapter,
      loaded: false,
    };
    this.models.set(live, entry);
    void entry.model.load().then(
      () => {
        entry.loaded = true;
        // Not for a session that ended meanwhile.
        if (this.models.get(live) === entry) entry.adapter.add(entry.model.model);
      },
      (e) => this.fail("session model", e),
    );
    return entry.model;
  }

  /** pi's past sessions, for pircd (local PastSessionsRequest): a page of them. */
  async pastSessions(list: ListPastSessions): Promise<MessageInitShape<typeof PastSessionsSchema>> {
    const live = this.live;
    if (!live) throw new Refused(GONE, "no pi session runs here");
    // pi lists its own folder's alone, or every folder's.
    const all = (await live.listPast(!list.folder || list.folder !== live.cwd))
      .filter((x) => x.id !== live.sessionId && (!list.folder || x.cwd === list.folder))
      .map((x) => ({ id: x.path, title: x.name ?? "", folder: x.cwd, firstPrompt: x.firstMessage, createdAt: BigInt(ms(x.created)), modifiedAt: BigInt(ms(x.modified)), messages: x.messageCount }));
    return { agent: "pi", ...page(all, list) };
  }



  // --- Sink -------------------------------------------------------------

  private routed(session: Pick<SessionRef, "hostKey" | "sessionId" | "instanceId">, clientKey: Uint8Array, m: SessionMessage): void {
    this.conn?.send(create(FrameSchema, {
      body: { case: "routed", value: { session, clientKey, payload: toBinary(SessionMessageSchema, m) } },
    }));
  }

  broadcast(live: Live, m: SessionMessage): void {
    if (live !== this.live) return;
    // A session's model, once it has one, hears everything, whatever the
    // link does meanwhile: a reconnect snapshots it whole.
    const adapter = this.carrier?.model;
    const model = adapter ? this.modelOf(live, adapter) : this.models.get(live)?.model;
    model?.onLive(m);
    if (adapter) return;
    if (this.carrier) this.carrier.send({ case: "broadcast", value: { sessionId: live.sessionId, message: toBinary(SessionMessageSchema, m) } });
    else if (this.hosted) this.hosted.broadcast(live.sessionId, m);
    else this.routed(live.ref, new Uint8Array(), m);
  }

  reply(live: Live, clientKey: Uint8Array, m: SessionMessage): void {
    this.routed(live.ref, clientKey, m);
  }

  // With push set for a notice not yet announced with it, as one raised
  // while the relay was out of reach (docs/design.md, section 12, step 13);
  // never for a session whose notifications are muted, whose notices count
  // as pushed so that unmuting wakes no phone for them.
  announce(live: Live): void {
    if (this.state.kind !== "ready") return;
    const c = this.carrier;
    // On the session model the announcement is an event (broadcast above);
    // the session's Snapshot goes once it has been read whole.
    if (c?.model) {
      // Dialogs, place and launchers that changed while the link was down
      // told no one: the model reads them now.
      this.modelOf(live, c.model).refresh();
      this.announced();
      return;
    }
    if (c) {
      // pircd seals it and decides the push (local.proto, Announce).
      try {
        if (c.send({ case: "announce", value: { sessionId: live.sessionId, announcement: live.announcementBytes(), pushed: live.notice.pushed } })) this.announced();
      } catch (e) {
        this.fail("announce", e);
      }
      return;
    }
    const number = live.notice.notice?.number;
    const fresh = number !== undefined && number > live.notice.pushed;
    const muted = fresh && live.muted();
    const push = fresh && !muted;
    let sent: boolean | undefined;
    try {
      if (this.hosted) sent = this.hosted.announce(live, push);
      else {
        sent = this.conn?.send(create(FrameSchema, {
          body: { case: "sessionAnnounce", value: { session: live.ref, payload: live.announcementBytes(), push } },
        }));
        // Live Activity (self-hosted): when what the lock screen shows
        // changed (a turn began, or ended with a notice), hand the relay the
        // content for the activity the app registered for the session. Not
        // on a hosted relay: its announcements are sealed, and this would
        // tell it in the clear what the session does.
        if (sent) {
          const a = live.announcement();
          const c = this.activities.take(live.sessionId, a);
          if (c && !this.conn?.send(activityUpdateFrame(live.ref, c))) this.activities.forget(live.sessionId);
        }
      }
    } catch (e) {
      this.fail("announce", e);
      return;
    }
    if (!sent) return;
    if (push || muted) live.notice = { ...live.notice, pushed: number! };
    this.announced();
  }

  place(): Place | undefined {
    return this.places.current;
  }

  // Found in Rex, or no longer: the launcher follows, announced with the
  // place, or by itself when only the launcher changed.
  private rexSeen(rex: RexAt | undefined): void {
    const was = this.rex?.block;
    this.rex = rex;
    if (was !== rex?.block) this.announceAgain();
  }

  // Sends the announcement again, when something in it changed outside
  // the session.
  announceAgain(): void {
    if (this.state.kind === "ready") this.live?.onAnnouncementChanged();
  }

  updateAvailable(): string {
    return this.newerRelease;
  }

  // With pircd on, the "launch" setting rather than the pirc:launcher
  // event: pircd launches for a pi it carries, and this one launches for
  // itself, with the same code, when connected directly.
  launcher(): Launcher | undefined {
    let s;
    try {
      s = pircdSettings(configPath());
    } catch {
      return this.launchers.current;
    }
    if (!s.enabled) return this.launchers.current;
    const setting = parseLaunch(s.launch);
    const report = envReport(process.env, [], this.rex);
    const d = this.launching.describe(setting, report, this.places.current?.group ?? "");
    return {
      name: d.name,
      label: d.label,
      description: d.description,
      unavailable: d.unavailable,
      // Where it runs asked again, as Rex's block may have moved.
      launch: async ({ cwd, command, env, name }) => {
        const now = this.rex ? await ownReport(process.env, command, () => tmuxAt(process.env), () => herdrAt(process.env), () => rexHere(process.env, run)) : report;
        return this.launching.launch(setting, { ...now, command, env }, { cwd, name, launchId: env[LAUNCH_ENV] ?? "" });
      },
    };
  }

  piCommand(): Promise<string[]> {
    return runnable(piCommand());
  }

  questions(): Question[] {
    return this.dialogs.list();
  }

  questionEnded(id: string): Ended | undefined {
    return this.dialogs.ended(id);
  }

  extensionUi(): ExtensionUi {
    return this.widgets.state();
  }

  // A message another extension just put in the conversation.
  extensionMessage(m: SavedMessage): void {
    try {
      this.live?.onExtensionMessage(m);
    } catch (e) {
      this.fail("extension message", e);
    }
  }

  answer(a: Answer, giving?: () => void): string | undefined {
    return this.dialogs.answer(a, giving);
  }

  maxPayloadBytes(): number {
    if (this.hosted || this.carrier) return HOSTED_PAYLOAD_BYTES;
    return this.state.kind === "ready" ? this.state.maxFrameBytes - 512 : 1 << 20;
  }

  // --- Frames from the relay ------------------------------------------

  private onFrame(f: Frame): void {
    const body = f.body;
    if (body.case === "error") {
      this.lastError = `relay: ${body.value.message}`;
      this.log(this.lastError);
      return;
    }
    if (body.case !== "routed") return;
    const { session, clientKey, payload } = body.value;
    let m: SessionMessage;
    try {
      m = fromBinary(SessionMessageSchema, payload);
    } catch {
      if (session) this.routed(session, clientKey, errorReply("", ErrorCode.INVALID, "undecodable message"));
      return;
    }
    // The relay routes only this connection's sessions here; anything
    // else is not ours to answer.
    if (!session || !this.key || !sameBytes(session.hostKey, this.key.publicKey)) return;
    if (session.instanceId !== this.instanceId) {
      this.routed(session, clientKey, errorReply(messageRequestId(m), ErrorCode.SESSION_GONE, "session is no longer live in this process"));
      return;
    }
    this.request(session.sessionId, clientKey, m, (reply) => this.routed(session, clientKey, reply));
  }

  // A client's request for a session: run, or answered from the replies
  // kept for repeats; deliver sends the answer to that client.
  private request(sessionId: string, clientKey: Uint8Array, m: SessionMessage, deliver: (reply: SessionMessage) => void): void {
    if (this.suspended?.sessionId === sessionId) {
      deliver(errorReply(messageRequestId(m), ErrorCode.BUSY, "pi is reloading; try again shortly"));
      return;
    }
    const live = this.live;
    if (live?.sessionId !== sessionId) {
      deliver(errorReply(messageRequestId(m), ErrorCode.SESSION_GONE, "session is no longer live in this process"));
      return;
    }
    // A piece of a file, for a prompt to come: never answered.
    if (m.body.case === "attachmentChunk") {
      try {
        this.uploads.chunk(sessionId, hex(clientKey), m.body.value);
      } catch (e) {
        this.fail("attachment", e);
      }
      return;
    }
    const idem = isChange(m.body.case) ? `${live.sessionId}/${hex(clientKey)}/${messageRequestId(m)}` : undefined;
    const seen = idem && this.replies.get(idem);
    if (seen === "pending") return;
    if (seen) return deliver(seen);
    if (idem) this.remember(idem, "pending");
    let answered = false;
    const respond = (reply: SessionMessage) => {
      if (answered) return;
      answered = true;
      if (idem) {
        const failed = reply.body.case === "error" && RETRYABLE.has(reply.body.value.code);
        if (failed) this.replies.delete(idem);
        else this.remember(idem, reply);
      }
      deliver(reply);
    };
    // A client's request is activity: the names may have changed.
    void this.places.refresh();
    let files: Saved[] = [];
    if (m.body.case === "prompt" && m.body.value.attachments.length > 0) {
      let taken: ReturnType<Uploads["take"]>;
      try {
        taken = this.uploads.take(sessionId, hex(clientKey), m.body.value.attachments);
      } catch (e) {
        this.fail("attachments", e);
        taken = { error: `its files could not be saved: ${errorText(e)}` };
      }
      if ("error" in taken) return respond(errorReply(m.body.value.requestId, ErrorCode.INVALID, taken.error));
      files = taken.files;
    }
    try {
      live.onRequest(m, respond, files);
    } catch (e) {
      this.fail("request", e);
      respond(errorReply(messageRequestId(m), ErrorCode.PI_FAILED, errorText(e)));
    }
  }

  private remember(key: string, v: SessionMessage | "pending"): void {
    this.replies.delete(key);
    this.replies.set(key, v);
    if (this.replies.size > IDEMPOTENCY_ENTRIES) this.replies.delete(this.replies.keys().next().value!);
  }
}

// A date's milliseconds, 0 for one pi could not read.
function ms(d: Date | undefined): number {
  const t = d?.getTime();
  return t !== undefined && Number.isFinite(t) ? t : 0;
}

// The session model's Ended for pi's shutdown reason: a new session is a
// clear; a resume or fork puts another in its place, named by its file.
function endedOf(reason: string, file?: string): { reason: number; replacedBy: string } {
  const replacedBy = /_([0-9a-f-]{36})\.jsonl$/.exec(file ?? "")?.[1] ?? "";
  if (reason === "new") return { reason: 2, replacedBy };
  if (reason === "resume" || reason === "fork") return { reason: 3, replacedBy };
  return { reason: 1, replacedBy: "" };
}
