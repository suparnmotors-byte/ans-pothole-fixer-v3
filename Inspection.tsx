import { forwardRef, useImperativeHandle, useRef, useState, useEffect } from "react";
import { Camera, Image as ImageIcon, Trash2, ScanSearch, Loader2, AlertTriangle, RefreshCw, CheckCircle2, ShieldAlert, HelpCircle, Plus, Check, XCircle } from "lucide-react";
import type { Analysis, Lang } from "./types";
import { verdictOf, litresOf } from "./types";
import type { TFn } from "./i18n";
import { getEndpoints } from "./config";
import { resizeImage } from "./util";

export interface InspectionHandle { openCamera: () => void }
interface Props { lang: Lang; t: TFn; onAdd: (a: Analysis, photo: string) => Promise<{ merged: boolean; gps: boolean; alert: boolean }>; onHazard: (a: Analysis, photo: string) => Promise<void> }
const HAZARDS = ["mud_patch", "plastic_waste", "garbage_dump"];
interface Failure { code: string; detail: string }

async function callOnce(imageBase64: string, mimeType: string, lang: Lang): Promise<{ ok: true; data: Analysis } | { ok: false; status: number; code: string; detail: string }> {
  try {
    const res = await fetch(getEndpoints().analyze, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ imageBase64, mimeType, lang }) });
    let body: any = null;
    try { body = await res.json(); } catch { /* non-JSON */ }
    if (res.ok && body && body.category) return { ok: true, data: body as Analysis };
    return { ok: false, status: res.status, code: (body && body.error) || "http_" + res.status, detail: (body && body.detail) || "HTTP " + res.status };
  } catch (e: any) {
    return { ok: false, status: 0, code: "network", detail: String(e && e.message ? e.message : e) };
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const Inspection = forwardRef<InspectionHandle, Props>(function Inspection({ lang, t, onAdd, onHazard }, ref) {
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const runId = useRef(0);
  const [photo, setPhoto] = useState<{ name: string; dataUrl: string; base64: string; mime: string } | null>(null);
  const [fileMsg, setFileMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [retryN, setRetryN] = useState(0);
  const [result, setResult] = useState<Analysis | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [added, setAdded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addInfo, setAddInfo] = useState<{ merged: boolean; gps: boolean; alert: boolean } | null>(null);
  const [autoAdded, setAutoAdded] = useState(false);
  const [hazardMade, setHazardMade] = useState(false);
  const autoFor = useRef("");

  useImperativeHandle(ref, () => ({ openCamera: () => { camRef.current?.click(); } }));

  function clearOutcome() { autoFor.current = ""; setAutoAdded(false); setHazardMade(false); runId.current++; setResult(null); setFailure(null); setLoading(false); setRetryN(0); setAdded(false); setAdding(false); setAddInfo(null); }

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    clearOutcome(); setFileMsg("");
    if (!f.type.startsWith("image/")) { setPhoto(null); setFileMsg(t("notImage")); return; }
    try {
      const r = await resizeImage(f, 1024, 0.7);
      const np = { name: f.name || "photo.jpg", dataUrl: r.dataUrl, base64: r.base64, mime: r.mime };
      setPhoto(np);
      analyze(np); // auto-analyse right after the photo is chosen
    } catch { setPhoto(null); setFileMsg(t("imgReadFail")); }
  }
  function removePhoto() { clearOutcome(); setPhoto(null); setFileMsg(""); }

  async function analyze(p: { name: string; dataUrl: string; base64: string; mime: string } | null = photo) {
    if (!p) return;
    const my = ++runId.current;
    setResult(null); setFailure(null); setLoading(true); setRetryN(0);
    if (autoFor.current !== p.dataUrl) { setAdded(false); setAddInfo(null); setAutoAdded(false); setHazardMade(false); }
    let last: any = null;
    for (let n = 1; n <= 3; n++) {
      if (n > 1) { setRetryN(n); await sleep(3000); if (my !== runId.current) return; }
      const r = await callOnce(p.base64, p.mime, lang);
      if (my !== runId.current) return;
      if (r.ok) { setResult(r.data); setLoading(false); setRetryN(0); autoHandle(r.data, p.dataUrl, my); return; }
      last = r;
      const retryable = r.status === 0 || r.status === 502 || r.status === 503 || r.status === 504;
      if (!retryable || r.code === "gemini_api_error" && r.status === 502 && n >= 1 && /API key/i.test(r.detail)) break;
    }
    setFailure({ code: last.code, detail: "[" + last.status + "] " + last.code + ": " + last.detail });
    setLoading(false); setRetryN(0);
  }

  // Fully automatic routing after a successful analysis:
  // real pothole (incl. water-filled) -> Pending Work (+ Alert if critical / whole road damaged, done in App);
  // heavy mud / plastic / garbage -> Municipal Alert; speed breaker, crack only, smooth, not a road -> ignored.
  async function autoHandle(a: Analysis, dataUrl: string, my: number) {
    if (autoFor.current === dataUrl) return;
    autoFor.current = dataUrl;
    const v = verdictOf(a);
    try {
      if (v === "real") {
        setAdding(true);
        const info = await onAdd(a, dataUrl);
        if (my === runId.current) { setAddInfo(info); setAdded(true); setAutoAdded(true); }
      } else if (v === "ignored" && HAZARDS.includes(a.category) && (a.severity === "major" || a.severity === "critical")) {
        await onHazard(a, dataUrl);
        if (my === runId.current) setHazardMade(true);
      }
    } catch { /* leave the manual button available */ } finally { if (my === runId.current) setAdding(false); }
  }

  useEffect(() => { if (result || failure) setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }, [result, failure]);

  async function add() {
    if (!result || !photo || added || adding) return;
    setAdding(true);
    try { const info = await onAdd(result, photo.dataUrl); setAddInfo(info); setAdded(true); } finally { setAdding(false); }
  }

  const failText = failure ? (failure.code === "missing_key" ? t("noKeyMsg") : failure.code === "bad_request" ? t("badReqMsg") : failure.code === "network" ? t("netMsg") : t("busyMsg")) : "";

  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-3">
        <p className="text-sm text-blue-200/80">{t("photoHint")}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button className="btn btn-primary" onClick={() => camRef.current?.click()}><Camera size={20} />{t("takePhoto")}</button>
          <button className="btn btn-ghost" onClick={() => galRef.current?.click()}><ImageIcon size={20} />{t("chooseGallery")}</button>
        </div>
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
        <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={pick} />
        {fileMsg && <p className="flex gap-2 text-sm text-red-300" role="alert"><XCircle size={18} className="shrink-0 mt-0.5" />{fileMsg}</p>}
        {photo ? (
          <div className="space-y-3">
            <img src={photo.dataUrl} alt="" className="w-full max-h-72 object-contain rounded-xl bg-black/40 border border-blue-400/20" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-blue-200/70 truncate min-w-0">{photo.name}</span>
              <button className="btn btn-ghost !min-h-[2.5rem] !py-1 text-sm shrink-0" onClick={removePhoto}><Trash2 size={16} />{t("removePhoto")}</button>
            </div>
            <button className="btn btn-primary w-full" onClick={() => analyze()} disabled={loading}>
              {loading ? <Loader2 size={20} className="animate-spin" /> : <ScanSearch size={20} />}{t("analyze")}
            </button>
          </div>
        ) : <p className="text-sm text-blue-200/50">{t("noPhotoYet")}</p>}
      </div>

      <div ref={resultRef} className="scroll-mt-28 space-y-4">
        {loading && (
          <div className="card p-5 flex items-center gap-3" role="status">
            <Loader2 className="animate-spin text-cyan-300 shrink-0" />
            <span>{retryN > 1 ? t("retrying", { n: retryN }) : t("analyzing")}</span>
          </div>
        )}
        {failure && !loading && (
          <div className="rounded-2xl border border-red-400/40 bg-red-500/10 p-4 space-y-3" role="alert">
            <p className="flex gap-2 text-red-200 font-medium"><AlertTriangle className="shrink-0 mt-0.5" size={20} />{failText}</p>
            <button className="btn btn-red w-full" onClick={() => analyze()}><RefreshCw size={18} />{t("retry")}</button>
            <details className="text-xs text-slate-400"><summary className="cursor-pointer">{t("techDetail")}</summary><p className="mt-1 break-words">{failure.detail}</p></details>
          </div>
        )}
        {result && !loading && <ResultView a={result} lang={lang} t={t} added={added} adding={adding} addInfo={addInfo} onAdd={add} autoAdded={autoAdded} hazardMade={hazardMade} />}
      </div>
    </div>
  );
});
export default Inspection;

function sevStyle(s: string) {
  return s === "critical" ? "bg-red-500/20 text-red-200 border border-red-400/40" : s === "major" ? "bg-orange-500/20 text-orange-200 border border-orange-400/40" : s === "minor" ? "bg-yellow-500/20 text-yellow-100 border border-yellow-400/40" : "bg-slate-500/20 text-slate-200 border border-slate-400/30";
}

function ResultView({ a, lang, t, added, adding, addInfo, onAdd, autoAdded, hazardMade }: { a: Analysis; lang: Lang; t: TFn; added: boolean; adding: boolean; addInfo: { merged: boolean; gps: boolean; alert: boolean } | null; onAdd: () => void; autoAdded: boolean; hazardMade: boolean }) {
  const v = verdictOf(a);
  const catLabel = t("cat_" + a.category);
  const notRoad = v === "notroad";
  const noSize = notRoad || v === "smooth";
  const yn = (b: boolean) => (notRoad ? t("na") === "N/A" ? t("no") : t("no") : b ? t("yes") : t("no"));
  const sizeVal = (n: number | null) => (noSize || n == null ? t("na") : n + " " + t("cmUnit"));
  const lit = noSize || !(a.category === "pothole" || a.category === "waterlogged_pothole") ? null : litresOf(a.estimated_length_cm, a.estimated_width_cm, a.estimated_depth_cm);
  const sev = notRoad ? "none" : a.severity;
  const est = " (" + t("aiEst") + ")";

  const banner = {
    real: { cls: "from-cyan-400/25 to-emerald-400/20 border-cyan-300/50 text-cyan-50", icon: <CheckCircle2 size={30} className="text-emerald-300" />, title: t("v_real") },
    ignored: { cls: "from-amber-400/25 to-orange-400/15 border-amber-300/50 text-amber-50", icon: <ShieldAlert size={30} className="text-amber-300" />, title: t("v_ignored", { x: catLabel }) },
    notroad: { cls: "from-slate-500/25 to-slate-600/20 border-slate-400/40 text-slate-100", icon: <HelpCircle size={30} className="text-slate-300" />, title: t("v_notroad") },
    smooth: { cls: "from-emerald-400/25 to-teal-400/15 border-emerald-300/50 text-emerald-50", icon: <CheckCircle2 size={30} className="text-emerald-300" />, title: t("v_smooth") },
    unclear: { cls: "from-yellow-300/25 to-amber-300/15 border-yellow-200/50 text-yellow-50", icon: <AlertTriangle size={30} className="text-yellow-300" />, title: t("v_unclear") }
  }[v];

  const rows: [string, string, boolean?][] = [
    [t("r_surface"), a.is_road_surface ? t("yes") : t("no")],
    [t("r_category"), catLabel],
    [t("r_real"), v === "real" ? t("yes") : t("no")],
    [t("r_conf"), notRoad ? t("na") : a.confidence + "%"],
    [t("r_cond"), notRoad ? t("na") : t("cond_" + a.surface_condition)],
    [t("r_water"), notRoad ? t("no") : a.water_present ? t("detected") : t("no")],
    [t("r_mud"), notRoad ? t("no") : a.mud_present ? t("detected") : t("no")],
    [t("r_plastic"), notRoad ? t("no") : a.polythene_or_plastic_present ? t("visible") : t("no")],
    [t("r_garbage"), notRoad ? t("no") : a.garbage_present ? t("visible") : t("no")],
    [t("r_roadtype"), notRoad ? t("na") : t("road_" + a.road_type)],
    [t("r_whole"), notRoad ? t("no") : a.whole_road_damaged ? t("yes") : t("no")],
    [t("r_len") + est, sizeVal(a.estimated_length_cm)],
    [t("r_wid") + est, sizeVal(a.estimated_width_cm)],
    [t("r_dep") + est, sizeVal(a.estimated_depth_cm)],
    [t("r_shape"), noSize || !a.shape ? t("na") : t("shape_" + a.shape)],
    [t("r_sev"), t("sev_" + sev), true],
    [t("r_fill"), lit == null ? t("na") : lit.toFixed(1) + " " + t("litres")]
  ];
  void yn;

  return (
    <div className="space-y-4">
      <div className={"rounded-2xl border bg-gradient-to-br p-4 " + banner.cls}>
        <div className="flex items-center gap-3">{banner.icon}
          <div className="min-w-0"><p className="text-lg font-bold leading-tight break-words">{banner.title}</p>
            {v === "real" && <p className="text-sm opacity-90">{t("confidence")}: {a.confidence}%</p>}
          </div>
        </div>
        {notRoad && a.what_is_seen && <p className="mt-3 text-sm">{t("seemsLike", { x: a.what_is_seen })}</p>}
        {notRoad && <p className="mt-1 text-sm font-medium">{t("notRoadTip")}</p>}
      </div>

      {hazardMade && <p className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-100">{t("hazardAlert", { x: catLabel })}</p>}

      {v === "real" && (
        <div className="space-y-2">
          <button className={"btn w-full " + (added ? "btn-green" : "btn-amber")} onClick={onAdd} disabled={added || adding}>
            {added ? <Check size={20} /> : adding ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} />}{added ? t("added") : adding ? t("adding") : t("addQueue")}
          </button>
          {addInfo && (
            <div className="text-sm space-y-1 text-blue-100/90">
              <p>{addInfo.merged ? t("mergedMsg") : autoAdded ? t("autoAdded") : t("addedMsg")}</p>
              {!addInfo.gps && <p className="text-amber-200">{t("gpsSkipped")}</p>}
              {addInfo.alert && <p className="text-red-200">{t("alertMade")}</p>}
            </div>
          )}
        </div>
      )}

      <div className="card overflow-hidden">
        <table className="w-full text-sm table-fixed">
          <tbody>
            {rows.map(([k, val, isSev], i) => (
              <tr key={i} className={i % 2 ? "bg-white/[0.02]" : ""}>
                <td className="py-2.5 pl-4 pr-2 text-blue-200/75 w-1/2 align-top break-words">{k}</td>
                <td className="py-2.5 pr-4 font-semibold break-words">{isSev ? <span className={"chip " + sevStyle(sev)}>{val}</span> : val}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!notRoad && (
        <>
          <div className="card p-4"><p className="text-xs text-cyan-300 font-semibold mb-1">{t("whyEn")}</p><p className="text-sm leading-relaxed">{a.reason_en || t("na")}</p></div>
          <div className="card p-4"><p className="text-xs text-cyan-300 font-semibold mb-1">{t("whyHi")}</p><p className="text-sm leading-relaxed">{a.reason_hi || t("na")}</p></div>
        </>
      )}
      <p className="text-xs text-slate-500 text-center">{t("analysedBy", { x: a.model_used })}</p>
      <span className="hidden">{lang}</span>
    </div>
  );
}
