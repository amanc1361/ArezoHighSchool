"use client";
import editorStyles from "./editor-layout.module.css";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { DeleteButton } from "../deletion/DeleteButton";
import { RecordActions } from "../deletion/RecordActions";
import { PublishForm } from "../publications/PublishForm";
import { Occurrences } from "./Occurrences";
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
    destination,
    select,
    entryById,
    check,
    save,
  } = useWeeklyEditor({ center, year, initial, canEdit });
  return (
    <div className={`weekly-editor ${editorStyles.editor}`}>
      <form onSubmit={save} aria-label="طرح هفتگی مدرسه">
        <details
          className="weekly-setup"
          open={!record || undefined}
          onInvalidCapture={(e) => {
            e.currentTarget.open = true;
          }}
        >
          <summary className={editorStyles.setupSummary}>
            <span>
              <strong>{value.title || "طرح هفتگی جدید"}</strong>
              <small>
                {selectedClasses.length.toLocaleString("fa")} کلاس ·{" "}
                {pattern?.title || "انتخاب ساعت‌بندی مدرسه"}
              </small>
            </span>
            <span className={editorStyles.settingsLabel}>
              تنظیمات طرح <span aria-hidden="true">⌄</span>
            </span>
          </summary>
          <div className={editorStyles.setupBody}>
            <div className="weekly-section-heading">
              <div>
                <span className="weekly-eyebrow">میزکار برنامه‌ریزی</span>
                <h2>{record ? "ویرایش طرح هفتگی" : "طرح هفتگی جدید"}</h2>
              </div>
              <span className="weekly-badge">منتشرنشده</span>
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
          </div>
        </details>
        {pattern && (
          <>
            <section className="weekly-board">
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
                <WeeklyReport
                  report={report}
                  stale={!!report && reportKey !== fingerprint}
                  onSelect={entryById}
                />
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
              window.location.reload();
            }}
          >
            بازخوانی نسخهٔ جدید
          </button>
        )}
        <section className="weekly-save">
          <label>
            دلیل ثبت یا تغییر طرح
            <textarea
              aria-label="دلیل ثبت یا تغییر طرح"
              required
              disabled={!editable}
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
                : "طرح هنوز رزرو و منتشر نشده است."}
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
      {record && pattern && (
        <Occurrences
          center={center}
          id={record.id}
          revision={record.revision}
          pattern={pattern}
          dirty={dirty || !!cell}
        />
      )}
      {record && pattern && canPublish && (
        <PublishForm
          center={center}
          planId={record.id}
          revision={record.revision}
          pattern={pattern}
          dirty={dirty || !!cell}
        />
      )}
    </div>
  );
}
