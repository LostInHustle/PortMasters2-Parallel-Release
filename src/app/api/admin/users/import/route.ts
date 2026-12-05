// POST /api/admin/users/import: admin only. Strictly validates an exported
// (or authored) user payload and upserts all accounts atomically, rejecting
// any malformed or conflicting data before touching the database.
import { NextRequest, NextResponse } from "next/server";
import { moderationFailure, requireAdmin } from "@/lib/admin/guard";
import { importUsersData } from "@/lib/admin/actions";

export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (user instanceof NextResponse) return user;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    return NextResponse.json(await importUsersData(user, body));
  } catch (err) {
    return moderationFailure(err);
  }
}
