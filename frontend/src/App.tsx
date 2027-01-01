import { useCallback, useEffect, useState, type FormEvent } from "react";
import axios from "axios";
import { Landmark, ArrowRightLeft, LogOut, Sun, Moon, History, Users } from "lucide-react";

const API = import.meta.env.VITE_API_URL || "/api";
let token: string | null = null;
const api = axios.create({ baseURL: API, withCredentials: true });
api.interceptors.request.use((c) => { if (token && c.headers) c.headers.Authorization = `Bearer ${token}`; return c; });

interface Account { id: string; name: string; email: string; accountNumber: string; balance: number; role: string; }
interface Transfer { id: string; reference: string; senderName: string; senderAccount: string; receiverName: string; receiverAccount: string; amount: number; note: string; status: string; createdAt: string; }

const fmt = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export function App() {
  const [dark, setDark] = useState(true);
  const [user, setUser] = useState<Account | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [receiver, setReceiver] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);

  const load = useCallback(async () => {
    const [aRes, tRes] = await Promise.all([api.get("/accounts"), api.get("/transfers")]);
    setAccounts(aRes.data.data);
    setTransfers(tRes.data.data);
    const updatedMe = aRes.data.data.find((a: Account) => a.id === user?.id);
    if (updatedMe) setUser(updatedMe);
  }, [user?.id]);

  useEffect(() => { if (user) void load(); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = async (em: string, pw: string) => {
    try {
      const res = await api.post("/auth/login", { email: em, password: pw });
      token = res.data.data.accessToken;
      setUser(res.data.data.user);
      setMsg(null);
    } catch { setMsg({ text: "Invalid credentials", ok: false }); }
  };

  const sendTransfer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post("/transfers", {
        receiverAccountNumber: receiver,
        amount: Number(amount),
        note,
        idempotencyKey: `tx-${user?.id}-${Date.now()}`,
      });
      setMsg({ text: `Transferred ${fmt(Number(amount))} (Ref: ${res.data.data.transfer.reference})`, ok: true });
      setAmount(""); setNote("");
      await load();
    } catch (err: unknown) {
      setMsg({ text: axios.isAxiosError(err) ? (err.response?.data?.message || "Transfer failed") : "Transfer failed", ok: false });
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center"><Landmark className="h-6 w-6" /></div>
            <div><h1 className="text-xl font-bold">VaultLedger</h1><p className="text-xs text-slate-500">Atomic Peer-to-Peer Banking Ledger</p></div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button onClick={() => void login("customer@vaultledger.io", "Password123!")} className="rounded-xl bg-amber-500 text-slate-950 py-2.5 text-sm font-semibold">Demo Customer</button>
            <button onClick={() => void login("admin@vaultledger.io", "Password123!")} className="rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-sm font-semibold">Demo Admin</button>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void login(email, password); }} className="space-y-3">
            {msg && <div className="rounded-xl bg-rose-500/15 text-rose-500 px-3 py-2 text-sm">{msg.text}</div>}
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm" />
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm" />
            <button className="w-full rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 py-2.5 text-sm font-semibold">Sign In</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5"><Landmark className="h-6 w-6 text-amber-500" /><span className="font-bold text-lg">VaultLedger</span></div>
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold">{user.name} ({fmt(user.balance)})</span>
            <button onClick={() => setDark((d) => !d)} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
            <button onClick={() => { token = null; setUser(null); }} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 h-fit">
          <h2 className="font-bold flex items-center gap-2"><ArrowRightLeft className="h-4 w-4 text-amber-500" /> Atomic Transfer</h2>
          {msg && <div className={`rounded-xl px-3 py-2 text-xs font-medium ${msg.ok ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-500"}`}>{msg.text}</div>}
          <form onSubmit={sendTransfer} className="space-y-3">
            <select required value={receiver} onChange={(e) => setReceiver(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm">
              <option value="">Select recipient account...</option>
              {accounts.filter((a) => a.id !== user.id).map((a) => <option key={a.id} value={a.accountNumber}>{a.name} ({a.accountNumber})</option>)}
            </select>
            <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (USD)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm" />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Transfer note (optional)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm" />
            <button className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 py-2.5 text-sm font-bold">Send Funds</button>
          </form>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="font-bold flex items-center gap-2 mb-4"><Users className="h-4 w-4 text-amber-500" /> Accounts</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {accounts.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="flex justify-between"><p className="font-semibold text-sm">{a.name}</p><span className="font-bold text-amber-500 text-sm">{fmt(a.balance)}</span></div>
                  <code className="text-xs text-slate-500">{a.accountNumber}</code>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="font-bold flex items-center gap-2 mb-4"><History className="h-4 w-4 text-amber-500" /> Transfer History</h2>
            <div className="space-y-2.5">
              {transfers.map((t) => (
                <div key={t.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-sm">
                  <div>
                    <p className="font-semibold">{t.senderName} → {t.receiverName}</p>
                    <p className="text-xs text-slate-500">{t.reference} • {t.note || "Transfer"}</p>
                  </div>
                  <span className="font-bold">{fmt(t.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
