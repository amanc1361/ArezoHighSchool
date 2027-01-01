"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { useId, useState } from "react";
import editorStyles from "./editor-layout.module.css";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { DeleteButton } from "../deletion/DeleteButton";
import { RecordActions } from "../deletion/RecordActions";
import { PlanPublication } from "../publications/PlanPublication";
import { GoalProposals } from "./GoalProposals";
import { JointProposals } from "./JointProposals";
import { WeeklyGrid } from "./Grid";
import { CellPanel } from "./CellPanel";
import { WeeklyProgress, WeeklyReport } from "./Progress";
import { weekdays, date, type Choice, type Detail } from "./types";
import { useWeeklyEditor } from "./useWeeklyEditor";
export function WeeklyEditor({
  center,
  year,
  initial,
  canEdit,
  canPublish = false,
}: {
  center: string;
  year: Choice;
  initial?: Detail;
  canEdit: boolean;
  canPublish?: boolean;
}) {
  const softReload = useSoftReload();
  const {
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
  } = useWeeklyEditor({ center, year, initial, canEdit });
  const [view, setView] = useState<"schedule" | "suggest" | "settings" | "publish">(
    initial ? "schedule" : "settings",
  );
  const [proposalMode,setProposalMode]=useState<"move"|"goals">("move");
  const viewId = useId();
  return (
    <div className={`weekly-editor ${editorStyles.editor}`}>
      <div
        className={editorStyles.navigation}
        role="group"
        aria-label="بخش‌های برنامهٔ هفتگی"
      >
        {(
          [
            { key: "schedule", label: "برنامه‌ریزی" },
            ...(canEdit ? [{key: "suggest" as const, label: "پیشنهادها"}] : []),
            { key: "settings", label: "تنظیمات و ساعت‌ها" },
            { key: "publish", label: "پیش‌نمایش و انتشار" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={view === item.key}
            aria-controls={viewId + "-" + item.key}
            onClick={() => setView(item.key)}
          >
            {item.label}
          </button>
        ))}
        <span className={editorStyles.planState}>
          {dirty
            ? "تغییرات ذخیره نشده"
            : record
              ? "نسخهٔ ذخیره‌شدهٔ طرح"
              : "طرح جدید؛ ذخیره نشده"}
        </span>
      </div>
      <form
        hidden={view === "suggest"}
        onSubmit={save}
        aria-label="طرح هفتگی مدرسه"
        onInvalidCapture={(event) => {
          const control = event.target;
          if (
            view !== "settings" &&
            (control instanceof HTMLInputElement ||
              control instanceof HTMLSelectElement ||
              control instanceof HTMLTextAreaElement) &&
            control.closest(".weekly-setup")
          ) {
            event.preventDefault();
            setView("settings");
            requestAnimationFrame(() => {
              control.focus();
              control.reportValidity();
            });
          }
        }}
      >
        <section
          className="weekly-setup"
          hidden={view !== "settings"}
          id={viewId + "-settings"}
        >
          <div className={editorStyles.setupBody}>
            <div className="weekly-section-heading">
              <div>
                <h2>مشخصات طرح</h2>
              </div>
              <span className="weekly-badge">تنظیمات پایه</span>
              {record && (
                <RecordActions>
                  <DeleteButton
                    center={center}
                    resource="weekly-plans"
                    recordKey={record.id}
                    redirectTo={root + "?year=" + year.id}
                  />
                </RecordActions>
              )}
            </div>
            <fieldset disabled={!editable}>
              <div className="weekly-form-grid">
                <label>
                  عنوان طرح
                  <input
                    required
                    maxLength={200}
                    value={value.title}
                    onChange={(e) => edit({ title: e.target.value })}
                    placeholder="مثلاً برنامهٔ نیمسال اول"
                  />
                </label>
                {record ? (
                  <div className="weekly-snapshot">
                    <strong>{pattern?.title}</strong>
                    <span>
                      نسخهٔ {pattern?.revision.toLocaleString("fa")} ·{" "}
                      {pattern?.periodTitle}
                    </span>
                  </div>
                ) : (
                  <AsyncRecordPicker<Choice>
                    label="ساعت‌بندی مدرسه"
                    endpoint={api + "/options?kind=patterns&yearId=" + year.id}
                    value={value.patternId}
                    selectedTitle={pattern?.title}
                    disabled={!editable}
                    onChange={(item) => {
                      if (
                        value.patternId &&
                        value.patternId !== item.id &&
                        (value.entries.length || value.goals.length)
                      )
                        F({
                          message:
                            "تغییر ساعت‌بندی، جلسات و هدف‌های واردشده را از این طرح پاک می‌کند. ادامه می‌دهید؟",
                          run: () => void choosePattern(item),
                        });
                      else void choosePattern(item);
                    }}
                  />
                )}
              </div>
              {view === "schedule" && !pattern && (
                <p className={editorStyles.empty}>
                  برای نمایش جدول، ابتدا ساعت‌بندی و کلاس‌ها را در{" "}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setView("settings")}
                  >
                    تنظیمات و ساعت‌ها
                  </button>{" "}
                  انتخاب کنید.
                </p>
              )}
              {pattern && (
                <p className="weekly-hint">
                  {date(pattern.startsOn)} تا {date(pattern.endsOn)} · این طرح
                  از نسخهٔ مشخص ساعت‌بندی استفاده می‌کند.
                </p>
              )}
              <div className="weekly-class-picker">
                <AsyncRecordPicker<Choice>
                  label="افزودن کلاس به طرح"
                  endpoint={api + "/options?kind=classes&yearId=" + year.id}
                  value=""
                  disabled={!editable || !pattern}
                  onChange={addClass}
                />
              </div>
              <div className="weekly-class-chips">
                {selectedClasses.map((cl) => (
                  <div key={cl.id}>
                    <button
                      type="button"
                      className="secondary"
                      aria-pressed={cl.id === classId}
                      onClick={() => CL(cl.id)}
                    >
                      {cl.title}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      aria-label={"برداشتن کلاس " + cl.title}
                      onClick={() => removeClass(cl.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <label className="weekly-checkbox">
                <input
                  type="checkbox"
                  checked={value.active}
                  onChange={(e) => edit({ active: e.target.checked })}
                />
                طرح فعال برای ادامهٔ برنامه‌ریزی
              </label>
            </fieldset>
            {!record && (
              <div className={editorStyles.setupNext}>
                <span>
                  عنوان طرح، ساعت‌بندی و حداقل یک کلاس را مشخص کنید؛ سپس درس‌ها
                  را در جدول بچینید.
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={
                    !value.title.trim() || !pattern || !selectedClasses.length
                  }
                  onClick={() => setView("schedule")}
                >
                  ادامهٔ برنامه‌ریزی ←
                </button>
              </div>
            )}
          </div>
        </section>
        {view === "schedule" && !pattern && (
          <div className={editorStyles.empty}>
            <h2>ابتدا ساعت‌بندی مدرسه را انتخاب کنید</h2>
            <p>برای ساخت جدول، ساعت‌بندی و کلاس‌های طرح باید مشخص باشند.</p>
            <button
              type="button"
              className="secondary"
              onClick={() => setView("settings")}
            >
              رفتن به تنظیمات و ساعت‌ها
            </button>
          </div>
        )}
        {pattern && (
          <>
            <section
              className="weekly-board"
              hidden={view !== "schedule"}
              id={viewId + "-schedule"}
            >
              <div className="weekly-board-toolbar">
                <div
                  className="weekly-view-switch"
                  role="group"
                  aria-label="نمای جدول"
                >
                  <button
                    type="button"
                    aria-pressed={mode === "class"}
                    onClick={() => M("class")}
                  >
                    برنامهٔ یک کلاس
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "school"}
                    onClick={() => M("school")}
                  >
                    همهٔ کلاس‌ها
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "full"}
                    onClick={() => M("full")}
                  >
                    برنامهٔ کامل مدرسه
                  </button>
                </div>
                {mode !== "full" && (
                  <label>
                    شیفت
                    <select
                      disabled={!!cell}
                      value={shift}
                      onChange={(e) => {
                        S(e.target.value);
                        Cell(null);
                      }}
                    >
                      {pattern.shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {mode === "class" ? (
                  <label>
                    کلاس جدول
                    <select
                      disabled={!!cell}
                      value={classId}
                      onChange={(e) => {
                        CL(e.target.value);
                        Cell(null);
                      }}
                    >
                      {selectedClasses.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : mode === "school" ? (
                  <label>
                    روز جدول
                    <select
                      disabled={!!cell}
                      value={day}
                      onChange={(e) => {
                        D(Number(e.target.value));
                        Cell(null);
                      }}
                    >
                      {weekdays.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="weekly-complete-hint">
                    همهٔ کلاس‌های طرح · همهٔ روزها، شیفت‌ها و زنگ‌ها
                  </p>
                )}
                {mode === "class" && (
                  <div className={editorStyles.mobileDay}>
                    <label htmlFor={viewId + "-mobile-day"}>روز برنامه</label>
                    <select
                      id={viewId + "-mobile-day"}
                      value={
                        pattern.slots.some(
                          (slot) =>
                            slot.shiftId === shift &&
                            slot.weekday === day &&
                            slot.kind === "teaching",
                        )
                          ? day
                          : (weekdays.find((item) =>
                              pattern.slots.some(
                                (slot) =>
                                  slot.shiftId === shift &&
                                  slot.weekday === item.id &&
                                  slot.kind === "teaching",
                              ),
                            )?.id ?? day)
                      }
                      onChange={(event) => D(Number(event.target.value))}
                    >
                      {weekdays
                        .filter((item) =>
                          pattern.slots.some(
                            (slot) =>
                              slot.shiftId === shift &&
                              slot.weekday === item.id &&
                              slot.kind === "teaching",
                          ),
                        )
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.title}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="weekly-grid-help">
                برای انتخاب یا ویرایش درس، روی خانهٔ جدول کلیک کنید.
                <details className="weekly-keyboard-help">
                  <summary>راهنمای جابه‌جایی</summary>
                  <span>
                    با کلیدهای جهت‌نما بین خانه‌ها حرکت کنید. برای انتقال جلسه،
                    آن را بکشید یا از دکمهٔ جابه‌جایی در فرم استفاده کنید.
                  </span>
                </details>
              </div>
              {transfer && (
                <div className="weekly-transfer" role="status">
                  <span>
                    خانهٔ مقصدِ {transfer.kind === "copy" ? "کپی" : "جابه‌جایی"}{" "}
                    را در همین کلاس انتخاب کنید.
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => T(null)}
                  >
                    لغو انتخاب مقصد
                  </button>
                </div>
              )}
              <WeeklyGrid
                pattern={pattern}
                entries={value.entries}
                classes={selectedClasses}
                offerings={offerings}
                instructors={choices}
                spaces={choices}
                shiftId={shift}
                classId={classId}
                mode={mode}
                day={day}
                report={reportKey === fingerprint ? report : null}
                selected={cell}
                onSelect={select}
                onDrop={(id, target) => {
                  const entry = value.entries.find((x) => x.id === id);
                  if (entry) destination(entry, target, "move");
                }}
                editable={editable}
              />
            </section>
            <div className="weekly-detail-layout">
              <div ref={panel}>
                {cell && (
                  <CellPanel
                    key={
                      cell.classId + ":" + cell.slot.id + ":" + cell.entry?.id
                    }
                    cell={cell}
                    plan={value}
                    planId={record?.id||""}
                    pattern={pattern}
                    center={center}
                    yearId={year.id}
                    classes={selectedClasses}
                    offerings={offerings}
                    instructors={choices}
                    spaces={choices}
                    report={reportKey === fingerprint ? report : null}
                    editable={editable}
                    onApply={applyEntry}
                    onRemove={(id) => {
                      edit({
                        entries: value.entries.filter((e) => e.id !== id),
                      });
                      Cell(null);
                    }}
                    onClose={() => Cell(null)}
                    onTransfer={(entry, kind) => {
                      T({ entry, kind });
                      Cell(null);
                    }}
                  />
                )}
              </div>
              <div className="weekly-analysis">
                <div hidden={view !== "schedule"}>
                  <details
                    className={editorStyles.reviewPanel}
                    open={
                      report && report.blockers.length > 0 ? true : undefined
                    }
                  >
                    <summary>
                      بررسی تداخل‌ها و محدودیت‌ها{" "}
                      <span>
                        {report
                          ? report.blockers.length
                            ? `${report.blockers.length.toLocaleString("fa")} مانع`
                            : reportKey !== fingerprint
                              ? "نیازمند بررسی مجدد"
                              : "بدون مانع در بررسی هفتگی"
                          : "هنوز بررسی نشده"}
                      </span>
                    </summary>
                    <WeeklyReport
                      report={report}
                      stale={!!report && reportKey !== fingerprint}
                      onSelect={entryById}
                    />
                  </details>
                </div>
                <div hidden={view !== "settings"}>
                  <label className={editorStyles.goalClass}>
                    کلاسِ هدف‌گذاری
                    <select
                      value={classId}
                      onChange={(event) => CL(event.target.value)}
                    >
                      {selectedClasses.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <WeeklyProgress
                    value={value}
                    pattern={pattern}
                    offerings={offerings}
                    classId={classId}
                    editable={editable}
                    onChange={(goals) => edit({ goals })}
                  />
                </div>
              </div>
            </div>
          </>
        )}
        {confirm && (
          <div className="weekly-confirm" role="alert">
            <p>{confirm.message}</p>
            <button
              type="button"
              onClick={() => {
                confirm.run();
                F(null);
              }}
              disabled={busy}
            >
              تأیید تغییر
            </button>
            <button type="button" className="secondary" onClick={() => F(null)}>
              انصراف
            </button>
          </div>
        )}
        {error && (
          <p className="weekly-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="weekly-notice" role="status">
            {notice}
          </p>
        )}
        {stale && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              dirtyRef.current = false;
              softReload();
            }}
          >
            بازخوانی نسخهٔ جدید
          </button>
        )}
        <section className="weekly-save" hidden={view === "publish"}>
          <label>
            دلیل ثبت یا تغییر طرح
            <textarea
              aria-label="دلیل ثبت یا تغییر طرح"
              required
              disabled={!editable}
              rows={1}
              value={reason}
              maxLength={1500}
              onChange={(e) => {
                Reason(e.target.value);
                Dirty(true);
                request.current = "";
              }}
              placeholder="برای ثبت در تاریخچه"
            />
          </label>
          <div>
            <span>
              {dirty
                ? "تغییرات ذخیره نشده است."
                : record
                  ? "تغییرات طرح ذخیره شده است."
                  : "طرح جدید هنوز ذخیره نشده است."}
            </span>
            <div className="weekly-save-actions">
              <button
                type="button"
                className="secondary"
                disabled={
                  busy || checking || loadingPattern || !pattern || !!cell
                }
                onClick={() => void check()}
              >
                {checking ? "در حال بررسی…" : "بررسی طرح"}
              </button>
              {canEdit && (
                <button disabled={!editable || !pattern || !!cell || !!confirm}>
                  {busy ? "در حال ذخیره…" : "ذخیرهٔ طرح هفتگی"}
                </button>
              )}
            </div>
          </div>
          <p>
            ذخیرهٔ پیش‌نویس با مانع مجاز است. پیش از انتشار باید همهٔ موانع برطرف
            و تاریخ‌های واقعی بررسی شوند.
          </p>
        </section>
      </form>
      <div hidden={view !== "suggest"} id={viewId + "-suggest"}>
        <div className={editorStyles.proposalModes} role="group" aria-label="نوع پیشنهاد برنامه">
          <button type="button" className="secondary" aria-pressed={proposalMode==="move"} onClick={()=>setProposalMode("move")}>جابه‌جایی جلسه‌های موجود</button>
          <button type="button" className="secondary" aria-pressed={proposalMode==="goals"} onClick={()=>setProposalMode("goals")}>تکمیل هدف هفتگی</button>
        </div>
        <div hidden={proposalMode!=="move"}>
        <JointProposals center={center} planId={record?.id||""} value={value} pattern={pattern}
          choices={[...choices,...offerings,...selectedClasses]} disabled={!editable} active={view === "suggest" && proposalMode === "move"}
          onPlan={() => setView(pattern ? "schedule" : "settings")}
          onApply={entries => {const issue=applyProposal(entries);if(!issue)setView("schedule");return issue;}} />
        </div>
        <div hidden={proposalMode!=="goals"}>
          <GoalProposals center={center} planId={record?.id||""} value={value} pattern={pattern}
            choices={[...choices,...offerings,...selectedClasses]} disabled={!editable} active={view==="suggest"&&proposalMode==="goals"}
            onSettings={classId=>{if(classId)CL(classId);setView("settings");}}
            onPlan={classId=>{if(classId)CL(classId);setView(pattern?"schedule":"settings");}}
            onApply={entries=>{const issue=addGoalEntries(entries);if(!issue)setView("schedule");return issue;}}/>
        </div>
      </div>
      <div
        hidden={view !== "publish"}
        id={viewId + "-publish"}
        className={editorStyles.publicationArea}
      >
        {!record && (
          <p className={editorStyles.empty}>
            ابتدا طرح را ذخیره کنید تا پیش‌نمایش و انتشار فعال شود.
          </p>
        )}
        {record && pattern && (
          <PlanPublication
            center={center}
            planId={record.id}
            revision={record.revision}
            pattern={pattern}
            dirty={dirty || !!cell}
            canPublish={canPublish}
          />
        )}
      </div>
    </div>
  );
}
