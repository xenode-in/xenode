"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Copy, Plus, Search, Trash2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FreefallAccountRow, FreefallCustomer, FreefallLogRow, FreefallNumbers, FreefallRules, PromoCodeRow } from "@/lib/freefall/admin";

interface Offer { slug: string; name: string; pricePaise: number; credits: number }
interface PlanOffer extends Offer { ready: boolean; env: string }

const DAY = 86_400_000;
const field = "mt-1 bg-zinc-800 border-zinc-700 text-white [color-scheme:dark]";
const number = new Intl.NumberFormat("en-IN");
const rupees = (paise: number) => `₹${number.format(paise / 100)}`;

/** The day in India, as a date field wants it. */
function indianDay(at: number) {
  return new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function shownDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

async function send(url: string, method: string, body?: unknown) {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || "That did not work. Please try again.");
  return json;
}

function failed(error: unknown) {
  toast.error(error instanceof Error ? error.message : "That did not work. Please try again.");
}

function emptyForm() {
  return { code: "", credits: 500, validFrom: indianDay(Date.now()), validTo: indianDay(Date.now() + 30 * DAY), maxUses: 100, creditDays: 30, note: "" };
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs text-zinc-400">{label}</Label>
      {children}
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

function PromoCodes({ initial }: { initial: PromoCodeRow[] }) {
  const [codes, setCodes] = useState(initial);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [now] = useState(() => Date.now());

  async function create(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const { code } = await send("/api/admin/freefall/codes", "POST", form);
      setCodes((before) => [code, ...before]);
      setForm(emptyForm());
      setOpen(false);
      toast.success(`${code.code} is ready`);
    } catch (error) {
      failed(error);
    } finally {
      setSaving(false);
    }
  }

  async function toggle(one: PromoCodeRow) {
    try {
      const { code } = await send(`/api/admin/freefall/codes/${one.id}`, "PATCH", { isActive: !one.isActive });
      setCodes((before) => before.map((other) => (other.id === one.id ? code : other)));
    } catch (error) {
      failed(error);
    }
  }

  async function remove(one: PromoCodeRow) {
    if (!confirm(`Delete ${one.code}? Nobody has used it yet.`)) return;
    try {
      await send(`/api/admin/freefall/codes/${one.id}`, "DELETE");
      setCodes((before) => before.filter((other) => other.id !== one.id));
    } catch (error) {
      failed(error);
    }
  }

  function state(one: PromoCodeRow) {
    if (!one.isActive) return "Paused";
    if (Date.parse(one.validTo) <= now) return "Expired";
    if (one.maxUses && one.usedCount >= one.maxUses) return "Used up";
    return Date.parse(one.validFrom) > now ? "Planned" : "Active";
  }

  const text = (name: "code" | "note" | "validFrom" | "validTo") => ({
    id: `promo-${name}`, value: form[name], onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }),
  });
  const amount = (name: "credits" | "maxUses" | "creditDays") => ({
    id: `promo-${name}`, type: "number", min: name === "credits" ? 1 : 0, required: true, value: form[name], className: field,
    onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: Number(event.target.value) }),
  });

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Promo codes</h2>
        <Button size="sm" onClick={() => setOpen((before) => !before)} className="gap-1.5">
          {open ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
          {open ? "Cancel" : "New code"}
        </Button>
      </div>
      {open && (
        <Card className="border-zinc-800 bg-zinc-900">
          <CardContent className="pt-5">
            <form onSubmit={create} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Code" id="promo-code" hint="4 to 24 letters and digits. Easy to say is best: DIWALI50">
                <Input {...text("code")} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} required pattern="[A-Z0-9]{4,24}" placeholder="DIWALI50" className={`${field} font-mono`} />
              </Field>
              <Field label="Credits" id="promo-credits" hint={`Costs you up to ${rupees(form.credits * 10)} for each user`}>
                <Input {...amount("credits")} />
              </Field>
              <Field label="How many users (0 = no limit)" id="promo-maxUses" hint={form.maxUses ? `Costs you up to ${rupees(form.credits * form.maxUses * 10)} in all` : "Without a limit the costs have none either"}>
                <Input {...amount("maxUses")} />
              </Field>
              <Field label="First day" id="promo-validFrom"><Input type="date" required {...text("validFrom")} className={field} /></Field>
              <Field label="Last day" id="promo-validTo"><Input type="date" required min={form.validFrom} {...text("validTo")} className={field} /></Field>
              <Field label="Credits expire after days (0 = never)" id="promo-creditDays"><Input {...amount("creditDays")} /></Field>
              <Field label="Note for yourself" id="promo-note"><Input {...text("note")} maxLength={200} className={field} /></Field>
              <div className="flex items-end"><Button type="submit" size="sm" disabled={saving}>{saving ? "Creating…" : "Create code"}</Button></div>
            </form>
          </CardContent>
        </Card>
      )}
      {codes.length === 0 && <p className="text-sm text-zinc-500">No codes yet. Each account can use a code once.</p>}
      <ul className="space-y-2">
        {codes.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
            <button type="button" title="Copy the code" className="flex items-center gap-1.5 font-mono text-sm text-white" onClick={() => navigator.clipboard.writeText(one.code).then(() => toast.success("Copied"), failed)}>
              {one.code}<Copy className="size-3 text-zinc-500" />
            </button>
            <Badge variant="outline" className="border-zinc-700 text-zinc-300">{state(one)}</Badge>
            <span className="text-sm text-zinc-300">{number.format(one.credits)} credits{one.creditDays ? ` for ${one.creditDays} days` : ""}</span>
            <span className="text-sm text-zinc-400">{number.format(one.usedCount)} of {one.maxUses ? number.format(one.maxUses) : "any number"} used</span>
            <span className="text-sm text-zinc-400">{shownDay(one.validFrom)} – {shownDay(new Date(Date.parse(one.validTo) - 1).toISOString())}</span>
            {one.note && <span className="text-xs text-zinc-500">{one.note}</span>}
            <span className="ml-auto flex items-center gap-3">
              <Switch checked={one.isActive} onCheckedChange={() => toggle(one)} aria-label={`${one.code} can be redeemed`} />
              <Button variant="ghost" size="icon" disabled={one.usedCount > 0} onClick={() => remove(one)} aria-label={`Delete ${one.code}`} className="text-zinc-400 hover:text-white">
                <Trash2 className="size-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const date = (iso: string | null) => (iso ? shownDay(iso) : "never");

function Customers({ initial, onOpen, version }: { initial: FreefallAccountRow[]; onOpen: (accountId: string) => void; version: number }) {
  const [accounts, setAccounts] = useState(initial);
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");

  useEffect(() => {
    if (!version && !asked) return;
    let current = true;
    send(`/api/admin/freefall/accounts?search=${encodeURIComponent(asked)}`, "GET")
      .then((told) => { if (current) setAccounts(told.accounts); }, failed);
    return () => { current = false; };
  }, [version, asked]);

  return (
    <section className="space-y-4">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setAsked(search.trim()); }}>
        <Input value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value) setAsked(""); }} placeholder="Name or email" aria-label="Search customers" className="h-9 max-w-xs border-zinc-700 bg-zinc-800 text-white" />
        <Button type="submit" size="sm" variant="secondary" aria-label="Search"><Search className="size-3.5" /></Button>
      </form>
      {accounts.length === 0 ? (
        <p className="text-sm text-zinc-500">{asked ? "Nobody found." : "Nobody has connected Xenode Ease yet."}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-900 text-xs text-zinc-500">
              <tr>{["Customer", "Plan", "Credits left", "Used this month", ""].map((one) => <th key={one} className="px-4 py-2 font-medium">{one}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {accounts.map((one) => (
                <tr key={one.accountId} className="text-zinc-300 hover:bg-zinc-900">
                  <td className="px-4 py-3 text-white">{one.name || "Unnamed"}<span className="block text-xs text-zinc-500">{one.email}</span></td>
                  <td className="px-4 py-3">
                    {one.blocked ? "Paused by you" : one.plan && one.status === "active" ? one.plan : one.trialUntil ? `Trial until ${shownDay(one.trialUntil)}` : one.plan ? `${one.plan} (${one.status ?? "unknown"})` : "No plan"}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{one.unlimited ? "Unlimited" : number.format(one.left)}</td>
                  <td className="px-4 py-3 tabular-nums">{number.format(one.usedThisMonth)}</td>
                  <td className="px-4 py-3 text-right"><Button size="sm" variant="secondary" onClick={() => onOpen(one.accountId)} aria-label={`Manage ${one.name || one.email}`}>Manage</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const BLUE = "#338ced";

/** Credits of each day. The table below it has the same numbers for those who cannot see the bars. */
function UsageChart({ days, high = 180 }: { days: FreefallNumbers["days"]; high?: number }) {
  const total = days.reduce((sum, one) => sum + one.credits, 0);
  if (!total) return <p className="text-sm text-zinc-500">Nothing was used in the last {days.length} days.</p>;
  return (
    <div>
      <ResponsiveContainer width="100%" height={high}>
        <BarChart data={days} barCategoryGap={2} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#27272a" />
          <XAxis dataKey="day" tickFormatter={(day: string) => day.slice(8)} interval="preserveStartEnd" minTickGap={24} tickLine={false} axisLine={false} tick={{ fill: "#a1a1aa", fontSize: 11 }} />
          <YAxis width={44} tickLine={false} axisLine={false} allowDecimals={false} tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={(value: number) => number.format(value)} />
          <Tooltip cursor={{ fill: "#27272a" }} content={({ active, payload }) => {
            const one = active ? (payload?.[0]?.payload as FreefallNumbers["days"][number] | undefined) : undefined;
            return one ? (
              <div className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-300">
                <p className="font-medium text-white">{shownDay(`${one.day}T12:00:00+05:30`)}</p>
                <p>{number.format(one.credits)} credits, costs about {rupees(one.credits * 10)}</p>
                <p>{number.format(one.speechMinutes)} min of speech, {number.format(one.aiRequests)} AI requests</p>
              </div>
            ) : null;
          }} />
          <Bar dataKey="credits" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <details className="mt-2 text-xs text-zinc-400">
        <summary className="cursor-pointer">Show as a table</summary>
        <table className="mt-2 w-full max-w-lg text-left tabular-nums">
          <thead><tr>{["Day", "Credits", "Speech", "AI requests"].map((one) => <th key={one} className="py-1 font-medium">{one}</th>)}</tr></thead>
          <tbody>{days.filter((one) => one.credits || one.aiRequests).map((one) => <tr key={one.day}><td className="py-1">{one.day}</td><td>{number.format(one.credits)}</td><td>{number.format(one.speechMinutes)} min</td><td>{number.format(one.aiRequests)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function Tile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-zinc-500">{detail}</p>}
    </div>
  );
}

function Overview({ numbers, plans, packs, missing }: { numbers: FreefallNumbers; plans: PlanOffer[]; packs: Offer[]; missing: string[] }) {
  const today = numbers.days[numbers.days.length - 1];
  const used = numbers.days.reduce((sum, one) => sum + one.credits, 0);
  return (
    <div className="space-y-8">
      {missing.length > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          The app cannot work yet. These are missing on the server: {missing.join(", ")}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Paying customers" value={number.format(numbers.paying)} detail={`${rupees(numbers.monthlyPaise)} each month, before fees and tax`} />
        <Tile label="Running trials" value={number.format(numbers.trials)} detail={`${number.format(numbers.accounts)} accounts in all`} />
        <Tile label="People active today" value={number.format(today.people)} detail={`${number.format(today.aiRequests)} AI requests, ${number.format(today.speechMinutes)} min of speech`} />
        <Tile label="Used in 30 days" value={`${number.format(used)}`} detail={`credits, costs you about ${rupees(used * 10)}`} />
      </div>
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Credits used each day</h2>
        <UsageChart days={numbers.days} />
      </section>
      <Offers plans={plans} packs={packs} />
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 border-t border-zinc-800 pt-5"><h3 className="text-sm font-semibold text-white">{title}</h3>{children}</section>;
}

/** What happened, in words. */
function told(one: FreefallCustomer["events"][number]) {
  const p = one.payload as Record<string, string | number | boolean | null>;
  const words: Record<string, string> = {
    credits: `${p.credits} credits given`, trial: `Trial extended by ${p.days} days`, reset_day: "Limit of the day reset", clear_debt: "Debt cleared",
    daily_limit: p.credits === null ? "Daily limit as for everybody" : p.credits ? `Daily limit ${p.credits}` : "No daily limit",
    unlimited: p.on ? "Made unlimited" : "Limited again", blocked: p.on ? "Account paused" : "Account active again", disconnect: "A PC disconnected", cancel_plan: "Plan cancelled",
  };
  if (one.type === "admin.freefall.account.changed") return `${words[String(p.action)] ?? "Changed"} by ${p.by}`;
  if (one.type === "admin.freefall.logs.read") return `Log read by ${p.by}`;
  if (one.type === "freefall.plan.charged") return `Paid month ${p.month} of ${p.planSlug}`;
  if (one.type === "freefall.pack.paid") return `Bought ${p.credits} credits`;
  if (one.type === "freefall.promo.redeemed") return `Redeemed ${p.code}`;
  return one.type.replace(/^freefall\./u, "").replace(/[._]/gu, " ");
}

function Customer({ accountId, onClose, onChanged }: { accountId: string; onClose: () => void; onChanged: () => void }) {
  const [one, setOne] = useState<FreefallCustomer | null>(null);
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState(500);
  const [days, setDays] = useState(7);
  const [extra, setExtra] = useState(0);
  const [limit, setLimit] = useState("");
  const [logs, setLogs] = useState<FreefallLogRow[] | null>(null);
  const url = `/api/admin/freefall/accounts/${accountId}`;

  useEffect(() => {
    let current = true;
    send(url, "GET").then((found: FreefallCustomer) => {
      if (!current) return;
      setOne(found);
      setLimit(found.ownDailyLimit === null ? "" : String(found.ownDailyLimit));
    }, (error) => { failed(error); onClose(); });
    return () => { current = false; };
    // Only for another customer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  async function change(body: Record<string, unknown>, done: string, question?: string) {
    if (question && !confirm(question)) return;
    setBusy(true);
    try {
      setOne(await send(url, "PATCH", body));
      toast.success(done);
      onChanged();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  }

  async function read() {
    const last = logs?.[logs.length - 1]?.at;
    try {
      const { lines } = await send(`${url}/logs${last ? `?before=${encodeURIComponent(last)}` : ""}`, "GET");
      if (last && !lines.length) toast.info("There is nothing older.");
      setLogs((before) => [...(before ?? []), ...lines]);
    } catch (error) {
      failed(error);
    }
  }

  const small = "h-9 w-28 border-zinc-700 bg-zinc-800 text-white";
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto border-zinc-800 bg-zinc-950 text-zinc-300 sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="text-white">{one ? one.name || "Unnamed" : "Loading…"}</SheetTitle>
          <SheetDescription>{one ? `${one.email}, since ${shownDay(one.since)}` : "One moment"}</SheetDescription>
        </SheetHeader>
        {one && (
          <div className="space-y-6 px-4 pb-8 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Tile label="Credits left" value={one.unlimited ? "Unlimited" : number.format(Math.round(one.left))} detail={one.debt ? `${number.format(one.debt)} owed` : undefined} />
              <Tile label="Used today" value={number.format(Math.round(one.usedToday))} detail={one.dailyLimit ? `of ${number.format(one.dailyLimit)}` : "no daily limit"} />
            </div>
            {one.refusal && <p className="text-amber-300">{{ paused: "Everybody is paused right now.", blocked: "You have paused this account.", credits: "Cannot go on: the credits are used up.", daily: "Cannot go on today: the daily limit is reached." }[one.refusal]}</p>}

            <Panel title="Give credits">
              <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void change({ action: "credits", credits }, `${number.format(credits)} credits given`); }}>
                <Input type="number" min={1} max={100_000} required aria-label="Credits to give" value={credits} onChange={(event) => setCredits(Number(event.target.value))} className={small} />
                <Button type="submit" size="sm" disabled={busy}>Give</Button>
                <span className="text-xs text-zinc-500">They never expire. Costs you up to {rupees(credits * 10)}.</span>
              </form>
            </Panel>

            <Panel title="Trial">
              <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void change({ action: "trial", days, credits: extra }, `Trial extended by ${days} days`); }}>
                <Field label="More days" id="trial-days"><Input id="trial-days" type="number" min={1} max={365} required value={days} onChange={(event) => setDays(Number(event.target.value))} className={small} /></Field>
                <Field label="More credits" id="trial-credits"><Input id="trial-credits" type="number" min={0} max={100_000} required value={extra} onChange={(event) => setExtra(Number(event.target.value))} className={small} /></Field>
                <Button type="submit" size="sm" disabled={busy}>Extend trial</Button>
              </form>
            </Panel>

            <Panel title="Limits">
              <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void change({ action: "daily_limit", credits: limit.trim() === "" ? null : Number(limit) }, "Daily limit saved"); }}>
                <Field label="Credits a day (empty: as for everybody, 0: no limit)" id="day-limit"><Input id="day-limit" type="number" min={0} max={1_000_000} value={limit} onChange={(event) => setLimit(event.target.value)} className={small} /></Field>
                <Button type="submit" size="sm" variant="secondary" disabled={busy}>Save</Button>
              </form>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => change({ action: "reset_day" }, "Today begins anew")}>Reset today&apos;s limit</Button>
                {one.debt > 0 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => change({ action: "clear_debt" }, "Debt cleared")}>Clear debt</Button>}
              </div>
              <label className="flex items-center justify-between gap-4">Unlimited, for yourself and for testing
                <Switch checked={one.unlimited} disabled={busy} onCheckedChange={(on) => change({ action: "unlimited", on }, on ? "No limit any more" : "Limited again")} />
              </label>
              <label className="flex items-center justify-between gap-4">Pause this account
                <Switch checked={one.blocked} disabled={busy} onCheckedChange={(on) => change({ action: "blocked", on }, on ? "Paused" : "Active again", on ? "This customer cannot use the plan until you switch it back. Their subscription keeps charging. Pause?" : undefined)} />
              </label>
            </Panel>

            <Panel title="Subscription">
              {one.plan && one.status ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>{one.plan}, {one.status}{one.currentEnd && <span className="block text-xs text-zinc-500">{one.cancelAtEnd ? "Ends" : "Renews"} on {shownDay(one.currentEnd)} · {one.subscriptionId}</span>}</p>
                  {!one.cancelAtEnd && ["active", "authenticated", "pending"].includes(one.status) && (
                    <Button size="sm" variant="destructive" disabled={busy} onClick={() => change({ action: "cancel_plan" }, "Ends with the paid month", `Cancel the ${one.plan} plan at the end of the paid month? Razorpay cannot undo that.`)}>Cancel at the end of the month</Button>
                  )}
                </div>
              ) : <p className="text-zinc-500">No monthly plan.</p>}
            </Panel>

            <Panel title="Usage in 30 days"><UsageChart days={one.usage} high={130} /></Panel>

            <Panel title="Connected PCs">
              {one.devices.length === 0 && <p className="text-zinc-500">None.</p>}
              <ul className="space-y-2">{one.devices.map((pc) => (
                <li key={pc.id} className="flex items-center justify-between gap-2"><span>{pc.name}<span className="block text-xs text-zinc-500">Last seen {shownDay(pc.lastSeenAt)}</span></span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => change({ action: "disconnect", device: pc.id }, "Disconnected", `Disconnect ${pc.name}?`)} aria-label={`Disconnect ${pc.name}`}>Disconnect</Button></li>
              ))}</ul>
            </Panel>

            <Panel title="Where the credits came from">
              <ul className="space-y-1">{one.grants.map((grant) => (
                <li key={grant.id} className="flex justify-between gap-3"><span>{grant.note || grant.source}<span className="block text-xs text-zinc-500">{shownDay(grant.createdAt)}, expires {date(grant.expiresAt)}</span></span><span className="tabular-nums">{number.format(Math.round(grant.left))} of {number.format(grant.credits)}</span></li>
              ))}</ul>
            </Panel>

            <Panel title="History">
              {one.events.length === 0 && <p className="text-zinc-500">Nothing yet.</p>}
              <ul className="space-y-1">{one.events.map((happened) => <li key={happened.id} className="flex justify-between gap-3"><span>{told(happened)}</span><span className="shrink-0 text-xs text-zinc-500">{shownDay(happened.at)}</span></li>)}</ul>
            </Panel>

            <Panel title="Shared log">
              {!one.logsSince ? <p className="text-zinc-500">This customer does not share the log of the app.</p> : (
                <>
                  <p className="text-xs text-zinc-500">Shared since {shownDay(one.logsSince)}. It may hold what they said. That you read it is noted.</p>
                  {logs && (logs.length ? (
                    <ol className="max-h-96 space-y-1 overflow-y-auto rounded-md border border-zinc-800 bg-black p-3 font-mono text-xs">{logs.map((line) => (
                      <li key={line.id}><span className="text-zinc-500">{new Date(line.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium" })}</span> <span className="text-zinc-400">{line.kind}</span> <span className="break-words text-zinc-200">{line.text}</span></li>
                    ))}</ol>
                  ) : <p className="text-zinc-500">Nothing has come yet.</p>)}
                  <Button size="sm" variant="secondary" onClick={() => void read()}>{logs?.length ? "Older" : "Show the log"}</Button>
                </>
              )}
            </Panel>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Rules({ initial }: { initial: FreefallRules }) {
  const [rules, setRules] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function save(change: Partial<FreefallRules>) {
    setSaving(true);
    try {
      setRules(await send("/api/admin/freefall/settings", "PATCH", change));
      toast.success("Saved. It counts within a minute.");
    } catch (error) {
      failed(error);
    } finally {
      setSaving(false);
    }
  }

  const amount = (name: Exclude<keyof FreefallRules, "paused">, label: string, hint: string, min = 0) => (
    <Field label={label} id={`rule-${name}`} hint={hint}>
      <Input id={`rule-${name}`} type="number" min={min} required value={rules[name]} onChange={(event) => setRules({ ...rules, [name]: Number(event.target.value) })} className={field} />
    </Field>
  );
  return (
    <form className="max-w-3xl space-y-8" onSubmit={(event) => {
      event.preventDefault();
      const { trialCredits, trialDays, freeDaily, paidDaily, perMinute, devices } = rules;
      void save({ trialCredits, trialDays, freeDaily, paidDaily, perMinute, devices });
    }}>
      <div className="grid gap-5 sm:grid-cols-2">
        {amount("trialCredits", "Credits of a new trial", `Costs you up to ${rupees(rules.trialCredits * 10)} for each new account. 0 switches the trial off.`)}
        {amount("trialDays", "Days of a new trial", "Running trials do not change.", 1)}
        {amount("freeDaily", "Credits a day without a plan", "0: no limit")}
        {amount("paidDaily", "Credits a day with a plan", "0: no limit, until the credits are used")}
        {amount("perMinute", "AI requests a minute", "For each account", 1)}
        {amount("devices", "PCs for each account", "Those that are connected stay", 1)}
      </div>
      <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      <label className="flex items-center justify-between gap-6 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
        <span>Pause the plan for everybody<span className="block text-xs text-zinc-500">When something goes wrong or gets too expensive. Nobody can use speech or AI of the plan until you switch it back.</span></span>
        <Switch checked={rules.paused} disabled={saving} onCheckedChange={(paused) => { if (!paused || confirm("Pause Xenode Ease for every customer?")) void save({ paused }); }} />
      </label>
    </form>
  );
}

function Offers({ plans, packs }: { plans: PlanOffer[]; packs: Offer[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-white">What is on sale</h2>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((one) => (
          <li key={one.slug} className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
            <span className="font-medium text-white">{one.name}</span> {rupees(one.pricePaise)} a month<br />{number.format(one.credits)} credits
            {!one.ready && <span className="mt-1 block text-xs text-amber-400">Not on sale yet: {one.env} is missing</span>}
          </li>
        ))}
        {packs.map((one) => (
          <li key={one.slug} className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
            <span className="font-medium text-white">{one.name}</span><br />{rupees(one.pricePaise)} once
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FreefallManager({ initialCodes, initialAccounts, numbers, rules, plans, packs, missing }: {
  initialCodes: PromoCodeRow[];
  initialAccounts: FreefallAccountRow[];
  numbers: FreefallNumbers;
  rules: FreefallRules;
  plans: PlanOffer[];
  packs: Offer[];
  /** Names of settings that the server still needs. */
  missing: string[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  return (
    <>
      <Tabs defaultValue="overview" className="gap-6">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="customers">Customers</TabsTrigger>
          <TabsTrigger value="codes">Promo codes</TabsTrigger>
          <TabsTrigger value="rules">Trial and limits</TabsTrigger>
        </TabsList>
        <TabsContent value="overview"><Overview numbers={numbers} plans={plans} packs={packs} missing={missing} /></TabsContent>
        <TabsContent value="customers"><Customers initial={initialAccounts} onOpen={setOpen} version={version} /></TabsContent>
        <TabsContent value="codes"><PromoCodes initial={initialCodes} /></TabsContent>
        <TabsContent value="rules"><Rules initial={rules} /></TabsContent>
      </Tabs>
      {open && <Customer key={open} accountId={open} onClose={() => setOpen(null)} onChanged={() => setVersion((before) => before + 1)} />}
    </>
  );
}
