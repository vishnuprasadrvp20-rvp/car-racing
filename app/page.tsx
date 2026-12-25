import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Landing, SignIn } from "@/components/Landing";
import { googleConfigured } from "@/lib/auth";
import { getUser, roomParam } from "@/lib/session";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Landing>
      <Suspense fallback={<div className="h-12" />}>
        <Entry searchParams={searchParams} />
      </Suspense>
    </Landing>
  );
}

async function Entry({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const params = await searchParams, code = roomParam(params.room), next = code ? `/play?room=${code}` : "/play";
  if (await getUser()) redirect(next);
  return <SignIn next={next} code={code} configured={googleConfigured()} failed={Boolean(params.error)} />;
}
