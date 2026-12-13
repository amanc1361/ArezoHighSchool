import { redirect } from "next/navigation";

export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  redirect(`/workspace/${encodeURIComponent(center)}/sms`);
}
