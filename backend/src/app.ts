import dotenv from "dotenv";
import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose, { Schema, type Document, type Types } from "mongoose";
import express, { Router, type Request, type Response, type NextFunction, type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import pino from "pino";
import pinoHttp from "pino-http";
import swaggerJSDoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";
import { z, type ZodTypeAny } from "zod";

dotenv.config();
export const PORT = Number(process.env.PORT || 4004);
export const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/vaultledger";
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev-only-access-secret-change-in-production";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-only-refresh-secret-at-least-32-chars";
const ORIGINS = (process.env.CORS_ORIGIN || "http://localhost:5175,http://localhost:5173").split(",").map((s) => s.trim());
const COOKIE = "vl_refresh_token";
export const logger = pino({ level: process.env.LOG_LEVEL || "info" });

export interface IAccount extends Document {
  name: string;
  email: string;
  passwordHash: string;
  accountNumber: string;
  balance: number; // stored as numeric dollars rounded to 2 decimals (never strings)
  role: "customer" | "admin";
}
const accountSchema = new Schema<IAccount>({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
  accountNumber: { type: String, required: true, unique: true },
  balance: { type: Number, required: true, default: 0, min: 0 },
  role: { type: String, enum: ["customer", "admin"], default: "customer" },
}, { timestamps: true });

export interface IRefreshToken extends Document { userId: Types.ObjectId; jti: string; tokenHash: string; expiresAt: Date; revokedAt: Date | null; }
const refreshSchema = new Schema<IRefreshToken>({
  userId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  jti: { type: String, required: true, unique: true },
  tokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: null },
});

export interface ITransfer extends Document {
  reference: string;
  senderId: Types.ObjectId;
  senderName: string;
  senderAccount: string;
  receiverId: Types.ObjectId;
  receiverName: string;
  receiverAccount: string;
  amount: number;
  note: string;
  status: "completed" | "failed";
  idempotencyKey: string | null;
  createdAt: Date;
}
const transferSchema = new Schema<ITransfer>({
  reference: { type: String, required: true, unique: true },
  senderId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  senderName: String,
  senderAccount: String,
  receiverId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
  receiverName: String,
  receiverAccount: String,
  amount: { type: Number, required: true, min: 0.01 },
  note: { type: String, default: "" },
  status: { type: String, enum: ["completed", "failed"], default: "completed" },
  idempotencyKey: { type: String, default: null },
}, { timestamps: true });
transferSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } });

export const AccountModel = mongoose.model<IAccount>("Account", accountSchema);
export const RefreshTokenModel = mongoose.model<IRefreshToken>("RefreshToken", refreshSchema);
export const TransferModel = mongoose.model<ITransfer>("Transfer", transferSchema);

export async function connectDB() { mongoose.set("strictQuery", true); await mongoose.connect(MONGO_URI); }
export async function closeDB() { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); }

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };
const validate = (schema: ZodTypeAny) => (req: Request, res: Response, next: NextFunction) => {
  const r = schema.safeParse(req.body);
  if (!r.success) { res.status(400).json({ success: false, message: "Validation failed", details: r.error.flatten().fieldErrors }); return; }
  req.body = r.data; next();
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: { id: string; role: string; email: string; name: string }; } }
}
const auth: RequestHandler = ah(async (req, res, next) => {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) { res.status(401).json({ success: false, message: "Missing Bearer token" }); return; }
  try {
    const d = jwt.verify(h.slice(7), ACCESS_SECRET) as { sub: string; role: string; email: string; name: string };
    req.user = { id: d.sub, role: d.role, email: d.email, name: d.name };
    next();
  } catch { res.status(401).json({ success: false, message: "Invalid token" }); }
});

async function issueSession(acc: IAccount, res: Response) {
  const jti = crypto.randomUUID();
  const accessToken = jwt.sign({ sub: acc.id, email: acc.email, name: acc.name, role: acc.role }, ACCESS_SECRET, { expiresIn: "15m" });
  const refreshToken = jwt.sign({ sub: acc.id, jti }, REFRESH_SECRET, { expiresIn: "7d" });
  const expiresAt = new Date(Date.now() + 7 * 86400 * 1000);
  await RefreshTokenModel.create({ userId: acc._id, jti, tokenHash: hash(refreshToken), expiresAt });
  const sameSite = (process.env.COOKIE_SAMESITE as "lax" | "none" | "strict") || "lax";
  res.cookie(COOKIE, refreshToken, { httpOnly: true, sameSite, secure: sameSite === "none" || process.env.COOKIE_SECURE === "true", path: "/api/auth", expires: expiresAt });
  return { accessToken, user: { id: acc.id, name: acc.name, email: acc.email, accountNumber: acc.accountNumber, balance: acc.balance, role: acc.role } };
}

export function createApp() {
  const app = express();
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: (o, cb) => (!o || ORIGINS.includes(o) ? cb(null, true) : cb(new Error("CORS"))), credentials: true }));
  app.use(express.json());
  app.use(cookieParser());
  app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => r.url === "/api/health" } }));
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 500 }));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerJSDoc({
    definition: { openapi: "3.0.3", info: { title: "VaultLedger API", version: "2.0.0" }, servers: [{ url: `http://localhost:${PORT}/api` }] },
    apis: [],
  })));

  const api = Router();
  api.get("/health", ah(async (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "error", db: ok ? "up" : "down", redis: "disabled", uptime: Math.floor(process.uptime()) });
  }));

  api.post("/auth/login", validate(z.object({ email: z.string().email().transform((v) => v.toLowerCase()), password: z.string().min(1) })), ah(async (req, res) => {
    const acc = await AccountModel.findOne({ email: req.body.email });
    if (!acc || !(await bcrypt.compare(req.body.password, acc.passwordHash))) { res.status(401).json({ success: false, message: "Invalid credentials" }); return; }
    res.json({ success: true, data: await issueSession(acc, res) });
  }));

  api.post("/auth/refresh", ah(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (!raw) { res.status(401).json({ success: false, message: "No refresh token" }); return; }
    const p = jwt.verify(raw, REFRESH_SECRET) as { sub: string; jti: string };
    const stored = await RefreshTokenModel.findOne({ jti: p.jti });
    if (!stored || stored.revokedAt || stored.tokenHash !== hash(raw)) { res.status(401).json({ success: false, message: "Invalid token" }); return; }
    const acc = await AccountModel.findById(p.sub);
    if (!acc) { res.status(401).json({ success: false, message: "Account missing" }); return; }
    stored.revokedAt = new Date(); await stored.save();
    res.json({ success: true, data: await issueSession(acc, res) });
  }));

  api.post("/auth/logout", ah(async (req, res) => {
    const raw = req.cookies?.[COOKIE] as string | undefined;
    if (raw) { try { const p = jwt.verify(raw, REFRESH_SECRET) as { jti: string }; await RefreshTokenModel.updateOne({ jti: p.jti }, { $set: { revokedAt: new Date() } }); } catch { /* ignore */ } }
    res.clearCookie(COOKIE, { path: "/api/auth" });
    res.json({ success: true });
  }));

  api.get("/accounts", auth, ah(async (_req, res) => {
    const accounts = await AccountModel.find().select("name email accountNumber balance role").sort({ name: 1 });
    res.json({ success: true, data: accounts.map((a) => ({ id: a.id, name: a.name, email: a.email, accountNumber: a.accountNumber, balance: Number(a.balance.toFixed(2)), role: a.role })) });
  }));

  api.get("/transfers", auth, ah(async (req, res) => {
    const filter = req.user!.role === "admin" ? {} : { $or: [{ senderId: req.user!.id }, { receiverId: req.user!.id }] };
    const rows = await TransferModel.find(filter).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, data: rows.map((r) => ({ ...r.toObject(), id: r.id })) });
  }));

  // Single atomic transfer endpoint with conditional debit, rollback compensation, and idempotency key
  api.post("/transfers", auth, validate(z.object({
    receiverAccountNumber: z.string().min(4),
    amount: z.coerce.number().positive().max(1_000_000),
    note: z.string().max(240).default(""),
    idempotencyKey: z.string().min(4).max(120).optional(),
  })), ah(async (req, res) => {
    const amount = Number(Number(req.body.amount).toFixed(2));
    if (req.body.idempotencyKey) {
      const existing = await TransferModel.findOne({ idempotencyKey: req.body.idempotencyKey });
      if (existing) { res.json({ success: true, data: { deduplicated: true, transfer: { ...existing.toObject(), id: existing.id } } }); return; }
    }

    const receiver = await AccountModel.findOne({ accountNumber: req.body.receiverAccountNumber });
    if (!receiver) { res.status(404).json({ success: false, message: "Receiver account not found" }); return; }
    if (receiver.id === req.user!.id) { res.status(400).json({ success: false, message: "Cannot transfer to your own account" }); return; }

    // Atomic conditional debit (prevents negative balances and race-condition overdrafts)
    const debited = await AccountModel.findOneAndUpdate(
      { _id: req.user!.id, balance: { $gte: amount } },
      { $inc: { balance: -amount } },
      { new: true }
    );
    if (!debited) { res.status(400).json({ success: false, message: "Insufficient funds" }); return; }

    try {
      await AccountModel.findByIdAndUpdate(receiver._id, { $inc: { balance: amount } });
    } catch (err) {
      // Compensating refund if credit fails
      await AccountModel.findByIdAndUpdate(debited._id, { $inc: { balance: amount } });
      throw err;
    }

    const transfer = await TransferModel.create({
      reference: `VL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      senderId: debited._id,
      senderName: debited.name,
      senderAccount: debited.accountNumber,
      receiverId: receiver._id,
      receiverName: receiver.name,
      receiverAccount: receiver.accountNumber,
      amount,
      note: req.body.note,
      status: "completed",
      idempotencyKey: req.body.idempotencyKey || null,
    });

    res.status(201).json({ success: true, data: { deduplicated: false, transfer: { ...transfer.toObject(), id: transfer.id }, newBalance: Number(debited.balance.toFixed(2)) } });
  }));

  app.use("/api", api);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err }, "Error");
    res.status(500).json({ success: false, message: "Internal server error" });
  });
  return app;
}

const serverlessApp = express();
let initPromise: Promise<void> | null = null;
async function ensureConnected(): Promise<void> {
  if (!initPromise) {
    initPromise = connectDB().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
serverlessApp.use((req, _res, next) => {
  ensureConnected()
    .then(() => next())
    .catch((err) => {
      if (req.path === "/api/health" || req.path.startsWith("/api-docs")) return next();
      return next(err);
    });
});
serverlessApp.use(createApp());
export default serverlessApp;
