import { examData, type ExamPreview } from "../../../../../../../features/exams/server";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { ExamPrint } from "../../../../../../../features/printing/ExamPrint";
export default async function PrintExam({params}:{params:Promise<{center:string;id:string}>}){
 const {center,id}=await params;
 const [data,w]=await Promise.all([examData<ExamPreview>(center,"/"+encodeURIComponent(id)),currentWorkspace(center)]);
 if(!data||!w)return <p>برگهٔ سؤال در دسترس نیست یا اجازهٔ مشاهدهٔ آن را ندارید.</p>;
 return <ExamPrint center={center} data={data} centerTitle={w.center.title} userName={w.name} roleTitle={w.roleTitle}/>;
}
