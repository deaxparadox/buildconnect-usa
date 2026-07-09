import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/dashboard/messages/$conversationId")({
  head: () => ({ meta: [{ title: "Conversation — BuildConnect USA" }] }),
  component: ConversationThread,
});

type ConversationRow = {
  id: string;
  user_a_id: string;
  user_b_id: string;
  contact_shared_by_a_at: string | null;
  contact_shared_by_b_at: string | null;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

type SharedContact = { phone: string | null; email: string | null };

function ConversationThread() {
  const { conversationId } = Route.useParams();
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: conversation } = useQuery({
    queryKey: ["conversation", conversationId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("conversations")
        .select("id, user_a_id, user_b_id, contact_shared_by_a_at, contact_shared_by_b_at")
        .eq("id", conversationId)
        .single();
      if (error) throw error;
      return data as ConversationRow;
    },
  });

  const { data: messages } = useQuery({
    queryKey: ["conversation_messages", conversationId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("messages")
        .select("id, conversation_id, sender_id, body, read_at, created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as MessageRow[];
    },
  });

  const { data: sharedContact, refetch: refetchSharedContact } = useQuery({
    queryKey: ["shared_contact_info", conversationId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_shared_contact_info", {
        target_conversation_id: conversationId,
      });
      if (error) throw error;
      return (data?.[0] ?? null) as SharedContact | null;
    },
  });

  const myOwnContactShared =
    conversation && myId === conversation.user_a_id
      ? !!conversation.contact_shared_by_a_at
      : !!conversation?.contact_shared_by_b_at;

  // Live message delivery: this conversation's own channel, filtered to its
  // conversation_id (a plain equality filter, unlike the inbox's
  // participant-OR case which relies on RLS with no client-side filter).
  useEffect(() => {
    const channel = supabase
      .channel(`conversation-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["conversation_messages", conversationId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
          refetchSharedContact();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, qc, refetchSharedContact]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Mark the other side's messages as read whenever this thread is open and
  // has unread messages from them -- the column-scoped grant (Task 2) means
  // this can only ever touch read_at, never body.
  useEffect(() => {
    if (!messages || !myId) return;
    const hasUnread = messages.some((m) => m.sender_id !== myId && m.read_at === null);
    if (!hasUnread) return;
    (supabase as any)
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .neq("sender_id", myId)
      .is("read_at", null)
      .then(() => qc.invalidateQueries({ queryKey: ["messages_inbox_messages"] }));
  }, [messages, myId, conversationId, qc]);

  async function handleSend() {
    if (!draft.trim() || !myId) return;
    setSending(true);
    try {
      const { error } = await (supabase as any)
        .from("messages")
        .insert({ conversation_id: conversationId, sender_id: myId, body: draft.trim() });
      if (error) throw error;
      setDraft("");
      qc.invalidateQueries({ queryKey: ["conversation_messages", conversationId] });
      qc.invalidateQueries({ queryKey: ["messages_inbox_conversations"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  async function handleShareContactInfo() {
    if (!conversation || !myId) return;
    const column = myId === conversation.user_a_id ? "contact_shared_by_a_at" : "contact_shared_by_b_at";
    try {
      const { error } = await (supabase as any)
        .from("conversations")
        .update({ [column]: new Date().toISOString() })
        .eq("id", conversationId);
      if (error) throw error;
      toast.success("Contact info shared");
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to share contact info");
    }
  }

  if (!conversation || !messages) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app flex h-[80vh] max-w-2xl flex-col py-8">
      <Link to="/dashboard/messages" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to messages
      </Link>

      <div className="mt-4 border border-border bg-card p-4 text-sm">
        {sharedContact?.phone || sharedContact?.email ? (
          <p>
            Their contact info: {sharedContact.phone ?? "—"} · {sharedContact.email ?? "—"}
          </p>
        ) : (
          <p className="text-muted-foreground">They haven't shared their contact info yet.</p>
        )}
        {!myOwnContactShared && (
          <Button size="sm" variant="outline" className="mt-2" onClick={handleShareContactInfo}>
            Share my contact info
          </Button>
        )}
      </div>

      <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
        {messages.map((m) => (
          <div key={m.id} className={`max-w-[75%] rounded-lg p-3 text-sm ${m.sender_id === myId ? "ml-auto bg-gold text-gold-foreground" : "bg-muted"}`}>
            <p>{m.body}</p>
            {m.sender_id === myId && (
              <p className="mt-1 text-xs opacity-70">{m.read_at ? "Seen" : "Sent"}</p>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="mt-4 flex gap-2">
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message…"
          className="min-h-0"
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
        />
        <Button disabled={sending || !draft.trim()} onClick={handleSend}>
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}
