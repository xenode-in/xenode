"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Copy, Gift, Infinity as InfinityIcon, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FreefallAccountRow, PromoCodeRow } from "@/lib/freefall/admin";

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

function Accounts({ initial }: { initial: FreefallAccountRow[] }) {
  const [accounts, setAccounts] = useState(initial);
  const [search, setSearch] = useState("");
  const [giving, setGiving] = useState<{ accountId: string; credits: number } | null>(null);

  async function load(wanted = search) {
    try {
      setAccounts((await send(`/api/admin/freefall/accounts?search=${encodeURIComponent(wanted)}`, "GET")).accounts);
    } catch (error) {
      failed(error);
    }
  }

  async function change(one: FreefallAccountRow, body: unknown, told: string) {
    try {
      await send(`/api/admin/freefall/accounts/${one.accountId}`, "PATCH", body);
      toast.success(told);
      await load();
    } catch (error) {
      failed(error);
    }
  }

  function give(event: FormEvent, one: FreefallAccountRow, credits: number) {
    event.preventDefault();
    setGiving(null);
    void change(one, { credits }, `${number.format(credits)} credits given`);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white">Customers</h2>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void load(); }}>
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" aria-label="Search customers" className="h-8 w-56 border-zinc-700 bg-zinc-800 text-white" />
          <Button type="submit" size="sm" variant="secondary" aria-label="Search"><Search className="size-3.5" /></Button>
        </form>
      </div>
      {accounts.length === 0 && <p className="text-sm text-zinc-500">Nobody has connected Freefall yet.</p>}
      <ul className="space-y-2">
        {accounts.map((one) => (
          <li key={one.accountId} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm">
            <span className="min-w-48 text-white">{one.name || "Unnamed"}<span className="block text-xs text-zinc-500">{one.email}</span></span>
            <span className="text-zinc-300">{one.unlimited ? "Unlimited" : `${number.format(one.left)} credits left`}</span>
            <span className="text-zinc-400">{number.format(one.usedThisMonth)} used this month</span>
            <span className="text-zinc-400">{one.plan ? `${one.plan} (${one.status ?? "unknown"})` : "No plan"}</span>
            <span className="ml-auto flex gap-2">
              {giving?.accountId === one.accountId ? (
                <form className="flex gap-2" onSubmit={(event) => give(event, one, giving.credits)}>
                  <Input type="number" min={1} max={100_000} required autoFocus aria-label="Credits" value={giving.credits}
                    onChange={(event) => setGiving({ ...giving, credits: Number(event.target.value) })} className="h-8 w-28 border-zinc-700 bg-zinc-800 text-white" />
                  <Button type="submit" size="sm">Give</Button>
                  <Button type="button" size="sm" variant="ghost" aria-label="Cancel" onClick={() => setGiving(null)}><X className="size-3.5" /></Button>
                </form>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setGiving({ accountId: one.accountId, credits: 500 })} className="gap-1.5"><Gift className="size-3.5" />Give credits</Button>
              )}
              <Button size="sm" variant={one.unlimited ? "default" : "secondary"} aria-pressed={one.unlimited} className="gap-1.5"
                onClick={() => change(one, { unlimited: !one.unlimited }, one.unlimited ? "Limited again" : "No limit any more")}>
                <InfinityIcon className="size-3.5" />Unlimited
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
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

export function FreefallManager({ initialCodes, initialAccounts, plans, packs }: {
  initialCodes: PromoCodeRow[];
  initialAccounts: FreefallAccountRow[];
  plans: PlanOffer[];
  packs: Offer[];
}) {
  return (
    <div className="space-y-10">
      <PromoCodes initial={initialCodes} />
      <Accounts initial={initialAccounts} />
      <Offers plans={plans} packs={packs} />
    </div>
  );
}
