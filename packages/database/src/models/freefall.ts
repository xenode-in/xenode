import { Schema, type Types } from "mongoose";
import { getModel } from "../model";

/**
 * Freefall, the voice assistant for Windows, which is sold as Xenode Ease. Its users pay with credits: speech
 * recognition and AI requests cost what they cost, and one credit is worth ten
 * paise of that. Nothing here is about files, Spaces or keys.
 */

/** Where credits came from. Each source has its own expiry. */
export type FreefallGrantSource = "trial" | "plan" | "pack" | "promo" | "admin";

export interface FreefallAccountRecord {
  _id: Types.ObjectId;
  accountId: string;
  /** Usage is counted but never limited, for the owner and for testing. */
  unlimited: boolean;
  /** Credits used after the last one was gone. The next credits pay them back. */
  debt: number;
  /** The gateway refuses everything of this account. */
  blocked: boolean;
  /** Credits for one day. null: what the settings say for its kind. 0: no limit. */
  dailyLimit?: number | null;
  /** Somebody at our side has given this day anew: so much of its use does not count toward the limit. */
  forgiven?: { day: string; credits: number } | null;
  /** Since when the user shares the log of the app. null: they do not. */
  logsSince?: Date | null;
  /** The subscription that credits are renewed from. */
  subscriptionId?: string | null;
  planSlug?: string | null;
  /** Razorpay's own status word for it. */
  status?: string | null;
  currentEnd?: Date | null;
  cancelAtEnd: boolean;
  /** Started at checkout and not paid yet: asking again returns the same page. */
  pending?: { subscriptionId: string; planSlug: string; url: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

const accountSchema = new Schema<FreefallAccountRecord>(
  {
    accountId: { type: String, required: true, unique: true },
    unlimited: { type: Boolean, required: true, default: false },
    debt: { type: Number, required: true, default: 0, min: 0 },
    blocked: { type: Boolean, required: true, default: false },
    dailyLimit: { type: Number, default: null, min: 0 },
    forgiven: {
      type: new Schema({ day: { type: String, required: true }, credits: { type: Number, required: true } }, { _id: false }),
      default: null,
    },
    logsSince: { type: Date, default: null },
    subscriptionId: { type: String, default: null },
    planSlug: { type: String, default: null },
    status: { type: String, default: null },
    currentEnd: { type: Date, default: null },
    cancelAtEnd: { type: Boolean, required: true, default: false },
    pending: {
      type: new Schema(
        {
          subscriptionId: { type: String, required: true },
          planSlug: { type: String, required: true },
          url: { type: String, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true, collection: "freefallAccounts" },
);

/** One installed Freefall. The server knows only the fingerprint of its key. */
export interface FreefallDeviceRecord {
  _id: Types.ObjectId;
  keyHash: string;
  accountId: string;
  name: string;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const deviceSchema = new Schema<FreefallDeviceRecord>(
  {
    keyHash: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/u },
    accountId: { type: String, required: true, index: true },
    name: { type: String, required: true, maxlength: 60 },
    lastSeenAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "freefallDevices" },
);

/** A PC that waits for its user to say, signed in to Accounts, that it is theirs. */
export interface FreefallLinkRecord {
  _id: string;
  keyHash: string;
  /** Fingerprint of the PC itself, so that it gets free credits only once. */
  pcHash: string;
  name: string;
  expiresAt: Date;
}

const linkSchema = new Schema<FreefallLinkRecord>(
  {
    _id: { type: String, required: true },
    keyHash: { type: String, required: true, index: true },
    pcHash: { type: String, required: true },
    name: { type: String, required: true, maxlength: 60 },
    expiresAt: { type: Date, required: true },
  },
  { collection: "freefallLinks", versionKey: false },
);
linkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** Credits that were given once. `ref` makes each of them happen only once. */
export interface FreefallGrantRecord {
  _id: Types.ObjectId;
  accountId: string;
  source: FreefallGrantSource;
  ref: string;
  credits: number;
  left: number;
  /** null: they stay until they are used. */
  expiresAt?: Date | null;
  note: string;
  createdAt: Date;
  updatedAt: Date;
}

const grantSchema = new Schema<FreefallGrantRecord>(
  {
    accountId: { type: String, required: true },
    source: { type: String, enum: ["trial", "plan", "pack", "promo", "admin"], required: true },
    ref: { type: String, required: true },
    credits: { type: Number, required: true, min: 0 },
    left: { type: Number, required: true, min: 0 },
    expiresAt: { type: Date, default: null },
    note: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: true, collection: "freefallGrants" },
);
grantSchema.index({ source: 1, ref: 1 }, { unique: true });
grantSchema.index({ accountId: 1, left: 1 });

/** What an account has used on one day (UTC). */
export interface FreefallUsageRecord {
  _id: string;
  accountId: string;
  day: string;
  speechSeconds: number;
  aiRequests: number;
  credits: number;
}

const usageSchema = new Schema<FreefallUsageRecord>(
  {
    _id: { type: String, required: true },
    accountId: { type: String, required: true },
    day: { type: String, required: true },
    speechSeconds: { type: Number, required: true, default: 0 },
    aiRequests: { type: Number, required: true, default: 0 },
    credits: { type: Number, required: true, default: 0 },
  },
  { collection: "freefallUsage", versionKey: false },
);
usageSchema.index({ accountId: 1, day: -1 });

/** A report of the gateway that was counted. Sent again, it counts nothing. */
export interface FreefallUsageReportRecord {
  _id: string;
  expiresAt: Date;
}

const reportSchema = new Schema<FreefallUsageReportRecord>(
  {
    _id: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "freefallUsageReports", versionKey: false },
);
reportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** A code that gives credits, once for each account. */
export interface FreefallPromoCodeRecord {
  _id: Types.ObjectId;
  code: string;
  credits: number;
  validFrom: Date;
  validTo: Date;
  /** 0 = as many accounts as like. */
  maxUses: number;
  usedCount: number;
  /** Days until the credits themselves expire. 0 = never. */
  creditDays: number;
  isActive: boolean;
  note: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const promoCodeSchema = new Schema<FreefallPromoCodeRecord>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9]{4,24}$/u },
    credits: { type: Number, required: true, min: 1, max: 100_000, validate: Number.isSafeInteger },
    validFrom: { type: Date, required: true },
    validTo: { type: Date, required: true },
    maxUses: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    usedCount: { type: Number, required: true, default: 0, min: 0 },
    creditDays: { type: Number, required: true, default: 0, min: 0, max: 3650, validate: Number.isSafeInteger },
    isActive: { type: Boolean, required: true, default: true },
    note: { type: String, default: "", maxlength: 200 },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: "freefallPromoCodes" },
);

/** What counts for everybody. There is one record; without it the defaults count. */
export interface FreefallSettingsRecord {
  _id: "settings";
  /** Free credits to begin with, and days until they end. 0 credits: no trial. */
  trialCredits: number;
  trialDays: number;
  /** Credits for one day without and with a paid plan. 0: no limit. */
  freeDaily: number;
  paidDaily: number;
  /** Questions to the AI in one minute, for each account. */
  perMinute: number;
  /** PCs that one account can connect. */
  devices: number;
  /** Nobody can use the plan right now. */
  paused: boolean;
}

const settingsSchema = new Schema<FreefallSettingsRecord>(
  {
    _id: { type: String, required: true },
    trialCredits: { type: Number, required: true, min: 0 },
    trialDays: { type: Number, required: true, min: 1 },
    freeDaily: { type: Number, required: true, min: 0 },
    paidDaily: { type: Number, required: true, min: 0 },
    perMinute: { type: Number, required: true, min: 1 },
    devices: { type: Number, required: true, min: 1 },
    paused: { type: Boolean, required: true },
  },
  { collection: "freefallSettings", versionKey: false },
);

/** One line of the log of an app whose user has agreed to share it. It goes away by itself. */
export interface FreefallLogRecord {
  _id: Types.ObjectId;
  accountId: string;
  device: string;
  version: string;
  at: Date;
  kind: string;
  text: string;
  expiresAt: Date;
}

const logSchema = new Schema<FreefallLogRecord>(
  {
    accountId: { type: String, required: true },
    device: { type: String, required: true, maxlength: 60 },
    version: { type: String, default: "", maxlength: 40 },
    at: { type: Date, required: true },
    kind: { type: String, required: true, maxlength: 12 },
    text: { type: String, default: "", maxlength: 2000 },
    expiresAt: { type: Date, required: true },
  },
  { collection: "freefallLogs", versionKey: false },
);
logSchema.index({ accountId: 1, at: -1 });
logSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const FreefallSettings = getModel<FreefallSettingsRecord>("FreefallSettings", settingsSchema);
export const FreefallLog = getModel<FreefallLogRecord>("FreefallLog", logSchema);
export const FreefallAccount = getModel<FreefallAccountRecord>("FreefallAccount", accountSchema);
export const FreefallDevice = getModel<FreefallDeviceRecord>("FreefallDevice", deviceSchema);
export const FreefallLink = getModel<FreefallLinkRecord>("FreefallLink", linkSchema);
export const FreefallGrant = getModel<FreefallGrantRecord>("FreefallGrant", grantSchema);
export const FreefallUsage = getModel<FreefallUsageRecord>("FreefallUsage", usageSchema);
export const FreefallUsageReport = getModel<FreefallUsageReportRecord>("FreefallUsageReport", reportSchema);
export const FreefallPromoCode = getModel<FreefallPromoCodeRecord>("FreefallPromoCode", promoCodeSchema);
