"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { RecordActions } from "../deletion/RecordActions";
import { DeleteButton } from "../deletion/DeleteButton";
import type { FormEvent } from "react";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { normalizeDigits } from "../../lib/locale";
import { StockEditor } from "./StockEditor";
import { ActiveField } from "./RecordActions";
import { useRecordSave } from "./useRecordSave";
import type { Definition, Space } from "./types";
export function SpaceEditor({
  center,
  initial,
  canEdit,
}: {
  center: string;
  initial?: Space;
  canEdit: boolean;
}) {
  const softReload = useSoftReload();
  const value = initial ?? {
    id: "",
    revision: 0,
    code: "",
    title: "",
    kindId: "",
    kindTitle: "",
    capacity: 0,
    location: "",
    equipment: [],
    active: true,
  };
  const {
    record: v,
    edit,
    dirty,
    busy,
    stale,
    message,
    setMessage,
    save,
  } = useRecordSave<Space>({
    center,
    resource: "spaces",
    initial: value,
    back: "/workspace/" + encodeURIComponent(center) + "/resources",
  });
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.kindId) {
      setMessage("نوع فضا را انتخاب کنید.");
      return;
    }
    if (
      !Number.isInteger(v.capacity) ||
      v.capacity < 1 ||
      v.equipment.some((x) => !Number.isInteger(x.quantity) || x.quantity < 1)
    ) {
      setMessage("ظرفیت و تعداد تجهیزات باید عدد صحیح مثبت باشند.");
      return;
    }
    await save();
  }
  return (
    <div className="planning-editor">
      <form onSubmit={submit} aria-label="مشخصات فضای آموزشی">
        <div className="planning-form-heading">
          <div>
            <span className="planning-eyebrow">فضا و تجهیزات</span>
            <h2>{v.title || "فضای آموزشی جدید"}</h2>
          </div>
          <div className="record-header-actions">
            <span className="planning-status">
              {dirty
                ? "تغییرات ذخیره نشده"
                : v.id
                  ? "نسخهٔ " + v.revision.toLocaleString("fa")
                  : "تعریف جدید"}
            </span>
            <RecordActions>
              {v.id && (
                <>
                  <DeleteButton
                    center={center}
                    resource="spaces"
                    recordKey={v.id}
                    redirectTo={
                      "/workspace/" + encodeURIComponent(center) + "/resources"
                    }
                  />
                </>
              )}
            </RecordActions>
          </div>
        </div>
        <fieldset
          disabled={busy || stale || !canEdit}
          className="planning-fields"
        >
          <section>
            <h3>مشخصات فضا</h3>
            <div className="planning-two">
              <label>
                نام فضا
                <input
                  required
                  maxLength={300}
                  value={v.title}
                  onChange={(e) => edit({ title: e.target.value })}
                  placeholder="نام کلاس، کارگاه یا سالن"
                />
              </label>
              <label>
                کد فضا
                <input
                  required
                  maxLength={300}
                  value={v.code}
                  onChange={(e) => edit({ code: e.target.value })}
                />
              </label>
            </div>
            <div className="planning-two">
              <AsyncRecordPicker<Definition>
                endpoint={
                  "/api/centers/" +
                  encodeURIComponent(center) +
                  "/education/resource-definitions?kind=space-type"
                }
                label="نوع فضا"
                value={v.kindId}
                selectedTitle={v.kindTitle}
                onChange={(item) =>
                  edit({ kindId: item.id, kindTitle: item.title })
                }
              />
              <label>
                ظرفیت فضا، نفر
                <input
                  required
                  inputMode="numeric"
                  value={v.capacity || ""}
                  onChange={(e) =>
                    edit({
                      capacity: Number(normalizeDigits(e.target.value)) || 0,
                    })
                  }
                />
              </label>
            </div>
            <label>
              محل قرارگیری
              <input
                maxLength={1000}
                value={v.location}
                onChange={(e) => edit({ location: e.target.value })}
                placeholder="ساختمان، طبقه یا راهنمای دسترسی"
              />
            </label>
            <ActiveField
              value={v.active}
              onChange={(active) => edit({ active })}
            />
          </section>
          <section>
            <div className="planning-section-heading">
              <h3>تجهیزات موجود در این فضا</h3>
              <span>{v.equipment.length.toLocaleString("fa")} نوع تجهیز</span>
            </div>
            <p className="planning-help">
              تجهیز و تعداد موجود آن را ثبت کنید. این اطلاعات هنگام انتخاب فضا
              برای ارائهٔ درس بررسی می‌شوند.
            </p>
            <StockEditor
              center={center}
              value={v.equipment}
              onChange={(equipment) => edit({ equipment })}
            />
          </section>
        </fieldset>
        <footer className="planning-save">
          <p role="status">
            {message ||
              (!canEdit
                ? "اطلاعات برای شما فقط قابل مشاهده است."
                : "برای حفظ سوابق، فضای خارج از استفاده را غیرفعال کنید.")}
          </p>
          {canEdit &&
            (stale ? (
              <button type="button" onClick={() => softReload()}>
                بازخوانی اطلاعات
              </button>
            ) : (
              <button disabled={busy}>
                {busy ? "در حال ذخیره…" : "ذخیرهٔ فضا"}
              </button>
            ))}
        </footer>
      </form>
      <aside className="planning-summary">
        <span className="planning-eyebrow">خلاصهٔ فضا</span>
        <h3>{v.title || "فضای جدید"}</h3>
        <dl>
          <div>
            <dt>نوع فضا</dt>
            <dd>{v.kindTitle || "انتخاب نشده"}</dd>
          </div>
          <div>
            <dt>ظرفیت</dt>
            <dd>{v.capacity.toLocaleString("fa")} نفر</dd>
          </div>
          <div>
            <dt>نوع تجهیزات</dt>
            <dd>{v.equipment.length.toLocaleString("fa")}</dd>
          </div>
          <div>
            <dt>وضعیت</dt>
            <dd>{v.active ? "فعال" : "غیرفعال"}</dd>
          </div>
        </dl>
        <p>
          تعداد تجهیزات، موجودی ثابت این فضا است. برای تجهیز قابل‌انتقال، موجودی
          را با محل واقعی آن هماهنگ کنید.
        </p>
      </aside>
    </div>
  );
}
