import { useState } from "react";
import { MapPin, CheckCircle2, Trash2, Crosshair, ClipboardList, Droplets, Loader2 } from "lucide-react";
import type { Lang, PendingItem } from "./types";
import type { TFn } from "./i18n";
import { fmtTime, getPosition } from "./util";

interface Props { lang: Lang; t: TFn; items: PendingItem[]; setItems: (f: (p: PendingItem[]) => PendingItem[]) => void; mergedFlash: string | null }

export default function Pending({ lang, t, items, setItems, mergedFlash }: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const total = items.reduce((s, i) => s + (i.litres || 0), 0);
  const sevCls = (s: string) => (s === "critical" ? "bg-red-500/20 text-red-200" : s === "major" ? "bg-orange-500/20 text-orange-200" : "bg-yellow-500/20 text-yellow-100");
  return (
    <div className="space-y-4">
      <div className="card p-4 flex items-center gap-3">
        <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 grid place-items-center shrink-0"><Droplets className="text-ink-950" /></div>
        <div><p className="text-sm text-blue-200/75">{t("totalFiller")}</p><p className="text-2xl font-bold">{total.toFixed(1)} <span className="text-base font-medium text-blue-200/80">{t("litres")}</span></p></div>
      </div>
      {items.length === 0 ? (
        <div className="card p-8 text-center text-blue-200/70 space-y-3"><ClipboardList className="mx-auto" size={36} /><p>{t("pendEmpty")}</p></div>
      ) : items.map((it) => (
        <PendingCard key={it.id} it={it} lang={lang} t={t} sevCls={sevCls(it.severity)} confirming={confirmId === it.id} flash={mergedFlash === it.id}
          onConfirm={() => setConfirmId(it.id)} onCancel={() => setConfirmId(null)}
          onRemove={() => { setItems((p) => p.filter((x) => x.id !== it.id)); setConfirmId(null); }}
          onVerify={() => setItems((p) => p.map((x) => (x.id === it.id ? { ...x, status: "verified" } : x)))}
          onCoords={(lat, lng) => setItems((p) => p.map((x) => (x.id === it.id ? { ...x, lat, lng } : x)))} />
      ))}
    </div>
  );
}

function PendingCard({ it, lang, t, sevCls, confirming, flash, onConfirm, onCancel, onRemove, onVerify, onCoords }: any) {
  const [la, setLa] = useState(""); const [ln, setLn] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  async function useLoc() {
    setBusy(true); setMsg(t("locating"));
    const p = await getPosition(10000); setBusy(false);
    if (p) { setMsg(""); onCoords(p.lat, p.lng); } else setMsg(t("locDenied"));
  }
  function save() {
    const a = parseFloat(la), b = parseFloat(ln);
    if (!isFinite(a) || !isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) { setMsg(t("badCoords")); return; }
    setMsg(""); onCoords(a, b);
  }
  const verified = it.status === "verified";
  return (
    <div className={"card p-4 space-y-3 " + (flash ? "ring-2 ring-cyan-300" : "")}>
      <div className="flex gap-3">
        {it.thumb ? <img src={it.thumb} alt="" className="h-20 w-20 rounded-xl object-cover shrink-0 border border-blue-400/20" /> : <div className="h-20 w-20 rounded-xl bg-ink-700 shrink-0" />}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{it.id}</span>
            <span className={"chip " + (verified ? "bg-emerald-500/20 text-emerald-200" : "bg-orange-500/20 text-orange-200")}>{verified ? t("verifiedLbl") : t("pendingLbl")}</span>
            <span className={"chip " + sevCls}>{t("sev_" + it.severity)}</span>
          </div>
          <p className="text-xs text-blue-200/70">{fmtTime(it.ts, lang)}</p>
          <p className="text-sm">{t("size")}: {it.l}×{it.w}×{it.d} {t("cmUnit")}</p>
          <p className="text-sm">{t("filler")}: <b>{it.litres.toFixed(1)} {t("litres")}</b></p>
        </div>
      </div>
      {it.merges > 0 && <p className="text-xs text-cyan-200">{t("dupMergedTag")} · {t("mergedTimes", { n: it.merges, t: fmtTime(it.lastMergeTs || it.ts, lang) })}</p>}
      <div className="rounded-xl bg-ink-900/70 p-3 text-sm">
        {it.lat != null && it.lng != null ? (
          <p className="flex items-center gap-2 break-all"><MapPin size={16} className="text-cyan-300 shrink-0" />{t("gps")}: {it.lat.toFixed(6)}, {it.lng.toFixed(6)}</p>
        ) : (
          <div className="space-y-2">
            <p className="text-amber-200">{t("noGps")}</p>
            <button className="btn btn-ghost w-full" onClick={useLoc} disabled={busy}>{busy ? <Loader2 className="animate-spin" size={18} /> : <Crosshair size={18} />}{t("useLoc")}</button>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" inputMode="decimal" placeholder={t("lat")} value={la} onChange={(e) => setLa(e.target.value)} aria-label={t("lat")} />
              <input className="input" inputMode="decimal" placeholder={t("lng")} value={ln} onChange={(e) => setLn(e.target.value)} aria-label={t("lng")} />
            </div>
            <button className="btn btn-ghost w-full" onClick={save}>{t("saveCoords")}</button>
            {msg && <p className="text-xs text-red-300">{msg}</p>}
          </div>
        )}
      </div>
      {confirming ? (
        <div className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 space-y-2">
          <p className="text-sm text-red-100">{t("confirmRemove")}</p>
          <div className="grid grid-cols-2 gap-2"><button className="btn btn-red" onClick={onRemove}>{t("yesRemove")}</button><button className="btn btn-ghost" onClick={onCancel}>{t("cancel")}</button></div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-green" onClick={onVerify} disabled={verified}><CheckCircle2 size={18} />{verified ? t("verifiedLbl") : t("verify")}</button>
          <button className="btn btn-ghost" onClick={onConfirm}><Trash2 size={18} />{t("remove")}</button>
        </div>
      )}
    </div>
  );
}
