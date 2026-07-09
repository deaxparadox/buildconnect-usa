import { useEffect, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/dashboard/messages/")({
  head: () => ({ meta: [{ title: "Messages — BuildConnect USA" }] }),
  component: MessagesInbox,
});

type ConversationRow = {
  id: string;
  user_a_id: string;
  user_b_id: string;
  last_message_at: string | null;
};

type ContractorSummary = {
  user_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
};

type MessageRow = {
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

function MessagesInbox() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data: conversations, isLoading: loadingConversations } = useQuery({
    queryKey: ["messages_inbox_conversations", myId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("conversations")
        .select("id, user_a_id, user_b_id, last_message_at")
        .order("last_message_at", { ascending: false, nullsFirst: false });
      if (error) throw error;
      return data as ConversationRow[];
    },
  });

  // No client-side filter here (unlike the thread route's per-conversation
  // subscription) -- a participant-OR condition can't be expressed as a
  // single equality filter, so this relies entirely on RLS to only deliver
  // events for conversations this user is actually part of. Covers both a
  // brand-new incoming conversation and any conversation's last_message_at
  // changing.
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("messages-inbox-conversations")
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => {
        qc.invalidateQueries({ queryKey: ["messages_inbox_conversations", myId] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        qc.invalidateQueries({ queryKey: ["messages_inbox_messages"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  const conversationIds = useMemo(() => (conversations ?? []).map((c) => c.id), [conversations]);
  const otherUserIds = useMemo(
    () => (conversations ?? []).map((c) => (c.user_a_id === myId ? c.user_b_id : c.user_a_id)),
    [conversations, myId],
  );

  const { data: contractors } = useQuery({
    queryKey: ["messages_inbox_contractors", otherUserIds],
    enabled: otherUserIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("contractor_profiles")
        .select("user_id, company_name, logo_url, slug")
        .in("user_id", otherUserIds);
      if (error) throw error;
      return data as ContractorSummary[];
    },
  });

  const { data: allMessages } = useQuery({
    queryKey: ["messages_inbox_messages", conversationIds],
    enabled: conversationIds.length > 0,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("messages")
        .select("conversation_id, sender_id, body, read_at, created_at")
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as MessageRow[];
    },
  });

  const contractorByUserId = useMemo(() => {
    const map = new Map<string, ContractorSummary>();
    (contractors ?? []).forEach((c) => map.set(c.user_id, c));
    return map;
  }, [contractors]);

  const lastMessageByConversation = useMemo(() => {
    const map = new Map<string, MessageRow>();
    (allMessages ?? []).forEach((m) => map.set(m.conversation_id, m));
    return map;
  }, [allMessages]);

  const unreadCountByConversation = useMemo(() => {
    const map = new Map<string, number>();
    (allMessages ?? []).forEach((m) => {
      if (m.sender_id !== myId && m.read_at === null) {
        map.set(m.conversation_id, (map.get(m.conversation_id) ?? 0) + 1);
      }
    });
    return map;
  }, [allMessages, myId]);

  if (loadingConversations) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-2xl">
      <h1 className="font-display text-3xl font-bold uppercase">Messages</h1>

      <div className="mt-6 space-y-3">
        {(conversations ?? []).length === 0 ? (
          <p className="text-muted-foreground">No conversations yet. Message a contractor from their profile to start one.</p>
        ) : (
          (conversations ?? []).map((conv) => {
            const otherUserId = conv.user_a_id === myId ? conv.user_b_id : conv.user_a_id;
            const other = contractorByUserId.get(otherUserId);
            const last = lastMessageByConversation.get(conv.id);
            const unread = unreadCountByConversation.get(conv.id) ?? 0;
            return (
              <Link
                key={conv.id}
                // @ts-expect-error -- /dashboard/messages/$conversationId is Task 6's
                // thread route, not created yet, so it isn't in the generated route
                // tree (src/routeTree.gen.ts) this Link's `to` is checked against.
                // Remove this suppression (and the one on `params` below) once Task 6
                // lands -- if it's not removed, that route's real absence would be a
                // silent 404 at runtime instead of a caught type error.
                to="/dashboard/messages/$conversationId"
                // @ts-expect-error -- same forward-reference as `to` above; `params`
                // is typechecked against the same not-yet-generated route entry.
                params={{ conversationId: conv.id }}
                className="flex items-center gap-4 border border-border bg-card p-4 hover:bg-accent"
              >
                {other?.logo_url ? (
                  <img src={other.logo_url} alt={other.company_name} className="h-10 w-10 shrink-0 rounded-full object-cover" />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted">
                    <MessageSquare className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{other?.company_name ?? "Unknown contractor"}</p>
                  <p className="truncate text-sm text-muted-foreground">{last?.body ?? "No messages yet"}</p>
                </div>
                {unread > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-bold text-gold-foreground">
                    {unread}
                  </span>
                )}
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
