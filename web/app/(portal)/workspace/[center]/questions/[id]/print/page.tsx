import "../../../../../../../features/printing/printing.css";
import { PrintBrandLogo, PrintCenterTitle } from "../../../../../../../features/printing/PrintBrand";
import Link from "next/link";
import { questionData, type QuestionVersion } from "../../../../../../../features/questions/server";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PrintButton } from "../../../../../../../features/printing/PrintButton";
import { PrintedQuestion } from "../../../../../../../features/printing/PrintedQuestion";
export default async function PrintQuestion({params,searchParams}:{params:Promise<{center:string;id:string}>;searchParams:Promise<{version?:string}>}){
 const {center,id}=await params,query=await searchParams;
 const [data,w]=await Promise.all([questionData<QuestionVersion>(center,"/"+encodeURIComponent(id)+(query.version?"?version="+encodeURIComponent(query.version):"")),currentWorkspace(center)]);
 if(!data||!w)return <p>سؤال پیدا نشد یا اجازهٔ چاپ آن را ندارید.</p>;
 return <section><div className="print-toolbar" data-no-print><Link href={`/workspace/${encodeURIComponent(center)}/questions/${encodeURIComponent(id)}`}>بازگشت به سؤال</Link><PrintButton key={id+":"+data.version} label="چاپ صورت سؤال / ذخیرهٔ PDF"/></div><article className="question-paper" data-print-document><header className="paper-header"><PrintBrandLogo/><div><p><PrintCenterTitle fallback={w.center.title}/></p><h1>برگهٔ سؤال · {data.content.subject}</h1><p>نسخهٔ {data.version.toLocaleString("fa")} · مؤلف: {data.author}</p></div></header><PrintedQuestion question={{...data.content,id:data.id,version:data.version,needsMapping:false}} index={0} imageBase={`/api/centers/${encodeURIComponent(center)}/questions/images/`}/></article></section>;
}
