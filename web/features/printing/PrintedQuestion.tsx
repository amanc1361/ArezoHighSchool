import type { components } from "../identity/schema";
import { FormatPreview } from "../questions/formats/Preview";
type Question=components["schemas"]["ExamQuestion"];
export function PrintedQuestion({question:q,index,imageBase}:{question:Question;index:number;imageBase:string}){
 const written=q.kind==="essay"||q.kind==="file"||q.kind==="artwork";
 return <section className="paper-question">
  <header><h2>سؤال {(index+1).toLocaleString("fa")}</h2><span>{(q.points100/100).toLocaleString("fa")} نمره</span></header>
  {q.reference&&<div className="paper-reference"><strong>{q.reference.title}</strong>{q.reference.text&&<p>{q.reference.text}</p>}{q.reference.imageId&&<img src={imageBase+q.reference.imageId} alt={q.reference.alt||"تصویر مرجع مشترک"} loading="eager" />}</div>}
  <p className="paper-question-text">{q.prompt}</p>
  {q.imageId&&<img src={imageBase+q.imageId} alt={q.alt||"تصویر سؤال"} loading="eager" />}
  {!written && (q.kind&&q.body?<FormatPreview kind={q.kind} body={q.body}/>:<ol className="paper-choices">{q.choices.map((option,i)=><li key={i}>{option}</li>)}</ol>)}
  {written&&<div className="paper-answer-space" aria-label="فضای پاسخ کتبی"><p/><p/><p/></div>}
 </section>;
}
