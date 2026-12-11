import { candidateData } from "../../../../../../../features/attempts/server";
import { Lobby } from "../../../../../../../features/attempts/Lobby";
import type { components } from "../../../../../../../features/identity/schema";
import "../../../../../../../features/attempts/attempts.css";
export const metadata = { title: "شرکت در آزمون | آرزو" };
export default async function Participate({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params;
  const v = await candidateData<components["schemas"]["AttemptLobby"]>(
    center,
    "/participation/" + encodeURIComponent(id),
  );
  if (!v) return <p>آزمون پیدا نشد یا اجازهٔ شرکت ندارید.</p>;
  const selection=await candidateData<components["schemas"]["AttemptSelectionResult"]>(center,"/participation/"+encodeURIComponent(id)+"/result");
  return <Lobby center={center} value={v} selection={selection}/>;
}
