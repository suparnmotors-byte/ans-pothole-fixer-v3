import { useCallback, useEffect, useRef, useState } from "react";
import { Wrench, ScanSearch, ClipboardList, Siren, Cpu } from "lucide-react";
import type { AlertItem, Analysis, Lang, PendingItem } from "./types";
import { litresOf } from "./types";
import { tr } from "./i18n";
import { fmtTime, getPosition, haversine, loadJSON, makeThumb, saveJSON, uid } from "./util";
import Inspection, { InspectionHandle } from "./Inspection";
import Pending from "./Pending";
import Alerts from "./Alerts";
import Hardware from "./Hardware";

type Tab = "inspect" | "pending" | "alerts" | "hw";

export default function App() {
  const [lang, setLang] = useState<Lang>(() => (loadJSON<string>("apf_lang", "en") === "hi" ? "hi" : "en"));
  const [tab, setTab] = useState<Tab>("inspect");
  const [pending, setPendingState] = useState<PendingItem[]>(() => { const v = loadJSON<PendingItem[]>("apf_pending", []); return Array.isArray(v) ? v : []; });
  const [alerts, setAlertsState] = useState<AlertItem[]>(() => { const v = loadJSON<AlertItem[]>("apf_alerts", []); return Array.isArray(v) ? v : []; });
  const [mergedFlash, setMergedFlash] = useState<string | null>(null);
  const inspRef = useRef<InspectionHandle>(null);
  const hwGps = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const pendRef = useRef(pending); const alertRef = useRef(alerts);
  pendRef.current = pending; alertRef.current = alerts;
  const t = useCallback((k: string, v?: Record<string, string | number>) => tr(lang, k, v), [lang]);

  useEffect(() => { saveJSON("apf_lang", lang); document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { saveJSON("apf_pending", pending); }, [pending]);
  useEffect(() => { saveJSON("apf_alerts", alerts); }, [alerts]);
  const setPending = (f: (p: PendingItem[]) => PendingItem[]) => setPendingState((p) => f(p));
  const setAlerts = (f: (p: AlertItem[]) => AlertItem[]) => setAlertsState((p) => f(p));

  async function addToQueue(a: Analysis, photo: string) {
    const thumb = await makeThumb(photo, 200);
    let pos = await getPosition(8000);
    if (!pos && hwGps.current && Date.now() - hwGps.current.ts < 60000) pos = { lat: hwGps.current.lat, lng: hwGps.current.lng };
    const l = a.estimated_length_cm ?? 0, w = a.estimated_width_cm ?? 0, d = a.estimated_depth_cm ?? 0;
    const litres = litresOf(a.estimated_length_cm, a.estimated_width_cm, a.estimated_depth_cm) ?? 0;
    const now = Date.now();
    let merged = false; let id = "";
    const list = pendRef.current;
    if (pos) {
      const hit = list.find((p) => p.lat != null && p.lng != null && haversine([p.lat, p.lng], [pos!.lat, pos!.lng]) <= 10);
      if (hit) {
        merged = true; id = hit.id;
        setPendingState((p) => p.map((x) => (x.id === hit.id ? { ...x, l, w, d, litres, severity: a.severity, whole: a.whole_road_damaged, ts: now, thumb: thumb || x.thumb, reason_en: a.reason_en, reason_hi: a.reason_hi, merges: x.merges + 1, lastMergeTs: now } : x)));
        setMergedFlash(hit.id); setTimeout(() => setMergedFlash(null), 4000);
      }
    }
    if (!merged) {
      id = uid("PH");
      const item: PendingItem = { id, ts: now, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null, l, w, d, litres, severity: a.severity, whole: a.whole_road_damaged, thumb, status: "pending", merges: 0, reason_en: a.reason_en, reason_hi: a.reason_hi };
      setPendingState((p) => [item, ...p]);
    }
    let alert = false;
    if ((a.severity === "critical" || a.whole_road_damaged) && !alertRef.current.some((x) => x.pendingId === id)) {
      alert = true;
      const al: AlertItem = { id: uid("AL"), ts: now, pendingId: id, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null, l, w, d, severity: a.severity === "none" ? "critical" : a.severity, reason_en: a.reason_en, reason_hi: a.reason_hi, thumb, status: "open" };
      setAlertsState((p) => [al, ...p]);
    }
    return { merged, gps: !!pos, alert };
  }

  async function addHazardAlert(a: Analysis, photo: string) {
    const thumb = await makeThumb(photo, 200);
    let pos = await getPosition(8000);
    if (!pos && hwGps.current && Date.now() - hwGps.current.ts < 60000) pos = { lat: hwGps.current.lat, lng: hwGps.current.lng };
    const al: AlertItem = { id: uid("AL"), ts: Date.now(), pendingId: "", lat: pos ? pos.lat : null, lng: pos ? pos.lng : null, l: 0, w: 0, d: 0, severity: a.severity === "none" ? "major" : a.severity, reason_en: a.reason_en, reason_hi: a.reason_hi, thumb, status: "open" };
    setAlertsState((p) => [al, ...p]);
  }

  const tabs: { id: Tab; icon: any; label: string; badge?: number; cls?: string }[] = [
    { id: "inspect", icon: ScanSearch, label: t("tab_inspect") },
    { id: "pending", icon: ClipboardList, label: t("tab_pending"), badge: pending.filter((p) => p.status === "pending").length, cls: "bg-orange-500 text-white" },
    { id: "alerts", icon: Siren, label: t("tab_alerts"), badge: alerts.filter((a) => a.status === "open").length, cls: "bg-red-500 text-white" },
    { id: "hw", icon: Cpu, label: t("tab_hw") }
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-ink-950/85 border-b border-blue-400/15" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto max-w-3xl px-3 pt-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br from-cyan-300 to-blue-500 grid place-items-center shadow-lg shadow-cyan-500/30"><Wrench className="text-ink-950" size={24} /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2"><h1 className="text-base sm:text-lg font-bold leading-tight truncate">Auto-Pothole Fixer (ANS)</h1><span className="chip bg-cyan-400/15 text-cyan-200 border border-cyan-300/30 shrink-0">v3.0</span></div>
              <p className="text-[11px] sm:text-xs text-blue-200/70 leading-tight">Team Suparn (Devprayag | Abhinav | 2026-27)</p>
            </div>
            <div className="flex rounded-xl overflow-hidden border border-blue-400/30 shrink-0" role="group" aria-label="Language">
              {(["en", "hi"] as Lang[]).map((l) => (
                <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l} className={"px-3 min-h-[2.5rem] text-sm font-semibold " + (lang === l ? "bg-cyan-400 text-ink-950" : "bg-ink-800 text-blue-100")}>{l === "en" ? "EN" : "हिंदी"}</button>
              ))}
            </div>
          </div>
          <div className="lane mt-3" aria-hidden />
          <nav className="tabs flex gap-2 overflow-x-auto py-2" role="tablist">
            {tabs.map((x) => (
              <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)}
                className={"relative shrink-0 flex items-center gap-2 px-4 min-h-[2.9rem] rounded-xl text-sm font-semibold transition-colors " + (tab === x.id ? "bg-gradient-to-r from-cyan-400 to-blue-500 text-ink-950" : "bg-ink-700/70 text-blue-100 border border-blue-400/20")}>
                <x.icon size={18} />{x.label}
                {!!x.badge && <span className={"min-w-[1.35rem] h-[1.35rem] px-1 rounded-full text-xs grid place-items-center font-bold " + x.cls}>{x.badge}</span>}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-3xl px-3 py-4">
        <div className={tab === "inspect" ? "" : "hidden"}><Inspection ref={inspRef} lang={lang} t={t} onAdd={addToQueue} onHazard={addHazardAlert} /></div>
        <div className={tab === "pending" ? "" : "hidden"}><Pending lang={lang} t={t} items={pending} setItems={setPending} mergedFlash={mergedFlash} /></div>
        <div className={tab === "alerts" ? "" : "hidden"}><Alerts lang={lang} t={t} alerts={alerts} setAlerts={setAlerts} /></div>
        <div className={tab === "hw" ? "" : "hidden"}>
          <Hardware lang={lang} t={t} onGps={(g) => { hwGps.current = g; }} onTakePhoto={() => { setTab("inspect"); inspRef.current?.openCamera(); }} />
        </div>
      </main>

      <footer className="mx-auto max-w-3xl px-4 pb-8 pt-2 text-center text-xs text-blue-200/55" style={{ paddingBottom: "max(2rem, env(safe-area-inset-bottom))" }}>
        {t("footer")}
        <span className="hidden">{fmtTime(0, lang)}</span>
      </footer>
    </div>
  );
}
