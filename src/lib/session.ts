import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, users } from "@/db";
import { seal, unseal } from "./crypto";
import { can, type Permission } from "./permissions";

const COOKIE = "karkhana_session";
const HOURS = 10;

export async function startSession(userId: number) {
  const expires = Date.now() + HOURS * 3_600_000;
  (await cookies()).set(COOKIE, seal(userId, expires), {
    httpOnly: true, sameSite: "lax", path: "/", expires: new Date(expires),
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "true",
  });
}
export const endSession = async () => (await cookies()).delete(COOKIE);

/** The role is read from the database each time, so a role change takes effect at once. */
export const findUser = cache(async () => {
  const id = unseal((await cookies()).get(COOKIE)?.value ?? "");
  if (!id) return null;
  const [user] = await getDb().select({ id: users.id, name: users.name, role: users.role }).from(users).where(eq(users.id, id));
  return user ?? null;
});
export async function currentUser() {
  return (await findUser()) ?? redirect("/login");
}
export async function allow(permission: Permission) {
  const user = await currentUser();
  return can(user, permission) ? user : redirect("/dashboard");
}
