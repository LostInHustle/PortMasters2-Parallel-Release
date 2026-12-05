// GET /api/admin/users/export: admin only. Exports all registered accounts
// with credentials, profile, moderation status, renownLevel (omitting
// renownXP), legacy stats, and earned merits as a downloadable JSON file.
import { NextResponse } from "next/server";
import { moderationFailure, requireAdmin } from "@/lib/admin/guard";
import { exportAllUsers } from "@/lib/admin/actions";

export async function GET() {
  const user = await requireAdmin();
  if (user instanceof NextResponse) return user;
  try {
    const data = await exportAllUsers();
    const dateTag = data.exportedAt.slice(0, 10);
    return NextResponse.json(data, {
      headers: {
        "Content-Disposition": `attachment; filename="portmasters-users-${dateTag}.json"`,
      },
    });
  } catch (err) {
    return moderationFailure(err);
  }
}
