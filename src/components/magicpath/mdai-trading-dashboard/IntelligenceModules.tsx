import React, { useEffect, useMemo, useState } from "react";

type Opportunity = { pair: string; direction: "BUY" | "SELL" | "WAIT"; score: number; timeframe: string; rationale: string; createdAt: string };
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
function Field({label,children}:{label:string;children:React.ReactNode}) { return <label className="block min-w-0"><span className="mb-2 block text-[10px] font-semibold text-slate-400">{label}</span>{children}</label>; }

export function SmartTrading({ opportunity }: { opportunity: Opportunity | null }) {
  const [mode,setMode] = useState("نیمه‌خودکار");
  const [enabled,setEnabled] = useState(false);
  const [halted,setHalted] = useState(false);
  const [capital,setCapital] = useState(() => readSaved("smart-capital", "10000"));
  const [risk,setRisk] = useState(() => readSaved("smart-risk", "1"));
  const [maxTrades,setMaxTrades] = useState(() => readSaved("smart-max-trades", "3"));
  const [pair,setPair] = useState(() => readSaved("smart-pair", "BTC/USD"));
  const [orderSide,setOrderSide] = useState(() => readSaved("smart-order-side", "BUY"));
  const [toast,setToast] = useState("");
  const [orders,setOrders] = useState<{id:number;pair:string;side:string;status:string;size:string;time:string}[]>(() => readSaved("smart-orders", [
    {id:2401,pair:"EUR/USD",side:"BUY",status:"بسته‌شده · دمو",size:"0.10",time:"09:12"},
    {id:2402,pair:"BTC/USD",side:"SELL",status:"در انتظار بررسی",size:"0.02",time:"09:34"}
  ]));
  const [logs,setLogs] = useState(["MDAI sandbox initialized · 09:00","Risk guard loaded · 09:01","No broker connection detected · safe mode"]);
  const notify = (s:string) => { setToast(s); window.setTimeout(()=>setToast(""),2800); };
  const active = enabled && !halted;
  useEffect(() => { window.localStorage.setItem("avenor:smart-capital", JSON.stringify(capital)); }, [capital]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-risk", JSON.stringify(risk)); }, [risk]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-max-trades", JSON.stringify(maxTrades)); }, [maxTrades]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-pair", JSON.stringify(pair)); }, [pair]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-order-side", JSON.stringify(orderSide)); }, [orderSide]);
  useEffect(() => { window.localStorage.setItem("avenor:smart-orders", JSON.stringify(orders)); }, [orders]);
  const canRun = Number(capital)>0 && Number(risk)>0 && Number(risk)<=2 && Number(maxTrades)>=1 && Number(maxTrades)<=10;
  const launch = () => {
    if (halted) return notify("توقف اضطراری فعال است؛ ابتدا آن را بازنشانی کنید.");
    if (!canRun) return notify("تنظیمات ریسک نامعتبر است. سقف ریسک هر معامله حداکثر ۲٪ است.");
    setEnabled(v=>!v);
    setLogs(v=>[!enabled?"Sandbox session started by operator":"Sandbox session paused by operator",...v].slice(0,8));
    notify(!enabled?"محیط شبیه‌سازی فعال شد؛ هیچ سفارش واقعی ارسال نمی‌شود.":"شبیه‌سازی متوقف شد.");
  };
  const placeDemo = () => {
    if (!active) return notify("برای ثبت سفارش آزمایشی، ابتدا شبیه‌سازی را فعال کنید.");
    if (!canRun) return notify("تنظیمات ریسک یا سرمایه معتبر نیست.");
    if (orderSide === "WAIT") return notify("خروجی WAIT است؛ طبق قانون عدم معامله، سفارشی ثبت نمی‌شود.");
    const activeOrders = orders.filter(o => !o.status.includes("بسته‌شده")).length;
    if (activeOrders >= Number(maxTrades)) return notify("سقف معاملات هم‌زمان پر شده است.");
    setOrders(v=>[{id:Date.now(),pair,side:orderSide,status:"ثبت آزمایشی",size:"0.01",time:new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})},...v].slice(0,8));
    setLogs(v=>[`Sandbox order created: ${orderSide} ${pair}`,...v].slice(0,8));
    notify("سفارش فرضی در دفتر سفارش ثبت شد.");
  };
  const acceptOpportunity = () => {
    if (!opportunity) return;
    setPair(opportunity.pair.replace(" ",""));
    setOrderSide(opportunity.direction);
    setLogs(v=>[`Opportunity imported: ${opportunity.pair} / ${opportunity.direction}`,...v].slice(0,8));
    notify("فرصت تحلیل به محیط دمو منتقل شد؛ اجرای آن همچنان دستی است.");
  };
  return <div className="space-y-5">
    <div className="rounded-2xl border border-rose-400/25 bg-rose-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs font-bold text-rose-200">Sandbox only · اتصال بروکر غیرفعال</div><p className="mt-1 text-[10px] leading-5 text-slate-400">تمام سفارش‌ها فرضی‌اند. این ماژول به حساب واقعی، API بروکر یا MetaTrader متصل نیست.</p></div><Tag tone="bad">REAL EXECUTION LOCKED</Tag></div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricBox label="وضعیت MDAI" value={active?"ACTIVE":"STANDBY"} note="موتور شبیه‌سازی محلی" tone={active?"good":"warn"}/>
      <MetricBox label="موجودی فرضی" value={`$${Number(capital||0).toLocaleString("en-US")}`} note="سرمایه تعریف‌شده در Sandbox"/>
      <MetricBox label="سفارش‌های ثبت‌شده" value={String(orders.length).padStart(2,"0")} note="دفتر سفارش محلی"/>
      <MetricBox label="حداکثر ریسک هر معامله" value={`${risk}%`} note="محدودیت سمت رابط کاربری" tone={Number(risk)<=2?"good":"bad"}/>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
      <section className={panel}>
        <Heading title="MDAI · مرکز کنترل معاملات" desc="کنترل حالت تصمیم‌گیری و چرخه شبیه‌سازی" right={<Tag tone={active?"good":"warn"}>{active?"SESSION ACTIVE":"SESSION IDLE"}</Tag>}/>
        <div className="grid gap-3 sm:grid-cols-3">{["دستی","نیمه‌خودکار","خودکار · Sandbox"].map(x=><button key={x} onClick={()=>{setMode(x);notify(`حالت ${x} انتخاب شد.`)}} className={cx("rounded-xl border p-3 text-xs font-semibold transition",mode===x?"border-cyan-400/50 bg-cyan-400/10 text-cyan-200":"border-slate-700 bg-[#091626] text-slate-400 hover:border-slate-500")}>{x}<span className="mt-2 block text-[9px] font-normal opacity-70">{x==="دستی"?"تصمیم و ثبت سفارش توسط اپراتور":x==="نیمه‌خودکار"?"پیشنهاد MDAI با تأیید اپراتور":"تصمیم خودکار در محیط فرضی"}</span></button>)}</div>
        <div className="mt-4 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-bold">وضعیت عامل تصمیم‌گیری</div><p className="mt-1 text-[9px] text-slate-500">نسخه نمایشی · مدل زنده متصل نیست</p></div><Tag tone="info">MDAI SIMULATOR</Tag></div><div className="mt-3 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">تحلیل</div><b className="mt-1 block text-xs">Mock</b></div><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">تصمیم</div><b className="mt-1 block text-xs">Ruleset</b></div><div className="rounded-lg bg-slate-800/70 p-2"><div className="text-[9px] text-slate-500">اجرا</div><b className="mt-1 block text-xs">Sandbox</b></div></div></div>
        <div className="mt-4 flex flex-wrap gap-2"><button onClick={launch} className="rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-5 py-3 text-[10px] font-bold text-white">{active?"Ⅱ توقف شبیه‌سازی":"▶ شروع شبیه‌سازی"}</button><button onClick={()=>{setHalted(true);setEnabled(false);setLogs(v=>["EMERGENCY STOP engaged by operator",...v].slice(0,8));notify("توقف اضطراری فعال شد؛ شبیه‌سازی متوقف است.")}} className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-5 py-3 text-[10px] font-bold text-rose-200">توقف اضطراری</button>{halted&&<button onClick={()=>{setHalted(false);notify("توقف اضطراری بازنشانی شد؛ برای ادامه دوباره شروع کنید.")}} className="rounded-xl border border-slate-600 px-4 py-3 text-[10px]">بازنشانی توقف</button>}</div>
        {halted&&<p className="mt-3 text-[10px] text-rose-300">قفل ایمنی فعال است. برای شروع مجدد باید توقف اضطراری بازنشانی شود.</p>}
      </section>
      <section className={panel}>
        <Heading title="Risk Management" desc="محدودیت‌های محلی برای شبیه‌سازی" right={<Tag tone="good">GUARDRAILS</Tag>}/>
        <div className="grid grid-cols-2 gap-3"><Field label="سرمایه فرضی · USD"><input className={field} type="number" min="1" value={capital} onChange={e=>setCapital(e.target.value)}/></Field><Field label="ریسک هر معامله · ٪"><input className={field} type="number" min="0.1" max="2" step="0.1" value={risk} onChange={e=>setRisk(e.target.value)}/></Field><Field label="حداکثر معاملات هم‌زمان"><input className={field} type="number" min="1" max="10" value={maxTrades} onChange={e=>setMaxTrades(e.target.value)}/></Field><Field label="جفت‌ارز منتخب"><select className={field} value={pair} onChange={e=>setPair(e.target.value)}>{["BTC/USD","ETH/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field></div>
        <div className="mt-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div className="flex items-center justify-between text-[10px]"><span className="text-slate-400">اعتبار تنظیمات</span><Tag tone={canRun?"good":"bad"}>{canRun?"معتبر":"نامعتبر"}</Tag></div><p className="mt-2 text-[9px] leading-5 text-slate-500">حد ریسک این نمونه حداکثر ۲٪ و تعداد معاملات هم‌زمان بین ۱ تا ۱۰ است. این کنترل‌ها فقط در رابط کاربری اعمال می‌شوند و جایگزین کنترل سمت سرور نیستند.</p></div>
      </section>
    </div>
    <section className={panel}>
      <Heading title="Trade Opportunity Inbox" desc="فرصت‌های ارسالی از ماژول تحلیل هوشمند" right={<Tag tone={opportunity?"good":"warn"}>{opportunity?"NEW OPPORTUNITY":"NO NEW ITEM"}</Tag>}/>
      {opportunity?<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-3"><div><div className="text-xs font-bold">{opportunity.pair} · {opportunity.direction}</div><p className="mt-1 text-[10px] text-slate-400">{opportunity.rationale}</p><p className="mt-1 text-[9px] text-slate-500">امتیاز کیفیت نمایشی: {opportunity.score}/100 · تایم‌فریم: {opportunity.timeframe}</p></div><button onClick={acceptOpportunity} className="rounded-xl border border-cyan-400/30 px-4 py-2.5 text-[10px] text-cyan-200">انتقال به تنظیم سفارش</button></div>:<p className="rounded-xl border border-dashed border-slate-700 p-5 text-center text-[10px] text-slate-500">هنوز فرصتی از Market Intelligence دریافت نشده است.</p>}
    </section>
    <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
      <section className={panel}><Heading title="Order Management" desc="دفتر سفارش‌های محلی و فرضی"/><div className="flex flex-wrap items-end gap-2"><Field label="دارایی"><select className={field} value={pair} onChange={e=>setPair(e.target.value)}>{["BTC/USD","ETH/USD","SOL/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="جهت سفارش"><select className={field} value={orderSide} onChange={e=>setOrderSide(e.target.value)}><option value="BUY">BUY</option><option value="SELL">SELL</option><option value="WAIT">WAIT / عدم معامله</option></select></Field><button onClick={placeDemo} disabled={orderSide==="WAIT"} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold disabled:cursor-not-allowed disabled:opacity-40">＋ ثبت سفارش فرضی {orderSide}</button></div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[480px] text-right text-[10px]"><thead className="text-slate-500"><tr className="border-b border-slate-800"><th className="pb-3">شناسه</th><th>دارایی</th><th>سمت</th><th>حجم</th><th>وضعیت</th></tr></thead><tbody>{orders.map(o=><tr key={o.id} className="border-b border-slate-800/70"><td className="py-3 font-mono text-slate-500">#{String(o.id).slice(-4)}</td><td>{o.pair}</td><td className={o.side==="BUY"?"text-emerald-300":"text-rose-300"}>{o.side}</td><td>{o.size}</td><td><Tag tone={o.status.includes("بسته")?"info":"warn"}>{o.status}</Tag></td></tr>)}</tbody></table></div></section>
      <section className={panel}><Heading title="MDAI Decision Log" desc="ردپای رویدادهای این نشست آزمایشی"/><div className="space-y-3">{logs.map((l,i)=><div key={i} className="flex gap-3 border-b border-slate-800 pb-3 last:border-0"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-cyan-400"/><span className="text-[10px] leading-5 text-slate-400">{l}</span></div>)}</div></section>
    </div>
    {toast&&<div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-400/30 bg-[#152a40] px-5 py-3 text-center text-[10px] text-cyan-50 shadow-2xl">{toast}</div>}
  </div>;
}

export function MarketIntelligence({ onSendOpportunity }: { onSendOpportunity:(o:Opportunity)=>void }) {
  const [pair,setPair]=useState("BTC/USD");
  const [timeframe,setTimeframe]=useState("1H");
  const [analysis,setAnalysis]=useState(false);
  const [toast,setToast]=useState("");
  const [history,setHistory]=useState<string[]>(["BTC/USD · 1H · تحلیل نمونه · 09:18","EUR/USD · 4H · عدم ورود · 08:42"]);
  const [scenario,setScenario]=useState("balanced");
  const result=useMemo(()=>({direction:scenario==="bull"?"BUY":scenario==="bear"?"SELL":"WAIT",score:scenario==="balanced"?48:scenario==="bull"?78:74,regime:scenario==="balanced"?"نامشخص / نوسانی":scenario==="bull"?"روند صعودی فرضی":"روند نزولی فرضی"}),[scenario]);
  const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(""),2800)};
  const runAnalysis=()=>{setAnalysis(true);setHistory(v=>[`${pair} · ${timeframe} · ${new Date().toLocaleTimeString("fa-IR",{hour:"2-digit",minute:"2-digit"})}`,...v].slice(0,6));notify("تحلیل نمایشی تولید شد؛ داده زنده یا مدل واقعی استفاده نشده است.")};
  const send=()=>{if(!analysis)return notify("ابتدا تحلیل را اجرا کنید.");const o:Opportunity={pair,direction:result.direction as Opportunity["direction"],score:result.score,timeframe,rationale:result.direction==="WAIT"?"شرایط نمونه برای ورود کافی نیست؛ اولویت با عدم معامله است.":"سناریوی فرضی با هم‌جهتی روند و مومنتوم؛ نیازمند تأیید اپراتور.",createdAt:new Date().toISOString()};onSendOpportunity(o);notify("فرصت فرضی به صندوق ماژول معامله هوشمند ارسال شد.")};
  return <div className="space-y-5">
    <div className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs font-bold text-amber-200">Market Intelligence · داده نمایشی</div><p className="mt-1 text-[10px] leading-5 text-slate-400">خروجی‌ها برای نمایش گردش‌کار محصول هستند؛ قیمت، شاخص، زمان ورود و امتیازها داده واقعی بازار یا سیگنال معاملاتی نیستند.</p></div><Tag tone="warn">SIMULATED ANALYSIS</Tag></div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><MetricBox label="بازارهای تحت پایش" value="۱۲" note="نمونه فهرست دارایی‌ها"/><MetricBox label="فرصت‌های واجد شرایط" value="۰۳" note="محاسبه نمایشی" tone="good"/><MetricBox label="وضعیت غالب بازار" value="متغیر" note="تشخیص رژیم آزمایشی" tone="warn"/><MetricBox label="آخرین تحلیل" value={analysis?"همین نشست":"—"} note="بدون فید زنده"/></div>
    <section className={panel}><Heading title="تحلیل هوشمند بازار" desc="انتخاب دارایی و تایم‌فریم برای اجرای موتور تحلیل نمایشی" right={<Tag>MODULE 04</Tag>}/><div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"><Field label="دارایی / جفت‌ارز"><select className={field} value={pair} onChange={e=>{setPair(e.target.value);setAnalysis(false)}}>{["BTC/USD","ETH/USD","SOL/USD","EUR/USD","GBP/USD","XAU/USD"].map(x=><option key={x}>{x}</option>)}</select></Field><Field label="تایم‌فریم"><select className={field} value={timeframe} onChange={e=>{setTimeframe(e.target.value);setAnalysis(false)}}>{["15m","1H","4H","1D","1W"].map(x=><option key={x}>{x}</option>)}</select></Field><button onClick={runAnalysis} className="self-end rounded-xl bg-gradient-to-l from-cyan-600 to-blue-600 px-5 py-3 text-[10px] font-bold text-white">اجرای تحلیل MDAI</button></div></section>
    <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
      <section className={panel}><Heading title="Market Regime & Trend" desc="ارزیابی شرایط بازار و هم‌جهتی تایم‌فریم‌ها"/><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">رژیم بازار</div><div className="mt-2 text-sm font-bold">{analysis?result.regime:"در انتظار تحلیل"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">جهت غالب فرضی</div><div className="mt-2 text-sm font-bold">{analysis?result.direction:"—"}</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">نوسان‌پذیری</div><div className="mt-2 text-sm font-bold">متوسط · نمونه</div></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">هم‌گرایی چندتایم‌فریمی</div><div className="mt-2 text-sm font-bold">۲ از ۳ · فرضی</div></div></div><div className="mt-4"><div className="mb-2 flex justify-between text-[10px]"><span className="text-slate-400">قدرت سناریوی انتخابی</span><b>{analysis?result.score:0}%</b></div><div className="h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-blue-500 transition-all" style={{width:`${analysis?result.score:0}%`}}/></div></div></section>
      <section className={panel}><Heading title="Entry Qualification Engine" desc="بررسی صلاحیت شرایط ورود؛ نه توصیه معاملاتی"/><div className="space-y-3">{[{label:"وضوح روند",value:analysis?"مقبول · نمونه":"در انتظار",tone:analysis?"good":"warn" as Tone},{label:"نوسان در محدوده",value:analysis?"مقبول · نمونه":"در انتظار",tone:analysis?"good":"warn" as Tone},{label:"ریسک رویداد / خبر",value:"داده در دسترس نیست",tone:"warn" as Tone},{label:"تأیید چندتایم‌فریمی",value:analysis?"نسبی · نمونه":"در انتظار",tone:analysis?"info":"warn" as Tone}].map(x=><div key={x.label} className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 last:border-0"><span className="text-[10px] text-slate-300">{x.label}</span><Tag tone={x.tone as Tone}>{x.value}</Tag></div>)}</div><div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3"><div className="text-[10px] font-bold text-amber-200">قانون عدم معامله</div><p className="mt-1 text-[9px] leading-5 text-slate-500">در صورت نبود داده معتبر، تعارض سیگنال‌ها یا افزایش ریسک، خروجی باید WAIT / NO TRADE باشد.</p></div></section>
    </div>
    <section className={panel}><Heading title="Scenario Analysis" desc="سناریوهای فرضی برای ارزیابی رفتار موتور؛ بدون داده بازار"/><div className="grid gap-3 md:grid-cols-3">{[{id:"bull",name:"سناریوی صعودی",desc:"روند و مومنتوم هم‌جهت",tone:"good" as Tone},{id:"bear",name:"سناریوی نزولی",desc:"فشار فروش فرضی غالب",tone:"bad" as Tone},{id:"balanced",name:"سناریوی خنثی",desc:"ابهام و اولویت عدم ورود",tone:"warn" as Tone}].map(x=><button key={x.id} onClick={()=>{setScenario(x.id);setAnalysis(false)}} className={cx("rounded-xl border p-3 text-right",scenario===x.id?"border-cyan-400/50 bg-cyan-400/5":"border-slate-700 bg-[#091626]")}><div className="flex items-center justify-between"><b className="text-xs">{x.name}</b><Tag tone={x.tone}>{x.id===scenario?"انتخاب‌شده":"سناریو"}</Tag></div><p className="mt-2 text-[9px] text-slate-500">{x.desc}</p></button>)}</div><div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#091626] p-3"><div><div className="text-xs font-bold">خروجی تحلیل</div><p className="mt-1 text-[10px] text-slate-400">{analysis?`${result.direction} · امتیاز ${result.score}/100 · ${result.regime}`:"برای مشاهده خروجی، تحلیل را اجرا کنید."}</p></div><button onClick={send} disabled={!analysis} className="rounded-xl bg-cyan-600 px-4 py-2.5 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">ارسال فرصت به Smart Trading</button></div></section>
    <div className="grid gap-5 xl:grid-cols-2"><section className={panel}><Heading title="Entry Timing Assessment" desc="ارزیابی بازه زمانی فرضی؛ بدون اعلام زمان واقعی ورود"/><div className="grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">وضعیت</div><b className="mt-2 block text-xs">{analysis&&result.direction!=="WAIT"?"نیازمند تأیید":"صبر / WAIT"}</b></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">بازه بررسی</div><b className="mt-2 block text-xs">{timeframe}</b></div><div className="rounded-xl bg-[#091626] p-3"><div className="text-[9px] text-slate-500">اطمینان</div><b className="mt-2 block text-xs">{analysis?result.score+"٪":"—"}</b></div></div><p className="mt-3 text-[9px] leading-5 text-slate-500">این بخش در نسخه عملیاتی باید با داده زمان‌مند، تقویم رویدادها، تأخیر داده و قواعد اعتبارسنجی تغذیه شود.</p></section><section className={panel}><Heading title="Analysis History" desc="سوابق تولیدشده در همین نشست"/><div className="space-y-3">{history.map((h,i)=><div key={i} className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 last:border-0"><span className="text-[10px] text-slate-300">{h}</span><Tag tone="info">SIM</Tag></div>)}</div></section></div>
    {toast&&<div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-cyan-400/30 bg-[#152a40] px-5 py-3 text-center text-[10px] text-cyan-50 shadow-2xl">{toast}</div>}
  </div>;
}
