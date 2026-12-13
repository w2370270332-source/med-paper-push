import { redirect } from "next/navigation";
import { getOwnerUser } from "@/lib/auth";

export default async function Home() {
  const user = await getOwnerUser();
  if (!user) redirect("/login");
  redirect("/digest");
}
