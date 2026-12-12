// pircd's connections to a self-hosted relay (v1alpha1) with the session
// model (v2alpha1 channel.proto): one per agent instance whose sessions it
// carries and one of its own for the computer, all under the computer's
// host key, since the relay ends a session when the connection that
// announced it closes. Today's clients get today's protocol, broadcast to
// whoever is attached; a v2 client's frames travel in a routed
// SessionMessage's `v2`, and pircd's go to that one client.
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { errorReply, ErrorCode, FrameSchema, messageRequestId, sameBytes, SessionAnnouncementSchema, SessionMessageSchema, type Frame, type SessionMessage, type SessionRef } from "@pirc/protocol";
import { ClientFrameSchema, HostFrameSchema, type HostFrame } from "@pirc/protocol/v2";
import { loadOrCreateKey, RelayConnection, type ConnectionOptions, type ConnectionState } from "@pirc/relay-client";

import type { HostConfig } from "../config.ts";
import { HOSTED_PAYLOAD_BYTES, type Carried, type HostedStatus } from "../hosted.ts";
import { ActivityMemo, activityUpdateFrame } from "../notice.ts";
import { V2_FRAME_MIN } from "./derive.ts";
import type { ModelChannel, ModelHost } from "./model.ts";

// How long an instance's connection stays once its last session ended: a
// session replaced by another (a /new, a resume) is announced again at once.
const LINGER_MS = 5_000;
// A v2 client is forgotten after this long without a frame from it, and
// the oldest once there are more than CLIENTS_MAX: the relay never says
// that a client left.
const CLIENT_IDLE_MS = 60 * 60_000;
const CLIENTS_MAX = 256;

export interface SelfRelaySink {
  // pircd's own instance, and the computer's session on it.
  instanceId: string;
  computerSession: () => string;
  // Every session carried, to announce again on a connection that came back.
  lives(): Carried[];
  announce(c: Carried): void;
  request(instanceId: string, sessionId: string, clientKey: Uint8Array, m: SessionMessage, deliver: (m: SessionMessage) => void): void;
  // The computer's own connection.
  onStatus(s: HostedStatus): void;
  model: ModelHost;
  log(m: string): void;
}

interface Conn {
  conn: Pick<RelayConnection, "start" | "stop" | "send" | "current">;
  ready: boolean;
  sessions: Set<string>;
  // The Live Activity content last sent on this connection, per session.
  activities: ActivityMemo;
  linger?: ReturnType<typeof setTimeout>;
}

// A v2 client: every frame reaches it on the computer's session.
class SelfClient implements ModelChannel {
  state = "open";
  at = Date.now();
  readonly client: { signingKey: Uint8Array };

  constructor(
    private readonly relay: SelfRelay,
    key: Uint8Array,
  ) {
    this.client = { signingKey: key };
  }

  // Every frame on the computer's connection: one stream, in order, never
  // crossing another connection's.
  sendV2(_key: string, f: HostFrame): boolean {
    if (this.state === "closed") return false;
    if (this.relay.toClient(this.client.signingKey, create(SessionMessageSchema, { body: { case: "v2", value: toBinary(HostFrameSchema, f) } }))) return true;
    // Not sent: what follows would leave a gap it cannot see.
    this.relay.lose(this);
    return false;
  }

  close(): void {
    if (this.state === "closed") return;
    this.state = "closed";
    this.relay.forget(this);
    this.relay.toClient(this.client.signingKey, errorReply("", ErrorCode.INVALID, "pircd ended this client's v2 conversation: say hello again"));
  }
}

export class SelfRelay {
  private readonly conns = new Map<string, Conn>();
  private readonly clients = new Map<string, SelfClient>();
  // v2 clients ended when the computer's connection went: frames to them
  // were lost meanwhile, so each is told to say hello again once it is
  // back.
  private readonly lost = new Set<string>();
  private key?: ReturnType<typeof loadOrCreateKey>;
  private stopped = false;
  readonly info: { origin: string };
  readonly listCounter = 0n;
  /**
   * Whether v2 clients are served. Off: a self-hosted relay carries today's
   * protocol alone until v2 on it has a design of its own (reconnecting,
   * flow control, tried on the Go relay). Tests turn it on.
   */
  v2On = false;

  constructor(
    private readonly config: HostConfig,
    private readonly version: string,
    private readonly sink: SelfRelaySink,
    // How a connection to the relay is made: a stand-in in tests.
    private readonly connect: (o: ConnectionOptions) => Pick<RelayConnection, "start" | "stop" | "send" | "current"> = (o) => new RelayConnection(o),
  ) {
    this.info = { origin: config.relay ?? "" };
  }

  start(): void {
    if (!this.config.relay) throw new Error("no relay in host.json");
    this.key = loadOrCreateKey(this.config.keyFile);
    this.open(this.sink.instanceId);
  }

  stop(): void {
    this.stopped = true;
    for (const k of this.conns.values()) {
      clearTimeout(k.linger);
      k.conn.stop();
    }
    this.conns.clear();
  }

  logout(): void {
    this.stop();
  }

  get channelCount(): number {
    return this.clients.size;
  }

  /** The most bytes a message to a client may take: under the smallest frame the relay takes. */
  get maxPayloadBytes(): number {
    let max = HOSTED_PAYLOAD_BYTES;
    for (const k of this.conns.values()) {
      const s = k.conn.current;
      if (s.kind === "ready") max = Math.min(max, s.maxFrameBytes - 4096);
    }
    return max;
  }

  announce(c: Carried, push = false): boolean {
    const instance = c.instanceId ?? this.sink.instanceId;
    const k = this.open(instance);
    if (!k) return false;
    clearTimeout(k.linger);
    k.linger = undefined;
    k.sessions.add(c.sessionId);
    if (!k.ready) return false;
    const a = c.announcement();
    const ref = this.ref(instance, c.sessionId);
    if (!k.conn.send(create(FrameSchema, { body: { case: "sessionAnnounce", value: { session: ref, payload: toBinary(SessionAnnouncementSchema, a), push } } }))) return false;
    // Live Activity: what the lock screen shows, when it changed (a turn
    // began, or ended with a notice), for the activity the app registered.
    const content = k.activities.take(c.sessionId, a);
    if (content && !k.conn.send(activityUpdateFrame(ref, content))) k.activities.forget(c.sessionId);
    return true;
  }

  broadcast(sessionId: string, m: SessionMessage | Uint8Array, instanceId = this.sink.instanceId): void {
    const k = this.conns.get(instanceId);
    if (!k?.ready || !k.sessions.has(sessionId)) return;
    const payload = m instanceof Uint8Array ? m : toBinary(SessionMessageSchema, m);
    k.conn.send(create(FrameSchema, { body: { case: "routed", value: { session: this.ref(instanceId, sessionId), payload } } }));
  }

  end(c: Pick<Carried, "instanceId" | "sessionId">): void {
    const instance = c.instanceId ?? this.sink.instanceId;
    const k = this.conns.get(instance);
    if (!k || !k.sessions.delete(c.sessionId)) return;
    k.activities.forget(c.sessionId);
    if (k.ready) k.conn.send(create(FrameSchema, { body: { case: "sessionEnd", value: { session: this.ref(instance, c.sessionId) } } }));
    if (instance !== this.sink.instanceId && !k.sessions.size) {
      clearTimeout(k.linger);
      k.linger = setTimeout(() => this.close(instance), LINGER_MS);
      k.linger.unref?.();
    }
  }

  /** An instance went: its connection closes, which ends its sessions on the relay. */
  instanceGone(instanceId: string): void {
    if (instanceId !== this.sink.instanceId) this.close(instanceId);
  }

  /** A frame to one client, on the computer's connection. */
  toClient(clientKey: Uint8Array, m: SessionMessage): boolean {
    const i = this.sink.instanceId;
    const k = this.conns.get(i);
    if (!k?.ready) return false;
    return k.conn.send(create(FrameSchema, { body: { case: "routed", value: { session: this.ref(i, this.sink.computerSession()), clientKey, payload: toBinary(SessionMessageSchema, m) } } }));
  }

  /** A client a frame could not reach: ended, and told to say hello again once the computer's connection is up. */
  lose(c: SelfClient): void {
    c.state = "closed";
    const key = Buffer.from(c.client.signingKey).toString("hex");
    if (this.clients.get(key) === c) this.clients.delete(key);
    if (this.conns.get(this.sink.instanceId)?.ready) this.toClient(c.client.signingKey, errorReply("", ErrorCode.INVALID, "pircd ended this client's v2 conversation: say hello again"));
    else if (this.lost.size < CLIENTS_MAX) this.lost.add(key);
  }

  forget(c: SelfClient): void {
    const key = Buffer.from(c.client.signingKey).toString("hex");
    if (this.clients.get(key) === c) this.clients.delete(key);
  }

  private ref(instanceId: string, sessionId: string): Pick<SessionRef, "hostKey" | "sessionId" | "instanceId"> {
    return { hostKey: this.key!.publicKey, sessionId, instanceId };
  }

  private open(instance: string): Conn | undefined {
    if (this.stopped || !this.key) return undefined;
    const had = this.conns.get(instance);
    if (had) return had;
    const k: Conn = { ready: false, sessions: new Set(), activities: new ActivityMemo(), conn: undefined! };
    k.conn = this.connect({
      url: this.config.relay!,
      role: "host",
      key: this.key,
      token: this.config.token,
      label: this.config.label,
      software: `pirc-extension/${this.version}`,
      onFrame: (f) => this.onFrame(instance, f),
      onState: (s) => this.onState(instance, k, s),
      onRegistered: () => this.sink.log("connected with the registration token"),
      onError: (where, e) => this.sink.log(`${instance}: ${where}: ${(e as Error)?.message ?? e}`),
    });
    this.conns.set(instance, k);
    k.conn.start();
    return k;
  }

  private close(instance: string): void {
    const k = this.conns.get(instance);
    if (!k) return;
    clearTimeout(k.linger);
    this.conns.delete(instance);
    k.conn.stop();
  }

  private onState(instance: string, k: Conn, s: ConnectionState): void {
    const was = k.ready;
    k.ready = s.kind === "ready";
    // A relay that came back may have restarted and holds no activity
    // content: it goes again with the announcements.
    if (k.ready && !was) k.activities.clear();
    if (instance === this.sink.instanceId) {
      if (was && !k.ready) {
        for (const [key, c] of this.clients) {
          c.state = "closed";
          if (this.lost.size < CLIENTS_MAX) this.lost.add(key);
        }
        this.clients.clear();
      }
      if (k.ready && !was) {
        for (const key of this.lost) this.toClient(Buffer.from(key, "hex"), errorReply("", ErrorCode.INVALID, "pircd ended this client's v2 conversation: say hello again"));
        this.lost.clear();
      }
      this.sink.onStatus(statusOf(s));
    }
    else if (s.kind !== "connecting") this.sink.log(`relay, for ${instance}: ${s.kind}${"reason" in s ? `: ${s.reason}` : ""}`);
    // A connection that came back announces its sessions again: the relay
    // ended them when it closed. The computer's own are announced by
    // onStatus's ready.
    if (k.ready && !was && instance !== this.sink.instanceId) for (const c of this.sink.lives()) if (c.instanceId === instance) this.sink.announce(c);
  }

  private onFrame(instance: string, f: Frame): void {
    const body = f.body;
    if (body.case === "error") return this.sink.log(`relay, for ${instance}: ${body.value.message}`);
    if (body.case !== "routed") return;
    const { session, clientKey, payload } = body.value;
    if (!session || !this.key || !sameBytes(session.hostKey, this.key.publicKey)) return;
    const k = this.conns.get(instance);
    const reply = (m: SessionMessage) => void k?.conn.send(create(FrameSchema, { body: { case: "routed", value: { session, clientKey, payload: toBinary(SessionMessageSchema, m) } } }));
    let m: SessionMessage;
    try {
      m = fromBinary(SessionMessageSchema, payload);
    } catch {
      return reply(errorReply("", ErrorCode.INVALID, "undecodable message"));
    }
    if (m.body.case === "v2") return this.v2(clientKey, m.body.value, m, reply);
    this.sink.request(session.instanceId, session.sessionId, clientKey, m, reply);
  }

  // A v2 client's frame: its hello starts it afresh (a client that
  // reconnected says hello again), anything else goes to the one it
  // started.
  private v2(clientKey: Uint8Array, bytes: Uint8Array, m: SessionMessage, reply: (m: SessionMessage) => void): void {
    let f;
    try {
      f = fromBinary(ClientFrameSchema, bytes);
    } catch {
      return reply(errorReply(messageRequestId(m), ErrorCode.INVALID, "undecodable v2 frame"));
    }
    const key = Buffer.from(clientKey).toString("hex");
    let c = this.clients.get(key);
    if (f.body.case === "hello") {
      if (!this.v2On) {
        this.sink.log("a v2 hello refused: a self-hosted relay carries today's protocol");
        return reply(errorReply(messageRequestId(m), ErrorCode.INVALID, "this relay carries today's protocol only"));
      }
      // Its frames too small for v2's (derive.ts): today's protocol only.
      if (this.maxPayloadBytes < V2_FRAME_MIN) {
        this.sink.log(`a v2 hello refused: the relay's frames take ${this.maxPayloadBytes} bytes, under ${V2_FRAME_MIN}`);
        return reply(errorReply(messageRequestId(m), ErrorCode.INVALID, "this relay's frames are too small for v2: speak today's protocol"));
      }
      if (c) {
        c.state = "closed";
        this.clients.delete(key);
      }
      c = new SelfClient(this, clientKey);
      this.clients.set(key, c);
    }
    if (!c) return reply(errorReply(messageRequestId(m), ErrorCode.INVALID, "say hello first"));
    c.at = Date.now();
    // The clients stay in the order they were last heard from, so the
    // idle ones are first.
    this.clients.delete(key);
    this.clients.set(key, c);
    this.expire();
    this.sink.model.clientFrame(c, f);
  }

  private expire(): void {
    const old = Date.now() - CLIENT_IDLE_MS;
    for (const [key, c] of this.clients) {
      if (c.at >= old && this.clients.size <= CLIENTS_MAX) break;
      // Told, so that one that only listens says hello again.
      this.clients.delete(key);
      c.close();
    }
  }
}

// The computer's own connection's state, as Carry takes a relay's: ready
// carries every model session.
function statusOf(s: ConnectionState): HostedStatus {
  switch (s.kind) {
    case "ready":
      return { kind: "ready", hostEndpoints: true };
    case "connecting":
    case "stopped":
      return { kind: s.kind };
    case "refused":
      return { kind: "refused", reason: s.reason };
    default:
      return { kind: "offline", reason: s.reason };
  }
}
