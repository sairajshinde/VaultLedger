import bcrypt from "bcrypt";
import { AccountModel, closeDB, connectDB, logger, TransferModel } from "../app";

const ACCOUNTS = [
  { name: "Sairaj Shinde", email: "admin@vaultledger.io", accountNumber: "VL-1000-0001", balance: 25400.0, role: "admin" as const },
  { name: "Aarav Sharma", email: "customer@vaultledger.io", accountNumber: "VL-1000-0002", balance: 8250.5, role: "customer" as const },
  { name: "Neha Kulkarni", email: "neha@vaultledger.io", accountNumber: "VL-1000-0003", balance: 14120.75, role: "customer" as const },
  { name: "Kabir Verma", email: "kabir@vaultledger.io", accountNumber: "VL-1000-0004", balance: 5390.0, role: "customer" as const },
];

async function seed() {
  await connectDB();
  const pw = await bcrypt.hash("Password123!", 12);
  const byAcc = new Map<string, typeof ACCOUNTS[number] & { _id: unknown }>();
  for (const a of ACCOUNTS) {
    const doc = await AccountModel.findOneAndUpdate({ email: a.email }, { $setOnInsert: { ...a, passwordHash: pw } }, { upsert: true, new: true });
    byAcc.set(a.accountNumber, { ...a, _id: doc._id });
  }
  const seedRef = "VL-SEED-0001";
  if (!(await TransferModel.findOne({ reference: seedRef }))) {
    const s = byAcc.get("VL-1000-0002")!;
    const r = byAcc.get("VL-1000-0003")!;
    await TransferModel.create({
      reference: seedRef, senderId: s._id, senderName: s.name, senderAccount: s.accountNumber,
      receiverId: r._id, receiverName: r.name, receiverAccount: r.accountNumber,
      amount: 450, note: "Monthly rent split", status: "completed",
    });
  }
  logger.info("VaultLedger seed completed (idempotent)");
  await closeDB();
}
seed().then(() => process.exit(0)).catch((e) => { logger.fatal(e); process.exit(1); });
