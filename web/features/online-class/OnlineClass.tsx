"use client";
import { useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track, VideoQuality, type Participant, type RemoteTrack } from "livekit-client";
import { api, json } from "../notifications/types";
import "./online-class.css";

type Settings = { enabled: boolean; recordingEnabled: boolean; url: string; apiKey: string; hasSecret: boolean; ready: boolean };
type Recording = { id: string; title: string; classTitle: string; status: string; size: number; durationSeconds: number; error?: string; startedAt: string; endedAt?: string; canDelete: boolean };
type Session = { id: string; title: string; classTitle: string; startsAt: string; endsAt: string; joinable: boolean; teacher: boolean };
type Data = {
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
    if (d.settings) setForm({ enabled: d.settings.enabled, recordingEnabled: d.settings.recordingEnabled, url: d.settings.url, apiKey: d.settings.apiKey, apiSecret: "" });
    if (d.enabled) {
      try { setRecordings((await api<{ recordings: Recording[] }>(root + "/recordings")).recordings); } catch { /* recordings optional */ }
    }
  }
  useEffect(() => {
    if (mock) {
      setData({ enabled: true, recordingEnabled: true, canManage: true, role: "teacher", name: "رؤیا احمدی", sessions: [], settings: { enabled: true, recordingEnabled: true, url: "wss://live.example.ir", apiKey: "arezo", hasSecret: true, ready: true } });
      setJoin({ url: "", token: "", room: "mock", title: "ریاضی دهم", teacher: true, sessionId: "mock", recordingEnabled: true, canRecord: true });
      setRecordings([{ id: "mock1", title: "ریاضی دهم", classTitle: "دهم الف", status: "ready", size: 48234496, durationSeconds: 2700, startedAt: new Date().toISOString(), canDelete: true }]);
      setConnected(true); setMic(true); setCam(true);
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
    el.className = track.kind === Track.Kind.Video ? "oc-video" : "oc-audio";
    if (track.kind === Track.Kind.Video) {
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
      await room.connect(j.url, j.token);
      setConnected(true); refresh();
      if (j.teacher) {
        await room.localParticipant.setMicrophoneEnabled(true); setMic(true);
        await room.localParticipant.setCameraEnabled(true); setCam(true);
        room.localParticipant.videoTrackPublications.forEach((pub) => { if (pub.track) attach(pub.track as unknown as RemoteTrack, j.title); });
      }
    } catch (err) { setError("اتصال به کلاس انجام نشد. اینترنت و تنظیمات سرور را بررسی کنید."); setJoin(null); }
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
    roomRef.current = null; setJoin(null); setConnected(false); setMic(false); setCam(false); setSharing(false); setRec(null);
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
      <header className="oc-head">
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
            <div className="oc-stage" ref={stageRef}>
              {mock && <figure className="oc-tile main"><div className="oc-avatar">ر</div><figcaption>رؤیا احمدی · در حال ارائه</figcaption></figure>}
              {mock && <figure className="oc-tile"><div className="oc-avatar alt">س</div><figcaption>سارا امینی</figcaption></figure>}
            </div>
            <div className="oc-bar">
              <button type="button" className={mic ? "on" : ""} onClick={() => toggle("mic")}>{mic ? "میکروفون روشن" : "میکروفون خاموش"}</button>
              <button type="button" className={cam ? "on" : ""} onClick={() => toggle("cam")}>{cam ? "دوربین روشن" : "دوربین خاموش"}</button>
              {join.teacher && <button type="button" className={sharing ? "on" : ""} onClick={() => toggle("share")}>اشتراک صفحه</button>}
              {!join.teacher && <button type="button" className={hand ? "on" : ""} onClick={toggleHand}>✋ دست بلند کردن</button>}
              {join.recordingEnabled && join.canRecord && (
                <button type="button" className={"record" + (rec ? " on" : "")} disabled={recBusy} onClick={toggleRecording}>
                  {rec ? "⏹ توقف ضبط" : "⏺ شروع ضبط"}
                </button>
              )}
              <button type="button" className={low ? "on" : ""} onClick={() => setLow(!low)}>اینترنت ضعیف</button>
              <button type="button" className="leave" onClick={leave}>خروج از کلاس</button>
            </div>
            <p className="oc-conn">{connected ? "متصل به «" + join.title + "»" : "در حال اتصال…"}{low ? " · حالت کم‌مصرف روشن است؛ کیفیت تصویر پایین و صدا در اولویت است." : ""}</p>
            {rec && <p className="oc-recording" role="status"><span className="oc-rec-dot" /> این کلاس در حال ضبط است{rec.status === "stopping" ? " و فایل در حال آماده‌سازی است" : ""}.</p>}
          </div>
          <aside className="oc-side">
            <h2>حاضران ({fa(people.length)})</h2>
            <ul className="oc-people">{people.map((p) => <li key={p}>{p}{hands.includes(p) ? " ✋" : ""}</li>)}</ul>
            <h2>گفت‌وگو</h2>
            <div className="oc-chat">{chat.map((m, i) => <p key={i} className={m.mine ? "mine" : ""}><strong>{m.from}:</strong> {m.text}</p>)}</div>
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
                کلاس آنلاین برای کاربران فعال و نمایش داده شود
              </label>
              <label className="oc-switch">
                <input type="checkbox" checked={form.recordingEnabled} onChange={(e) => setForm({ ...form, recordingEnabled: e.target.checked })} />
                ضبط کلاس برای دبیر فعال باشد (فایل ضبط در «ضبط‌های کلاس» برای همان کلاس قابل دانلود است)
              </label>
              <label>نشانی سرور LiveKit
                <input dir="ltr" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="wss://live.arezoo-art-academy.ir" />
              </label>
              <label>کلید API
                <input dir="ltr" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="arezo" />
              </label>
              <label>رمز API {data.settings?.hasSecret ? "(ثبت شده؛ برای تغییر، رمز تازه را وارد کنید)" : ""}
                <input dir="ltr" type="password" value={form.apiSecret} onChange={(e) => setForm({ ...form, apiSecret: e.target.value })} autoComplete="new-password" />
              </label>
              <p className="oc-note">اگر نشانی و کلیدها در سرور تنظیم شده باشند، خالی گذاشتنشان کافی است و فقط فعال‌سازی لازم است. رمز به‌صورت رمز‌شده ذخیره می‌شود و نمایش داده نمی‌شود.</p>
              <div className="oc-actions">
                <button type="submit" className="primary">ذخیرهٔ تنظیمات</button>
                <button type="button" onClick={() => enter("test")}>ورود آزمایشی</button>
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
