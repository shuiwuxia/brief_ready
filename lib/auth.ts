// Server-side helper: who is signed in on this request (or null).
import { cookies } from "next/headers";
import { COOKIE, readSessionValue, type SessionUser } from "../server/session";

export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return readSessionValue(jar.get(COOKIE)?.value);
}
