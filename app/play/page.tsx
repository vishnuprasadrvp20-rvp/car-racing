import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GameApp } from "@/components/GameApp";
import { getUser, roomParam } from "@/lib/session";

export default function Play({ searchParams }: PageProps<"/play">) {
  return (
    <Suspense fallback={<p className="grid h-dvh place-items-center text-mute">Loading…</p>}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}

async function Gate({ searchParams }: Pick<PageProps<"/play">, "searchParams">) {
  const code = roomParam((await searchParams).room), user = await getUser();
  if (!user) redirect(code ? `/?room=${code}` : "/");
  return <GameApp user={user} inviteCode={code} />;
}
