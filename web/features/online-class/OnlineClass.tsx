"use client";
import { useEffect, useRef, useState } from "react";
import type { Room, Participant, RemoteTrack, Track, VideoQuality } from "livekit-client";
import { api, json } from "../notifications/types";
import { normalizeConnectUrl } from "./connect-url";
import "./online-class.css";

type Settings = { enabled: boolean; recordingEnabled: boolean; url: string; apiKey: string; hasSecret: boolean; ready: boolean };
type Recording = { id: string; title: string; classTitle: string; status: string; size: number; durationSeconds: number; error?: string; startedAt: string; endedAt?: string; canDelete: boolean };
type Session = { id: string; title: string; classTitle: string; startsAt: string; endsAt: string; joinable: boolean; teacher: boolean };
type Health = { publicUrl: string; internalUrl: string; internalOk: boolean; detail: string };
type Data = { health?: Health;
  enabled: boolean; recordingEnabled: boolean; canManage: boolean; role: string; name: string;
  settings?: Settings; sessions: Session[];
  attendance?: { name: string; role: string; room: string; joinedAt: string; leftAt?: string }[];
};
type Join = { url: string; token: string; room: string; title: string; teacher: boolean; sessionId?: string; recordingEnabled: boolean; canRecord: boolean };
type ChatMsg = { from: string; text: string; mine?: boolean };

const fa = (v: string | number) => String(v).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const time = (iso: string) => new Intl.DateTimeFormat("fa-IR", { weekday: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dayTime = (iso: string) => new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const mb = (n: number) => n ? fa((n / 1048576).toFixed(n > 10485760 ? 0 : 1)) + " مگابایت" : "";
const recLabel = (st: string) => st === "ready" ? "آمادهٔ دانلود" : st === "failed" ? "ناموفق" : st === "stopping" ? "در حال آماده‌سازی…" : "در حال ضبط";

const I = ({ d }: { d: string }) => (<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>);
const icons = {
  mic: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM5 11a7 7 0 0 0 14 0M12 18v3",
  cam: "M3 8a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM16 11l5-3v8l-5-3",
  share: "M12 15V4m0 0L8 8m4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
  hand: "M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5v-1a1.5 1.5 0 0 1 3 0V11m0-6a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.3L4 13.5c-.4-1 .8-2 1.7-1.3L8 14",
  rec: "M12 12h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z",
  low: "M4 18v-3m5 3V12m5 6V8m5 10V5",
  leave: "M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3m7 14 5-5-5-5m5 5H9",
  users: "M16 20v-1.5c0-2-1.8-3.5-4-3.5s-4 1.5-4 3.5V20m8-11a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  chat: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z",
};
const initial = (name: string) => name.replace(/\s*\(.*\)$/, "").trim().charAt(0) || "؟";

export function OnlineClass({ center, mock }: { center: string; mock?: boolean }) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/online-class";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState({ enabled: false, recordingEnabled: false, url: "", apiKey: "", apiSecret: "" });
  const [rec, setRec] = useState<Recording | null>(null);
  const [recBusy, setRecBusy] = useState(false);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [join, setJoin] = useState<Join | null>(null);
  const [connected, setConnected] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [mic, setMic] = useState(false);
  const [cam, setCam] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [low, setLow] = useState(false);
  const [hand, setHand] = useState(false);
  const [hands, setHands] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [chat, setChat] = useState<ChatMsg[]>(mock ? [{ from: "سارا امینی", text: "سلام استاد، صدا واضح است." }, { from: "رؤیا احمدی", text: "سلام بچه‌ها، شروع می‌کنیم.", mine: true }] : []);
  const [draft, setDraft] = useState("");
  const roomRef = useRef<Room | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  async function load() {
    const d = await api<Data>(root);
    setData(d);
    if (d.settings) setForm({ enabled: d.settings.enabled, recordingEnabled: d.settings.recordingEnabled, url: normalizeConnectUrl(d.settings.url, location.protocol, location.hostname), apiKey: d.settings.apiKey, apiSecret: "" });
    if (d.enabled) {
      try { setRecordings((await api<{ recordings: Recording[] }>(root + "/recordings")).recordings); } catch { /* recordings optional */ }
    }
  }
  useEffect(() => {
    if (mock) {
      setData({ enabled: true, recordingEnabled: true, canManage: true, role: "teacher", name: "رؤیا احمدی", sessions: [], settings: { enabled: true, recordingEnabled: true, url: "wss://live.example.ir", apiKey: "arezo", hasSecret: true, ready: true } });
      setJoin({ url: "", token: "", room: "mock", title: "ریاضی دهم", teacher: true, sessionId: "mock", recordingEnabled: true, canRecord: true });
      setRecordings([{ id: "mock1", title: "ریاضی دهم", classTitle: "دهم الف", status: "ready", size: 48234496, durationSeconds: 2700, startedAt: new Date().toISOString(), canDelete: true }]);
      setConnected(true); setMic(true); setCam(true); setLow(true);
      setRec({ id: "mockrec", title: "ریاضی دهم", classTitle: "دهم الف", status: "recording", size: 0, durationSeconds: 0, startedAt: new Date().toISOString(), canDelete: false });
      setPeople(["رؤیا احمدی (دبیر)", "سارا امینی", "مریم کریمی", "زهرا محمدی"]);
      setHands(["سارا امینی"]);
      setForm({ enabled: true, recordingEnabled: true, url: "wss://live.example.ir", apiKey: "arezo", apiSecret: "" });
      return;
    }
    load().catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(""); setStatus("");
    try {
      await api(root + "/settings", json("PUT", form));
      setStatus(form.enabled ? "کلاس آنلاین فعال شد و برای کاربران نمایش داده می‌شود." : "کلاس آنلاین غیرفعال و از دید کاربران پنهان شد.");
      await load();
    } catch (err) { setError((err as Error).message); }
  }

  function attach(track: RemoteTrack | Track, who: string) {
    const stage = stageRef.current;
    if (!stage) return;
    const el = (track as RemoteTrack).attach();
    el.dataset.who = who;
    el.className = track.kind === "video" ? "oc-video" : "oc-audio";
    if (track.kind === "video") {
      const box = document.createElement("figure");
      box.className = "oc-tile"; box.dataset.who = who;
      const cap = document.createElement("figcaption"); cap.textContent = who;
      box.append(el, cap); stage.append(box);
    } else stage.append(el);
  }
  function detach(who: string) {
    stageRef.current?.querySelectorAll(`[data-who="${CSS.escape(who)}"]`).forEach((n) => n.remove());
  }

  async function enter(sessionId: string) {
    setError("");
    try {
      const j = await api<Join>(root + "/join", json("POST", { sessionId }));
      setJoin(j);
      // LiveKit (~600KB) loads only when actually joining a class, not when
      // opening the online-class page or its settings.
      const { Room, RoomEvent, Track, VideoQuality } = await import("livekit-client");
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      const refresh = () => setPeople([room.localParticipant.name + " (شما)", ...[...room.remoteParticipants.values()].map((p) => p.name || p.identity)]);
      room.on(RoomEvent.ParticipantConnected, refresh);
      room.on(RoomEvent.ParticipantDisconnected, (p: Participant) => { detach(p.name || p.identity); refresh(); });
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p: Participant) => {
        if (low && track.kind === Track.Kind.Video) (track as unknown as { setVideoQuality?: (q: VideoQuality) => void }).setVideoQuality?.(VideoQuality.LOW);
        attach(track, p.name || p.identity);
      });
      room.on(RoomEvent.TrackUnsubscribed, (_t, _pub, p: Participant) => detach(p.name || p.identity));
      room.on(RoomEvent.DataReceived, (payload, p) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload));
          if (msg.type === "chat") setChat((c) => [...c, { from: p?.name || "همکلاسی", text: String(msg.text).slice(0, 500) }]);
          if (msg.type === "hand") setHands((h) => msg.up ? [...new Set([...h, p?.name || ""])] : h.filter((x) => x !== (p?.name || "")));
        } catch { /* ignore */ }
      });
      room.on(RoomEvent.Disconnected, () => setConnected(false));
      // Mobile browsers may block remote audio until a user gesture;
      // surface that instead of a silent class with no sound.
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
      await room.connect(normalizeConnectUrl(j.url, location.protocol, location.hostname), j.token, { autoSubscribe: true });
      try { await room.startAudio(); } catch { /* button below retries */ }
      setAudioBlocked(!room.canPlaybackAudio);
      setConnected(true); refresh();
      if (j.teacher) {
        // Device problems must not look like a connection failure or kick
        // the teacher out of an already-connected room.
        try { await room.localParticipant.setMicrophoneEnabled(true); setMic(true); }
        catch { setStatus("به کلاس وصل شدید، ولی میکروفون فعال نشد؛ اجازهٔ مرورگر را بررسی کنید."); }
        try {
          await room.localParticipant.setCameraEnabled(true); setCam(true);
          room.localParticipant.videoTrackPublications.forEach((pub) => { if (pub.track) attach(pub.track as unknown as RemoteTrack, j.title); });
        } catch { setStatus("به کلاس وصل شدید، ولی دوربین فعال نشد؛ اجازهٔ مرورگر را بررسی کنید."); }
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? " (" + err.message + ")" : "";
      let cause = "";
      try {
        const u = new URL(normalizeConnectUrl(join?.url || form.url, location.protocol, location.hostname));
        const probe = (u.protocol === "wss:" ? "https://" : "http://") + u.host + u.pathname;
        await fetch(probe, { mode: "no-cors", cache: "no-store" });
        cause = " نشانی کلاس از مرورگر دیده می‌شود؛ مشکل احتمالاً کلید یا رمز LiveKit است.";
      } catch {
        cause = " نشانی کلاس از مرورگر اصلاً دیده نمی‌شود؛ یعنی DNS، گواهی یا CDN جلوی آن است. بعد از استقرار تازه، نشانی باید روی دامنهٔ اصلی و مسیر ‎/livekit‎ باشد.";
      }
      setError("اتصال به کلاس انجام نشد." + cause + detail);
      try { await roomRef.current?.disconnect(); } catch { /* ignore */ }
      roomRef.current = null; setConnected(false); setAudioBlocked(false); setJoin(null);
    }
  }

  async function toggleRecording() {
    if (!join?.sessionId || mock) return;
    setRecBusy(true); setError("");
    try {
      const out = await api<Recording>(root + "/recording/" + (rec ? "stop" : "start"), json("POST", { sessionId: join.sessionId }));
      setRec(out.status === "ready" || out.status === "failed" ? null : out);
      setStatus(rec ? "ضبط متوقف شد؛ فایل پس از آماده‌سازی در «ضبط‌های کلاس» می‌آید." : "ضبط کلاس شروع شد.");
    } catch (err) { setError((err as Error).message); }
    setRecBusy(false);
  }
  useEffect(() => {
    if (!join?.sessionId || mock || !join.recordingEnabled) return;
    let live = true;
    const check = async () => {
      try {
        const out = await api<{ recording: Recording | null }>(root + "/recording?sessionId=" + encodeURIComponent(join.sessionId!));
        if (live) setRec(out.recording);
      } catch { /* keep last state */ }
    };
    check();
    const timer = setInterval(check, 5000);
    return () => { live = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [join?.sessionId]);

  async function deleteRecording(id: string) {
    if (!confirm("این ضبط حذف شود؟")) return;
    try { await api(root + "/recordings/" + id, { method: "DELETE" }); await load(); }
    catch (err) { setError((err as Error).message); }
  }

  async function leave() {
    const room = roomRef.current;
    if (join && !mock) { try { await api(root + "/leave", json("POST", { room: join.room })); } catch { /* ignore */ } }
    await room?.disconnect();
    roomRef.current = null; setJoin(null); setConnected(false); setAudioBlocked(false); setMic(false); setCam(false); setSharing(false); setRec(null);
    if (!mock) load().catch(() => {});
    if (stageRef.current) stageRef.current.innerHTML = "";
  }

  async function toggle(kind: "mic" | "cam" | "share") {
    const room = roomRef.current; if (!room || mock) return;
    try {
      if (kind === "mic") { await room.localParticipant.setMicrophoneEnabled(!mic); setMic(!mic); }
      if (kind === "cam") { await room.localParticipant.setCameraEnabled(!cam); setCam(!cam); }
      if (kind === "share") { await room.localParticipant.setScreenShareEnabled(!sharing); setSharing(!sharing); }
    } catch { setError("اجازهٔ دوربین یا میکروفون داده نشد."); }
  }

  function sendData(msg: object) {
    roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable: true }).catch(() => {});
  }
  function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim(); if (!text) return;
    sendData({ type: "chat", text });
    setChat((c) => [...c, { from: "شما", text, mine: true }]); setDraft("");
  }
  function toggleHand() {
    const up = !hand; setHand(up); sendData({ type: "hand", up });
  }

  if (!data && !error) return <p className="oc-empty">در حال دریافت…</p>;

  return (
    <section className="oc">
      <header className={"oc-head" + (join ? " in-room" : "")}>
        <div>
          <h1>کلاس آنلاین</h1>
          <p>{data?.enabled ? "کلاس زنده با صدا، تصویر و اشتراک صفحه؛ با اینترنت ضعیف حالت کم‌مصرف را روشن کنید." : "این بخش فعلاً غیرفعال است و کاربران آن را نمی‌بینند. فقط مدیر اصلی می‌تواند فعالش کند."}</p>
        </div>
        <span className={"oc-badge" + (data?.enabled ? " on" : "")}>{data?.enabled ? "فعال" : "غیرفعال و پنهان"}</span>
      </header>
      {error && <p className="oc-error" role="alert">{error}</p>}
      {status && <p className="oc-status" role="status">{status}</p>}

      {join ? (
        <div className="oc-room">
          <div className="oc-stage-wrap">
            <div className="oc-roombar">
              <div className="oc-roomtitle"><span className={"oc-live-dot" + (connected ? " on" : "")} /><div><strong>{join.title}</strong><small>{connected ? "کلاس در حال برگزاری است" : "در حال اتصال…"}</small></div></div>
              <div className="oc-roommeta">
                {rec && <span className="oc-rec-pill"><span className="oc-rec-dot" /> در حال ضبط</span>}
                {low && <span className="oc-low-pill">حالت کم‌مصرف</span>}
                <span className="oc-count-pill"><I d={icons.users} /> {fa(people.length)} نفر</span>
              </div>
            </div>
            <div className="oc-stage" ref={stageRef}>
              {mock && <figure className="oc-tile main"><div className="oc-avatar">ر</div><figcaption><span className="oc-tile-name">رؤیا احمدی</span><span className="oc-tile-role">دبیر · در حال ارائه</span></figcaption></figure>}
              {mock && <figure className="oc-tile"><div className="oc-avatar alt">س</div><figcaption><span className="oc-tile-name">سارا امینی</span><span className="oc-tile-hand">✋ دست بلند کرده</span></figcaption></figure>}
              {mock && <figure className="oc-tile"><div className="oc-avatar alt2">م</div><figcaption><span className="oc-tile-name">مریم کریمی</span></figcaption></figure>}
              {mock && <figure className="oc-tile"><div className="oc-avatar alt3">ز</div><figcaption><span className="oc-tile-name">زهرا محمدی</span></figcaption></figure>}
            </div>
            {audioBlocked && (
              <button type="button" className="oc-audio-unlock" onClick={async () => {
                try { await roomRef.current?.startAudio(); } catch { /* keep button */ }
                setAudioBlocked(!(roomRef.current?.canPlaybackAudio ?? true));
              }}>برای شنیدن صدای کلاس اینجا بزنید</button>
            )}
            <div className="oc-bar">
              <button type="button" className={"oc-ctl" + (mic ? " on" : " off")} aria-pressed={mic} onClick={() => toggle("mic")}><I d={icons.mic} /><span>{mic ? "میکروفون" : "بی‌صدا"}</span></button>
              <button type="button" className={"oc-ctl" + (cam ? " on" : " off")} aria-pressed={cam} onClick={() => toggle("cam")}><I d={icons.cam} /><span>دوربین</span></button>
              {join.teacher && <button type="button" className={"oc-ctl" + (sharing ? " on" : "")} aria-pressed={sharing} onClick={() => toggle("share")}><I d={icons.share} /><span>اشتراک صفحه</span></button>}
              {!join.teacher && <button type="button" className={"oc-ctl" + (hand ? " on" : "")} aria-pressed={hand} onClick={toggleHand}><I d={icons.hand} /><span>دست بلند کردن</span></button>}
              {join.recordingEnabled && join.canRecord && (
                <button type="button" className={"oc-ctl record" + (rec ? " on" : "")} disabled={recBusy} onClick={toggleRecording}><I d={icons.rec} /><span>{rec ? "توقف ضبط" : "شروع ضبط"}</span></button>
              )}
              <button type="button" className={"oc-ctl" + (low ? " on" : "")} aria-pressed={low} onClick={() => setLow(!low)}><I d={icons.low} /><span>اینترنت ضعیف</span></button>
              <button type="button" className="oc-ctl leave" onClick={leave}><I d={icons.leave} /><span>خروج</span></button>
            </div>
            {low && <p className="oc-conn">حالت کم‌مصرف روشن است؛ کیفیت تصویر پایین آمده و صدا در اولویت است.</p>}
            {rec && <p className="oc-recording" role="status"><span className="oc-rec-dot" /> این کلاس در حال ضبط است{rec.status === "stopping" ? " و فایل در حال آماده‌سازی است" : ""}.</p>}
          </div>
          <aside className="oc-side">
            <h2><I d={icons.users} /> حاضران <span className="oc-side-count">{fa(people.length)}</span></h2>
            <ul className="oc-people">{people.map((p) => <li key={p}><span className="oc-person-avatar">{initial(p)}</span><span className="oc-person-name">{p}</span>{hands.includes(p) && <span className="oc-hand-badge">✋ دست بلند کرده</span>}</li>)}</ul>
            <h2><I d={icons.chat} /> گفت‌وگو</h2>
            <div className="oc-chat">{chat.length ? chat.map((m, i) => <div key={i} className={"oc-msg" + (m.mine ? " mine" : "")}><strong>{m.from}</strong><p>{m.text}</p></div>) : <p className="oc-empty">هنوز پیامی نیست.</p>}</div>
            <form className="oc-send" onSubmit={sendChat}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="پیام بنویسید…" aria-label="پیام" />
              <button type="submit">ارسال</button>
            </form>
          </aside>
        </div>
      ) : (
        <>
          {data?.enabled && (
            <div className="oc-card">
              <h2>جلسه‌های پیش رو</h2>
              {!data.sessions.length && <p className="oc-empty">جلسه‌ای در برنامهٔ شما نیست.</p>}
              {data.sessions.map((s) => (
                <div className="oc-session" key={s.id}>
                  <div><strong>{s.title}</strong><small>{s.classTitle} · {time(s.startsAt)}</small></div>
                  <button type="button" disabled={!s.joinable} onClick={() => enter(s.id)}>{s.joinable ? "ورود به کلاس" : "هنوز شروع نشده"}</button>
                </div>
              ))}
            </div>
          )}
          {data?.enabled && data.recordingEnabled && (
            <div className="oc-card">
              <h2>ضبط‌های کلاس</h2>
              {!recordings.length && <p className="oc-empty">هنوز ضبطی نیست. دبیر داخل کلاس با دکمهٔ «شروع ضبط» ضبط می‌کند و فایل اینجا برای دانلود می‌آید.</p>}
              {recordings.map((r) => (
                <div className="oc-session" key={r.id}>
                  <div>
                    <strong>{r.title}{r.classTitle ? " · " + r.classTitle : ""}</strong>
                    <small>{dayTime(r.startedAt)} · {recLabel(r.status)}{r.size ? " · " + mb(r.size) : ""}{r.error ? " · " + r.error : ""}</small>
                  </div>
                  <span className="oc-rec-actions">
                    {r.status === "ready" && <a className="oc-download" href={root + "/recordings/" + r.id + "/download"}>دانلود ضبط</a>}
                    {r.canDelete && r.status !== "recording" && r.status !== "starting" && r.status !== "stopping" && (
                      <button type="button" onClick={() => deleteRecording(r.id)}>حذف</button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          {data?.canManage && (
            <form className="oc-card oc-settings" onSubmit={save}>
              <h2>تنظیمات مدیر اصلی</h2>
              <label className="oc-switch">
                <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
                <span><strong>فعال‌سازی کلاس آنلاین</strong><small>برای دبیر و دانش‌آموزها نمایش داده شود</small></span><span className="oc-toggle" aria-hidden="true" />
              </label>
              <label className="oc-switch">
                <input type="checkbox" checked={form.recordingEnabled} onChange={(e) => setForm({ ...form, recordingEnabled: e.target.checked })} />
                <span><strong>ضبط کلاس برای دبیر</strong><small>فایل ضبط در «ضبط‌های کلاس» برای همان کلاس قابل دانلود است</small></span><span className="oc-toggle" aria-hidden="true" />
              </label>
              <label>نشانی سرور LiveKit
                <input dir="ltr" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="wss://arezoo-art-academy.ir/livekit" />
              </label>
              <label>کلید API
                <input dir="ltr" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="arezo" />
              </label>
              <label>رمز API {data.settings?.hasSecret ? "(ثبت شده؛ برای تغییر، رمز تازه را وارد کنید)" : ""}
                <input dir="ltr" type="password" value={form.apiSecret} onChange={(e) => setForm({ ...form, apiSecret: e.target.value })} autoComplete="new-password" />
              </label>
              {data.health && (
                <p className="oc-note" role="status">
                  بررسی سرور: سرویس LiveKit داخل سرور {data.health.internalOk ? "در حال کار است" : "پاسخ نمی‌دهد (" + data.health.detail + ")"}
                  {" · "}نشانی اتصال مرورگر: <span dir="ltr">{data.health.publicUrl || "—"}</span>
                </p>
              )}
              <p className="oc-note">اگر نشانی و کلیدها در سرور تنظیم شده باشند، خالی گذاشتنشان کافی است و فقط فعال‌سازی لازم است. رمز به‌صورت رمز‌شده ذخیره می‌شود و نمایش داده نمی‌شود.</p>
              <div className="oc-actions">
                <button type="submit" className="primary">ذخیرهٔ تنظیمات</button>
                <button type="button" onClick={() => enter("test")}>ورود آزمایشی</button>
                <button type="button" onClick={async () => {
                  setError(""); setStatus("");
                  try {
                    await api(root + "/settings", json("PUT", { enabled: form.enabled, recordingEnabled: form.recordingEnabled, url: "", apiKey: "", apiSecret: "", reset: true }));
                    setStatus("تنظیمات پنل پاک شد و نشانی و کلیدهای سرور استفاده می‌شود؛ حالا «ورود آزمایشی» را بزنید.");
                    await load();
                  } catch (err) { setError((err as Error).message); }
                }}>بازنشانی به تنظیمات سرور</button>
              </div>
              {!!data.attendance?.length && (
                <>
                  <h3>آخرین ورودها</h3>
                  <ul className="oc-log">{data.attendance.slice(0, 10).map((a, i) => <li key={i}>{a.name} · {time(a.joinedAt)}{a.leftAt ? " تا " + time(a.leftAt) : " · در کلاس"}</li>)}</ul>
                </>
              )}
            </form>
          )}
        </>
      )}
    </section>
  );
}
