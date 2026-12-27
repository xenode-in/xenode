import { createHash, randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

/**
 * Speech for the plan: a WebSocket, as at Sarvam. Next.js routes cannot hold a
 * WebSocket, so this part runs beside Next.js on the same server and port.
 *
 * The key of the PC is exchanged for ours, which never leaves this server, and
 * the seconds of sound are taken from the credits. What is said is neither kept
 * nor logged. Whose key it is, and what may still be used, is asked of the
 * routes in /api/freefall/gateway.
 */

export const FREEFALL_SPEECH_PATH = "/api/freefall/gate/speech";
const EAR = "wss://api.sarvam.ai/speech-to-text-realtime/ws";
/** Credits for a second of sound: Sarvam takes 0.49 rupees a minute, and a credit stands for 0.10. The app counts the same. */
export const SPEECH_SECOND = 0.49 / 60 / 0.1;
const FIXED = {
  model: "saaras:v4", mode: "codemix", stream_type: "fast", endpointing: "manual", encoding: "mulaw", sample_rate: "16000",
};
/** With these the line to a PC is closed. The app knows what each of them means. */
export const CLOSED = { unknown: 4401, credits: 4402, blocked: 4403, daily: 4429, later: 1013 };

const defaults = {
  ear: EAR,
  /** For so long an answer counts: of somebody who may go on, and of somebody who may not and is perhaps buying credits. */
  freshMs: 60_000,
  soonMs: 4_000,
  /** Between two reports of what was used. */
  tellMs: 20_000,
  /** Without speech, after which the line to the speech service is closed. It allows only some at a time. */
  restMs: 20_000,
  /** Seconds of one phrase, and PCs of one account that listen. */
  longest: 120,
  lines: 5,
  officeMs: 20_000,
  log: (text) => console.error(`[FREEFALL] ${text}`),
};

function asked(url) {
  const language = url.searchParams.get("language_code") ?? "auto";
  let hints;
  try {
    hints = JSON.parse(url.searchParams.get("keyterms") ?? "[]");
  } catch {
    return null;
  }
  const fine = /^(?:auto|[a-z]{2,3}-IN)$/u.test(language) && Array.isArray(hints) && hints.length <= 50
    && hints.every((one) => typeof one === "string" && one.length > 0 && one.length <= 128);
  if (!fine) return null;
  return new URLSearchParams({ ...FIXED, language_code: language, ...(hints.length ? { keyterms: JSON.stringify(hints) } : {}) });
}

function parsed(data) {
  try {
    const value = JSON.parse(data.toString());
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function attachFreefallSpeech(httpServer, options) {
  const o = { ...defaults, ...options };
  /** What is known of each account, and which key belongs to it. */
  const accounts = new Map();
  const keys = new Map();
  let reports = [];

  async function office(what, body) {
    const reply = await fetch(`${o.office}/api/freefall/gateway/${what}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${o.secret}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(o.officeMs),
    });
    return { status: reply.status, told: reply.ok ? await reply.json() : {} };
  }

  /** Why this account may not go on. "" when it may. */
  function refusal(account) {
    if (account.refusal) return account.refusal;
    const open = account.told + account.credits;
    return account.room !== null && account.room - open <= 0 ? account.ends : "";
  }

  /** The account of a key. null: there is none. It throws when nobody can tell right now. */
  async function whose(key) {
    if (!/^ffk_[A-Za-z0-9_-]{43}$/u.test(key)) return null;
    const keyHash = createHash("sha256").update(key).digest("hex");
    const known = keys.get(keyHash);
    if (known && Date.now() - known.at < (known.account && !refusal(known.account) ? o.freshMs : o.soonMs)) return known.account;
    let answer = { status: 0, told: {} };
    try {
      answer = await office("check", { keyHash });
    } catch {
      // What was known goes on to count
    }
    let account = known?.account ?? null;
    if (answer.status === 200) {
      const { accountId, room, ends, refusal: why } = answer.told;
      account = accounts.get(accountId) ?? { id: accountId, credits: 0, seconds: 0, told: 0, near: new Set() };
      Object.assign(account, { room, ends, refusal: why });
      accounts.set(accountId, account);
    } else if (answer.status === 404) {
      account = null;
    } else if (!account) {
      o.log(`the accounts do not answer (${answer.status})`);
      throw new Error("away");
    }
    keys.delete(keyHash);
    keys.set(keyHash, { account, at: Date.now() });
    while (keys.size > 20_000) keys.delete(keys.keys().next().value);
    return account;
  }

  let settling = null;
  /** Tells what was used. What is not heard now is told again later under the same number, so it counts once. */
  function settle() {
    settling ??= (async () => {
      for (const account of accounts.values()) {
        if (account.credits > 0) {
          const report = { ref: randomUUID(), accountId: account.id, credits: account.credits, speechSeconds: account.seconds };
          reports.push({ account, report });
          account.told += account.credits;
          account.credits = 0;
          account.seconds = 0;
        } else if (!account.near.size && !account.told) {
          accounts.delete(account.id);
          for (const [hash, one] of keys) if (one.account === account) keys.delete(hash);
        }
      }
      for (const one of [...reports]) {
        let answer;
        try {
          answer = await office("usage", one.report);
        } catch {
          return;
        }
        if (answer.status !== 200 && answer.status !== 400) return;
        if (answer.status === 400) o.log("a report of usage was not taken");
        reports = reports.filter((other) => other !== one);
        one.account.told = Math.max(0, one.account.told - one.report.credits);
        if (one.account.room !== null) one.account.room -= one.report.credits;
      }
    })().finally(() => { settling = null; });
    return settling;
  }

  /** One PC that listens. The line behind it, to the speech service, is there only while somebody talks and for a moment longer. */
  function talk(near, key, account, query) {
    let far = null;
    let ready = false;
    let waiting = [];
    /** Phrases that went over earlier lines, and over this one. */
    let before = 0;
    let here = 0;
    /** Phrases whose words are still missing. */
    let open = 0;
    /** Seconds of the phrase that is being said. */
    let long = null;
    let rest = null;
    let checking = Promise.resolve();

    const shut = (code, why) => near.close(code, why);
    const hangUp = () => {
      clearTimeout(rest);
      const old = far;
      far = null;
      ready = false;
      waiting = [];
      old?.terminate();
    };
    const failed = (what) => {
      const ours = [401, 402, 403, 1003].includes(what);
      o.log(`the speech service: ${what}${ours ? " (it does not accept our key, or our credits there are used up)" : ""}`);
      hangUp();
      shut(CLOSED.later, "the speech service is not there");
    };
    const quiet = () => {
      clearTimeout(rest);
      rest = setTimeout(() => (long === null ? hangUp() : quiet()), o.restMs);
    };
    const ring = () => {
      before += here;
      here = 0;
      const line = new WebSocket(`${o.ear}?${query}`, {
        headers: { "api-subscription-key": o.earKey }, handshakeTimeout: 8_000, maxPayload: 1 << 20, perMessageDeflate: false,
      });
      const from = before;
      far = line;
      line.on("unexpected-response", (_request, response) => {
        response.resume();
        if (far === line) failed(response.statusCode);
      });
      line.on("error", (error) => { if (far === line) failed(error.code ?? error.name); });
      line.on("close", (code) => {
        if (far !== line) return;
        if (!ready || open > 0) failed(code);
        else hangUp();
      });
      line.on("message", (data) => {
        if (far !== line) return;
        const told = parsed(data);
        if (told.event === "session.begin") {
          ready = true;
          for (const one of waiting) line.send(one);
          waiting = [];
        } else if (told.event === "transcript.partial" || told.event === "transcript.final") {
          if (told.event === "transcript.final") open -= 1;
          near.send(JSON.stringify({ event: told.event, utterance_idx: (told.utterance_idx ?? 0) + from, text: told.text ?? "" }));
        }
      });
    };
    const pass = (what) => {
      if (!far) return;
      if (ready) far.send(what);
      else if (waiting.length < 600) waiting.push(what);
      else return failed("too slow");
      quiet();
    };

    const heard = async (data, binary) => {
      if (near.readyState !== WebSocket.OPEN) return;
      if (binary) {
        if (long === null) return;
        const seconds = data.length / 16_000;
        long += seconds;
        if (long > o.longest) return shut(CLOSED.later, "too long");
        account.seconds += seconds;
        account.credits += seconds * SPEECH_SECOND;
        return pass(data);
      }
      const { event } = parsed(data);
      if (event === "speech_start") {
        try {
          const now = await whose(key);
          if (!now) return shut(CLOSED.unknown, "this PC is not connected any more");
          if (now !== account) {
            account.near.delete(near);
            account = now;
            account.near.add(near);
          }
        } catch {
          // Nobody can tell right now: what was known goes on to count
        }
        const why = refusal(account);
        if (why) return shut(CLOSED[why] ?? CLOSED.later, why);
        if (near.readyState !== WebSocket.OPEN) return;
        long = 0;
        if (!far) ring();
        here += 1;
        open += 1;
        pass(JSON.stringify({ event: "speech_start" }));
      } else if (event === "speech_end" && long !== null) {
        long = null;
        pass(JSON.stringify({ event: "speech_end" }));
      }
    };
    // One after the other: sound must not overtake the question whether it may be sent
    near.on("message", (data, binary) => { checking = checking.then(() => heard(data, binary)).catch(() => shut(1011, "")); });
    near.on("close", () => {
      account.near.delete(near);
      hangUp();
    });
    near.send(JSON.stringify({ event: "session.begin" }));
  }

  const server = new WebSocketServer({ noServer: true, maxPayload: 1 << 16, perMessageDeflate: false });

  async function greet(near, request, url) {
    near.on("error", () => near.terminate());
    const query = asked(url);
    if (!query) return near.close(1008, "the speech service does not know that");
    if (!o.earKey) {
      o.log("SARVAM_API_KEY is missing");
      return near.close(CLOSED.later, "the speech service is not there");
    }
    const [kind, key = ""] = (request.headers.authorization ?? "").split(" ");
    let account;
    try {
      account = kind.toLowerCase() === "bearer" ? await whose(key.trim()) : null;
    } catch {
      return near.close(CLOSED.later, "the account cannot be checked right now");
    }
    if (near.readyState !== WebSocket.OPEN) return;
    if (!account) return near.close(CLOSED.unknown, "this PC is not connected");
    const why = refusal(account);
    if (why) return near.close(CLOSED[why] ?? CLOSED.later, why);
    account.near.add(near);
    if (account.near.size > o.lines) account.near.values().next().value.close(4000, "too many connections");
    talk(near, key.trim(), account, query);
  }

  const upgrade = (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://speech.invalid");
    if (url.pathname !== FREEFALL_SPEECH_PATH) return;
    // Only the app may come here. A browser always says from which page it asks
    if (request.headers.origin !== undefined) return socket.destroy();
    server.handleUpgrade(request, socket, head, (near) => { void greet(near, request, url); });
  };
  httpServer.on("upgrade", upgrade);

  const alive = new WeakSet();
  const pulse = setInterval(() => {
    for (const near of server.clients) {
      if (alive.has(near)) {
        near.terminate();
        continue;
      }
      alive.add(near);
      near.once("pong", () => alive.delete(near));
      near.ping();
    }
  }, 30_000);
  const teller = setInterval(() => void settle(), o.tellMs);
  pulse.unref();
  teller.unref();

  return {
    settle,
    /** To be called while the accounts still answer, or what was used last is not counted. */
    async close() {
      httpServer.off("upgrade", upgrade);
      clearInterval(pulse);
      clearInterval(teller);
      for (const near of server.clients) near.close(1001, "starting anew");
      await settling;
      await settle();
      for (const near of server.clients) near.terminate();
    },
  };
}
