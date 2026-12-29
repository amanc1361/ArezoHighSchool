import type { components } from "../identity/schema";
import { FormatPreview } from "../questions/formats/Preview";
type Question=components["schemas"]["ExamQuestion"];
const letters=["الف","ب","ج","د","هـ","و","ز","ح"];
export function PrintedQuestion({question:q,index,imageBase,answerLines=3,lined=true}:{question:Question;index:number;imageBase:string;answerLines?:number;lined?:boolean}){
 const written=q.kind==="essay"||q.kind==="short_answer"||q.kind==="file"||q.kind==="artwork";
 const choice=q.kind==="single_choice"||q.kind==="multiple_choice";
 const options=choice?((q.body as components["schemas"]["QuestionChoiceBody"]|undefined)?.options?.map(o=>o.text||"متن گزینه")??q.choices):(!q.kind?q.choices:[]);
 const longest=Math.max(0,...options.map(o=>o.length));
 const cols=longest>34?2:Math.min(4,Math.max(1,options.length));
 return <section className="paper-question">
  {q.reference&&<div className="paper-reference"><strong>{q.reference.title}</strong>{q.reference.text&&<p>{q.reference.text}</p>}{q.reference.imageId&&<img src={imageBase+q.reference.imageId} alt={q.reference.alt||"تصویر مرجع مشترک"} loading="eager" />}</div>}
  <p className="paper-qline"><b>{(index+1).toLocaleString("fa")}.</b> <span className="paper-question-text">{q.prompt}</span> <span className="paper-points">({(q.points100/100).toLocaleString("fa")} نمره)</span></p>
  {q.imageId&&<img src={imageBase+q.imageId} alt={q.alt||"تصویر سؤال"} loading="eager" />}
  {options.length>0?<ol className="paper-choices" style={{gridTemplateColumns:`repeat(${cols},1fr)`}}>{options.map((option,i)=><li key={i}><b>{letters[i]??(i+1).toLocaleString("fa")})</b> {option}</li>)}</ol>
   :!written&&q.kind&&q.body?<FormatPreview kind={q.kind} body={q.body}/>:null}
  {written&&answerLines>0&&<div className={lined?"paper-answer-space":"paper-answer-space paper-answer-blank"} style={{blockSize:`${answerLines*8}mm`}} aria-label="فضای پاسخ کتبی">{lined&&Array.from({length:answerLines},(_,i)=><p key={i}/>)}</div>}
 </section>;
}
