import { PrintBrandLogo, PrintCenterTitle } from "../../../../../../../features/printing/PrintBrand";
import Link from "next/link";
import { examData, type ExamPreview } from "../../../../../../../features/exams/server";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PrintButton } from "../../../../../../../features/printing/PrintButton";
import { PrintedQuestion } from "../../../../../../../features/printing/PrintedQuestion";
export default async function PrintExam({params}:{params:Promise<{center:string;id:string}>}){
 const {center,id}=await params;
 const [data,w]=await Promise.all([examData<ExamPreview>(center,"/"+encodeURIComponent(id)),currentWorkspace(center)]);
 if(!data||!w)return <p>برگهٔ سؤال در دسترس نیست یا اجازهٔ مشاهدهٔ آن را ندارید.</p>;
 return <section><div className="print-toolbar" data-no-print><div><Link href={`/workspace/${encodeURIComponent(center)}/exams/${encodeURIComponent(id)}`}>بازگشت به آزمون</Link><p>برگهٔ سؤال بدون پاسخ و کلید؛ نسخهٔ ذخیره‌شدهٔ آزمون چاپ می‌شود.</p></div><PrintButton key={id+":"+data.revision} label="چاپ برگهٔ سؤال / ذخیرهٔ PDF" disabled={!data.questions.length}/></div>
  <article className="question-paper" data-print-document>
   <header className="paper-header"><PrintBrandLogo/><div><p><PrintCenterTitle fallback={w.center.title}/></p><h1>{data.content.title}</h1><p>{data.questions.length.toLocaleString("fa")} سؤال · {data.content.minutes.toLocaleString("fa")} دقیقه · {(data.points100/100).toLocaleString("fa")} نمره</p>{!data.publishedAt&&<strong>پیش‌نویس منتشرنشده · نسخهٔ {data.revision.toLocaleString("fa")}</strong>}</div></header>
   <div className="paper-candidate"><span>نام و نام خانوادگی: …………………………</span><span>کلاس: ………………</span><span>تاریخ: ………………</span></div>
   {data.content.instructions&&<p className="paper-question-text">{data.content.instructions}</p>}
   {data.questions.map((q,index)=>{const section=data.content.sections?.find((s)=>s.questions.includes(q.id));const previous=data.questions[index-1];const previousSection=previous?data.content.sections?.find((s)=>s.questions.includes(previous.id)):undefined;return <div key={q.id}>{section&&section.id!==previousSection?.id&&<header className="paper-exam-section-heading"><h2>{section.title}</h2>{section.instructions&&<p>{section.instructions}</p>}</header>}<PrintedQuestion question={q} index={index} imageBase={`/api/centers/${encodeURIComponent(center)}/exams/${encodeURIComponent(id)}/images/`}/></div>})}
   <footer>پایان سؤال‌ها · <PrintCenterTitle fallback={w.center.title}/></footer>
  </article>
 </section>;
}
