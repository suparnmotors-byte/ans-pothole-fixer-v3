import { useCallback, useEffect, useRef, useState } from "react";
import { Usb, Bluetooth, FlaskConical, Plug, Unplug, Send, Activity, Cpu, Camera, MapPin, Gauge, Waves, Sprout, Car, BatteryMedium, OctagonAlert, Copy, ChevronDown, Wifi, TriangleAlert } from "lucide-react";
import type { Lang } from "./types";
import type { TFn } from "./i18n";
import { getEndpoints } from "./config";
import { copyText, fmtClock } from "./util";
import { SKETCH } from "./sketch";

type Mode = "sim" | "serial" | "ble";
type Tele = Record<string, { v: number; ts: number }>;
interface Line { dir: "tx" | "rx" | "sys"; text: string; ts: number }
interface JoltEvt { ts: number; v: number; gps: { lat: number; lng: number } | null; simulated: boolean }
interface Props { lang: Lang; t: TFn; onTakePhoto: () => void; onGps: (g: { lat: number; lng: number; ts: number }) => void }

const KEYS: Record<string, string> = { jolt: "jolt", lat: "lat", lng: "lng", lon: "lng", dist: "dist", soil: "soil", batt: "batt", rear: "rear", estop: "estop", cam: "cam" };

export function parseLine(line: string): Record<string, number> | null {
  const s = line.trim(); if (!s) return null;
  const out: Record<string, number> = {};
  try {
    if (s[0] === "{") {
      const o = JSON.parse(s);
      if (o && typeof o === "object") for (const k of Object.keys(o)) { const kk = KEYS[k.toLowerCase()]; const n = typeof o[k] === "boolean" ? (o[k] ? 1 : 0) : Number(o[k]); if (kk && isFinite(n)) out[kk] = n; }
    } else {
      for (const part of s.split(/[,;]\s*/)) {
        const m = part.match(/^\s*([A-Za-z_]+)\s*[:=]\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (m) { const kk = KEYS[m[1].toLowerCase()]; if (kk) out[kk] = Number(m[2]); }
      }
    }
  } catch { return null; }
  return Object.keys(out).length ? out : null;
}

export default function Hardware({ lang, t, onTakePhoto, onGps }: Props) {
  const nav: any = typeof navigator !== "undefined" ? navigator : {};
  const hasSerial = !!nav.serial, hasBle = !!nav.bluetooth;
  const [mode, setMode] = useState<Mode>("sim");
  const [conn, setConn] = useState(false);
  const [tele, setTele] = useState<Tele>({});
  const [term, setTerm] = useState<Line[]>([]);
  const [log, setLog] = useState<{ ts: number; text: string }[]>([]);
  const [cmd, setCmd] = useState("");
  const [evt, setEvt] = useState<JoltEvt | null>(null);
  const [aiTest, setAiTest] = useState<any>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [showSketch, setShowSketch] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const portRef = useRef<any>(null); const readerRef = useRef<any>(null); const writerRef = useRef<any>(null);
  const bleRef = useRef<any>(null); const chRef = useRef<any>(null); const bleHandler = useRef<any>(null);
  const simTimer = useRef<any>(null); const buf = useRef(""); const lastEvt = useRef(0); const modeRef = useRef<Mode>("sim"); const connRef = useRef(false);
  const termEnd = useRef<HTMLDivElement>(null);
  modeRef.current = mode; connRef.current = conn;

  const addLog = useCallback((text: string) => setLog((l) => [...l.slice(-99), { ts: Date.now(), text }]), []);
  const addTerm = useCallback((dir: Line["dir"], text: string) => setTerm((l) => [...l.slice(-199), { dir, text, ts: Date.now() }]), []);

  const ingest = useCallback((vals: Record<string, number>, simulated: boolean) => {
    const now = Date.now();
    setTele((p) => { const n = { ...p }; for (const k of Object.keys(vals)) n[k] = { v: vals[k], ts: now }; return n; });
    if (!simulated && isFinite(vals.lat) && isFinite(vals.lng) && !(vals.lat === 0 && vals.lng === 0)) onGps({ lat: vals.lat, lng: vals.lng, ts: now });
    if (vals.jolt !== undefined && vals.jolt > 1.5 && now - lastEvt.current > 3000) {
      lastEvt.current = now;
      setEvt((prev) => {
        const gps = !simulated && isFinite(vals.lat) && isFinite(vals.lng) ? { lat: vals.lat, lng: vals.lng } : null;
        return { ts: now, v: vals.jolt, gps: gps || (prev && !simulated && prev.gps) || null, simulated };
      });
    }
  }, [onGps]);

  const feed = useCallback((chunk: string) => {
    buf.current += chunk;
    const parts = buf.current.split(/\r?\n/); buf.current = parts.pop() || "";
    if (buf.current.length > 2000) buf.current = "";
    for (const ln of parts) {
      if (!ln.trim()) continue;
      addTerm("rx", ln);
      const v = parseLine(ln);
      if (v) ingest(v, false);
      else if (ln.trim()[0] === "{") addLog(t("logBadLine"));
    }
  }, [addTerm, addLog, ingest, t]);

  // Simulation
  useEffect(() => {
    if (mode !== "sim" || !conn) return;
    addLog(t("logSimOn")); let i = 0;
    simTimer.current = setInterval(() => {
      i++;
      const jolt = Math.random() < 0.12 ? 1.6 + Math.random() * 0.9 : 0.2 + Math.random() * 0.9;
      const v = { jolt: Math.round(jolt * 100) / 100, dist: Math.round(25 + Math.random() * 40), soil: Math.round(40 + Math.random() * 30), batt: Math.max(5, 90 - Math.floor(i / 20)), rear: Math.random() < 0.15 ? 1 : 0, estop: 0 };
      ingest(v, true);
      addTerm("rx", "[SIM] " + JSON.stringify(v));
    }, 1000);
    return () => { clearInterval(simTimer.current); addLog(t("logSimOff")); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, conn]);

  useEffect(() => { termEnd.current?.scrollIntoView({ block: "nearest" }); }, [term]);

  async function cleanup(logIt: boolean) {
    try { clearInterval(simTimer.current); } catch { /* */ }
    try { if (readerRef.current) { await readerRef.current.cancel().catch(() => {}); } } catch { /* */ }
    try { writerRef.current?.releaseLock?.(); } catch { /* */ }
    try { await portRef.current?.close?.(); if (logIt && portRef.current) addLog(t("logPortClosed")); } catch { /* */ }
    try {
      if (chRef.current && bleHandler.current) chRef.current.removeEventListener("characteristicvaluechanged", bleHandler.current);
      if (bleRef.current?.gatt?.connected) { bleRef.current.gatt.disconnect(); if (logIt) addLog(t("logBleClosed")); }
    } catch { /* */ }
    portRef.current = readerRef.current = writerRef.current = bleRef.current = chRef.current = null; buf.current = "";
    setConn(false);
  }
  useEffect(() => () => { cleanup(false); }, []); // eslint-disable-line

  async function connect() {
    setNotice("");
    if (mode === "sim") { setConn(true); return; }
    try {
      if (mode === "serial") {
        if (!hasSerial) { setNotice(t("noSerial")); return; }
        const port = await nav.serial.requestPort();
        await port.open({ baudRate: 9600 });
        portRef.current = port; setConn(true); addLog(t("logPortOpen"));
        writerRef.current = port.writable.getWriter();
        const dec = new TextDecoder();
        readerRef.current = port.readable.getReader();
        (async () => {
          try {
            for (;;) { const { value, done } = await readerRef.current.read(); if (done) break; if (value) feed(dec.decode(value, { stream: true })); }
          } catch { /* unplugged */ }
          if (portRef.current === port && connRef.current) { addLog(t("logUnplug")); await cleanup(false); }
        })();
      } else {
        if (!hasBle) { setNotice(t("noBle")); return; }
        const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [0xffe0] });
        bleRef.current = dev;
        dev.addEventListener("gattserverdisconnected", () => { if (bleRef.current === dev) { addLog(t("logLost")); cleanup(false); } });
        const server = await dev.gatt.connect();
        const svc = await server.getPrimaryService(0xffe0);
        const ch = await svc.getCharacteristic(0xffe1);
        chRef.current = ch; const dec = new TextDecoder();
        bleHandler.current = (e: any) => feed(dec.decode(e.target.value));
        ch.addEventListener("characteristicvaluechanged", bleHandler.current);
        await ch.startNotifications();
        setConn(true); addLog(t("logBleOpen"));
      }
    } catch (e: any) {
      const m = String(e && e.name ? e.name : "");
      addLog(m === "NotFoundError" || m === "AbortError" ? t("logCancel") : t("logFail") + ": " + (e && e.message ? e.message : m));
      await cleanup(false);
    }
  }

  async function sendRaw(text: string) {
    const line = text.trim(); if (!line) return;
    if (mode === "sim" || !conn) { addTerm("sys", mode === "sim" ? t("simReply") : t("notConnectedSend")); return; }
    try {
      const data = new TextEncoder().encode(line + "\n");
      if (mode === "serial" && writerRef.current) await writerRef.current.write(data);
      else if (mode === "ble" && chRef.current) {
        for (let i = 0; i < data.length; i += 20) {
          const part = data.slice(i, i + 20);
          if (chRef.current.writeValueWithoutResponse) await chRef.current.writeValueWithoutResponse(part); else await chRef.current.writeValue(part);
        }
      }
      addTerm("tx", line);
    } catch (e: any) { addTerm("sys", "ERR: " + (e && e.message)); }
  }
  function submit() { const c = cmd; setCmd(""); sendRaw(c); }

  async function testAi() {
    setAiBusy(true); setAiTest(null); const t0 = performance.now();
    try {
      const r = await fetch(getEndpoints().health); const j = await r.json();
      setAiTest({ ok: r.ok && j.ok, hasKey: !!j.hasKey, models: j.models || [], ms: Math.round(performance.now() - t0) });
    } catch { setAiTest({ ok: false, ms: Math.round(performance.now() - t0) }); }
    setAiBusy(false);
  }

  const sim = mode === "sim";
  const st = (k: string[]): { s: "on" | "off" | "sim"; ts: number; has: boolean } => {
    const ts = Math.max(0, ...k.map((x) => tele[x]?.ts || 0)); const has = ts > 0;
    return { s: !conn || !has ? "off" : sim ? "sim" : "on", ts, has };
  };
  const val = (k: string, u = "", d = 1) => (tele[k] ? (Number.isInteger(tele[k].v) ? tele[k].v : tele[k].v.toFixed(d)) + u : null);
  const gpsVal = tele.lat && tele.lng ? tele.lat.v.toFixed(5) + ", " + tele.lng.v.toFixed(5) : null;
  const cards: { icon: any; name: string; keys: string[]; value: string | null; override?: "on" | "off" | "sim" }[] = [
    { icon: Cpu, name: t("c_mega"), keys: ["jolt", "dist", "soil", "batt"], value: conn ? (mode === "serial" ? "USB 9600" : mode === "ble" ? "via BLE" : "—") : null },
    { icon: Bluetooth, name: t("c_bt"), keys: [], value: mode === "ble" && conn ? "0xFFE0 / 0xFFE1" : null, override: mode === "ble" && conn ? "on" : sim && conn ? "sim" : "off" },
    { icon: Camera, name: t("c_cam"), keys: ["cam"], value: val("cam") },
    { icon: MapPin, name: t("c_gps"), keys: ["lat", "lng"], value: gpsVal },
    { icon: Activity, name: t("c_acc"), keys: ["jolt"], value: val("jolt", " g", 2) },
    { icon: Waves, name: t("c_dist"), keys: ["dist"], value: val("dist", " cm") },
    { icon: Sprout, name: t("c_soil"), keys: ["soil"], value: val("soil", " %") },
    { icon: Car, name: t("c_rear"), keys: ["rear"], value: tele.rear ? (tele.rear.v ? "!" : "OK") : null },
    { icon: BatteryMedium, name: t("c_batt"), keys: ["batt"], value: val("batt", " %") },
    { icon: OctagonAlert, name: t("c_estop"), keys: ["estop"], value: tele.estop ? (tele.estop.v ? t("estopOn") : t("estopOff")) : null }
  ];

  const modes: { id: Mode; icon: any; label: string }[] = [{ id: "sim", icon: FlaskConical, label: t("mode_sim") }, { id: "serial", icon: Usb, label: t("mode_serial") }, { id: "ble", icon: Bluetooth, label: t("mode_ble") }];
  const unsupported = (mode === "serial" && !hasSerial) ? t("noSerial") : (mode === "ble" && !hasBle) ? t("noBle") : "";

  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-3">
        <p className="font-bold flex items-center gap-2"><Plug size={18} className="text-cyan-300" />{t("hwTitle")}</p>
        <div className="grid grid-cols-3 gap-2">
          {modes.map((m) => (
            <button key={m.id} disabled={conn} onClick={() => { setMode(m.id); setNotice(""); }} className={"btn !px-1 flex-col !gap-1 text-xs sm:text-sm " + (mode === m.id ? "btn-primary" : "btn-ghost")}><m.icon size={20} />{m.label}</button>
          ))}
        </div>
        <p className="text-xs text-blue-200/75">{mode === "sim" ? t("simNote") : mode === "serial" ? t("serialInfo") : t("bleInfo")}</p>
        <p className="text-xs text-amber-200 flex gap-2"><TriangleAlert size={14} className="shrink-0 mt-0.5" />{t("hc05")}</p>
        {(unsupported || notice) && <p className="text-sm text-red-300" role="alert">{unsupported || notice}</p>}
        {conn ? <button className="btn btn-red w-full" onClick={() => cleanup(true)}><Unplug size={18} />{t("disconnect")}</button>
          : <button className="btn btn-primary w-full" onClick={connect} disabled={!!unsupported}><Plug size={18} />{t("connect")}</button>}
        <p className="text-xs"><span className={"chip " + (conn ? (sim ? "bg-violet-500/25 text-violet-200" : "bg-emerald-500/20 text-emerald-200") : "bg-slate-500/25 text-slate-300")}>{conn ? (sim ? t("simulated") : t("connected")) : t("disconnected")}</span></p>
      </div>

      {evt && (
        <div className="rounded-2xl border border-amber-300/50 bg-gradient-to-br from-amber-400/20 to-orange-500/10 p-4 space-y-2">
          <p className="font-bold flex items-center gap-2 text-amber-100"><TriangleAlert size={20} />{t("joltEvent")}{evt.simulated && <span className="chip bg-violet-500/30 text-violet-100">{t("simulated")}</span>}</p>
          <p className="text-sm">{t("joltAt", { v: evt.v.toFixed(2), t: fmtClock(evt.ts) })}</p>
          <p className="text-sm text-amber-100/90 break-all">{evt.gps ? t("joltGps", { x: evt.gps.lat.toFixed(6) + ", " + evt.gps.lng.toFixed(6) }) : t("joltNoGps")}</p>
          <button className="btn btn-amber w-full" onClick={onTakePhoto}><Camera size={18} />{t("takeAnalyse")}</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {cards.map((c, i) => {
          const s = c.override ? { s: c.override, ts: tele.jolt?.ts || 0 } : st(c.keys);
          return (
            <div key={i} className="card p-3 flex items-center gap-3">
              <div className={"h-10 w-10 rounded-xl grid place-items-center shrink-0 " + (s.s === "on" ? "bg-emerald-500/20 text-emerald-300" : s.s === "sim" ? "bg-violet-500/25 text-violet-200" : "bg-slate-600/30 text-slate-400")}><c.icon size={20} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{c.name}</p>
                <p className="text-xs text-blue-200/70">{s.s === "sim" ? t("simulated") : s.s === "on" ? t("connected") : t("disconnected")}{s.ts > 0 && c.keys.length > 0 ? " · " + t("lastUpd") + " " + fmtClock(s.ts) : ""}</p>
              </div>
              <p className="text-sm font-bold text-cyan-200 text-right break-all max-w-[40%]">{c.value ?? t("noData")}{s.s === "sim" && c.value ? <span className="block text-[10px] text-violet-300">{t("simulated")}</span> : null}</p>
            </div>
          );
        })}
      </div>

      <div className="card p-4 space-y-3">
        <p className="font-bold">{t("terminal")}</p>
        <div className="h-44 overflow-y-auto rounded-xl bg-ink-950 border border-blue-400/15 p-2 font-mono text-xs space-y-0.5">
          {term.length === 0 && <p className="text-slate-500">{t("termEmpty")}</p>}
          {term.map((l, i) => <p key={i} className={"break-all " + (l.dir === "tx" ? "text-cyan-300" : l.dir === "rx" ? "text-emerald-300" : "text-amber-300")}>{l.dir === "tx" ? "→ " : l.dir === "rx" ? "← " : "• "}{l.text}</p>)}
          <div ref={termEnd} />
        </div>
        <div className="flex gap-2">
          <input className="input" value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} placeholder={t("typeCmd")} aria-label={t("typeCmd")} />
          <button className="btn btn-primary shrink-0" onClick={submit}><Send size={18} />{t("sendBtn")}</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button className="btn btn-ghost !px-1 text-xs" onClick={() => sendRaw("PING")}>{t("ping")}</button>
          <button className="btn btn-ghost !px-1 text-xs" onClick={() => sendRaw("STATUS")}>{t("statusCmd")}</button>
          <button className="btn btn-red !px-1 text-xs" onClick={() => sendRaw("EMERGENCY STOP")}>{t("estopCmd")}</button>
        </div>
      </div>

      <div className="card p-4 space-y-2">
        <p className="font-bold">{t("connLog")}</p>
        <div className="max-h-32 overflow-y-auto text-xs space-y-1 text-blue-100/80">
          {log.length === 0 ? <p className="text-slate-500">{t("termEmpty")}</p> : log.slice().reverse().map((l, i) => <p key={i}><span className="text-slate-500">{fmtClock(l.ts)}</span> {l.text}</p>)}
        </div>
      </div>

      <div className="card p-4 space-y-3">
        <button className="btn btn-ghost w-full" onClick={testAi} disabled={aiBusy}><Wifi size={18} />{aiBusy ? t("testing") : t("testAi")}</button>
        {aiTest && (aiTest.ok ? (
          <div className="text-sm space-y-1"><p className="text-emerald-300 font-semibold">{t("aiOk")}</p>
            <p>{t("hasKey")}: <b className={aiTest.hasKey ? "text-emerald-300" : "text-red-300"}>{aiTest.hasKey ? t("yesWord") : t("noWord")}</b></p>
            <p>{t("respTime")}: {aiTest.ms} ms</p><p className="break-words">{t("modelsLbl")}: {aiTest.models.join(", ")}</p></div>
        ) : <p className="text-sm text-red-300">{t("testFail")} ({aiTest.ms} ms)</p>)}
      </div>

      <div className="card p-4 space-y-3">
        <button className="w-full flex items-center justify-between font-bold min-h-[2.75rem]" onClick={() => setShowSketch((s) => !s)} aria-expanded={showSketch}>{t("sketchTitle")}<ChevronDown className={"transition-transform " + (showSketch ? "rotate-180" : "")} /></button>
        {showSketch && (
          <>
            <button className="btn btn-ghost w-full" onClick={async () => { await copyText(SKETCH); setCopied(true); setTimeout(() => setCopied(false), 2000); }}><Copy size={18} />{copied ? t("copied") : t("copySketch")}</button>
            <pre className="max-h-80 overflow-auto rounded-xl bg-ink-950 p-3 text-[11px] leading-snug text-cyan-100 border border-blue-400/15">{SKETCH}</pre>
          </>
        )}
      </div>
      <span className="hidden">{lang}</span>
    </div>
  );
}
