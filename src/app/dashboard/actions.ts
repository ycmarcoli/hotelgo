"use server";
import { redirect } from "next/navigation";
import { requireUser } from "~/lib/session";
import { db } from "~/server/db";
import { deleteWatch, markBooked, watchThisHotel } from "~/lib/watches/manage";

export async function book(id: string) {
  const user = await requireUser();
  await markBooked(db, user.id, id);
  redirect("/dashboard");
}
export async function remove(id: string) {
  const user = await requireUser();
  await deleteWatch(db, user.id, id);
  redirect("/dashboard");
}
export async function copyHotel(id: string) {
  const user = await requireUser();
  const result = await watchThisHotel(db, user, id);
  if (result.ok) redirect("/dashboard?added=1");
  if (result.reason === "upgrade_required") redirect("/upgrade");
  redirect("/dashboard?issue=" + result.reason);
}
