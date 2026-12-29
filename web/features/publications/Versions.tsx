import { RecordList } from "../workspace/RecordList";
import { RecordRow, RecordStatus, RecordOpen } from "../workspace/RecordRow";
import { PageLinks } from "../../components/navigation/PageLinks";
import { publicationData } from "./server";
import { date, type Publication, type Page } from "./types";
export async function Versions({
  center,
  planId,
  page = "1",
}: {
  center: string;
  planId: string;
  page?: string;
}) {
  const data = await publicationData<Page<Publication>>(
    center,
    "?" + new URLSearchParams({ planId, page }),
  );
  if (!data) return null;
  const root = "/workspace/" + encodeURIComponent(center) + "/calendar/";
  return (
    <section className="publication-versions">
      <RecordList key={data.page} title="نسخه‌های منتشرشدهٔ این طرح" total={data.total} page={data.page} pageSize={data.pageSize}
        columns={["نسخه و بازهٔ برنامه", "جلسات", "انتشار", "عملیات"]}
        items={data.items.map((v) => ({ id: v.id, searchText: v.title,
          content: <RecordRow title={v.title} href={root + "publications/" + v.id}
            description={date(v.startsOn) + " تا " + date(v.endsOn)}
            details={[{ label: "جلسه", value: v.sessions.toLocaleString("fa") }, { label: "لغوشده", value: v.cancelled.toLocaleString("fa") }]}
            status={<><RecordStatus tone={v.status === "published" ? "info" : "attention"}>{v.status === "published" ? "منتشرشده" : "آینده لغوشده"}</RecordStatus><small>از نسخهٔ طرح {v.planRevision.toLocaleString("fa")}</small></>}
            actions={<><RecordOpen href={root + "publications/" + v.id}>نسخه و جلسات</RecordOpen><RecordOpen href={root + "publications/" + v.id + "/print"}>چاپ برنامه</RecordOpen></>}
          />
        }))}
        emptyTitle="هنوز نسخه‌ای از این طرح منتشر نشده است"
        emptyDescription="پس از انتشار برنامه، نسخه و جلسات آن در این بخش قرار می‌گیرند."
        footer={<PageLinks
        page={data?.page || 1}
        total={data?.total || 0}
        size={data?.pageSize || 20}
        label="صفحه‌بندی نسخه‌های منتشرشده"
        href={(page) => root + "weekly/" + planId + "?publicationsPage=" + page}
      />}
      />
    </section>
  );
}
