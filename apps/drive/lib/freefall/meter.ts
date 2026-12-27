/**
 * What the AI costs, in credits. The app counts with the same numbers
 * (crates/cloud: office.rs and tables.rs), so change them in both places.
 */

/** Rupees: what one credit stands for, and what a dollar costs. */
const CREDIT = 0.1;
const DOLLAR = 90;

/** The models of the plan. Dollars for a million tokens: read, read again from its store, written. */
export const FREEFALL_MODELS: Readonly<Record<string, readonly [number, number, number]>> = {
  "accounts/fireworks/models/deepseek-v4p1-flash-1214": [0.15, 0.003, 0.6],
};

/** Tokens of a picture, when the service did not come to say what it used. */
const PICTURE = 1500;

interface Reported {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
}

function guessed(messages: readonly unknown[]) {
  let tokens = 0;
  for (const message of messages) {
    const content = (message as { content?: unknown } | null)?.content;
    if (typeof content === "string") tokens += content.length / 4;
    else if (Array.isArray(content)) {
      for (const part of content as { text?: unknown }[]) tokens += typeof part?.text === "string" ? part.text.length / 4 : PICTURE;
    }
  }
  return Math.ceil(tokens);
}

/**
 * Listens to an answer while it is passed on. The service says what it used in
 * the last line. When that never came, it is guessed from how long all of it is.
 */
export class Meter {
  private rest = "";
  private size = 0;
  private pieces = 0;
  private used: Reported | null = null;
  private readonly decoder = new TextDecoder();

  constructor(private readonly model: string, private readonly messages: readonly unknown[]) {}

  hear(chunk: Uint8Array) {
    this.size += chunk.length;
    const lines = (this.rest + this.decoder.decode(chunk, { stream: true })).split("\n");
    this.rest = lines.pop() ?? "";
    for (const line of lines) this.read(line);
  }

  private read(line: string) {
    if (line.startsWith("data:")) this.pieces += 1;
    if (!line.includes('"usage"')) return;
    try {
      const { usage } = JSON.parse(line.replace(/^data:/u, "")) as { usage?: Reported | null };
      if (usage) this.used = usage;
    } catch {
      // Half a line. The whole one comes, or it is guessed
    }
  }

  /** Whether anything came back at all. */
  get answered() {
    return this.size > 0;
  }

  /** To be asked once, at the end. */
  credits() {
    if (!this.answered) return 0;
    this.read(this.rest);
    const [fresh, again, written] = FREEFALL_MODELS[this.model];
    const cached = this.used?.prompt_tokens_details?.cached_tokens ?? 0;
    const input = this.used ? (this.used.prompt_tokens ?? 0) : guessed(this.messages);
    const output = this.used ? (this.used.completion_tokens ?? 0) : this.pieces || Math.ceil(this.size / 4);
    const dollars = (Math.max(0, input - cached) * fresh + cached * again + output * written) / 1e6;
    return (dollars * DOLLAR) / CREDIT;
  }
}
