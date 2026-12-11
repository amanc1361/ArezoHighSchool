import {currentWorkspace} from "../../../../../../features/identity/server";
import {InsightsScreen} from "../../../../../../features/reports/InsightsScreen";
export const metadata={title:"نمودارهای آموزشی | آرزو"};
export default async function Page({params,searchParams}:{params:Promise<{center:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const {center}=await params,w=await currentWorkspace(center),raw=await searchParams,query:Record<string,string>={};
 for(const key of ["source","startsOn","endsOn","yearId","trackId","classId","student"]){if(typeof raw[key]==="string")query[key]=raw[key] as string}
 return <InsightsScreen center={center} query={query} canExams={!!w?.grants.includes("reports.view")&&!!w.grants.includes("questions.analyze")}/>;
}
