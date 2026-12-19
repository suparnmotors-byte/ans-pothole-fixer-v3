import { useState } from "react";
import { Siren, Copy, Send, BellOff, MapPin } from "lucide-react";
import type { AlertItem, Lang } from "./types";
import type { TFn } from "./i18n";
import { copyText, fmtTime } from "./util";

interface Props { lang: Lang; t: TFn; alerts: AlertItem[]; setAlerts: (f: (p: AlertItem[]) => AlertItem[]) => void }

export default function Alerts({ lang, t, alerts, setAlerts }: Props) {
  const [copied, setCopied] = useState<Record<string, string>>({});
  const loc = (a: AlertItem) => (a.lat != null && a.lng != null ? a.lat.toFixed(6) + ", " + a.lng.toFixed(6) : t("unknownLoc"));
  async function copy(a: AlertItem) {
    const txt = [t("reportHead"), t("idLbl") + ": " + a.id, t("location") + ": " + loc(a), a.l > 0 ? t("size") + ": " + a.l + "x" + a.w + "x" + a.d + " " + t("cmUnit") : "", t("severity") + ": " + t("sev_" + a.severity), t("reason") + ": " + (lang === "hi" ? a.reason_hi : a.reason_en)].filter(Boolean).join("\n");
    const ok = await copyText(txt);
    setCopied((c) => ({ ...c, [a.id]: ok ? t("copied") : t("copyFail") }));
    setTimeout(() => setCopied((c) => { const n = { ...c }; delete n[a.id]; return n; }), 2000);
  }
  if (alerts.length === 0) return <div className="card p-8 text-center text-blue-200/70 space-y-3"><BellOff className="mx-auto" size={36} /><p>{t("alertsEmpty")}</p></div>;
  return (
    <div className="space-y-4">
      {alerts.map((a) => (
        <div key={a.id} className="card p-4 space-y-3 border-red-400/30">
          <div className="flex gap-3">
            {a.thumb ? <img src={a.thumb} alt="" className="h-20 w-20 rounded-xl object-cover shrink-0 border border-red-300/20" /> : <div className="h-20 w-20 rounded-xl bg-ink-700 shrink-0" />}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Siren size={18} className="text-red-300" /><span className="font-bold">{a.id}</span>
                <span className={"chip " + (a.status === "escalated" ? "bg-emerald-500/20 text-emerald-200" : "bg-red-500/20 text-red-200")}>{a.status === "escalated" ? t("escalatedLbl") : t("openLbl")}</span>
              </div>
              <p className="text-xs text-blue-200/70">{fmtTime(a.ts, lang)}</p>
              <p className="text-sm">{t("severity")}: <b>{t("sev_" + a.severity)}</b></p>
            </div>
          </div>
          <p className="text-sm flex gap-2 break-all"><MapPin size={16} className="text-cyan-300 shrink-0 mt-0.5" />{t("location")}: {loc(a)}</p>
          <p className="text-sm leading-relaxed"><span className="text-cyan-300 font-semibold">{t("reason")}: </span>{lang === "hi" ? a.reason_hi : a.reason_en}</p>
          {a.status === "escalated" && a.escalatedTs && <p className="text-xs text-emerald-200">{t("escalatedAt", { t: fmtTime(a.escalatedTs, lang) })}</p>}
          <div className="grid grid-cols-1 gap-2">
            <button className="btn btn-red" disabled={a.status === "escalated"} onClick={() => setAlerts((p) => p.map((x) => (x.id === a.id ? { ...x, status: "escalated", escalatedTs: Date.now() } : x)))}><Send size={18} />{t("escalate")}</button>
            <button className="btn btn-ghost" onClick={() => copy(a)}><Copy size={18} />{copied[a.id] || t("copyReport")}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
