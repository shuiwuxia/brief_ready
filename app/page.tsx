import BriefReadyApp from "../components/BriefReadyApp";
import { LoginScreen } from "../components/LoginScreen";
import { currentUser } from "../lib/auth";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const user = await currentUser();
  if (!user) return <LoginScreen notice={(await searchParams).auth} />;
  return <BriefReadyApp user={{ kind: user.kind, name: user.name, email: user.email }} />;
}
