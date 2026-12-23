"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
export function RefreshResult(){
  const router=useRouter(),[busy,start]=useTransition();
  return <button type="button" className="exam-flow-secondary" disabled={busy} onClick={()=>start(()=>router.refresh())}>{busy?"در حال دریافت…":"بررسی انتشار کارنامه"}</button>;
}
