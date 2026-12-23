import React, { useEffect, useMemo, useState } from "react";
import {
  createDemoOrder,
  fillDemoOrder,
  cancelDemoOrder,
  closeDemoOrder,
  getDemoLedgerSummary,
  evaluateDemoPerformance,
  createSyntheticSnapshot,
  evaluateDecision,
  runScenarioReplay,
  trainSyntheticMDAIModel,
} from "../../../lib/mdai";
import { loadDemoLedger, saveDemoLedger } from "../../../lib/mdai/demo-ledger-storage";
import type { DemoLedgerState } from "../../../lib/mdai/demo-execution";
import type {
  AnalysisResult,
  MDAIOpportunity,
  MarketSnapshot,
  RiskPolicy,
  Timeframe,
  ScenarioReplayReport,
  SyntheticTrainingReport,
} from "../../../lib/mdai";

type Tone = "good" | "warn" | "bad" | "info";
const cx = (...v: string[]) => v.filter(Boolean).join(" ");
function readSaved<T>(key: string, fallback: T): T {
  try { const raw = window.localStorage.getItem(`avenor:${key}`); return raw ? JSON.parse(raw) as T : fallback; }
  catch { return fallback; }
}
const panel = "rounded-2xl border border-slate-700/70 bg-[#101d30]/90 p-4 shadow-[0_14px_40px_rgba(0,0,0,.14)] sm:p-5";
const field = "w-full rounded-xl border border-slate-700 bg-[#091626] px-3 py-2.5 text-xs text-slate-100 outline-none focus:border-cyan-400";
function Tag({ children, tone = "info" }: { children: React.ReactNode; tone?: Tone }) {
  const colors: Record<Tone,string> = { good:"border-emerald-400/20 bg-emerald-400/10 text-emerald-300", warn:"border-amber-400/20 bg-amber-400/10 text-amber-300", bad:"border-rose-400/20 bg-rose-400/10 text-rose-300", info:"border-cyan-400/20 bg-cyan-400/10 text-cyan-200" };
  return <span className={cx("inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold",colors[tone])}>{children}</span>;
}
function Heading({ title, desc, right }: {title:string;desc?:string;right?:React.ReactNode}) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-slate-100">{title}</h2>{desc && <p className="mt-1 text-[10px] leading-5 text-slate-500">{desc}</p>}</div>{right}</div>;
}
function MetricBox({label,value,note,tone="normal"}:{label:string;value:string;note:string;tone?:string}) {
  return <div className={panel}><div className="text-[10px] font-semibold text-slate-400">{label}</div><div className={cx("mt-3 text-2xl font-bold",tone==="good"?"text-emerald-300":tone==="warn"?"text-amber-300":tone==="bad"?"text-rose-300":"text-slate-100")}>{value}</div><div className="mt-1 text-[10px] text-slate-500">{note}</div></div>;
}
function Field({label,children}:{label:string;children:React.ReactNode}) {
  return <label className="block min-w-0"><span className="mb-2 block text-[10px] font-semibold text-slate-400">{label}</span>{children}</label>;
}
function formatDirection(direction: string) { return direction === "BUY" ? "BUY" : direction === "SELL" ? "SELL" : "WAIT"; }
function formatStatus(status: string) { return status === "ELIGIBLE" ? "واجد شرایط" : status === "INELIGIBLE" ? "رد شده" : "در انتظار / عدم ورود"; }
function formatReplayScenario(scenario: string) {
  const labels: Record<string,string> = { bull:"صعودی", bear:"نزولی", balanced:"خنثی", "volatility-spike":"جهش نوسان", "trend-reversal":"تغییر جهت روند", "extended-sideways":"رنج طولانی", "noisy-market":"بازار پرنویز", "incomplete-data":"داده ناقص", "invalid-ohlc":"کندل نامعتبر" };
  return labels[scenario] ?? scenario;
}

export function SmartTrading({ opportunity }: { opportunity: MDAIOpportunity | null }) {
  const [mode,setMode] = useState("نیمه‌خودکار");
  const [enabled,setEnabled] = useState(false);
  const [halted,setHalted] = useState(false);
  const [capital,setCapital] = useState(() => readSaved("smart-capital", "10000"));
  const [risk,setRisk] = useState(() => readSaved("smart-risk", "1"));
  const [maxTrades,setMaxTrades] = useState(() => readSaved("smart-max-trades", "3"));
  const [pair,setPair] = useState(() => readSaved("smart-pair", "BTC/USD"));
  const [orderSide,setOrderSide] = useState(() => readSaved("smart-order-side", "WAIT"));
  const [notional,setNotional] = useState("250");
  const [stopDistance,setStopDistance] = useState("1");
  const [syntheticExitPrice,setSyntheticExitPrice] = useState("101");
  const [toast,setToast] = useState("");
  const [ledger,setLedger] = useState<DemoLedgerState>(() => loadDemoLedger());
  const [logs,setLogs] = useState<string[]>(["MDAI decision core loaded","Synthetic-only data policy active","Real execution permanently disabled"]);
  const [importedSnapshot,setImportedSnapshot] = useState<MarketSnapshot | null>(() => opportunity?.snapshot ?? null);
  const [latestDecision,setLatestDecision] = useState<AnalysisResult | null>(() => opportunity?.decision ?? null);

  const notify = (s:string) => { setToast(s); window.setTimeout(()=>setToast(""),2800); };
  const active = enabled && !halted;
  useEffect(() => { window.localStorage.setItem("avenor:smart-capital", JSON.stringify(capital)); }, [capital]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-risk", JSON.stringify(risk)); }, [risk]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-max-trades", JSON.stringify(maxTrades)); }, [maxTrades]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-pair", JSON.stringify(pair)); }, [pair]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-order-side", JSON.stringify(orderSide)); }, [orderSide]);
  useEffect(() => { saveDemoLedger(ledger); }, [ledger]);
  useEffect(() => {
    if (!opportunity) return;
    setImportedSnapshot(opportunity.snapshot);
    setLatestDecision(opportunity.decision);
    setPair(opportunity.pair);
    setOrderSide(opportunity.decision.direction);
    setLogs(v=>[`Opportunity imported: ${opportunity.pair} / ${opportunity.decision.direction}`,...v].slice(0,10));
  }, [opportunity]);

  const activeOrderCount = ledger.orders.filter(o => o.status === "PENDING" || o.status === "FILLED").length;
  const ledgerSummary = getDemoLedgerSummary(ledger);
  const riskPolicy: RiskPolicy = {
    capitalUsd: Number(capital),
    maxRiskPct: Number(risk),
    maxConcurrentOrders: Number(maxTrades),
    activeOrderCount,
    maxNotionalUsd: Number(capital) > 0 ? Number(capital) : undefined,
  };
  const canRun = Number.isFinite(Number(capital)) && Number(capital)>0
    && Number.isFinite(Number(risk)) && Number(risk)>0 && Number(risk)<=2
    && Number.isInteger(Number(maxTrades)) && Number(maxTrades)>=1 && Number(maxTrades)<=10;
  const performance = useMemo(() => canRun
    ? evaluateDemoPerformance(ledger.orders, Number(capital))
    : null, [ledger.orders, capital, canRun]);
  const liveAssessment = useMemo(() => importedSnapshot
    ? evaluateDecision({ snapshot: importedSnapshot, riskPolicy })
    : null, [importedSnapshot, capital, risk, maxTrades, activeOrderCount]);

  const launch = () => {
    if (halted) return notify("توقف اضطراری فعال است؛ ابتدا آن را بازنشانی کنید.");
    if (!canRun) return notify("تنظیمات سرمایه یا ریسک نامعتبر است.");
    setEnabled(v=>!v);
    setLogs(v=>[!enabled?"Sandbox session started by operator":"Sandbox session paused by operator",...v].slice(0,10));
    notify(!enabled?"محیط شبیه‌سازی فعال شد؛ هیچ سفارش واقعی ارسال نمی‌شود.":"شبیه‌سازی متوقف شد.");
  };
  const placeDemo = () => {
    if (!active) return notify("برای ثبت سفارش آزمایشی، ابتدا شبیه‌سازی را فعال کنید.");
    if (!canRun) return notify("تنظیمات ریسک یا سرمایه معتبر نیست.");
    if (!importedSnapshot) return notify("ابتدا در Market Intelligence تحلیل اجرا و فرصت را به این ماژول منتقل کنید.");
    if (orderSide === "WAIT") return notify("خروجی موتور WAIT است؛ سفارش ثبت نمی‌شود.");

    const proposal = {
      symbol: pair,
      direction: orderSide as "BUY" | "SELL",
      notionalUsd: Number(notional),
      stopDistancePct: Number(stopDistance),
    };
    const result = createDemoOrder(ledger, {
      snapshot: importedSnapshot,
      riskPolicy,
      proposal,
      now: Date.now(),
    });
    setLedger(result.state);
    if (result.decision) setLatestDecision(result.decision);
    if (!result.accepted) {
      setLogs(v=>[`ORDER REJECTED: ${result.error ?? "MDAI validation failed"}`,...v].slice(0,10));
      return notify(result.error ?? "موتور تصمیم‌گیری سفارش را رد کرد.");
    }
    setLogs(v=>[`DEMO ORDER CREATED: ${proposal.direction} ${pair}`,...v].slice(0,10));
    notify("سفارش در صف معاملات فرضی ثبت شد؛ برای شروع چرخه باید آن را با قیمت مصنوعی پر کنید.");
  };
  const acceptOpportunity = () => {
    if (!opportunity) return;
    setImportedSnapshot(opportunity.snapshot);
    setLatestDecision(opportunity.decision);
    setPair(opportunity.pair);
    setOrderSide(opportunity.decision.direction);
    setLogs(v=>[`Opportunity imported: ${opportunity.pair} / ${opportunity.decision.status}`,...v].slice(0,10));
    notify("Snapshot و خروجی کامل MDAI دریافت شد؛ سفارش نیازمند اعتبارسنجی مجدد است.");
  };

  return <div className="space-y-5">
    <div className="rounded-2xl border border-rose-400/25 bg-rose-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs font-bold text-rose-200">Sandbox only · اتصال بروکر غیرفعال</div><p className="mt-1 text-[10px] leading-5 text-slate-400">تمام سفارش‌ها فرضی‌اند. هیچ اتصال حساب، API بروکر یا اجرای واقعی وجود ندارد.</p></div><Tag tone="bad">REAL EXECUTION LOCKED</Tag></div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricBox label="وضعیت MDAI" value={active?"ACTIVE":"STANDBY"} note="هسته تصمیم‌گیری محلی" tone={active?"good":"warn"}/>
      <MetricBox label="موجودی فرضی" value={`$${Number(capital||0).toLocaleString("en-US")}`} note="سرمایه Sandbox"/>
      <MetricBox label="سفارش‌های فعال" value={String(activeOrderCount).padStart(2,"0")} note={`${ledgerSummary.pending} در انتظار · ${ledgerSummary.filled} پرشده`}/>
      <MetricBox label="سود / زیان تحقق‌یافته" value={`$${ledgerSummary.realizedPnlUsd.toFixed(2)}`} note={`${ledgerSummary.closed} معامله بسته‌شده · صرفاً مصنوعی`} tone={ledgerSummary.realizedPnlUsd>=0?"good":"bad"}/>
    </div>
    <section className={panel}>
      <Heading title="Demo Performance · گزارش عملکرد" desc="محاسبات از معاملات بسته‌شده در دفتر کل فرضی؛ نتایج صرفاً Synthetic هستند." right={<Tag tone="warn">SIMULATION METRICS</Tag>}/>
      {performance ? <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricBox label="معاملات بسته‌شده" value={String(performance.closedTrades)} note={`${performance.winningTrades} مثبت · ${performance.losingTrades} منفی`}/>
          <MetricBox label="نرخ معاملات مثبت" value={performance.winRatePct===null?"—":`${performance.winRatePct.toFixed(1)}٪`} note={`${performance.breakevenTrades} سربه‌سر`} tone="good"/>
          <MetricBox label="سود / زیان خالص" value={`$${performance.netPnlUsd.toFixed(2)}`} note={`بازده ${performance.returnPct.toFixed(2)}٪`} tone={performance.netPnlUsd>=0?"good":"bad"}/>
          <MetricBox label="بیشترین افت سرمایه" value={`$${performance.maxDrawdownUsd.toFixed(2)}`} note={`${performance.maxDrawdownPct.toFixed(2)}٪ از اوج`} tone="warn"/>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">Profit Factor</div><b className="mt-1 block text-sm">{performance.profitFactor===null?"—":performance.profitFactor.toFixed(2)}</b></div>
          <div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">میانگین نتیجه هر معامله</div><b className="mt-1 block text-sm">${performance.expectancyUsd===null?"—":performance.expectancyUsd.toFixed(2)}</b></div>
          <div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">سود ناخالص / زیان ناخالص</div><b className="mt-1 block text-sm">${performance.grossProfitUsd.toFixed(2)} / ${performance.grossLossUsd.toFixed(2)}</b></div>
        </div>
        <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
          <div className="mb-3 flex items-center justify-between"><b className="text-[10px]">تغییر نتیجه معاملات بسته‌شده</b><span className="text-[9px] text-slate-500">آخرین ۱۲ معامله · ترتیب زمانی</span></div>
          {performance.equityCurve.length ? <div className="space-y-2">{performance.equityCurve.slice(-12).map(point=><div key={point.orderId} className="flex items-center gap-3 text-[9px]"><span className="w-16 shrink-0 text-slate-500">#{point.orderId.slice(-6)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800"><div className={`h-full rounded-full ${point.pnlUsd>=0?"bg-emerald-400":"bg-rose-400"}`} style={{width:`${Math.max(2,Math.min(100,Math.abs(point.pnlUsd)/Math.max(1,...performance.equityCurve.map(item=>Math.abs(item.pnlUsd)))*100))}%`}}/></div><span className={point.pnlUsd>=0?"w-20 text-left text-emerald-300":"w-20 text-left text-rose-300"}>{point.pnlUsd>=0?"+":""}${point.pnlUsd.toFixed(2)}</span></div>)}</div>:<p className="text-[10px] text-slate-500">پس از بستن معاملات فرضی، گزارش عملکرد اینجا نمایش داده می‌شود.</p>}
        </div>
      </> : <p className="text-[10px] text-amber-300">برای محاسبه گزارش، ابتدا سرمایه فرضی معتبر وارد کنید.</p>}
      <p className="mt-3 text-[9px] leading-5 text-slate-500">{performance?.disclaimer ?? "گزارش فقط برای معاملات شبیه‌سازی‌شده است."}</p>
    </section>
    <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
      <section className={panel}>
        <Heading title="MDAI · مرکز کنترل معاملات" desc="کنترل نشست شبیه‌سازی" right={<Tag tone={active?"good":"warn"}>{active?"SESSION ACTIVE":"SESSION IDLE"}</Tag>}/>
        <div className="grid gap-3 sm:grid-cols-3">{["دستی","نیمه‌خودکار","خودکار · Sandbox"].map(x=><button key={x} onClick={()=>{setMode(x);notify(`حالت ${x} انتخاب شد.`)}} className={cx("rounded-xl border p-3 text-xs font-semibold transition",mode===x?"border-cyan-400/50 bg-cyan-400/10 text-cyan-200":"border-slate-700 bg-[#091626] text-slate-400 hover:border-slate-500")}>{x}<span className="mt-2 block text-[9px] font-normal opacity-70">{x==="دستی"?"تصمیم و ثبت سفارش توسط اپراتور":x==="نیمه‌خودکار"?"پیشنهاد موتور با تأیید اپراتور":"گردش‌کار خودکار فقط در Sandbox"}</span></button>)}</div>
        <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-bold">هسته تصمیم‌گیری</div><p className="mt-1 text-[9px] text-slate-500">Pure TypeScript · بدون وابستگی به UI</p></div><Tag tone="good">MDAI ENGINE CONNECTED</Tag></div><div className="mt-3 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">تحلیل بازار</div><b className="mt-1 block text-xs">{latestDecision?.market.regime ?? "—"}</b></div><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">تصمیم</div><b className="mt-1 block text-xs">{latestDecision?.direction ?? "WAIT"}</b></div><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">صلاحیت</div><b className="mt-1 block text-xs">{latestDecision?formatStatus(latestDecision.status):"بدون تحلیل"}</b></div></div></div>
        <div className="mt-4 flex flex-wrap gap-2"><button onClick={launch} className="rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-5 py-3 text-[10px] font-bold text-white">{active?"Ⅱ توقف شبیه‌سازی":"▶ شروع شبیه‌سازی"}</button><button onClick={()=>{setHalted(true);setEnabled(false);setLogs(v=>["EMERGENCY STOP engaged by operator",...v].slice(0,10));notify("توقف اضطراری فعال شد؛ شبیه‌سازی متوقف است.")}} className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-5 py-3 text-[10px] font-bold text-rose-200">توقف اضطراری</button>{halted&&<button onClick={()=>{setHalted(false);notify("توقف اضطراری بازنشانی شد؛ برای ادامه دوباره شروع کنید.")}} className="rounded-xl border border-slate-600 px-4 py-3 text-[10px]">بازنشانی توقف</button>}</div>
        {halted&&<p className="mt-3 text-[10px] text-rose-300">قفل ایمنی فعال است.</p>}
      </section>
      <section className={panel}>
        <Heading title="Risk Management" desc="پارامترهای ورودی به Risk Engine" right={<Tag tone={canRun?"good":"bad"}>{canRun?"VALID POLICY":"INVALID POLICY"}</Tag>}/>
        <div className="grid grid-cols-2 gap-3"><Field label="سرمایه فرضی · USD"><input className={field} type="number" min="1" value={capital} onChange={e=>setCapital(e.target.value)}/></Field><Field label="ریسک هر معامله · ٪"><input className={field} type="number" min="0.1" max="2" step="0.1" value={risk} onChange={e=>setRisk(e.target.value)}/></Field><Field label="حداکثر معاملات هم‌زمان"><input className={field} type="number" min="1" max="10" value={maxTrades} onChange={e=>setMaxTrades(e.target.value)}/></Field><Field label="جفت‌ارز منتخب"><select className={field} value={pair} onChange={e=>setPair(e.target.value)}>{["BTC/USD","ETH/USD","EUR/USD","GBP/USD","XAU/USD","SOL/USD"].map(x=><option key={x}>{x}</option>)}</select></Field></div>
        <div className="mt-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="flex items-center justify-between text-[10px]"><span className="text-slate-400">ارزیابی فعلی سیاست ریسک</span><Tag tone={canRun?"good":"bad"}>{canRun?"معتبر":"نامعتبر"}</Tag></div><p className="mt-2 text-[9px] leading-5 text-slate-500">تمام مقادیر پیش از هر سفارش مجدداً در Risk Engine بررسی می‌شوند.</p></div>
      </section>
    </div>
    <section className={panel}>
      <Heading title="Trade Opportunity Inbox" desc="انتقال Snapshot و Decision کامل از Market Intelligence" right={<Tag tone={opportunity?"good":"warn"}>{opportunity?"OPPORTUNITY RECEIVED":"NO NEW ITEM"}</Tag>}/>
      {opportunity?<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-3"><div><div className="text-xs font-bold">{opportunity.pair} · {opportunity.decision.direction}</div><p className="mt-1 text-[10px] text-slate-400">{opportunity.rationale}</p><p className="mt-1 text-[9px] text-slate-500">Engine: {formatStatus(opportunity.decision.status)} · Score {opportunity.decision.score}/100 · {opportunity.decision.market.regime}</p></div><button onClick={acceptOpportunity} className="rounded-xl border border-cyan-400/30 px-4 py-2.5 text-[10px] text-cyan-200">دریافت Snapshot و تصمیم</button></div>:<p className="rounded-xl border border-dashed border-slate-700 p-5 text-center text-[10px] text-slate-500">ابتدا از Market Intelligence یک تحلیل آزمایشی ارسال کنید.</p>}
    </section>
    <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
      <section className={panel}>
        <Heading title="Order Management" desc="ثبت سفارش فقط پس از تأیید مجدد موتور"/>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="دارایی"><select className={field} value={pair} onChange={e=>setPair(e.target.value)}>{["BTC/USD","ETH/USD","SOL/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="جهت سفارش"><select className={field} value={orderSide} onChange={e=>setOrderSide(e.target.value)}><option value="BUY">BUY</option><option value="SELL">SELL</option><option value="WAIT">WAIT / عدم معامله</option></select></Field><Field label="ارزش فرضی سفارش · USD"><input className={field} type="number" min="1" value={notional} onChange={e=>setNotional(e.target.value)}/></Field><Field label="فاصله حد ضرر فرضی · ٪"><input className={field} type="number" min="0.1" max="100" step="0.1" value={stopDistance} onChange={e=>setStopDistance(e.target.value)}/></Field></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]"><Field label="قیمت خروج مصنوعی برای بستن معامله · فقط Demo"><input className={field} type="number" min="0.000001" step="any" value={syntheticExitPrice} onChange={e=>setSyntheticExitPrice(e.target.value)}/></Field><div className="flex flex-wrap items-end justify-between gap-2 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="text-[10px] text-slate-400">ریسک برآوردی: <b className="text-slate-100">${(Number(notional)*Number(stopDistance)/100||0).toFixed(2)}</b></div><button onClick={placeDemo} disabled={orderSide==="WAIT"} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold disabled:cursor-not-allowed disabled:opacity-40">＋ اعتبارسنجی و ایجاد سفارش</button></div></div>
        {liveAssessment&&<div className="mt-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">ارزیابی زنده موتور روی Snapshot واردشده</b><Tag tone={liveAssessment.status==="ELIGIBLE"?"good":liveAssessment.status==="INELIGIBLE"?"bad":"warn"}>{formatStatus(liveAssessment.status)}</Tag></div><p className="mt-2 text-[10px] text-slate-400">{liveAssessment.direction} · امتیاز {liveAssessment.score}/100 · {liveAssessment.market.trend} · {liveAssessment.market.volatility}</p></div>}
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-right text-[10px]"><thead className="text-slate-500"><tr className="border-b border-slate-800"><th className="pb-3">شناسه</th><th>دارایی</th><th>سمت</th><th>ارزش</th><th>وضعیت</th><th>قیمت / P&L</th><th>عملیات دمو</th></tr></thead><tbody>{ledger.orders.map(o=><tr key={o.id} className="border-b border-slate-800/70"><td className="py-3 font-mono text-slate-500">#{o.id.slice(-6)}</td><td>{o.symbol}</td><td className={o.direction==="BUY"?"text-emerald-300":"text-rose-300"}>{o.direction}</td><td>${o.notionalUsd.toFixed(2)}</td><td><Tag tone={o.status==="CLOSED"?"good":o.status==="CANCELLED"?"bad":"warn"}>{o.status}</Tag></td><td>{o.status==="CLOSED"?`$${(o.realizedPnlUsd??0).toFixed(2)}`:o.entryPrice===null?"—":`Entry $${o.entryPrice.toFixed(4)}`}</td><td><div className="flex flex-wrap gap-1">{o.status==="PENDING"&&<><button onClick={()=>{const r=fillDemoOrder(ledger,o.id,o.referencePrice);setLedger(r.state);notify(r.accepted?"سفارش با قیمت مصنوعی پر شد.":r.error??"خطا");}} className="rounded border border-cyan-500/30 px-2 py-1 text-cyan-200">Fill</button><button onClick={()=>{const r=cancelDemoOrder(ledger,o.id);setLedger(r.state);notify(r.accepted?"سفارش لغو شد.":r.error??"خطا");}} className="rounded border border-rose-500/30 px-2 py-1 text-rose-200">Cancel</button></>}{o.status==="FILLED"&&<button onClick={()=>{const r=closeDemoOrder(ledger,o.id,Number(syntheticExitPrice));setLedger(r.state);notify(r.accepted?`معامله بسته شد؛ P&L: $${(r.order?.realizedPnlUsd??0).toFixed(2)}`:r.error??"خطا");}} className="rounded border border-emerald-500/30 px-2 py-1 text-emerald-200">Close</button>}</div></td></tr>)}</tbody></table></div>
      </section>
      <section className={panel}><Heading title="MDAI Decision & Execution Log" desc="رویدادهای append-only؛ تاریخچه سفارش و تغییر وضعیت"/><div className="space-y-3">{[...ledger.events.slice().reverse().map(e=>e.message),...logs].slice(0,14).map((l,i)=><div key={i} className="flex gap-3 border-b border-slate-800 pb-3 last:border-0"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-cyan-400"/><span className="text-[10px] leading-5 text-slate-400">{l}</span></div>)}</div>{latestDecision&&<div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="mb-2 flex items-center justify-between"><b className="text-[10px]">Latest decision reasons</b><Tag tone="info">{latestDecision.requestId}</Tag></div><ul className="space-y-2">{latestDecision.reasons.slice(0,6).map((reason,i)=><li key={i} className="text-[9px] leading-5 text-slate-400">• [{reason.severity}] {reason.message}</li>)}</ul></div>}</section>
    </div>
    {toast&&<div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-400/30 bg-[#152a40] px-5 py-3 text-center text-[10px] text-cyan-50 shadow-2xl">{toast}</div>}
  </div>;
}

const timeframeMap: Record<string, Timeframe> = {
  "15m": "15m", "1H": "1h", "4H": "4h", "1D": "1d", "1W": "1w",
};
type Scenario = "bull" | "bear" | "balanced";

export function MarketIntelligence({ onSendOpportunity }: { onSendOpportunity:(o:MDAIOpportunity)=>void }) {
  const [pair,setPair]=useState("BTC/USD");
  const [timeframe,setTimeframe]=useState("1H");
  const [analysis,setAnalysis]=useState<AnalysisResult | null>(null);
  const [snapshot,setSnapshot]=useState<MarketSnapshot | null>(null);
  const [toast,setToast]=useState("");
  const [history,setHistory]=useState<string[]>([]);
  const [scenario,setScenario]=useState<Scenario>("balanced");
  const [replay,setReplay]=useState<ScenarioReplayReport | null>(null);
  const [replayError,setReplayError]=useState("");
  const [training,setTraining]=useState<SyntheticTrainingReport | null>(null);
  const [trainingError,setTrainingError]=useState("");
  const runTraining=()=>{
    try {
      const report=trainSyntheticMDAIModel(Date.now(),100);
      setTraining(report);
      setTrainingError("");
      notify(`مدل آزمایشی با ${report.datasetSize} نمونه مصنوعی آموزش و ارزیابی شد.`);
    } catch(error) {
      setTraining(null);
      setTrainingError(error instanceof Error?error.message:"Synthetic training failed.");
      notify("آموزش آزمایشی ناموفق بود.");
    }
  };
  const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(""),2800)};
  const runReplay=()=>{
    try {
      const report=runScenarioReplay(pair);
      setReplay(report);
      setReplayError("");
      notify(`آزمون سناریویی با ${report.scenariosRun} حالت مصنوعی کامل شد.`);
    } catch (error) {
      setReplay(null);
      setReplayError(error instanceof Error?error.message:"Scenario replay failed.");
      notify("اجرای آزمون سناریویی ناموفق بود.");
    }
  };
  const runAnalysis=()=>{
    const nextSnapshot=createSyntheticSnapshot(pair,timeframeMap[timeframe],scenario);
    const nextDecision=evaluateDecision({
      snapshot:nextSnapshot,
      riskPolicy:{capitalUsd:10000,maxRiskPct:1,maxConcurrentOrders:3,activeOrderCount:0},
      requestId:`market-${Date.now()}`,
    });
    setSnapshot(nextSnapshot);
    setAnalysis(nextDecision);
    setHistory(v=>[`${pair} · ${timeframe} · ${nextDecision.direction} · ${new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})}`,...v].slice(0,8));
    notify("تحلیل با اجرای واقعی هسته MDAI روی ۸۰ کندل کاملاً مصنوعی انجام شد.");
  };
  const send=()=>{
    if(!analysis||!snapshot)return notify("ابتدا تحلیل را اجرا کنید.");
    const opportunity:MDAIOpportunity={
      pair,timeframeLabel:timeframe,
      rationale:analysis.reasons.map(x=>x.message).slice(0,3).join(" · ") || "No qualifying conditions.",
      createdAt:new Date().toISOString(),snapshot,decision:analysis,
    };
    onSendOpportunity(opportunity);
    notify("Snapshot کامل و نتیجه موتور به Smart Trading ارسال شد.");
  };
  const invalidate=()=>{setAnalysis(null);setSnapshot(null)};
  const market=analysis?.market;
  const entry=analysis?.entry;
  const directionTone=analysis?.direction==="BUY"?"good":analysis?.direction==="SELL"?"bad":"warn";
  return <div className="space-y-5">
    <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs font-bold text-amber-200">Market Intelligence · موتور MDAI متصل</div><p className="mt-1 text-[10px] leading-5 text-slate-400">تمام داده‌ها کندل‌های Synthetic تولیدشده محلی هستند؛ هیچ قیمت زنده یا سیگنال بازار واقعی استفاده نمی‌شود.</p></div><Tag tone="warn">SYNTHETIC DATA ONLY</Tag></div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricBox label="نمونه‌های پایش" value="۸۰" note="کندل مصنوعی در هر تحلیل"/><MetricBox label="وضعیت تصمیم" value={analysis?formatStatus(analysis.status):"—"} note="خروجی Decision Engine" tone={analysis?.status==="ELIGIBLE"?"good":"warn"}/><MetricBox label="جهت موتور" value={analysis?.direction??"WAIT"} note="نتیجه ارزیابی" tone={directionTone}/><MetricBox label="امتیاز موتور" value={analysis?`${analysis.score}/100`:"—"} note="امتیاز قواعد Prototype" /></div>
    <section className={panel}><Heading title="تحلیل هوشمند بازار" desc="اجرای هسته مستقل MDAI روی داده آزمایشی" right={<Tag tone="good">ENGINE CONNECTED</Tag>}/><div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"><Field label="دارایی / جفت‌ارز"><select className={field} value={pair} onChange={e=>{setPair(e.target.value);invalidate()}}>{["BTC/USD","ETH/USD","SOL/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="تایم‌فریم"><select className={field} value={timeframe} onChange={e=>{setTimeframe(e.target.value);invalidate()}}>{["15m","1H","4H","1D","1W"].map(x=><option key={x}>{x}</option>)}</select></Field><button onClick={runAnalysis} className="self-end rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-5 py-3 text-[10px] font-bold text-white">اجرای تحلیل MDAI</button></div></section>
    <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
      <section className={panel}><Heading title="Market Regime & Trend" desc="خروجی محاسبه‌شده موتور از Snapshot"/><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">رژیم بازار</div><div className="mt-2 text-sm font-bold">{market?.regime??"در انتظار تحلیل"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">روند</div><div className="mt-2 text-sm font-bold">{market?.trend??"—"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">نوسان‌پذیری</div><div className="mt-2 text-sm font-bold">{market?.volatility??"—"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">مومنتوم</div><div className="mt-2 text-sm font-bold">{market?.momentumPct===null||market?.momentumPct===undefined?"—":`${market.momentumPct.toFixed(3)}٪`}</div></div></div><div className="mt-4"><div className="mb-2 flex justify-between text-[10px]"><span className="text-slate-400">امتیاز Qualification</span><b>{entry?.score??0}/100</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-blue-500 transition-all" style={{width:`${entry?.score??0}%`}}/></div></div></section>
      <section className={panel}><Heading title="Entry Qualification Engine" desc="دلایل و موانع استخراج‌شده از موتور"/><div className="mb-3 flex items-center justify-between"><span className="text-[10px] text-slate-400">وضعیت صلاحیت</span><Tag tone={entry?.status==="ELIGIBLE"?"good":"warn"}>{entry?formatStatus(entry.status):"در انتظار تحلیل"}</Tag></div><div className="space-y-2">{entry?.reasons.map((reason,i)=><div key={i} className="rounded-lg bg-[#091626] p-2 text-[9px] leading-5 text-emerald-200">✓ {reason}</div>)}{entry?.blockers.map((reason,i)=><div key={i} className="rounded-lg bg-amber-400/5 p-2 text-[9px] leading-5 text-amber-200">! {reason}</div>)}</div>{!entry&&<p className="text-[10px] text-slate-500">پس از اجرای تحلیل، دلایل و موانع اینجا نمایش داده می‌شوند.</p>}</section>
    </div>
    <section className={panel}><Heading title="Scenario Analysis" desc="انتخاب سناریوی مصنوعی برای آزمون مسیرهای موتور"/><div className="grid gap-3 md:grid-cols-3">{[{id:"bull" as Scenario,name:"سناریوی صعودی",desc:"کندل‌های صعودی ساختگی",tone:"good" as Tone},{id:"bear" as Scenario,name:"سناریوی نزولی",desc:"کندل‌های نزولی ساختگی",tone:"bad" as Tone},{id:"balanced" as Scenario,name:"سناریوی خنثی",desc:"کندل‌های بدون روند",tone:"warn" as Tone}].map(x=><button key={x.id} onClick={()=>{setScenario(x.id);invalidate()}} className={cx("rounded-xl border p-3 text-right",scenario===x.id?"border-cyan-400/50 bg-cyan-400/5":"border-slate-700 bg-[#091626]")}><div className="flex items-center justify-between"><b className="text-xs">{x.name}</b><Tag tone={x.tone}>{x.id===scenario?"انتخاب‌شده":"سناریو"}</Tag></div><p className="mt-2 text-[9px] text-slate-500">{x.desc}</p></button>)}</div><div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div><div className="text-xs font-bold">خروجی نهایی موتور</div><p className="mt-1 text-[10px] text-slate-400">{analysis?`${analysis.direction} · ${formatStatus(analysis.status)} · ${analysis.score}/100 · executionAllowed=false`:"برای مشاهده خروجی، تحلیل را اجرا کنید."}</p></div><button onClick={send} disabled={!analysis} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">ارسال Snapshot و تصمیم به Smart Trading</button></div></section>
    <section className={panel}>
      <Heading title="MDAI · Synthetic ML Training Lab" desc="آموزش طبقه‌بند آزمایشی با داده‌های ساختگی؛ مستقل از موتور تصمیم و Smart Trading" right={<Tag tone="warn">SYNTHETIC ML ONLY</Tag>}/>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div><b className="text-xs">آموزش و ارزیابی مدل طبقه‌بندی</b><p className="mt-1 text-[9px] text-slate-500">۳ کلاس · ۳ ویژگی · تفکیک مستقل Train / Validation / Test</p></div>
        <button onClick={runTraining} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white">اجرای آموزش آزمایشی</button>
      </div>
      {trainingError&&<p className="mt-3 text-[10px] text-rose-300">{trainingError}</p>}
      {training&&<>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricBox label="کل نمونه‌ها" value={String(training.datasetSize)} note="همگی Synthetic"/>
          <MetricBox label="Train" value={String(training.splitCounts.TRAIN)} note="برای یادگیری وزن‌ها"/>
          <MetricBox label="Validation" value={String(training.splitCounts.VALIDATION)} note={`دقت ${(training.metrics.validation.accuracy*100).toFixed(1)}٪`} tone="warn"/>
          <MetricBox label="Test مستقل" value={String(training.splitCounts.TEST)} note={`دقت ${(training.metrics.test.accuracy*100).toFixed(1)}٪`} tone="good"/>
        </div>
        <div className="mt-3 rounded-xl border border-slate-700 bg-[#091626] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">ارزیابی Test · خارج از داده آموزش</b><Tag tone="warn">NOT REAL-MARKET ACCURACY</Tag></div>
          <div className="mt-3 grid grid-cols-3 gap-2">{(["BEARISH","NEUTRAL","BULLISH"] as const).map(label=><div key={label} className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">{label}</div><b className="mt-1 block text-xs">{(training.metrics.test.byClass[label].accuracy*100).toFixed(1)}٪</b><span className="text-[8px] text-slate-500">{training.metrics.test.byClass[label].correct}/{training.metrics.test.byClass[label].total} درست</span></div>)}</div>
        </div>
        <p className="mt-3 text-[9px] leading-5 text-slate-500">{training.limitations.join(" ")}</p>
      </>}
    </section>
    <section className={panel}>
      <Heading title="Scenario Replay & Risk Profile Comparison" desc="آزمون ۹ نوع وضعیت مصنوعی روی ۵ تایم‌فریم؛ مقایسه کیفیت داده، تصمیم موتور و دو پروفایل ریسک" right={<Tag tone="warn">SYNTHETIC REPLAY</Tag>}/>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div><b className="text-xs">آزمون پایداری MDAI</b><p className="mt-1 text-[9px] text-slate-500">۹ وضعیت × ۵ تایم‌فریم = ۴۵ اجرا · داده‌ها کاملاً مصنوعی هستند</p></div>
        <button onClick={runReplay} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white">اجرای ۴۵ آزمون</button>
      </div>
      {replayError&&<p className="mt-3 text-[10px] text-rose-300">{replayError}</p>}
      {replay&&<>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricBox label="آزمون‌های اجراشده" value={String(replay.scenariosRun)} note="۹ وضعیت × ۵ تایم‌فریم"/>
          <MetricBox label="واجد شرایط · محافظه‌کارانه" value={String(replay.conservative.eligible)} note={`رد ریسک: ${replay.conservative.riskRejected}`} tone="warn"/>
          <MetricBox label="واجد شرایط · متوازن" value={String(replay.balanced.eligible)} note={`رد ریسک: ${replay.balanced.riskRejected}`} tone="good"/>
          <MetricBox label="تصمیم‌های WAIT" value={String(replay.balanced.wait)} note="داده ناکافی یا نبود شرایط ورود"/>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <MetricBox label="داده معتبر" value={String(replay.dataQuality.valid)} note="قابل تحلیل از نظر ساختار"/>
          <MetricBox label="داده ناکافی" value={String(replay.dataQuality.insufficient)} note="تعداد کندل کمتر از حداقل" tone="warn"/>
          <MetricBox label="داده نامعتبر" value={String(replay.dataQuality.invalid)} note="خطای ساختار OHLCV" tone="bad"/>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-right text-[10px]">
            <thead className="text-slate-500"><tr className="border-b border-slate-800"><th className="pb-3">سناریو</th><th>تایم‌فریم</th><th>کیفیت داده</th><th>تصمیم پایه</th><th>محافظه‌کارانه</th><th>متوازن</th></tr></thead>
            <tbody>{replay.rows.map((row,index)=><tr key={index} className="border-b border-slate-800/70">
              <td className="py-2.5">{formatReplayScenario(row.scenario)}</td>
              <td>{row.timeframe}</td>
              <td><Tag tone={row.dataQuality==="VALID"?"good":row.dataQuality==="INVALID"?"bad":"warn"}>{row.dataQuality==="VALID"?"معتبر":row.dataQuality==="INVALID"?"نامعتبر":"ناکافی"} · {row.sampleSize}</Tag></td>
              <td>{row.balanced.direction}</td>
              <td><Tag tone={row.conservative.status==="ELIGIBLE"?"good":row.conservative.status==="INELIGIBLE"?"bad":"warn"}>{row.conservative.status==="ELIGIBLE"?"مجاز":row.conservative.status==="INELIGIBLE"?"رد ریسک":"WAIT"}</Tag></td>
              <td><Tag tone={row.balanced.status==="ELIGIBLE"?"good":row.balanced.status==="INELIGIBLE"?"bad":"warn"}>{row.balanced.status==="ELIGIBLE"?"مجاز":row.balanced.status==="INELIGIBLE"?"رد ریسک":"WAIT"}</Tag></td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 text-[9px] leading-5 text-slate-500">{replay.disclaimer}</p>
      </>}
    </section>
    <div className="grid gap-5 xl:grid-cols-2"><section className={panel}><Heading title="Analysis Metadata" desc="جزئیات Snapshot ورودی"/><div className="space-y-2 text-[10px] text-slate-400"><p>Source: {snapshot?.source??"—"}</p><p>Samples: {snapshot?.candles.length??0}</p><p>Generated: {snapshot?new Date(snapshot.generatedAt).toLocaleString():"—"}</p><p>Request ID: {analysis?.requestId??"—"}</p><p>Execution permission: {analysis?.executionAllowed===false?"DISABLED":"—"}</p></div></section><section className={panel}><Heading title="Analysis History" desc="سوابق اجرای موتور در این نشست"/><div className="space-y-3">{history.length?history.map((h,i)=><div key={i} className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 last:border-0"><span className="text-[10px] text-slate-300">{h}</span><Tag tone="info">SYNTHETIC</Tag></div>):<p className="text-[10px] text-slate-500">هنوز تحلیلی اجرا نشده است.</p>}</div></section></div>
    {toast&&<div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-400/30 bg-[#152a40] px-5 py-3 text-center text-[10px] text-cyan-50 shadow-2xl">{toast}</div>}
  </div>;
}
