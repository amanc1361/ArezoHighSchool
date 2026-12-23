import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { SiteMessages } from "../../../../../../features/identity/SiteMessages";
import "../../../../../../features/identity/site-messages.css";
export default async function Messages({params}:{params:Promise<{center:string}>}){
 const {center}=await params,w=await currentWorkspace(center);
 if(!["school","academy"].includes(center)||!w?.grants.includes("site.messages"))return <p>اختیار مشاهدهٔ پیام‌های سایت این مجموعه را ندارید.</p>;
 return <section><PageHeader title="پیام‌های سایت مجموعه" description="پیام‌های ثبت‌شدهٔ فرم تماس؛ اطلاعات فرستنده فقط در اختیار کاربران مجاز همین مرکز است."/><SiteMessages center={center}/></section>;
}
