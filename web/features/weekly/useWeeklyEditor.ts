"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { transferSlots } from "./transfer";
import type { Cell } from "./Grid";
import {
  inputOf,
  weekdays,
  type Choice,
  type Detail,
  type Entry,
  type Input,
  type Pattern,
  type Report,
  type ViewMode,
} from "./types";
export function useWeeklyEditor({
  center,
  year,
  initial,
  canEdit,
}: {
  center: string;
  year: Choice;
  initial?: Detail;
  canEdit: boolean;
}) {
  const router = useRouter(),
    api = "/api/centers/" + encodeURIComponent(center) + "/weekly-plans",
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/weekly";
  const [value, V] = useState<Input>(() =>
      initial
        ? inputOf(initial.record)
        : {
            yearId: year.id,
            patternId: "",
            title: "",
            classIds: [],
            entries: [],
            goals: [],
            active: true,
          },
    ),
    [record, R] = useState(initial?.record),
    [pattern, P] = useState<Pattern | null>(initial?.record.pattern || null),
    [choices, C] = useState<Choice[]>(() =>
      initial
        ? [
            ...initial.classes,
            ...initial.offerings,
            ...initial.spaces,
            ...initial.instructors,
          ]
        : [],
    ),
    [offerings, O] = useState<Choice[]>(initial?.offerings || []),
    [report, Q] = useState<Report | null>(initial?.report || null),
    [reportKey, K] = useState(
      initial ? JSON.stringify(inputOf(initial.record)) : "",
    ),
    [shift, S] = useState(initial?.record.pattern.shifts[0]?.id || ""),
    [classId, CL] = useState(initial?.record.classIds[0] || ""),
    [mode, M] = useState<ViewMode>("class"),
    [day, D] = useState(6),
    [cell, Cell] = useState<Cell | null>(null),
    [reason, Reason] = useState(""),
    [busy, B] = useState(false),
    [checking, Checking] = useState(false),
    [loadingPattern, LP] = useState(false),
    [dirty, Dirty] = useState(false),
    [stale, Stale] = useState(false),
    [error, E] = useState(""),
    [notice, N] = useState(""),
    [transfer, T] = useState<{ entry: Entry; kind: "copy" | "move" } | null>(
      null,
    ),
    [confirm, F] = useState<{ message: string; run: () => void } | null>(null);
  const request = useRef(""),
    generation = useRef(0),
    patternRequest = useRef(0),
    offerRequest = useRef(0),
    dirtyRef = useRef(false),
    panel = useRef<HTMLDivElement>(null),
    editable =
      canEdit &&
      year.active &&
      !stale &&
      !busy &&
      !checking &&
      !loadingPattern &&
      !confirm,
    fingerprint = JSON.stringify(value),
    selectedClasses = value.classIds.map(
      (id) =>
        choices.find((c) => c.id === id) || {
          id,
          title: "کلاس انتخاب‌شده",
          detail: "",
          active: true,
          classId: id,
          spaceId: "",
          spaceTitle: "",
          theoryMinutes: 0,
          practicalMinutes: 0,
        },
    );
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function edit(patch: Partial<Input>) {
    V((v) => ({ ...v, ...patch }));
    Dirty(true);
    dirtyRef.current = true;
    generation.current++;
    request.current = "";
    E("");
    N("");
  }
  function remember(items: Choice[]) {
    C((old) => {
      const map = new Map(old.map((x) => [x.id, x]));
      for (const item of items) map.set(item.id, item);
      return [...map.values()];
    });
  }
  async function choosePattern(item: Choice) {
    if (record) return;
    const token = ++patternRequest.current;
    offerRequest.current++;
    LP(true);
    E("");
    try {
      const r = await fetch(api + "/pattern?patternId=" + item.id, {
          cache: "no-store",
        }),
        data = await r.json();
      if (!r.ok) throw Error(data.message || "دریافت ساعت‌بندی ممکن نشد.");
      if (token !== patternRequest.current) return;
      P(data);
      S(data.shifts[0]?.id || "");
      Cell(null);
      T(null);
      edit({ patternId: item.id, entries: [], goals: [] });
      O([]);
      Q(null);
      K("");
      remember([item]);
    } catch (e) {
      if (token === patternRequest.current)
        E(e instanceof Error ? e.message : "دریافت ساعت‌بندی ممکن نشد.");
    } finally {
      if (token === patternRequest.current) LP(false);
    }
  }
  async function refreshOffers(ids: string[]) {
    const token = ++offerRequest.current;
    if (!pattern || !ids.length) {
      O([]);
      return;
    }
    try {
      const response = await fetch(api + "/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: record?.id || "",
          value: {
            ...inputOf(value),
            title: value.title.trim() || "پیش‌نمایش کلاس‌ها",
            classIds: ids,
            entries: [],
            goals: [],
          },
        }),
      });
      const d = await response.json();
      if (!response.ok)
        throw Error(d.message || "دریافت ارائه‌های کلاس ممکن نشد.");
      if (token !== offerRequest.current) return;
      O(d.offerings);
      remember([...d.classes, ...d.offerings]);
    } catch (e) {
      if (token === offerRequest.current)
        E(e instanceof Error ? e.message : "دریافت ارائه‌ها ممکن نشد.");
    }
  }
  useEffect(() => {
    if (pattern && !record && value.classIds.length)
      void refreshOffers(value.classIds);
  }, [pattern?.id]);
  function addClass(item: Choice) {
    if (value.classIds.includes(item.id)) return;
    const ids = [...value.classIds, item.id];
    remember([item]);
    edit({ classIds: ids });
    CL(item.id);
    void refreshOffers(ids);
  }
  function removeClass(id: string) {
    F({
      message:
        "کلاس و همهٔ جلسات آن از این طرح برداشته شوند؟ تعاریف کلاس و ارائه حذف نمی‌شوند.",
      run: () => {
        offerRequest.current++;
        const ids = value.classIds.filter((x) => x !== id);
        const offIds = new Set(
          offerings.filter((o) => o.classId === id).map((o) => o.id),
        );
        edit({
          classIds: ids,
          entries: value.entries.filter((x) => x.classId !== id),
          goals: value.goals.filter((x) => !offIds.has(x.offeringId)),
        });
        O((v) => v.filter((o) => o.classId !== id));
        CL(ids[0] || "");
        Cell(null);
      },
    });
  }
  function applyEntry(entry: Entry, items: Choice[]) {
    if (!pattern) return;
    remember(items);
    const entrySlots = new Set(entry.slotIds),
      overlap = value.entries.filter(
        (x) =>
          x.id !== entry.id &&
          x.classId === entry.classId &&
          x.slotIds.some((s) => entrySlots.has(s)),
      );
    if (overlap.length) {
      return "خانهٔ انتخاب‌شده اشغال است؛ ابتدا جلسهٔ قبلی را جابه‌جا یا بردارید.";
    }
    edit({
      entries: [...value.entries.filter((x) => x.id !== entry.id), entry],
    });
    const offering = items.find((i) => i.id === entry.offeringId);
    if (offering)
      O((v) => (v.some((o) => o.id === offering.id) ? v : [...v, offering]));
    const appliedSlot = pattern.slots.find(s => entry.slotIds.includes(s.id));
    if (appliedSlot) {
      CL(entry.classId);
      S(appliedSlot.shiftId);
      D(appliedSlot.weekday);
    }
    Cell(null);
    requestAnimationFrame(() => {
      const target = Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-weekly-entry]"))
        .find(button => button.dataset.weeklyEntry === entry.id && button.getClientRects().length > 0);
      target?.focus({preventScroll: true});
    });
    N("جلسه در جدول قرار گرفت؛ برای ثبت نهایی طرح را ذخیره کنید.");
  }
  function applyProposal(entries: Entry[]) {
    if (!pattern || !editable || !entries.length) return "پیش‌نویس اکنون قابل تغییر نیست؛ وضعیت طرح را بررسی کنید.";
    const changes = new Map(entries.map(entry => [entry.id, entry]));
    if (changes.size !== entries.length || entries.some(entry => !value.entries.some(old => old.id === entry.id))) return "جلسه‌های پیشنهاد با پیش‌نویس فعلی سازگار نیستند؛ دوباره پیشنهاد بگیرید.";
    const next = value.entries.map(entry => changes.has(entry.id) ? {...entry, slotIds: changes.get(entry.id)!.slotIds} : entry);
    const first = next.find(entry => {
      const before = value.entries.find(old => old.id === entry.id)!;
      return changes.has(entry.id) && (entry.slotIds.length !== before.slotIds.length || entry.slotIds.some(id => !before.slotIds.includes(id)));
    });
    if (!first) return "این زمان‌ها در پیش‌نویس فعلی وجود دارند.";
    edit({entries: next}); Cell(null); T(null);
    if (first) {
      const slot = pattern.slots.find(slot => first.slotIds.includes(slot.id));
      if (slot) { CL(first.classId); S(slot.shiftId); D(slot.weekday); }
      requestAnimationFrame(() => Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-weekly-entry]"))
        .find(button => button.dataset.weeklyEntry === first.id && button.getClientRects().length > 0)?.focus({preventScroll: true}));
    }
    N("پیشنهاد در پیش‌نویس طرح اعمال شد؛ برای ثبت نهایی، طرح را بررسی و ذخیره کنید.");
  }
  function addGoalEntries(entries: Entry[]) {
    if (!pattern || !editable || !entries.length) return "پیش‌نویس اکنون قابل تغییر نیست.";
    const ids=new Set(entries.map(entry=>entry.id));
    if(ids.size!==entries.length||entries.some(entry=>value.entries.some(old=>old.id===entry.id))) return "شناسهٔ جلسه‌های تازه با پیش‌نویس سازگار نیست؛ دوباره پیشنهاد بگیرید.";
    edit({entries:[...value.entries,...entries]});Cell(null);T(null);
    const first=entries[0],slot=pattern.slots.find(slot=>first.slotIds.includes(slot.id));
    if(slot){CL(first.classId);S(slot.shiftId);D(slot.weekday);}
    requestAnimationFrame(()=>Array.from(document.querySelectorAll<HTMLButtonElement>("button[data-weekly-entry]"))
      .find(button=>button.dataset.weeklyEntry===first.id&&button.getClientRects().length>0)?.focus({preventScroll:true}));
    N("جلسه‌های پیشنهادی به پیش‌نویس افزوده شدند؛ طرح را بررسی و ذخیره کنید.");
  }
  function destination(source: Entry, target: Cell, kind: "copy" | "move") {
    if (!pattern || !editable || confirm) return;
    const result = transferSlots(source, target, kind, pattern, value);
    if ("error" in result) {
      E(result.error);
      return;
    }
    const ids = result.slotIds;
    F({
      message:
        (kind === "copy" ? "کپی" : "جابه‌جایی") +
        " جلسه به " +
        weekdays.find((d) => d.id === target.slot.weekday)?.title +
        "، " +
        target.slot.title +
        " انجام شود؟ نتیجهٔ بررسی قبلی نامعتبر خواهد شد.",
      run: () => {
        const next = {
          ...source,
          id: kind === "copy" ? crypto.randomUUID() : source.id,
          slotIds: ids,
        };
        edit({
          entries: [
            ...value.entries.filter(
              (x) => kind === "copy" || x.id !== source.id,
            ),
            next,
          ],
        });
        T(null);
        Cell(null);
        N("تغییر در جدول انجام شد؛ طرح را دوباره بررسی و ذخیره کنید.");
      },
    });
  }
  function select(target: Cell) {
    if (confirm || busy || checking) return;
    if (transfer) {
      destination(transfer.entry, target, transfer.kind);
      return;
    }
    if (cell && editable) {
      F({
        message:
          "پنل جلسه بسته و خانهٔ دیگری باز شود؟ تغییرهای اعمال‌نشدهٔ پنل کنار گذاشته می‌شوند.",
        run: () => Cell(target),
      });
    } else Cell(target);
  }
  function entryById(id: string) {
    const entry = value.entries.find((x) => x.id === id);
    const slot = pattern?.slots.find((s) => s.id === entry?.slotIds[0]);
    if (entry && slot) {
      CL(entry.classId);
      S(slot.shiftId);
      Cell({ classId: entry.classId, slot, entry });
    }
  }
  async function check() {
    if (!pattern || !value.classIds.length || !value.title.trim()) {
      E("عنوان، ساعت‌بندی و حداقل یک کلاس لازم است.");
      return;
    }
    const current = ++generation.current;
    Checking(true);
    E("");
    try {
      const r = await fetch(api + "/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: record?.id || "", value: inputOf(value) }),
        }),
        d: Detail & { message?: string } = await r.json();
      if (current !== generation.current) return;
      if (!r.ok) throw Error(d.message || "بررسی طرح انجام نشد.");
      Q(d.report);
      K(fingerprint);
      O(d.offerings);
      remember([...d.classes, ...d.offerings, ...d.spaces, ...d.instructors]);
    } catch (e) {
      if (current === generation.current) {
        K("");
        E(e instanceof Error ? e.message : "بررسی طرح انجام نشد.");
      }
    } finally {
      Checking(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editable || !pattern) return;
    if (cell) {
      E("ابتدا تغییرات پنل جلسه را اعمال کنید یا پنل را ببندید.");
      return;
    }
    if (!value.classIds.length) {
      E("حداقل یک کلاس به طرح اضافه کنید.");
      return;
    }
    B(true);
    E("");
    try {
      request.current ||= crypto.randomUUID();
      const r = await fetch(api + (record ? "/" + record.id : ""), {
          method: record ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            expectedRevision: record?.revision || 0,
            reason,
            value: inputOf(value),
          }),
        }),
        d: Detail & { message?: string } = await r.json();
      if (!r.ok) {
        if (r.status === 409) Stale(true);
        throw Error(d.message || "ذخیرهٔ طرح انجام نشد.");
      }
      R(d.record);
      V(inputOf(d.record));
      P(d.record.pattern);
      Q(d.report);
      K(JSON.stringify(inputOf(d.record)));
      O(d.offerings);
      remember([...d.classes, ...d.offerings, ...d.spaces, ...d.instructors]);
      Dirty(false);
      dirtyRef.current = false;
      Reason("");
      request.current = "";
      N("طرح هفتگی ذخیره شد؛ هنوز منتشر نشده است.");
      if (!record) router.replace(root + "/" + d.record.id);
      router.refresh();
    } catch (e) {
      E(e instanceof Error ? e.message : "ذخیرهٔ طرح انجام نشد.");
    } finally {
      B(false);
    }
  }
  return {
    api,
    root,
    value,
    record,
    pattern,
    choices,
    offerings,
    report,
    reportKey,
    shift,
    S,
    classId,
    CL,
    mode,
    M,
    day,
    D,
    cell,
    Cell,
    reason,
    Reason,
    busy,
    checking,
    loadingPattern,
    dirty,
    Dirty,
    stale,
    error,
    notice,
    transfer,
    T,
    confirm,
    F,
    request,
    dirtyRef,
    panel,
    editable,
    fingerprint,
    selectedClasses,
    edit,
    choosePattern,
    addClass,
    removeClass,
    applyEntry,
    applyProposal,
    addGoalEntries,
    destination,
    select,
    entryById,
    check,
    save,
  };
}
