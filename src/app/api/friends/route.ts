import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/lib/auth/session";

const friendActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("send_request"),
    target_user_id: z.string().uuid(),
  }),
  z.object({
    action: z.enum(["accept", "decline", "cancel", "unfriend"]),
    friendship_id: z.string().uuid(),
  }),
  z.object({
    action: z.enum(["block", "unblock"]),
    target_user_id: z.string().uuid(),
  }),
]);

export async function GET() {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const [{ data, error }, { data: unreadRows }] = await Promise.all([
    auth.supabase.rpc("get_friends_and_requests"),
    auth.supabase
      .from("direct_messages")
      .select("sender_id")
      .eq("recipient_id", auth.ctx.user.id)
      .is("read_at", null)
      .gt("expires_at", new Date().toISOString()),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const unreadBySender: Record<string, number> = {};
  for (const row of unreadRows ?? []) {
    unreadBySender[row.sender_id] = (unreadBySender[row.sender_id] ?? 0) + 1;
  }

  return NextResponse.json({
    ...(data as Record<string, unknown>),
    unreadBySender,
  });
}

export async function POST(request: Request) {
  const auth = await requireApiSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const body = await request.json();
    const parsed = friendActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid friend action" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const uid = auth.ctx.user.id;

    if (input.action === "send_request") {
      if (input.target_user_id === uid) {
        return NextResponse.json(
          { error: "Cannot send friend request to yourself." },
          { status: 400 }
        );
      }

      const { data: inserted, error } = await auth.supabase
        .from("friendships")
        .insert({
          requester_id: uid,
          addressee_id: input.target_user_id,
          status: "pending",
        })
        .select("*")
        .single();

      if (error) {
        return NextResponse.json(
          {
            error: error.message.toLowerCase().includes("duplicate")
              ? "Friend request or friendship already exists."
              : error.message,
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ friendship: inserted }, { status: 201 });
    }

    if (input.action === "accept" || input.action === "decline") {
      const { data: updated, error } = await auth.supabase
        .from("friendships")
        .update({
          status: input.action === "accept" ? "accepted" : "declined",
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.friendship_id)
        .eq("addressee_id", uid)
        .eq("status", "pending")
        .select("*")
        .single();

      if (error || !updated) {
        return NextResponse.json(
          { error: error?.message ?? "Pending friend request not found" },
          { status: 404 }
        );
      }

      if (input.action === "decline") {
        await auth.supabase
          .from("friendships")
          .delete()
          .eq("id", input.friendship_id);
      }

      return NextResponse.json({ ok: true });
    }

    if (input.action === "cancel") {
      const { error } = await auth.supabase
        .from("friendships")
        .delete()
        .eq("id", input.friendship_id)
        .eq("requester_id", uid)
        .eq("status", "pending");

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    if (input.action === "unfriend") {
      const { error } = await auth.supabase
        .from("friendships")
        .delete()
        .eq("id", input.friendship_id)
        .or(`requester_id.eq.${uid},addressee_id.eq.${uid}`);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    if (input.action === "block") {
      if (input.target_user_id === uid) {
        return NextResponse.json({ error: "Cannot block yourself" }, { status: 400 });
      }
      // Remove any existing friendship or pending request between the pair
      await auth.supabase
        .from("friendships")
        .delete()
        .or(
          `and(requester_id.eq.${uid},addressee_id.eq.${input.target_user_id}),and(requester_id.eq.${input.target_user_id},addressee_id.eq.${uid})`
        );

      const { error } = await auth.supabase.from("user_blocks").upsert(
        {
          blocker_id: uid,
          blocked_id: input.target_user_id,
        },
        { onConflict: "blocker_id,blocked_id" }
      );
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true });
    }

    if (input.action === "unblock") {
      await auth.supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", uid)
        .eq("blocked_id", input.target_user_id);

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported friend action" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
}
