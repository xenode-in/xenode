import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { FREEFALL_SPEECH_PATH, SPEECH_SECOND, attachFreefallSpeech } from "@/lib/freefall/speech-gateway.mjs";

const key = () => `ffk_${randomBytes(32).toString("base64url")}`;
const ends: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const end of ends.splice(0).reverse()) await end(); });

function listen(server: Server) {
  ends.push(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
}

/** Our server with the speech gateway, the accounts behind it, and an invented speech service. */
async function world(more: object = {}, service: { refuses?: boolean } = {}) {
  const state = {
    access: { status: 200, body: { accountId: "a".repeat(24), refusal: "", room: 1000 as number | null, ends: "credits" } },
    reports: [] as { ref: string; credits: number; speechSeconds: number }[],
    fails: 0, calls: [] as IncomingMessage[], sound: 0, asked: 0,
  };
  const http = createServer((request, response) => {
    let text = "";
    request.on("data", (piece) => { text += piece; });
    request.on("end", () => {
      if (request.headers.authorization !== "Bearer gateway") { response.statusCode = 401; return response.end("{}"); }
      if (request.url?.endsWith("/check")) {
        state.asked += 1;
        response.statusCode = state.access.status;
        return response.end(JSON.stringify(state.access.body));
      }
      if (state.fails) { state.fails -= 1; response.statusCode = 500; return response.end("{}"); }
      state.reports.push(JSON.parse(text));
      return response.end(JSON.stringify({ left: 1 }));
    });
  });
  const earHttp = createServer();
  const ear = new WebSocketServer({ server: earHttp, verifyClient: () => !service.refuses });
  ear.on("connection", (line, request) => {
    state.calls.push(request);
    let turn = 0;
    line.send('{"event":"session.begin"}');
    line.on("message", (data, binary) => {
      if (binary) { state.sound += (data as Buffer).length; return; }
      const { event } = JSON.parse(data.toString());
      if (event === "speech_end") { line.send(JSON.stringify({ event: "transcript.final", utterance_idx: turn, text: `phrase ${turn}` })); turn += 1; }
    });
  });
  const [port, earPort] = [await listen(http), await listen(earHttp)];
  const log: string[] = [];
  const speech = attachFreefallSpeech(http, {
    office: `http://127.0.0.1:${port}`, secret: "gateway", earKey: "sk_our_own_key", ear: `ws://127.0.0.1:${earPort}/ws`, tellMs: 60_000, log: (text: string) => log.push(text), ...more,
  });
  ends.push(() => speech.close());
  const connect = (mine: string | null, query = "language_code=ta-IN", headers: Record<string, string> = {}) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${FREEFALL_SPEECH_PATH}?${query}`, { headers: { ...(mine ? { authorization: `Bearer ${mine}` } : {}), ...headers } });
    ends.push(() => socket.terminate());
    const got: { event: string; utterance_idx?: number; text?: string }[] = [];
    const waiting: (() => void)[] = [];
    socket.on("message", (data) => { got.push(JSON.parse(data.toString())); waiting.splice(0).forEach((go) => go()); });
    const closed = new Promise<number>((resolve) => { socket.on("close", resolve); socket.on("error", () => resolve(-1)); });
    const next = async () => {
      while (!got.length) await new Promise<void>((resolve) => waiting.push(resolve));
      return got.shift()!;
    };
    const say = (seconds: number) => {
      socket.send('{"event": "speech_start"}');
      for (let n = 0; n < seconds * 5; n += 1) socket.send(Buffer.alloc(3200));
      socket.send('{"event": "speech_end"}');
    };
    return { socket, closed, next, say };
  };
  return { state, speech, connect, log };
}

describe("speech of the plan", () => {
  it("passes phrases on with our key, numbers them on, and reports the seconds once", async () => {
    const { state, speech, connect } = await world({ restMs: 50 });
    const pc = connect(key(), `language_code=ta-IN&model=expensive&keyterms=${encodeURIComponent('["Chitti"]')}`);
    expect(await pc.next()).toEqual({ event: "session.begin" });
    pc.say(2);
    expect(await pc.next()).toEqual({ event: "transcript.final", utterance_idx: 0, text: "phrase 0" });
    await new Promise((resolve) => setTimeout(resolve, 150)); // the line to the service has rested by now
    pc.say(1);
    expect(await pc.next()).toEqual({ event: "transcript.final", utterance_idx: 1, text: "phrase 0" });
    expect(state.calls).toHaveLength(2);
    expect(state.calls[0].headers["api-subscription-key"]).toBe("sk_our_own_key");
    expect(state.calls[0].headers.authorization).toBeUndefined();
    const query = new URL(state.calls[0].url!, "http://x").searchParams;
    expect([query.get("model"), query.get("language_code"), query.get("keyterms")]).toEqual(["saaras:v4", "ta-IN", '["Chitti"]']);
    expect(state.sound).toBe(48_000);
    state.fails = 1;
    await speech.settle();
    expect(state.reports).toHaveLength(0);
    await speech.settle();
    await speech.settle();
    expect(state.reports).toHaveLength(1);
    expect(state.reports[0].speechSeconds).toBeCloseTo(3);
    expect(state.reports[0].credits).toBeCloseTo(3 * SPEECH_SECOND);
  });

  it("tells the app why it may not listen", async () => {
    const { state, connect } = await world({ soonMs: 0 });
    expect(await connect(null).closed).toBe(4401);
    expect(await connect("ffk_short").closed).toBe(4401);
    state.access.status = 404;
    expect(await connect(key()).closed).toBe(4401);
    state.access.status = 500;
    expect(await connect(key()).closed).toBe(1013);
    state.access.status = 200;
    for (const [refusal, code] of [["credits", 4402], ["daily", 4429], ["blocked", 4403], ["paused", 1013]] as const) {
      state.access.body.refusal = refusal;
      expect(await connect(key()).closed).toBe(code);
    }
    state.access.body.refusal = "";
    expect(await connect(key(), "language_code=../x").closed).toBe(1008);
    expect(await connect(key(), "", { origin: "https://evil.test" }).closed).toBe(-1);
    expect(state.calls).toHaveLength(0);
  });

  it("stops before the next phrase when the room is used up", async () => {
    const { state, connect } = await world();
    state.access.body.room = 0.05;
    state.access.body.ends = "daily";
    const pc = connect(key());
    await pc.next();
    pc.say(1);
    expect((await pc.next()).event).toBe("transcript.final");
    pc.say(1);
    expect(await pc.closed).toBe(4429);
  });

  it("does not listen without end, and only to so many PCs", async () => {
    const { connect } = await world({ longest: 1, lines: 1 });
    const mine = key();
    const first = connect(mine);
    await first.next();
    const second = connect(mine);
    await second.next();
    expect(await first.closed).toBe(4000);
    second.say(2);
    expect(await second.closed).toBe(1013);
  });

  it("says so when the service does not take our key, and never what it is", async () => {
    const { connect, log } = await world({}, { refuses: true });
    const pc = connect(key());
    await pc.next();
    pc.say(1);
    expect(await pc.closed).toBe(1013);
    expect(log.join()).toContain("does not accept our key");
    expect(log.join()).not.toContain("sk_our");
  });

  it("reports what was used last when the server ends", async () => {
    const { state, speech, connect } = await world();
    const pc = connect(key());
    await pc.next();
    pc.say(1);
    await pc.next();
    await speech.close();
    expect(state.reports).toHaveLength(1);
  });
});
