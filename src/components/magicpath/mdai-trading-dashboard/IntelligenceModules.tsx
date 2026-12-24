import React, { useEffect, useMemo, useRef, useState } from "react";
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
  runSyntheticMLBenchmark,
  registerSyntheticModels,
  activateSyntheticModel,
  readModelRegistry,
  getActiveSyntheticModel,
  exportModelRegistry,
  importModelRegistry,
  removeSyntheticModel,
  evaluateDecisionWithMLGate,
  runSyntheticModelValidation,
  runSyntheticWalkForwardValidation,
  readModelGovernance,
  appendModelGovernanceEvent,
  createBenchmarkGovernanceEvent,
  createValidationGovernanceEvent,
  createWalkForwardGovernanceEvent,
  summarizeModelGovernance,
  readModelLifecycle,
  summarizeModelLifecycle,
  transitionModelLifecycle,
  createSyntheticQualityEvidence,
  evaluateSyntheticQualityGate,
  recordModelQualityGate,
  readModelDriftHistory,
  recordSyntheticDriftObservation,
  summarizeModelDrift,
  createDecisionTrace,
  appendDecisionTrace,
  appendDecisionTraces,
  getLatestModelComparisonTraces,
  readDecisionTraces,
  summarizeDecisionHealth,
  compareDecisionTraces,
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
  MLTrainingComparison,
  MLModel,
  MLDecisionGateResult,
  SyntheticModelValidationReport,
  SyntheticWalkForwardReport,
  ModelGovernanceRecord,
  ModelLifecycleRecord,
  QualityGateResult,
  ModelDriftHistory,
  SyntheticDriftAssessment,
  DecisionTrace,
} from "../../../lib/mdai";

type Tone = "good" | "warn" | "bad" | "info";
const cx = (...v: string[]) => v.filter(Boolean).join(" ");
function readSaved<T>(key: string, fallback: T): T {
  try { const raw = window.localStorage.getItem(`avenor:${key}`); return raw ? JSON.parse(raw) as T : fallback; }
  catch { return fallback; }
}
const panel = "min-w-0 w-full rounded-2xl border border-slate-700/70 bg-[#101d30]/90 p-4 shadow-[0_14px_40px_rgba(0,0,0,.14)] sm:p-5";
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

  return <div className="min-w-0 w-full space-y-5">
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
  const [benchmark,setBenchmark]=useState<MLTrainingComparison | null>(null);
  const [trainingError,setTrainingError]=useState("");
  const [validationReport,setValidationReport]=useState<SyntheticModelValidationReport | null>(null);
  const [validationError,setValidationError]=useState("");
  const [walkForwardReport,setWalkForwardReport]=useState<SyntheticWalkForwardReport | null>(null);
  const [walkForwardError,setWalkForwardError]=useState("");
  const [governance,setGovernance]=useState<ModelGovernanceRecord>(()=>typeof window!=="undefined"?readModelGovernance(window.localStorage):{schemaVersion:1,updatedAt:0,events:[]});
  const governanceSummary=useMemo(()=>summarizeModelGovernance(governance),[governance]);
  const [lifecycle,setLifecycle]=useState<ModelLifecycleRecord>(()=>typeof window!=="undefined"?readModelLifecycle(window.localStorage):{schemaVersion:1,updatedAt:0,entries:[],events:[]});
  const lifecycleSummary=useMemo(()=>summarizeModelLifecycle(lifecycle),[lifecycle]);
  const [qualityGate,setQualityGate]=useState<QualityGateResult|null>(()=>{const selected=typeof window!=="undefined"?getActiveSyntheticModel(window.localStorage):null;return lifecycle.entries.find((entry)=>entry.modelId===selected?.id)?.latestQualityGate??null;});
  const [driftHistory,setDriftHistory]=useState<ModelDriftHistory>(()=>typeof window!=="undefined"?readModelDriftHistory(window.localStorage):{schemaVersion:1,updatedAt:0,observations:[],assessments:[]});
  const driftSummary=useMemo(()=>summarizeModelDrift(driftHistory),[driftHistory]);
  const [latestDrift,setLatestDrift]=useState<SyntheticDriftAssessment|null>(()=>{const selected=typeof window!=="undefined"?getActiveSyntheticModel(window.localStorage):null;return driftHistory.assessments.filter((item)=>item.modelId===selected?.id).at(-1)??null;});
  const [registry,setRegistry]=useState(()=>typeof window!=="undefined"?readModelRegistry(window.localStorage):{schemaVersion:1 as const,updatedAt:0,activeModelId:null,models:[] as MLModel[]});
  const [activeModel,setActiveModel]=useState<MLModel | null>(()=>typeof window!=="undefined"?getActiveSyntheticModel(window.localStorage):null);
  const registryFileInput=useRef<HTMLInputElement>(null);
  const [mlGateEnabled,setMlGateEnabled]=useState(false);
  const [mlGateResult,setMlGateResult]=useState<MLDecisionGateResult | null>(null);
  const [decisionTraces,setDecisionTraces]=useState<DecisionTrace[]>(()=>typeof window!=="undefined"?readDecisionTraces(window.localStorage):[]);
  const [selectedTraceId,setSelectedTraceId]=useState<string | null>(null);
  const [comparisonBatch,setComparisonBatch]=useState<DecisionTrace[]>(()=>typeof window!=="undefined"?getLatestModelComparisonTraces(readDecisionTraces(window.localStorage)):[]);
  const decisionHealth=useMemo(()=>summarizeDecisionHealth(decisionTraces),[decisionTraces]);
  const selectedTrace=useMemo(()=>decisionTraces.find(trace=>trace.traceId===selectedTraceId)??decisionTraces.at(-1)??null,[decisionTraces,selectedTraceId]);
  const traceComparison=useMemo(()=>{
    if(decisionTraces.length<2)return null;
    const latest=decisionTraces.at(-1)!;
    const reference=selectedTrace&&selectedTrace.traceId!==latest.traceId?selectedTrace:decisionTraces.at(-2)!;
    return compareDecisionTraces(reference,latest);
  },[decisionTraces,selectedTrace]);
  const runTraining=()=>{
    try {
      const report=runSyntheticMLBenchmark(Date.now(),100);
      setBenchmark(report);
      setGovernance(appendModelGovernanceEvent(window.localStorage,createBenchmarkGovernanceEvent(report)));
      setTrainingError("");
      const nextRegistry=registerSyntheticModels(window.localStorage,report.evaluations.map(evaluation=>evaluation.model),report.selectedModelId);
      setRegistry(nextRegistry);
      let nextLifecycle=readModelLifecycle(window.localStorage);
      for(const model of report.evaluations.map((evaluation)=>evaluation.model)){
        nextLifecycle=transitionModelLifecycle(window.localStorage,model,"BENCHMARK");
      }
      setLifecycle(nextLifecycle);
      setQualityGate(null);
      const selected=nextRegistry.models.find((model)=>model.id===report.selectedModelId)??null;
      setActiveModel(selected);
      setQualityGate(lifecycle.entries.find((entry)=>entry.modelId===modelId)?.latestQualityGate??null);
      setLatestDrift(driftHistory.assessments.filter((item)=>item.modelId===modelId).at(-1)??null);
      setValidationReport(selected?runSyntheticModelValidation(selected,Date.now(),100):null);
      setValidationError("");
      setMlGateEnabled(false);
      setMlGateResult(null);
      notify(`۲ مدل با ${report.datasetSize} نمونه مصنوعی مقایسه شدند؛ مدل منتخب در Registry ثبت شد.`);
    } catch(error) {
      setTrainingError(error instanceof Error?error.message:"Synthetic ML benchmark failed.");
      setValidationReport(null);
      notify("آموزش و مقایسه مدل‌ها ناموفق بود.");
    }
  };
  const runValidation=()=>{
    if(!activeModel)return notify("ابتدا یک مدل مصنوعی را فعال کنید.");
    try {
      const report=runSyntheticModelValidation(activeModel,Date.now(),100);
      setValidationReport(report);
      const driftResult=recordSyntheticDriftObservation(window.localStorage,report);
      setDriftHistory(driftResult.history);
      setLatestDrift(driftResult.assessment);
      setGovernance(appendModelGovernanceEvent(window.localStorage,createValidationGovernanceEvent(report)));
      setValidationError("");
      notify("Calibration و آزمون Drift مصنوعی کامل شد.");
    } catch(error) {
      setValidationError(error instanceof Error?error.message:"Model validation failed.");
    }
  };
  const runWalkForward=()=>{
    try {
      const report=runSyntheticWalkForwardValidation(Date.now(),150);
      setWalkForwardReport(report);
      setGovernance(appendModelGovernanceEvent(window.localStorage,createWalkForwardGovernanceEvent(report)));
      setWalkForwardError("");
      notify("Walk-Forward با چهار پنجره زمانی مصنوعی کامل شد.");
    } catch(error) {
      setWalkForwardError(error instanceof Error?error.message:"Walk-forward validation failed.");
    }
  };
  const runQualityGate=()=>{
    if(!activeModel||!benchmark||!validationReport||!walkForwardReport){
      return notify("برای Quality Gate باید Benchmark، Calibration/Drift و Walk-Forward مدل منتخب اجرا شده باشند.");
    }
    try{
      const evidence=createSyntheticQualityEvidence(activeModel,benchmark,validationReport,walkForwardReport);
      const result=evaluateSyntheticQualityGate(activeModel,evidence);
      setQualityGate(result);
      setLifecycle(recordModelQualityGate(window.localStorage,activeModel,result));
      notify(result.passed?"Quality Gate مصنوعی با موفقیت عبور کرد؛ این تأیید بازار واقعی نیست.":"Quality Gate مصنوعی رد شد؛ موارد ناموفق را بررسی کنید.");
    }catch(error){notify(error instanceof Error?error.message:"Synthetic quality gate failed.");}
  };
  const submitModelForReview=(model:MLModel)=>{
    try{setLifecycle(transitionModelLifecycle(window.localStorage,model,"SUBMIT_REVIEW"));notify("نسخه برای بازبینی داخلی ثبت شد.");}
    catch(error){notify(error instanceof Error?error.message:"Lifecycle transition failed.");}
  };
  const approveSyntheticGate=(model:MLModel)=>{
    try{
      if(!qualityGate||qualityGate.modelId!==model.id||!qualityGate.passed)throw new Error("ابتدا Quality Gate موفق همین نسخه را اجرا کنید.");
      setLifecycle(transitionModelLifecycle(window.localStorage,model,"PASS",qualityGate));
      notify("نسخه فقط از گیت کیفیت مصنوعی عبور کرد؛ مجوز استفاده واقعی صادر نشده است.");
    }catch(error){notify(error instanceof Error?error.message:"Lifecycle approval failed.");}
  };
  const disableLifecycleModel=(model:MLModel)=>{
    try{setLifecycle(transitionModelLifecycle(window.localStorage,model,"DISABLE"));notify("نسخه در Lifecycle غیرفعال شد.");}
    catch(error){notify(error instanceof Error?error.message:"Lifecycle transition failed.");}
  };
  const selectRegisteredModel=(modelId:string)=>{
    try {
      const next=activateSyntheticModel(window.localStorage,modelId);
      setRegistry(next);
      const selected=next.models.find((model)=>model.id===modelId)??null;
      setActiveModel(selected);
      setValidationReport(selected?runSyntheticModelValidation(selected,Date.now(),100):null);
      setValidationError("");
      setMlGateResult(null);
      notify("نسخه مدل فعال تغییر کرد؛ برای اعمال آن تحلیل را دوباره اجرا کنید.");
    } catch(error) { notify(error instanceof Error?error.message:"Model activation failed."); }
  };
  const exportRegistry=()=>{
    try {
      const blob=new Blob([exportModelRegistry(window.localStorage)],{type:"application/json"});
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement("a");
      anchor.href=url;
      anchor.download=`avenor-mdai-registry-${new Date().toISOString().slice(0,10)}.json`;
      anchor.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
      notify("نسخه پشتیبان Registry دانلود شد.");
    } catch(error) { notify(error instanceof Error?error.message:"Registry export failed."); }
  };
  const importRegistry=async(file?:File)=>{
    if(!file)return;
    try {
      const next=importModelRegistry(window.localStorage,await file.text(),"merge");
      setRegistry(next);
      const selected=next.models.find(model=>model.id===next.activeModelId)??null;
      setActiveModel(selected);
      setValidationReport(null);
      setValidationError("");
      setMlGateEnabled(false);
      setMlGateResult(null);
      notify(`${next.models.length} نسخه مدل پس از اعتبارسنجی در Registry قرار گرفت.`);
    } catch(error) { notify(error instanceof Error?error.message:"Registry import failed."); }
    finally { if(registryFileInput.current)registryFileInput.current.value=""; }
  };
  const deleteRegisteredModel=(modelId:string)=>{
    try {
      const next=removeSyntheticModel(window.localStorage,modelId);
      setRegistry(next);
      const selected=next.models.find(model=>model.id===next.activeModelId)??null;
      setActiveModel(selected);
      setValidationReport(null);
      setMlGateEnabled(false);
      setMlGateResult(null);
      notify("نسخه مدل حذف شد؛ مدل فعال دوباره تعیین شد.");
    } catch(error) { notify(error instanceof Error?error.message:"Model removal failed."); }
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
    const startedAt=performance.now();
    const createdAt=Date.now();
    const nextSnapshot=createSyntheticSnapshot(pair,timeframeMap[timeframe],scenario,createdAt);
    const request={
      snapshot:nextSnapshot,
      riskPolicy:{capitalUsd:10000,maxRiskPct:1,maxConcurrentOrders:3,activeOrderCount:0},
      requestId:`market-${createdAt.toString(36)}`,
      now:createdAt,
    };
    const baseDecision=evaluateDecision(request);
    let nextDecision:AnalysisResult;
    let nextGate:MLDecisionGateResult | null=null;
    if(mlGateEnabled&&activeModel){
      nextGate=evaluateDecisionWithMLGate(request,activeModel,0.55);
      setMlGateResult(nextGate);
      nextDecision=nextGate.decision;
    } else {
      setMlGateResult(null);
      nextDecision=baseDecision;
    }
    setSnapshot(nextSnapshot);
    setAnalysis(nextDecision);
    try {
      const trace=createDecisionTrace({
        snapshot:nextSnapshot,decision:nextDecision,baseDecision,
        mlGate:nextGate,model:nextGate&&activeModel?activeModel:null,
        durationMs:performance.now()-startedAt,createdAt,
      });
      const nextTraces=appendDecisionTrace(window.localStorage,trace);
      setDecisionTraces(nextTraces);
      setSelectedTraceId(trace.traceId);
    } catch(error) {
      notify(error instanceof Error?`تحلیل انجام شد اما ثبت Trace ناموفق بود: ${error.message}`:"تحلیل انجام شد اما ثبت Trace ناموفق بود.");
    }
    setHistory(v=>[`${pair} · ${timeframe} · ${nextDecision.direction} · ${new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})}`,...v].slice(0,8));
    notify(mlGateEnabled&&activeModel?"تحلیل و ثبت زنجیره تصمیم مصنوعی با فیلتر ML انجام شد.":"تحلیل و ثبت زنجیره تصمیم MDAI روی ۸۰ کندل مصنوعی انجام شد.");
  };
  const runVersionComparison=()=>{
    if(!snapshot||snapshot.source!=="SYNTHETIC")return notify("ابتدا یک Snapshot مصنوعی تولید کنید.");
    if(registry.models.length<2)return notify("برای مقایسه، حداقل دو نسخه مدل در Registry لازم است.");
    try {
      const createdAt=Date.now();
      const riskPolicy={capitalUsd:10000,maxRiskPct:1,maxConcurrentOrders:3,activeOrderCount:0};
      const baseDecision=evaluateDecision({snapshot,riskPolicy,requestId:"compare-base-"+createdAt.toString(36),now:createdAt});
      const comparisonTraces:DecisionTrace[]=registry.models.map((model,index)=>{
        const modelStarted=performance.now();
        const request={snapshot,riskPolicy,requestId:"model-compare-"+createdAt.toString(36)+"-"+index,now:createdAt};
        const gated=evaluateDecisionWithMLGate(request,model,0.55);
        return createDecisionTrace({
          snapshot,decision:gated.decision,baseDecision,mlGate:gated,model,
          durationMs:performance.now()-modelStarted,createdAt:createdAt+index,
        });
      });
      const nextTraces=appendDecisionTraces(window.localStorage,comparisonTraces);
      setDecisionTraces(nextTraces);
      setComparisonBatch(comparisonTraces);
      setSelectedTraceId(comparisonTraces[Math.max(0,comparisonTraces.length-2)].traceId);
      notify("مقایسه "+comparisonTraces.length+" نسخه روی Snapshot یکسان به‌صورت یکجا ثبت شد.");
    } catch(error) {
      notify(error instanceof Error?error.message:"Model version comparison failed.");
    }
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
  const invalidate=()=>{setAnalysis(null);setSnapshot(null);setMlGateResult(null)};
  const market=analysis?.market;
  const entry=analysis?.entry;
  const directionTone=analysis?.direction==="BUY"?"good":analysis?.direction==="SELL"?"bad":"warn";
  return <div className="min-w-0 w-full space-y-5">
    <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs font-bold text-amber-200">Market Intelligence · موتور MDAI متصل</div><p className="mt-1 text-[10px] leading-5 text-slate-400">تمام داده‌ها کندل‌های Synthetic تولیدشده محلی هستند؛ هیچ قیمت زنده یا سیگنال بازار واقعی استفاده نمی‌شود.</p></div><Tag tone="warn">SYNTHETIC DATA ONLY</Tag></div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricBox label="نمونه‌های پایش" value="۸۰" note="کندل مصنوعی در هر تحلیل"/><MetricBox label="وضعیت تصمیم" value={analysis?formatStatus(analysis.status):"—"} note="خروجی Decision Engine" tone={analysis?.status==="ELIGIBLE"?"good":"warn"}/><MetricBox label="جهت موتور" value={analysis?.direction??"WAIT"} note="نتیجه ارزیابی" tone={directionTone}/><MetricBox label="امتیاز موتور" value={analysis?`${analysis.score}/100`:"—"} note="امتیاز قواعد Prototype" /></div>
    <section className={panel}><Heading title="تحلیل هوشمند بازار" desc="اجرای هسته مستقل MDAI روی داده آزمایشی" right={<Tag tone="good">ENGINE CONNECTED</Tag>}/><div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"><Field label="دارایی / جفت‌ارز"><select className={field} value={pair} onChange={e=>{setPair(e.target.value);invalidate()}}>{["BTC/USD","ETH/USD","SOL/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="تایم‌فریم"><select className={field} value={timeframe} onChange={e=>{setTimeframe(e.target.value);invalidate()}}>{["15m","1H","4H","1D","1W"].map(x=><option key={x}>{x}</option>)}</select></Field><button onClick={runAnalysis} className="self-end rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-5 py-3 text-[10px] font-bold text-white">اجرای تحلیل MDAI</button></div></section>
    <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
      <section className={panel}><Heading title="Market Regime & Trend" desc="خروجی محاسبه‌شده موتور از Snapshot"/><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">رژیم بازار</div><div className="mt-2 text-sm font-bold">{market?.regime??"در انتظار تحلیل"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">روند</div><div className="mt-2 text-sm font-bold">{market?.trend??"—"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">نوسان‌پذیری</div><div className="mt-2 text-sm font-bold">{market?.volatility??"—"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">مومنتوم</div><div className="mt-2 text-sm font-bold">{market?.momentumPct===null||market?.momentumPct===undefined?"—":`${market.momentumPct.toFixed(3)}٪`}</div></div></div><div className="mt-4"><div className="mb-2 flex justify-between text-[10px]"><span className="text-slate-400">امتیاز Qualification</span><b>{entry?.score??0}/100</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-blue-500 transition-all" style={{width:`${entry?.score??0}%`}}/></div></div></section>
      <section className={panel}><Heading title="Entry Qualification Engine" desc="دلایل و موانع استخراج‌شده از موتور"/><div className="mb-3 flex items-center justify-between"><span className="text-[10px] text-slate-400">وضعیت صلاحیت</span><Tag tone={entry?.status==="ELIGIBLE"?"good":"warn"}>{entry?formatStatus(entry.status):"در انتظار تحلیل"}</Tag></div><div className="space-y-2">{entry?.reasons.map((reason,i)=><div key={i} className="rounded-lg bg-[#091626] p-2 text-[9px] leading-5 text-emerald-200">✓ {reason}</div>)}{entry?.blockers.map((reason,i)=><div key={i} className="rounded-lg bg-amber-400/5 p-2 text-[9px] leading-5 text-amber-200">! {reason}</div>)}</div>{!entry&&<p className="text-[10px] text-slate-500">پس از اجرای تحلیل، دلایل و موانع اینجا نمایش داده می‌شوند.</p>}</section>
    </div>
    <section className={panel}>
      <Heading title="MDAI Decision Observability" desc="ردیابی مرحله‌به‌مرحله تصمیم‌ها، مقایسه خروجی‌ها و سلامت داده‌های ثبت‌شده" right={<div className="flex flex-wrap gap-2"><Tag tone="warn">SYNTHETIC ONLY</Tag><button disabled={!snapshot||registry.models.length<2} onClick={runVersionComparison} className="rounded-lg border border-violet-500/30 px-3 py-1.5 text-[9px] text-violet-200 disabled:opacity-40">مقایسه نسخه‌ها روی Snapshot فعلی</button><button disabled={!decisionTraces.length} onClick={()=>{const blob=new Blob([JSON.stringify({format:"AVENOR_MDAI_DECISION_TRACES",schemaVersion:1,exportedAt:Date.now(),traces:decisionTraces},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`avenor-mdai-decision-traces-${new Date().toISOString().slice(0,10)}.json`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}} className="rounded-lg border border-cyan-500/30 px-3 py-1.5 text-[9px] text-cyan-200 disabled:opacity-40">خروجی Trace JSON</button></div>}/>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MetricBox label="تصمیم‌های ثبت‌شده" value={String(decisionHealth.total)} note="حداکثر ۱۰۰ Trace در این مرورگر"/>
        <MetricBox label="واجد شرایط" value={String(decisionHealth.eligible)} note="خروجی ELIGIBLE" tone="good"/>
        <MetricBox label="WAIT / ردشده" value={String(decisionHealth.waiting+decisionHealth.rejected)} note={`${decisionHealth.waiting} انتظار · ${decisionHealth.rejected} رد`} tone="warn"/>
        <MetricBox label="میانگین زمان" value={`${decisionHealth.averageDurationMs.toFixed(2)} ms`} note="مدت اجرای محلی ثبت‌شده"/>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Tag tone={decisionHealth.syntheticOnly?"good":"bad"}>{decisionHealth.syntheticOnly?"SYNTHETIC PROVENANCE OK":"PROVENANCE CHECK"}</Tag>
        <Tag tone={decisionHealth.dataWarnings?"warn":"good"}>Data warnings: {decisionHealth.dataWarnings}</Tag>
        <Tag tone={decisionHealth.blockerCount?"warn":"good"}>Blockers: {decisionHealth.blockerCount}</Tag>
        <Tag>ML-assisted: {decisionHealth.mlAssisted}</Tag>
        <Tag>Storage: local · max 100</Tag>
      </div>
      {comparisonBatch.length>0&&<div className="mt-4 overflow-x-auto rounded-xl border border-violet-500/20 bg-[#091626] p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">گزارش مقایسه نسخه‌ها روی ورودی یکسان</b><Tag tone="info">{comparisonBatch.length} مدل · یک Snapshot</Tag></div>
        <table className="w-full min-w-[560px] text-right text-[9px]">
          <thead className="text-slate-500"><tr><th className="p-2">مدل / نسخه</th><th>پیش‌بینی ML</th><th>اعتماد</th><th>Gate</th><th>تصمیم نهایی</th><th>زمان</th></tr></thead>
          <tbody>{comparisonBatch.map(trace=><tr key={trace.traceId} className="border-t border-slate-800">
            <td className="p-2">{trace.ml?.algorithm} · v{trace.ml?.version}</td>
            <td>{trace.ml?.label}</td><td>{((trace.ml?.confidence??0)*100).toFixed(1)}٪</td>
            <td>{trace.ml?.gate}</td><td>{trace.finalDecision.direction} / {trace.finalDecision.status}</td><td>{trace.durationMs.toFixed(2)} ms</td>
          </tr>)}</tbody>
        </table>
        <p className="mt-2 text-[8px] text-slate-500">تمام مدل‌ها با همان Snapshot و همان تصمیم پایه ارزیابی شده‌اند؛ زمان ثبت Trace متفاوت است و هیچ سفارش Demo ایجاد نمی‌شود.</p>
      </div>}
      {traceComparison&&<div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">مقایسه Trace انتخاب‌شده با آخرین Trace</b><Tag tone={traceComparison.sameInput?"good":"info"}>{traceComparison.sameInput?"ورودی یکسان":"ورودی متفاوت"}</Tag></div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[9px] text-slate-500">تغییر جهت</span><b className="mt-1 block text-xs">{traceComparison.directionChanged?"بله":"خیر"}</b></div>
          <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[9px] text-slate-500">تغییر وضعیت</span><b className="mt-1 block text-xs">{traceComparison.statusChanged?"بله":"خیر"}</b></div>
          <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[9px] text-slate-500">تغییر امتیاز</span><b className="mt-1 block text-xs" dir="ltr">{traceComparison.scoreDelta>0?"+":""}{traceComparison.scoreDelta}</b></div>
          <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[9px] text-slate-500">تغییر اعتماد</span><b className="mt-1 block text-xs" dir="ltr">{traceComparison.confidenceDelta>0?"+":""}{traceComparison.confidenceDelta}</b></div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-[8px] text-slate-400"><span>مدل مبنا: {traceComparison.leftModelLabel??"بدون ML"}</span><span>مدل مقایسه: {traceComparison.rightModelLabel??"بدون ML"}</span><Tag tone={traceComparison.modelChanged?"info":"warn"}>{traceComparison.modelChanged?"نسخه/مدل متفاوت":"مدل یکسان"}</Tag></div><p className="mt-2 text-[9px] text-slate-500">کدهای دلیل تغییرکرده: {traceComparison.changedReasonCodes.length?traceComparison.changedReasonCodes.join(" · "):"بدون تغییر"}</p>
      </div>}
      <div className="mt-4 grid gap-3 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="min-w-0 rounded-xl border border-slate-700 bg-[#091626] p-3">
          <div className="mb-3 flex items-center justify-between"><b className="text-[10px]">Decision Trace History</b><Tag>{decisionTraces.length}/100</Tag></div>
          <div className="max-h-[330px] space-y-2 overflow-y-auto">
            {decisionTraces.length?decisionTraces.slice().reverse().map(trace=><button key={trace.traceId} onClick={()=>setSelectedTraceId(trace.traceId)} className={cx("w-full rounded-lg border p-2 text-right",selectedTrace?.traceId===trace.traceId?"border-cyan-400/50 bg-cyan-400/5":"border-slate-800 bg-slate-800/30")}>
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">{trace.symbol} · {trace.timeframe}</b><Tag tone={trace.finalDecision.status==="ELIGIBLE"?"good":trace.finalDecision.status==="INELIGIBLE"?"bad":"warn"}>{trace.finalDecision.direction} / {trace.finalDecision.status}</Tag></div>
              <div className="mt-1 flex flex-wrap justify-between gap-2 text-[8px] text-slate-500"><span>{new Date(trace.createdAt).toLocaleString()}</span><span>{trace.durationMs.toFixed(2)} ms · {trace.sampleCount} samples</span></div>
            </button>):<p className="py-6 text-center text-[9px] text-slate-500">هنوز Trace ثبت نشده است. یک تحلیل MDAI اجرا کنید.</p>}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-700 bg-[#091626] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">Decision Explainability · جزئیات مسیر</b>{selectedTrace&&<Tag tone="info">{selectedTrace.requestId}</Tag>}</div>
          {selectedTrace?<>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[8px] text-slate-500">Base</span><b className="mt-1 block text-xs">{selectedTrace.baseDecision.direction}</b></div>
              <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[8px] text-slate-500">Final</span><b className="mt-1 block text-xs">{selectedTrace.finalDecision.direction}</b></div>
              <div className="rounded-lg bg-slate-800/60 p-2"><span className="text-[8px] text-slate-500">Fingerprint</span><b className="mt-1 block font-mono text-[10px]">{selectedTrace.snapshotFingerprint}</b></div>
            </div>
            {selectedTrace.ml&&<div className="mt-2 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-2 text-[9px]"><b>{selectedTrace.ml.algorithm} v{selectedTrace.ml.version}</b><span className="mx-2 text-slate-500">·</span>Gate: {selectedTrace.ml.gate}<span className="mx-2 text-slate-500">·</span>Prediction: {selectedTrace.ml.label} ({(selectedTrace.ml.confidence*100).toFixed(1)}٪)</div>}
            <div className="mt-3 space-y-2">
              {selectedTrace.stages.map(stage=><div key={stage.id} className="rounded-lg border border-slate-800 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[9px]">{stage.id.replaceAll("_"," ")}</b><Tag tone={stage.status==="PASS"?"good":stage.status==="BLOCK"?"bad":"warn"}>{stage.status}</Tag></div>
                <p className="mt-1 text-[9px] leading-5 text-slate-300">{stage.summary}</p>
                {stage.details.length>0&&<ul className="mt-1 space-y-1">{stage.details.map((detail,index)=><li key={index} className="break-words text-[8px] leading-4 text-slate-500">• {detail}</li>)}</ul>}
              </div>)}
            </div>
          </>:<p className="py-6 text-center text-[9px] text-slate-500">برای مشاهده جزئیات، یک Trace را انتخاب کنید.</p>}
        </div>
      </div>
      <p className="mt-3 text-[8px] leading-5 text-slate-500">این داشبورد کیفیت ثبت، منشأ داده، زمان اجرا و دلایل داخلی تصمیم را پایش می‌کند؛ شمارش تصمیم‌های واجد شرایط یا WAIT به‌معنای سنجش سودآوری یا اعتبار پیش‌بینی بازار نیست. تمام داده‌ها مصنوعی و اجرای واقعی غیرفعال است.</p>
    </section>
    <section className={panel}><Heading title="Scenario Analysis" desc="انتخاب سناریوی مصنوعی برای آزمون مسیرهای موتور"/><div className="grid gap-3 md:grid-cols-3">{[{id:"bull" as Scenario,name:"سناریوی صعودی",desc:"کندل‌های صعودی ساختگی",tone:"good" as Tone},{id:"bear" as Scenario,name:"سناریوی نزولی",desc:"کندل‌های نزولی ساختگی",tone:"bad" as Tone},{id:"balanced" as Scenario,name:"سناریوی خنثی",desc:"کندل‌های بدون روند",tone:"warn" as Tone}].map(x=><button key={x.id} onClick={()=>{setScenario(x.id);invalidate()}} className={cx("rounded-xl border p-3 text-right",scenario===x.id?"border-cyan-400/50 bg-cyan-400/5":"border-slate-700 bg-[#091626]")}><div className="flex items-center justify-between"><b className="text-xs">{x.name}</b><Tag tone={x.tone}>{x.id===scenario?"انتخاب‌شده":"سناریو"}</Tag></div><p className="mt-2 text-[9px] text-slate-500">{x.desc}</p></button>)}</div><div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div><div className="text-xs font-bold">خروجی نهایی موتور</div><p className="mt-1 text-[10px] text-slate-400">{analysis?`${analysis.direction} · ${formatStatus(analysis.status)} · ${analysis.score}/100 · executionAllowed=false`:"برای مشاهده خروجی، تحلیل را اجرا کنید."}</p></div><button onClick={send} disabled={!analysis} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">ارسال Snapshot و تصمیم به Smart Trading</button></div></section>
    <section className={panel}>
      <Heading title="MDAI · ML Benchmark & Model Registry" desc="۸ ویژگی مهندسی‌شده · مقایسه دو الگوریتم · گزارش خطا · نسخه‌بندی مدل‌ها" right={<Tag tone="warn">SYNTHETIC ML ONLY</Tag>}/>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div><b className="text-xs">آموزش و مقایسه مدل‌ها</b><p className="mt-1 text-[9px] text-slate-500">Softmax Classifier در برابر Nearest Centroid · ۳۰۰ نمونه مصنوعی</p></div>
        <button onClick={runTraining} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white">اجرای Benchmark و ثبت نسخه‌ها</button>
      </div>
      {trainingError&&<p className="mt-3 text-[10px] text-rose-300">{trainingError}</p>}
      {benchmark&&<>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricBox label="کل نمونه‌ها" value={String(benchmark.datasetSize)} note="فقط Synthetic"/>
          <MetricBox label="Train" value={String(benchmark.splitCounts.TRAIN)} note="یادگیری پارامترها"/>
          <MetricBox label="Validation" value={String(benchmark.splitCounts.VALIDATION)} note="انتخاب مدل بر اساس Macro-F1"/>
          <MetricBox label="Test مستقل" value={String(benchmark.splitCounts.TEST)} note="ارزیابی نهایی"/>
        </div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-700">
          <table className="w-full min-w-[620px] text-right text-[10px]">
            <thead className="bg-[#091626] text-slate-500"><tr><th className="p-3">مدل</th><th>Validation Macro-F1</th><th>Test Accuracy</th><th>Test Macro-F1</th><th>خطاها</th><th>وضعیت</th></tr></thead>
            <tbody>{benchmark.evaluations.map((item)=><tr key={item.model.id} className="border-t border-slate-800"><td className="p-3 font-semibold">{item.model.algorithm}</td><td>{(item.validation.macroF1*100).toFixed(1)}٪</td><td>{(item.test.accuracy*100).toFixed(1)}٪</td><td>{(item.test.macroF1*100).toFixed(1)}٪</td><td>{item.test.errors.length}</td><td>{item.model.id===benchmark.selectedModelId?<Tag tone="good">منتخب</Tag>:<Tag>مقایسه‌ای</Tag>}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><b className="text-[10px]">Confusion Matrix · مدل منتخب · Test</b><Tag tone="warn">NOT REAL-MARKET ACCURACY</Tag></div>
          {(() => { const selected=benchmark.evaluations.find((item)=>item.model.id===benchmark.selectedModelId); return selected&&<><div className="overflow-x-auto"><table className="w-full min-w-[420px] text-center text-[10px]"><thead><tr><th className="p-2 text-slate-500">Actual \ Predicted</th>{(["BEARISH","NEUTRAL","BULLISH"] as const).map(label=><th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{(["BEARISH","NEUTRAL","BULLISH"] as const).map(actual=><tr key={actual} className="border-t border-slate-800"><th className="p-2 text-right">{actual}</th>{(["BEARISH","NEUTRAL","BULLISH"] as const).map(predicted=><td key={predicted} className={cx("p-2 font-semibold",actual===predicted?"text-emerald-300":"text-amber-300")}>{selected.test.confusion.actual[actual][predicted]}</td>)}</tr>)}</tbody></table></div><div className="mt-3 text-[9px] text-slate-500">سطرها = کلاس واقعی؛ ستون‌ها = کلاس پیش‌بینی‌شده. خانه‌های خارج قطر اصلی خطای طبقه‌بندی هستند.</div><div className="mt-3 space-y-2">{selected.test.errors.slice(0,8).map((error)=><div key={error.sampleId} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-800/60 p-2 text-[9px]"><span>{error.sampleId}</span><span className="text-amber-300">{error.actual} → {error.predicted}</span><span className="text-slate-500">confidence {(error.confidence*100).toFixed(1)}٪</span></div>)}{selected.test.errors.length===0&&<p className="text-[9px] text-emerald-300">در این مجموعه آزمایشی خطای طبقه‌بندی ثبت نشد.</p>}</div></>; })()}
        </div>
      </>}
      <section className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><b className="text-[10px]">Model Validation · Calibration & Drift Lab</b><p className="mt-1 text-[9px] text-slate-500">تنظیم اعتماد مدل با Validation و آزمون تغییر توزیع ویژگی‌ها روی Test مصنوعی</p></div>
          <button disabled={!activeModel} onClick={runValidation} className="rounded-xl bg-cyan-600 px-3 py-2 text-[9px] font-bold text-white disabled:opacity-40">اجرای Calibration و Drift</button>
        </div>
        {validationError&&<p className="mt-2 text-[9px] text-rose-300">{validationError}</p>}
        {validationReport&&<>
          <div className="mt-3 flex flex-wrap gap-2"><Tag tone="good">TEMPERATURE {validationReport.temperature.toFixed(3)}</Tag><Tag tone="warn">SYNTHETIC TEST ONLY</Tag><Tag>{validationReport.testAfter.sampleCount} Test samples</Tag></div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MetricBox label="Test ECE · قبل" value={(validationReport.testBefore.expectedCalibrationError*100).toFixed(1)+"٪"} note="فاصله اعتماد و دقت"/>
            <MetricBox label="Test ECE · بعد" value={(validationReport.testAfter.expectedCalibrationError*100).toFixed(1)+"٪"} note="پس از Temperature Scaling" tone="good"/>
            <MetricBox label="Brier · قبل" value={validationReport.testBefore.brierScore.toFixed(3)} note="خطای احتمالاتی کمتر بهتر است"/>
            <MetricBox label="Brier · بعد" value={validationReport.testAfter.brierScore.toFixed(3)} note="پس از کالیبراسیون"/>
          </div>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[420px] text-center text-[9px]">
            <thead className="text-slate-500"><tr><th className="p-2">بازه اعتماد</th><th>تعداد</th><th>اعتماد میانگین</th><th>دقت مشاهده‌شده</th></tr></thead>
            <tbody>{validationReport.testAfter.reliability.filter((bin)=>bin.count>0).map((bin)=><tr key={bin.bin} className="border-t border-slate-800"><td className="p-2">{bin.bin*10}–{bin.bin===9?100:(bin.bin+1)*10}٪</td><td>{bin.count}</td><td>{(bin.confidence*100).toFixed(1)}٪</td><td>{(bin.accuracy*100).toFixed(1)}٪</td></tr>)}</tbody>
          </table></div>
          <div className="mt-4"><b className="text-[10px]">Synthetic Model Drift · تغییر کنترل‌شده توزیع</b>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[560px] text-right text-[9px]">
              <thead className="text-slate-500"><tr><th className="p-2">سناریو</th><th>Accuracy</th><th>Macro-F1</th><th>ECE</th><th>Mean PSI</th><th>ویژگی‌های Drifted</th></tr></thead>
              <tbody>{validationReport.driftScenarios.map((item)=><tr key={item.scenario} className="border-t border-slate-800"><td className="p-2">{item.scenario}</td><td>{(item.accuracy*100).toFixed(1)}٪</td><td>{(item.macroF1*100).toFixed(1)}٪</td><td>{(item.expectedCalibrationError*100).toFixed(1)}٪</td><td>{item.meanFeaturePsi.toFixed(3)}</td><td>{item.driftedFeatures}/8</td></tr>)}</tbody>
            </table></div>
          </div>
          <p className="mt-3 text-[8px] leading-5 text-slate-500">{validationReport.limitations.join(" ")}</p>
        </>}
        {!validationReport&&!validationError&&<p className="mt-3 text-[9px] text-slate-500">پس از اجرای Benchmark، گزارش کالیبراسیون و Drift اینجا نمایش داده می‌شود.</p>}
      </section>
      <section className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><b className="text-[10px]">Walk-Forward Validation · Temporal Generalization</b><p className="mt-1 text-[9px] text-slate-500">چهار پنجره زمانی متوالی؛ آموزش فقط روی گذشته و آزمون روی بازه بعدیِ دیده‌نشده</p></div>
          <button onClick={runWalkForward} className="rounded-xl bg-cyan-600 px-3 py-2 text-[9px] font-bold text-white">اجرای Walk-Forward</button>
        </div>
        {walkForwardError&&<p className="mt-2 text-[9px] text-rose-300">{walkForwardError}</p>}
        {walkForwardReport&&<>
          <div className="mt-3 flex flex-wrap gap-2"><Tag tone="warn">SYNTHETIC ONLY</Tag><Tag>{walkForwardReport.foldCount} زمانی Fold</Tag><Tag>{walkForwardReport.samplesPerClass*3} نمونه مصنوعی</Tag><Tag tone="good">منتخب: {walkForwardReport.selectedAlgorithm}</Tag></div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {walkForwardReport.summary.map((item)=><div key={item.algorithm} className="rounded-lg border border-slate-700 p-3">
              <b className="text-[10px]">{item.algorithm}</b>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[9px]">
                <div><span className="text-slate-500">Avg Accuracy</span><b className="block mt-1">{(item.averageAccuracy*100).toFixed(1)}٪</b></div>
                <div><span className="text-slate-500">Avg Macro-F1</span><b className="block mt-1">{(item.averageMacroF1*100).toFixed(1)}٪</b></div>
                <div><span className="text-slate-500">F1 Stability σ</span><b className="block mt-1">{(item.foldStability*100).toFixed(2)}٪</b></div>
                <div><span className="text-slate-500">Samples</span><b className="block mt-1">{item.totalSamples}</b></div>
              </div>
            </div>)}
          </div>
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-right text-[9px]">
            <thead className="text-slate-500"><tr><th className="p-2">Fold</th><th>Train Samples</th><th>Test Samples</th><th>Train End</th><th>Test Start</th><th>Softmax F1</th><th>Centroid F1</th></tr></thead>
            <tbody>{walkForwardReport.folds.map((fold)=><tr key={fold.fold} className="border-t border-slate-800">
              <td className="p-2">{fold.fold}</td><td>{fold.trainSamples}</td><td>{fold.testSamples}</td>
              <td>{new Date(fold.trainEnd).toLocaleDateString()}</td><td>{new Date(fold.testStart).toLocaleDateString()}</td>
              <td>{(fold.evaluations.find((item)=>item.algorithm==="SOFTMAX")!.metrics.macroF1*100).toFixed(1)}٪</td>
              <td>{(fold.evaluations.find((item)=>item.algorithm==="NEAREST_CENTROID")!.metrics.macroF1*100).toFixed(1)}٪</td>
            </tr>)}</tbody>
          </table></div>
          <p className="mt-3 text-[8px] leading-5 text-slate-500">{walkForwardReport.limitations.join(" ")}</p>
        </>}
        {!walkForwardReport&&!walkForwardError&&<p className="mt-3 text-[9px] text-slate-500">برای مقایسه تعمیم زمانی دو الگوریتم، اجرای Walk-Forward را بزنید.</p>}
      </section>
      <section className="mt-4 rounded-xl border border-cyan-500/20 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><b className="text-[10px]">MDAI Model Governance · تاریخچه ارزیابی</b><p className="mt-1 text-[9px] text-slate-500">ثبت ماندگار Benchmark، Calibration/Drift و Walk-Forward؛ فقط داده مصنوعی</p></div>
          <Tag tone="warn">SYNTHETIC ONLY</Tag>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MetricBox label="کل رویدادها" value={String(governanceSummary.totalEvents)} note="تاریخچه ذخیره‌شده"/>
          <MetricBox label="Benchmark" value={String(governanceSummary.benchmarks)} note="مقایسه نسخه‌ها"/>
          <MetricBox label="Validation" value={String(governanceSummary.validations)} note="کالیبراسیون و Drift"/>
          <MetricBox label="Walk-Forward" value={String(governanceSummary.walkForwardRuns)} note={governanceSummary.uniqueModels+" شناسه/الگوریتم یکتا"}/>
        </div>
        <div className="mt-3 space-y-2">
          {governance.events.length ? governance.events.slice().reverse().slice(0,8).map(event=><div key={event.id} className="rounded-lg border border-slate-700/70 bg-slate-800/40 p-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[9px]">{event.type==="BENCHMARK"?"Benchmark":event.type==="VALIDATION"?"Calibration & Drift":"Walk-Forward"}</b><span className="text-[8px] text-slate-500">{new Date(event.createdAt).toLocaleString()}</span></div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[8px] text-slate-400">{Object.entries(event.summary).map(([key,value])=><span key={key}>{key}: <b className="text-slate-200">{Number.isInteger(value)?value:value.toFixed(3)}</b></span>)}</div>
            <p className="mt-1 text-[8px] text-slate-500">{event.modelIds.join(" · ")}</p>
          </div>):<p className="text-[9px] text-slate-500">پس از اجرای Benchmark یا Validation، سوابق در این بخش ذخیره می‌شوند.</p>}
        </div>
        <p className="mt-2 text-[8px] text-slate-500">این سوابق در LocalStorage همین مرورگر نگهداری می‌شوند؛ پاک‌کردن داده مرورگر آن‌ها را حذف می‌کند. این نتایج معادل عملکرد بازار واقعی نیستند.</p>
      </section>
      <section className="mt-4 rounded-xl border border-violet-500/25 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><b className="text-[10px]">MDAI Model Lifecycle & Quality Gate</b><p className="mt-1 text-[9px] text-slate-500">چرخه عمر نسخه‌ها و معیارهای کنترل کیفیت؛ ارزیابی صرفاً Synthetic</p></div>
          <Tag tone="warn">SIMULATION ONLY</Tag>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          <MetricBox label="Draft" value={String(lifecycleSummary.draft)} note="پیش‌نویس"/>
          <MetricBox label="Benchmarked" value={String(lifecycleSummary.benchmarked)} note="بنچمارک شده"/>
          <MetricBox label="In Review" value={String(lifecycleSummary.inReview)} note="در بازبینی"/>
          <MetricBox label="Passed" value={String(lifecycleSummary.passed)} note="عبور از گیت مصنوعی" tone="good"/>
          <MetricBox label="Disabled" value={String(lifecycleSummary.disabled)} note="غیرفعال"/>
          <MetricBox label="Gate failures" value={String(lifecycleSummary.failedQualityGates)} note="ارزیابی ناموفق" tone="warn"/>
        </div>
        <div className="mt-3 rounded-lg border border-slate-700 bg-slate-800/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[9px]">Synthetic Drift Intelligence</b><div className="flex gap-2"><Tag tone="warn">{driftSummary.observations} runs</Tag><Tag tone={driftSummary.alerts>0?"bad":"good"}>{driftSummary.alerts} alerts</Tag><Tag tone="warn">{driftSummary.watches} watches</Tag></div></div>
          {latestDrift?<div className="mt-2">
            <div className="flex flex-wrap items-center gap-2"><span className="text-[8px] text-slate-500">{latestDrift.modelId}</span><Tag tone={latestDrift.severity==="ALERT"?"bad":latestDrift.severity==="CLEAR"?"good":"warn"}>{latestDrift.severity}</Tag></div>
            <ul className="mt-2 space-y-1">{latestDrift.reasons.map((reason,index)=><li key={index} className="text-[8px] leading-4 text-slate-400">• {reason}</li>)}</ul>
          </div>:<p className="mt-2 text-[8px] text-slate-500">پس از اجرای حداقل یک Validation، خط مبنای مصنوعی ثبت می‌شود؛ اجرای بعدی تغییرات را با آن مقایسه می‌کند.</p>}
          <p className="mt-2 text-[8px] leading-4 text-slate-500">PSI، ECE، Brier، Accuracy و Macro-F1 فقط روی گزارش‌های مصنوعی پایش می‌شوند و هشدار بازار زنده نیستند.</p>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={runQualityGate} disabled={!activeModel||!benchmark||!validationReport||!walkForwardReport} className="rounded-lg border border-violet-400/30 px-3 py-2 text-[9px] text-violet-200 disabled:opacity-40">اجرای Quality Gate مدل منتخب</button>
          {qualityGate&&<Tag tone={qualityGate.passed?"good":"bad"}>{qualityGate.passed?"GATE PASSED":"GATE FAILED"}</Tag>}
        </div>
        {qualityGate&&<div className="mt-3 rounded-lg border border-slate-700 bg-slate-800/50 p-3">
          <div className="flex flex-wrap justify-between gap-2 text-[9px]"><b>{qualityGate.modelId}</b><span className={qualityGate.passed?"text-emerald-300":"text-rose-300"}>{qualityGate.failures.length} معیار ناموفق</span></div>
          {qualityGate.failures.length>0?<ul className="mt-2 space-y-1">{qualityGate.failures.map((failure,index)=><li key={index} className="text-[8px] text-rose-300">• {failure}</li>)}</ul>:<p className="mt-2 text-[8px] text-emerald-300">تمام معیارهای عددی تعریف‌شده در ارزیابی مصنوعی پاس شدند.</p>}
          <p className="mt-2 text-[8px] leading-5 text-slate-500">{qualityGate.warnings.join(" ")}</p>
        </div>}
        <div className="mt-3 space-y-2">
          {lifecycle.entries.length?lifecycle.entries.slice().reverse().map(entry=>{
            const model=registry.models.find(item=>item.id===entry.modelId);
            const statusTone=entry.status==="PASSED"?"good":entry.status==="DISABLED"?"bad":entry.status==="IN_REVIEW"?"warn":"info";
            return <div key={entry.modelId} className="rounded-lg border border-slate-700/70 bg-slate-800/40 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-[9px]">{entry.algorithm} · v{entry.version}</b><p className="mt-1 text-[8px] text-slate-500">{entry.modelId}</p></div><Tag tone={statusTone}>{entry.status}</Tag></div>
              {entry.latestQualityGate&&<p className="mt-2 text-[8px] text-slate-400">Quality Gate: <b className={entry.latestQualityGate.passed?"text-emerald-300":"text-rose-300"}>{entry.latestQualityGate.passed?"PASS":"FAIL"}</b> · {entry.latestQualityGate.failures.length} failure(s)</p>}
              {model&&<div className="mt-2 flex flex-wrap gap-2">
                {entry.status==="BENCHMARKED"&&<button onClick={()=>submitModelForReview(model)} className="rounded border border-amber-400/30 px-2 py-1 text-[8px] text-amber-200">ارسال برای بازبینی</button>}
                {entry.status==="IN_REVIEW"&&<button disabled={!qualityGate?.passed||qualityGate.modelId!==entry.modelId} onClick={()=>approveSyntheticGate(model)} className="rounded border border-emerald-400/30 px-2 py-1 text-[8px] text-emerald-200 disabled:opacity-40">ثبت عبور از گیت</button>}
                {entry.status!=="DISABLED"&&<button onClick={()=>disableLifecycleModel(model)} className="rounded border border-rose-400/30 px-2 py-1 text-[8px] text-rose-200">غیرفعال‌سازی</button>}{entry.status==="DISABLED"&&<button onClick={()=>{try{setLifecycle(transitionModelLifecycle(window.localStorage,model,"REOPEN"));notify("نسخه به وضعیت Draft بازگشت.");}catch(error){notify(error instanceof Error?error.message:"Lifecycle reopen failed.");}}} className="rounded border border-cyan-400/30 px-2 py-1 text-[8px] text-cyan-200">بازگشایی به Draft</button>}
              </div>}
            </div>;
          }):<p className="text-[9px] text-slate-500">پس از اجرای Benchmark، نسخه‌ها در چرخه عمر ثبت می‌شوند.</p>}
        </div>
        <div className="mt-3 border-t border-slate-700 pt-3">
          <b className="text-[9px]">Version Governance · Audit Trail</b>
          <div className="mt-2 space-y-1">
            {lifecycle.events.length?lifecycle.events.slice().reverse().slice(0,10).map(event=><div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-800/40 px-2 py-1.5 text-[8px]">
              <span className="text-slate-300">{event.modelId} · {event.from??"NEW"} → {event.to}</span>
              <span className="text-slate-500">{event.action} · {new Date(event.at).toLocaleString()}</span>
            </div>):<p className="text-[8px] text-slate-500">تاریخچه تغییر وضعیت پس از اولین Benchmark ثبت می‌شود.</p>}
          </div>
        </div>
        <p className="mt-3 text-[8px] leading-5 text-amber-200/70">«Passed» فقط عبور از آستانه‌های داده مصنوعی را نشان می‌دهد؛ این وضعیت به معنی اعتبارسنجی بازار، توصیه معاملاتی یا اجازه اجرای سفارش نیست.</p>
      </section>
      <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-[10px]">Model Registry · نسخه‌های ذخیره‌شده در این مرورگر</b><p className="mt-1 text-[8px] text-slate-500">مدیریت نسخه‌ها و پشتیبان JSON · فقط مدل‌های مصنوعی</p></div><div className="flex flex-wrap items-center gap-2"><Tag tone="info">{registry.models.length}/12 models</Tag><button onClick={exportRegistry} disabled={!registry.models.length} className="rounded border border-cyan-500/30 px-2 py-1.5 text-[9px] text-cyan-200 disabled:opacity-40">خروجی JSON</button><button onClick={()=>registryFileInput.current?.click()} className="rounded border border-slate-600 px-2 py-1.5 text-[9px] text-slate-200">ورود JSON</button><input ref={registryFileInput} type="file" accept="application/json,.json" className="hidden" onChange={event=>void importRegistry(event.target.files?.[0])}/></div></div>
        <div className="mt-3 space-y-2">{registry.models.length?registry.models.slice().reverse().map((model)=><div key={model.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-800/60 p-2"><div><b className="text-[10px]">{model.algorithm} · v{model.version}</b><p className="mt-1 text-[8px] text-slate-500">{new Date(model.trainedAt).toLocaleString()} · {model.id}</p></div><div className="flex items-center gap-2">{registry.activeModelId===model.id?<Tag tone="good">Active</Tag>:<button onClick={()=>selectRegisteredModel(model.id)} className="rounded border border-cyan-500/30 px-2 py-1 text-[9px] text-cyan-200">Activate</button>}<button onClick={()=>deleteRegisteredModel(model.id)} className="rounded border border-rose-500/30 px-2 py-1 text-[9px] text-rose-200">حذف</button></div></div>):<p className="text-[9px] text-slate-500">هنوز مدلی ثبت نشده است. Benchmark را اجرا کنید.</p>}</div>
      </div>
      <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-[10px]">Controlled MDAI Decision Gate</b><p className="mt-1 text-[9px] text-slate-500">مدل ML فقط می‌تواند تصمیم قواعد را تأیید کند یا به WAIT تبدیل کند؛ هرگز BUY/SELL مستقل تولید نمی‌کند.</p></div><button disabled={!activeModel} onClick={()=>{setMlGateEnabled(value=>!value);setMlGateResult(null);}} className="rounded-xl border border-cyan-500/30 px-3 py-2 text-[9px] text-cyan-200 disabled:opacity-40">{mlGateEnabled?"غیرفعال‌کردن فیلتر ML":"فعال‌کردن فیلتر ML"}</button></div>
        <div className="mt-2 flex flex-wrap gap-2"><Tag tone={activeModel?"good":"warn"}>{activeModel?activeModel.algorithm+" ACTIVE":"NO ACTIVE MODEL"}</Tag><Tag tone="warn">SIMULATION ONLY</Tag><Tag>executionAllowed=false</Tag></div>
        {mlGateResult&&<div className="mt-3 grid grid-cols-2 gap-2 text-[9px]"><div className="rounded-lg bg-slate-800/60 p-2">ML label: <b>{mlGateResult.modelPrediction.label}</b></div><div className="rounded-lg bg-slate-800/60 p-2">Confidence: <b>{(mlGateResult.modelPrediction.confidence*100).toFixed(1)}٪</b></div><div className="rounded-lg bg-slate-800/60 p-2">Gate: <b>{mlGateResult.gate}</b></div><div className="rounded-lg bg-slate-800/60 p-2">Final decision: <b>{mlGateResult.decision.direction}</b></div></div>}
        <p className="mt-2 text-[8px] leading-5 text-slate-500">برای اعمال مدل فعال، ابتدا فیلتر ML را فعال کنید و سپس «اجرای تحلیل MDAI» را بزنید. این گیت در داده غیرمصنوعی بسته است و هیچ سفارش واقعی یا آزمایشی ایجاد نمی‌کند.</p>
      </div>
      <p className="mt-3 text-[9px] leading-5 text-slate-500">Feature set: {benchmark?.featureNames.join(" · ")??"trend spread · momentum · range · range expansion · return volatility · up/down balance · volume ratio · close location"}. {benchmark?.limitations.join(" ")??"All models and labels are synthetic; no real-market predictive validity is implied."}</p>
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
