import React, { useEffect, useMemo, useState } from "react";
import { MarketIntelligence, SmartTrading } from "./IntelligenceModules";
import type { MDAIOpportunity } from "../../../lib/mdai";
type Opportunity = MDAIOpportunity;
function loadSavedOpportunity(): Opportunity | null {
  try {
    const raw = window.localStorage.getItem("avenor:latest-opportunity");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Opportunity>;
    return parsed.snapshot?.candles && parsed.decision?.market && parsed.decision?.entry
      ? parsed as Opportunity
      : null;
  } catch { return null; }
}
function loadStoredSettings<T extends Record<string, string>>(key: string, defaults: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(defaults).map(([name, fallback]) => [
      name, typeof parsed[name] === "string" && parsed[name] ? parsed[name] : fallback,
    ])) as T;
  } catch { return defaults; }
}
const TRAINING_DEFAULTS = { asset: "Bitcoin (BTC/USD)", history: "۳ سال", timeframe: "۱ ساعت" };
const DEMO_DEFAULTS = { capital: "1000", sl: "2", tp: "4", minHold: "۵ دقیقه", maxHold: "۴ ساعت", platform: "MetaTrader 5 · Demo" };
type Page = "overview" | "training" | "demo" | "smart" | "intelligence";
type Tone = "good" | "warn" | "bad" | "info";
const assets = [{
  symbol: "₿",
  name: "بیت‌کوین",
  pair: "BTC / USD",
  accuracy: "76.8٪",
  error: "23.2٪",
  status: "تأیید SI",
  tone: "good" as Tone,
  progress: 100,
  date: "۱۴۰۵/۰۹/۱۸"
}, {
  symbol: "Ξ",
  name: "اتریوم",
  pair: "ETH / USD",
  accuracy: "—",
  error: "—",
  status: "در حال آموزش",
  tone: "warn" as Tone,
  progress: 68,
  date: "۱۴۰۵/۰۹/۲۱"
}, {
  symbol: "◎",
  name: "سولانا",
  pair: "SOL / USD",
  accuracy: "71.2٪",
  error: "28.8٪",
  status: "بازبینی SI",
  tone: "info" as Tone,
  progress: 100,
  date: "۱۴۰۵/۰۹/۱۷"
}, {
  symbol: "$",
  name: "یورو / دلار",
  pair: "EUR / USD",
  accuracy: "82.1٪",
  error: "17.9٪",
  status: "تأیید SI",
  tone: "good" as Tone,
  progress: 100,
  date: "۱۴۰۵/۰۹/۱۵"
}];
const cn = (...v: string[]) => v.filter(Boolean).join(" ");
function Badge({
  children,
  tone = "info"
}: {
  children: React.ReactNode;
  tone?: Tone;
}) {
  const styles = {
    good: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
    warn: "border-amber-400/20 bg-amber-400/10 text-amber-300",
    bad: "border-rose-400/20 bg-rose-400/10 text-rose-300",
    info: "border-cyan-400/20 bg-cyan-400/10 text-cyan-200"
  };
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold", styles[tone])}>{children}</span>;
}
function Card({
  children,
  className = ""
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <section className={cn("min-w-0 w-full rounded-2xl border border-slate-700/70 bg-[#101d30]/90 p-4 shadow-[0_14px_40px_rgba(0,0,0,.14)] sm:p-5", className)}>{children}</section>;
}
function Metric({
  label,
  value,
  note,
  tone = "normal"
}: {
  label: string;
  value: string;
  note: string;
  tone?: string;
}) {
  return <Card><div className="text-[10px] font-semibold tracking-wide text-slate-400">{label}</div><div className={cn("mt-3 text-2xl font-bold tracking-tight", tone === "good" ? "text-emerald-300" : tone === "warn" ? "text-amber-300" : tone === "bad" ? "text-rose-300" : "text-slate-100")}>{value}</div><div className="mt-1 text-[10px] text-slate-500">{note}</div></Card>;
}
function Field({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  return <label className="block min-w-0"><span className="mb-2 block text-[10px] font-semibold text-slate-400">{label}</span>{children}</label>;
}
const inputClass = "w-full rounded-xl border border-slate-700 bg-[#091626] px-3 py-2.5 text-xs text-slate-100 outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/10";
function SectionTitle({
  title,
  desc,
  right
}: {
  title: string;
  desc?: string;
  right?: React.ReactNode;
}) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-slate-100">{title}</h2>{desc && <p className="mt-1 text-[10px] leading-5 text-slate-500">{desc}</p>}</div>{right}</div>;
}
function EquityChart() {
  return <div className="h-44 w-full overflow-hidden rounded-xl bg-[#091727] p-2"><svg viewBox="0 0 700 180" className="h-full w-full" preserveAspectRatio="none"><defs><linearGradient id="avenorArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#38d6df" stopOpacity=".24" /><stop offset="1" stopColor="#38d6df" stopOpacity="0" /></linearGradient></defs>{[30, 70, 110, 150].map(y => <path key={y} d={`M0 ${y} H700`} stroke="#23364c" strokeDasharray="4 7" />)}<path d="M0 140 C45 135 65 148 100 120 S155 115 185 125 S225 88 260 101 S310 80 345 91 S385 55 420 71 S470 48 500 59 S545 35 580 45 S640 20 700 28 L700 180 L0 180Z" fill="url(#avenorArea)" /><path d="M0 140 C45 135 65 148 100 120 S155 115 185 125 S225 88 260 101 S310 80 345 91 S385 55 420 71 S470 48 500 59 S545 35 580 45 S640 20 700 28" fill="none" stroke="#42d7df" strokeWidth="3" strokeLinecap="round" /></svg></div>;
}
function CandleChart() {
  const bars = [70, 54, 82, 48, 67, 42, 58, 36, 51, 30, 44, 25, 38, 22, 34, 18, 29, 20, 41, 26, 48, 30, 42, 23, 52, 34, 45, 27, 60, 37, 51, 32, 65, 42, 55, 35];
  return <div className="relative h-56 overflow-hidden rounded-xl bg-[#091727] p-3"><div className="absolute inset-0 flex flex-col justify-between px-3 py-5">{[0, 1, 2, 3, 4].map(i => <div key={i} className="border-t border-dashed border-slate-700/60" />)}</div><div className="relative flex h-full items-center justify-around gap-1">{bars.map((v, i) => <div key={i} className="relative flex h-full w-2 items-center justify-center"><span className={cn("absolute w-px", i % 5 === 1 ? "bg-rose-400" : "bg-emerald-400")} style={{
          height: v + 26,
          top: `${i * 11 % 38}%`
        }} /><span className={cn("z-10 w-2 rounded-sm", i % 5 === 1 ? "bg-rose-400" : "bg-emerald-400")} style={{
          height: v / 2 + 8,
          marginTop: `${i * 11 % 38}%`
        }} /></div>)}</div><div className="absolute bottom-2 left-3 text-[9px] text-slate-500">نمودار شماتیک · بدون فید زنده</div></div>;
}
export const MDAITradingDashboard = () => {
  const [page, setPage] = useState<Page>("overview");
  const [savedTrainingSettings] = useState(() => loadStoredSettings("avenor:training-settings:v1", TRAINING_DEFAULTS));
  const [savedDemoSettings] = useState(() => loadStoredSettings("avenor:demo-settings:v1", DEMO_DEFAULTS));
  const [asset, setAsset] = useState(savedTrainingSettings.asset);
  const [history, setHistory] = useState(savedTrainingSettings.history);
  const [timeframe, setTimeframe] = useState(savedTrainingSettings.timeframe);
  const [capital, setCapital] = useState(savedDemoSettings.capital);
  const [sl, setSl] = useState(savedDemoSettings.sl);
  const [tp, setTp] = useState(savedDemoSettings.tp);
  const [minHold, setMinHold] = useState(savedDemoSettings.minHold);
  const [maxHold, setMaxHold] = useState(savedDemoSettings.maxHold);
  const [platform, setPlatform] = useState(savedDemoSettings.platform);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState("");
  const [assessment, setAssessment] = useState(false);
  const [opportunity, setOpportunity] = useState<Opportunity | null>(() => loadSavedOpportunity());
  useEffect(() => {
    if (opportunity) window.localStorage.setItem("avenor:latest-opportunity", JSON.stringify(opportunity));
    else window.localStorage.removeItem("avenor:latest-opportunity");
  }, [opportunity]);
  const notify = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(""), 3000);
  };
  const nav: {
    id: Page;
    label: string;
    num: string;
    icon: string;
    mpid?: string;
  }[] = [{
    id: "overview",
    label: "نمای کلی",
    num: "۰۰",
    icon: "⌂"
  }, {
    id: "training",
    label: "آموزش ارز",
    num: "۰۱",
    icon: "◈"
  }, {
    id: "demo",
    label: "ترید دمو",
    num: "۰۲",
    icon: "⌁"
  }, {
    id: "smart",
    label: "معامله هوشمند",
    num: "۰۳",
    icon: "◉"
  }, {
    id: "intelligence",
    label: "تحلیل هوشمند",
    num: "۰۴",
    icon: "⌕"
  }];
  const title = useMemo(() => ({
    overview: "مرکز فرماندهی",
    training: "آموزش و یادگیری ارز",
    demo: "محیط معاملات دمو",
    smart: "معامله هوشمند · MDAI",
    intelligence: "تحلیل هوشمند بازار"
  })[page], [page]);
  return <div dir="rtl" className="min-h-screen bg-[#07111f] text-slate-100">
    <div className="flex min-h-screen min-w-0">
      <aside className="hidden w-[250px] shrink-0 flex-col border-l border-slate-800 bg-[#091522] p-5 lg:flex">
        <div className="mb-9 flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-cyan-300 to-blue-600 text-xl font-black text-[#071522] shadow-lg shadow-cyan-900/30">A</div><div><div className="font-black tracking-[.18em] text-white">AVENOR</div><div className="mt-1 text-[8px] tracking-[.19em] text-slate-500">MARKET INTELLIGENCE</div></div></div>
        <div className="mb-3 px-3 text-[9px] font-bold tracking-[.2em] text-slate-600">WORKSPACE</div>
        <nav className="space-y-1">{nav.map(n => <button key={n.id} onClick={() => setPage(n.id)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-xs transition", page === n.id ? "border border-cyan-400/20 bg-cyan-400/10 text-cyan-200" : "text-slate-400 hover:bg-slate-800/60")}><span className="text-base">{n.icon}</span><span>{n.label}</span><span className="mr-auto font-mono text-[9px] text-slate-600">{n.num}</span></button>)}</nav>
        <div className="mt-auto rounded-xl border border-emerald-400/15 bg-emerald-400/5 p-3"><div className="flex items-center gap-2 text-[10px] font-bold text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" /> محیط نمایشی فعال</div><p className="mt-2 text-[9px] leading-5 text-slate-500">اتصال موتورهای هوشمند و سرویس‌های بازار هنوز برقرار نشده است.</p></div>
        <div className="mt-4 text-center text-[8px] tracking-widest text-slate-700">BUILT BY PARSEL</div>
      </aside>
      <main className="mx-auto min-w-0 w-full max-w-[1540px] px-4 py-5 sm:px-7 lg:px-9 lg:py-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4"><div><div className="text-[9px] font-bold tracking-[.2em] text-cyan-300">AVENOR / INTELLIGENCE CONSOLE</div><h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1><p className="mt-1 text-[10px] text-slate-500">داشبورد هوشمند تحلیل، آموزش و ارزیابی بازارهای مالی</p></div><div className="flex items-center gap-2"><span className="hidden rounded-full border border-slate-700 bg-slate-900 px-3 py-2 text-[9px] text-slate-400 sm:inline">◷ &nbsp; محیط شبیه‌سازی</span><div className="grid h-10 w-10 place-items-center rounded-full border border-cyan-400/20 bg-cyan-400/10 text-xs font-bold text-cyan-200">AI</div></div></header>
        <div className="mb-5 flex min-w-0 max-w-full gap-2 overflow-x-auto overscroll-x-contain lg:hidden">{nav.map(n => <button key={n.id} onClick={() => setPage(n.id)} className={cn("shrink-0 rounded-xl border px-4 py-3 text-xs font-semibold", page === n.id ? "border-cyan-400/40 bg-cyan-400/10 text-cyan-200" : "border-slate-700 bg-slate-900 text-slate-400")}>{n.num} · {n.label}</button>)}</div>

        {page === "overview" && <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="دارایی‌های آموزش‌دیده" value="۰۸" note="۶ تأیید شده · ۲ نیازمند بررسی" /><Metric label="وضعیت موتور MDAI" value="آماده‌سازی" note="اتصال عملیاتی برقرار نیست" /><Metric label="هشدارهای AMD" value="۰۲" note="در انتظار بررسی SI" tone="warn" /><Metric label="مجوز معامله واقعی" value="مسدود" note="تا عبور از دروازه‌های دمو" tone="bad" /></div>
          <div className="rounded-2xl border border-rose-400/25 bg-rose-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-rose-400/10 text-rose-300">!</span><div><div className="text-xs font-bold text-rose-200">معامله واقعی غیرفعال است</div><p className="mt-1 text-[10px] text-slate-400">MDAI هنوز ارزیابی دمو و آزمون رفتار هیجانی را نگذرانده است.</p></div></div><Badge tone="bad">REAL TRADING LOCKED</Badge></div></div>
          <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]">
            <Card><SectionTitle title="سلامت اجزای هوشمند" desc="وضعیت معماری و ارتباط موتورهای تصمیم‌گیری" right={<Badge tone="warn">اتصال در انتظار</Badge>} />{[{
                id: "MDAI",
                name: "موتور هوش مصنوعی عملیاتی",
                desc: "تحلیل بازار و تصمیم معاملاتی",
                tone: "info" as Tone
              }, {
                id: "SI",
                name: "مربی و ناظر یادگیری",
                desc: "ارزیابی آموزش و هدایت بازآموزی",
                tone: "warn" as Tone
              }, {
                id: "TAA",
                name: "داور عملکرد معاملاتی",
                desc: "تحلیل خطاها و کیفیت معاملات دمو",
                tone: "warn" as Tone
              }, {
                id: "AMD",
                name: "پایش صلاحیت دانش",
                desc: "تشخیص انحراف و نیاز به بازآموزی",
                tone: "warn" as Tone
              }].map(x => <div key={x.id} className="flex items-center justify-between gap-3 border-b border-slate-800 py-3 last:border-0"><div className="flex items-center gap-3"><span className="grid h-9 w-12 place-items-center rounded-lg bg-slate-800 font-mono text-xs font-bold text-cyan-200">{x.id}</span><div><div className="text-xs font-semibold">{x.name}</div><div className="mt-1 text-[9px] text-slate-500">{x.desc}</div></div></div><Badge tone={x.tone}>متصل نیست</Badge></div>)}</Card>
            <Card><SectionTitle title="هشدارها و رویدادها" desc="نمونه وضعیت‌های نیازمند توجه اپراتور" /><div className="space-y-3"><div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3"><div className="flex items-center justify-between"><b className="text-xs text-amber-200">انحراف بازار · SOL/USD</b><Badge tone="warn">AMD</Badge></div><p className="mt-2 text-[10px] leading-5 text-slate-400">تغییر رژیم بازار تشخیص داده شده؛ پیشنهاد بازبینی دانش در انتظار SI است.</p></div><div className="rounded-xl border border-rose-400/20 bg-rose-400/5 p-3"><div className="flex items-center justify-between"><b className="text-xs text-rose-200">آزمون رفتار انجام نشده</b><Badge tone="bad">SI / TAA</Badge></div><p className="mt-2 text-[10px] leading-5 text-slate-400">صلاحیت MDAI برای ورود به معامله واقعی تأیید نشده است.</p></div></div></Card>
          </div>
          <Card><SectionTitle title="عملکرد نمونه حساب دمو" desc="این نمودار صرفاً برای نمایش چیدمان است و داده واقعی نیست" right={<Badge>DEMO PREVIEW</Badge>} /><EquityChart /><div className="mt-3 flex flex-wrap justify-between gap-2 text-[9px] text-slate-500"><span>شروع دوره: ۱۴۰۵/۰۸/۰۱</span><span>پایان دوره: ۱۴۰۵/۰۹/۲۲</span><span className="text-emerald-300">روند نمایشی صعودی</span></div></Card>
        </div>}

        {page === "training" && <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="دارایی‌های ثبت‌شده" value="۰۸" note="در حافظه آموزشی MDAI" /><Metric label="عبور از اعتبارسنجی" value="۰۶" note="تأیید نمونه توسط SI" tone="good" /><Metric label="در حال آموزش" value="۰۱" note="دریافت داده تاریخی" tone="warn" /><Metric label="هشدار AMD" value="۰۲" note="نیازمند بازبینی" tone="warn" /></div>
          <Card><SectionTitle title="تعریف فرآیند آموزش جدید" desc="انتخاب بازار و محدوده داده تاریخی برای یادگیری MDAI" right={<Badge>MODULE 01</Badge>} /><div className="grid gap-3 md:grid-cols-3"><Field label="دارایی / بازار"><select className={inputClass} value={asset} onChange={e => setAsset(e.target.value)}>{["Bitcoin (BTC/USD)", "Ethereum (ETH/USD)", "Solana (SOL/USD)", "EUR/USD", "Gold (XAU/USD)"].map(x => <option key={x}>{x}</option>)}</select></Field><Field label="بازه تاریخی"><select className={inputClass} value={history} onChange={e => setHistory(e.target.value)}>{["۱۲ ماه", "۳ سال", "۵ سال", "۱۰ سال"].map(x => <option key={x}>{x}</option>)}</select></Field><Field label="تایم‌فریم داده"><select className={inputClass} value={timeframe} onChange={e => setTimeframe(e.target.value)}>{["۱۵ دقیقه", "۱ ساعت", "۴ ساعت", "روزانه"].map(x => <option key={x}>{x}</option>)}</select></Field></div><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-[9px] text-slate-500">شروع واقعی آموزش پس از اتصال سرویس MDAI فعال خواهد شد.</p><div className="flex gap-2"><button onClick={() => {
                try {
                  window.localStorage.setItem("avenor:training-settings:v1", JSON.stringify({ asset, history, timeframe }));
                  notify("تنظیمات آموزش در همین مرورگر ذخیره شد.");
                } catch { notify("ذخیره تنظیمات آموزش ممکن نشد؛ فضای ذخیره‌سازی مرورگر را بررسی کنید."); }
              }} className="rounded-xl border border-slate-700 px-4 py-2.5 text-[10px] text-slate-300">ذخیره تنظیمات</button><button onClick={() => notify("موتور آموزش متصل نیست؛ هیچ فرآیند آموزشی اجرا نشد.")} className="rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-4 py-2.5 text-[10px] font-bold text-white">＋ شروع آموزش</button></div></div></Card>
          <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]"><Card><SectionTitle title="تاریخچه یادگیری دارایی‌ها" desc="دقت، خطا، وضعیت آموزش و نتیجه ارزیابی SI" right={<button onClick={() => notify("سرویس خروجی گزارش هنوز پیاده‌سازی نشده است.")} className="rounded-lg border border-slate-700 px-3 py-2 text-[9px]">خروجی گزارش</button>} /><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-right text-xs"><thead className="text-[9px] text-slate-500"><tr className="border-b border-slate-800"><th className="pb-3">دارایی</th><th className="pb-3">دقت*</th><th className="pb-3">خطا*</th><th className="pb-3">پیشرفت</th><th className="pb-3">وضعیت</th><th className="pb-3">آخرین آموزش</th></tr></thead><tbody>{assets.map(a => <tr key={a.name} className="border-b border-slate-800/70 last:border-0"><td className="py-3"><div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-800">{a.symbol}</span><div><b className="text-slate-200">{a.name}</b><div className="mt-1 text-[9px] text-slate-500">{a.pair}</div></div></div></td><td>{a.accuracy}</td><td>{a.error}</td><td><div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-blue-500" style={{
                            width: `${a.progress}%`
                          }} /></div></td><td><Badge tone={a.tone}>{a.status}</Badge></td><td className="text-slate-500">{a.date}</td></tr>)}</tbody></table></div><p className="mt-3 text-[9px] text-slate-600">* تمام اعداد نمونه نمایشی هستند و معیار عملکرد واقعی MDAI نیستند.</p></Card>
          <div className="space-y-5"><Card><SectionTitle title="AMD · پایش صلاحیت دانش" desc="AI Model Discretion" right={<Badge tone="warn">۲ هشدار</Badge>} /><p className="text-[10px] leading-6 text-slate-400">AMD تغییر رژیم بازار، تازگی داده، تغییرات قیمت و نوسان‌پذیری را نسبت به تاریخچه آموزش بررسی می‌کند و در صورت نیاز هشدار بازآموزی می‌دهد.</p><div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3"><b className="text-[10px] text-amber-200">SOL/USD · انحراف تشخیص داده شد</b><p className="mt-1 text-[9px] leading-5 text-slate-500">پیشنهاد بازآموزی در انتظار بررسی SI و تأیید اپراتور است.</p></div><button onClick={() => notify("صف هشدار AMD نمایشی است؛ سرویس SI متصل نیست.")} className="mt-3 w-full rounded-xl border border-slate-700 py-2.5 text-[10px]">بررسی هشدارهای AMD</button></Card><Card><SectionTitle title="SI · مربی ناظر" right={<Badge tone="info">SUPERVISOR</Badge>} /><p className="text-[10px] leading-6 text-slate-400">SI نتایج اعتبارسنجی MDAI و گزارش‌های TAA را بررسی می‌کند، موارد لازم برای یادگیری را تعیین می‌کند و پیشنهاد بازآموزی را برای تأیید اپراتور ارسال می‌کند.</p><div className="mt-3 border-t border-slate-800 pt-3"><div className="flex items-center justify-between text-[10px]"><span className="text-slate-500">تأیید اپراتور</span><Badge tone="warn">الزامی</Badge></div></div></Card></div></div>
          <Card><SectionTitle title="چرخه اعتبارسنجی و بازآموزی" desc="دروازه عبور هر دارایی به ماژول معاملات دمو" /><div className="grid gap-2 sm:grid-cols-4">{[{
                n: "۰۱",
                t: "آموزش MDAI",
                d: "مطالعه داده تاریخی"
              }, {
                n: "۰۲",
                t: "ارزیابی SI",
                d: "محاسبه دقت و خطا"
              }, {
                n: "۰۳",
                t: "تصمیم بازآموزی",
                d: "در صورت عدم پذیرش"
              }, {
                n: "۰۴",
                t: "وضعیت Passed",
                d: "مجوز ورود به دمو"
              }].map((x, i) => <div key={x.n} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3"><div className="text-[9px] text-cyan-300">{x.n}</div><b className="mt-2 block text-[10px]">{x.t}</b><p className="mt-1 text-[9px] leading-5 text-slate-500">{x.d}</p></div>)}</div></Card>
        </div>}

        {page === "demo" && <div className="space-y-5">
          <div className="rounded-xl border border-rose-400/25 bg-rose-400/5 px-4 py-3 text-[10px] leading-6 text-rose-200"><b>هشدار ایمنی معامله:</b> این نسخه به بروکر، حساب واقعی یا فید زنده متصل نیست. MDAI تا عبور از ارزیابی دمو و آزمون رفتار هیجانی، مجوز معامله واقعی ندارد.</div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="موجودی دمو" value="$10,240.50" note="موجودی شبیه‌سازی‌شده" /><Metric label="سود / زیان بسته‌شده" value="+$184.20" note="داده نمونه" tone="good" /><Metric label="نرخ معاملات موفق*" value="62.5٪" note="۲۰ معامله نمونه" /><Metric label="بیشترین افت سرمایه*" value="−4.8٪" note="داده نمونه" tone="bad" /></div>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold">ترمینال معاملات دمو</h2><p className="mt-1 text-[10px] text-slate-500">شبیه‌سازی معاملات در شرایط بازار و کنترل ریسک</p></div><div className="flex items-center gap-2"><Badge tone={running ? "good" : "warn"}>{running ? "شبیه‌سازی فعال" : "متوقف"}</Badge><button onClick={() => {
                setRunning(!running);
                notify(running ? "شبیه‌سازی متوقف شد." : "فقط وضعیت نمایشی تغییر کرد؛ سفارشی ارسال نشد.");
              }} className="rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-4 py-2.5 text-[10px] font-bold text-white">{running ? "Ⅱ توقف" : "▶ شروع شبیه‌سازی"}</button></div></div>
          <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]"><Card><SectionTitle title="BTC / USD · نمودار کندل" desc="تایم‌فریم ۱ ساعت · داده شماتیک" right={<Badge>DEMO FEED</Badge>} /><CandleChart /><div className="mt-3 flex flex-wrap gap-4 text-[9px] text-slate-500"><span>● <span className="text-emerald-300">کندل صعودی</span></span><span>● <span className="text-rose-300">کندل نزولی</span></span><span>بدون اتصال به بازار زنده</span></div></Card>
          <Card><SectionTitle title="شخصی‌سازی معامله دمو" desc="محدودیت‌های سرمایه و مدیریت ریسک" right={<Badge>RISK CONTROL</Badge>} /><div className="grid grid-cols-2 gap-3"><Field label="سرمایه مجاز · USD"><input className={inputClass} type="number" min="0" value={capital} onChange={e => setCapital(e.target.value)} /></Field><Field label="حد ضرر · درصد"><input className={inputClass} type="number" min="0" value={sl} onChange={e => setSl(e.target.value)} /></Field><Field label="حد سود · درصد"><input className={inputClass} type="number" min="0" value={tp} onChange={e => setTp(e.target.value)} /></Field><Field label="حداقل زمان نگهداری"><select className={inputClass} value={minHold} onChange={e => setMinHold(e.target.value)}>{["۱ دقیقه", "۵ دقیقه", "۱۵ دقیقه", "۱ ساعت"].map(x => <option key={x}>{x}</option>)}</select></Field><Field label="حداکثر زمان نگهداری"><select className={inputClass} value={maxHold} onChange={e => setMaxHold(e.target.value)}>{["۱ ساعت", "۴ ساعت", "۱۲ ساعت", "۲۴ ساعت"].map(x => <option key={x}>{x}</option>)}</select></Field><Field label="پلتفرم معاملاتی"><select className={inputClass} value={platform} onChange={e => setPlatform(e.target.value)}>{["MetaTrader 5 · Demo", "شبیه‌ساز داخلی"].map(x => <option key={x}>{x}</option>)}</select></Field></div><button onClick={() => {
            try {
              window.localStorage.setItem("avenor:demo-settings:v1", JSON.stringify({ capital, sl, tp, minHold, maxHold, platform }));
              notify("تنظیمات دمو در همین مرورگر ذخیره شد؛ اتصال بروکر همچنان غیرفعال است.");
            } catch { notify("ذخیره تنظیمات دمو ممکن نشد؛ فضای ذخیره‌سازی مرورگر را بررسی کنید."); }
          }} className="mt-4 w-full rounded-xl border border-slate-700 py-2.5 text-[10px] font-bold text-slate-200 hover:border-cyan-500/50">ذخیره تنظیمات دمو</button></Card></div>
          <div className="grid gap-5 lg:grid-cols-2"><Card><SectionTitle title="TAA · داور عملکرد معاملاتی" desc="Trade Assessment Arbiter" right={<Badge tone="info">MONITORING</Badge>} />{[{
                label: "انضباط اجرای استراتژی",
                state: "نیازمند بررسی",
                tone: "warn" as Tone
              }, {
                label: "رعایت محدودیت ریسک",
                state: "قبول",
                tone: "good" as Tone
              }, {
                label: "کیفیت تصمیم‌های ورود و خروج",
                state: "در انتظار داده",
                tone: "info" as Tone
              }].map(x => <div key={x.label} className="flex items-center justify-between gap-2 border-b border-slate-800 py-3 last:border-0"><span className="text-[10px] text-slate-300">{x.label}</span><Badge tone={x.tone}>{x.state}</Badge></div>)}<p className="mt-3 text-[9px] leading-5 text-slate-500">TAA باید خطاها و رفتار معاملاتی MDAI را ثبت و برای بررسی و اصلاح به SI ارجاع دهد.</p></Card>
          <Card><SectionTitle title="ارزیابی رفتار هیجانی" desc="Assessment of Emotional Behavior" right={<Badge tone={assessment ? "good" : "warn"}>{assessment ? "آزمون نمایشی ثبت شد" : "نیازمند آزمون"}</Badge>} /><p className="text-[10px] leading-6 text-slate-400">این فرآیند باید هنگام شروع از سوی اپراتور یا SI و پس از هر بازآموزی اجرا شود. نتیجه آزمون و بازآزمون به SI ارسال می‌شود و تا قبولی، هشدار نیاز به آموزش ادامه خواهد داشت.</p><div className="mt-3 rounded-xl border border-amber-400/15 bg-amber-400/5 p-3"><div className="text-[10px] font-bold text-amber-200">چرخه آزمون / بازآموزی</div><p className="mt-1 text-[9px] leading-5 text-slate-500">آزمون ← گزارش به SI ← آموزش مجدد با تأیید ← بازآزمون ← قبولی یا تکرار چرخه</p></div><button onClick={() => {
                setAssessment(true);
                notify("وضعیت آزمون فقط در UI ثبت شد؛ سرویس ارزیابی متصل نیست.");
              }} className="mt-3 w-full rounded-xl border border-slate-700 py-2.5 text-[10px]">ثبت وضعیت آزمون نمایشی</button></Card></div>
          <Card><SectionTitle title="اتصال MetaTrader 5" desc="اتصال آینده به حساب آزمایشی برای اجرای معاملات دمو" right={<Badge tone="warn">NOT CONNECTED</Badge>} /><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-slate-800 font-bold text-slate-300">MT5</div><div><b className="text-xs">MetaTrader 5 · Demo Account</b><p className="mt-1 text-[9px] text-slate-500">وضعیت اتصال: در انتظار پیاده‌سازی Adapter</p></div></div><button onClick={() => notify("اتصال MT5 در مرحله طراحی Backend پیاده‌سازی خواهد شد.")} className="rounded-xl border border-slate-700 px-4 py-2.5 text-[10px]">جزئیات اتصال</button></div></Card>
        </div>}

        {page === "smart" && <SmartTrading opportunity={opportunity} />}
        {page === "intelligence" && <MarketIntelligence onSendOpportunity={setOpportunity} />}

        <footer className="mt-8 flex flex-wrap justify-between gap-2 border-t border-slate-800 pt-4 text-[8px] tracking-wide text-slate-600"><span>AVENOR TRADING INTELLIGENCE · BUILT BY PARSEL</span><span>UI / UX CONCEPT · SIMULATED DATA ONLY</span></footer>
      </main>
    </div>
    {toast && <div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-400/30 bg-[#152a40] px-5 py-3 text-center text-[10px] text-cyan-50 shadow-2xl">{toast}</div>}
  </div>;
};