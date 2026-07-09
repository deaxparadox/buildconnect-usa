import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useTotalUnreadCount() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["total_unread_count", myId],
    enabled: !!myId,
    queryFn: async () => {
      // RLS on messages already restricts this to conversations the caller
      // is a participant in -- no need to join conversation ids explicitly.
      const { count, error } = await (supabase as any)
        .from("messages")
        .select("id", { count: "exact", head: true })
        .neq("sender_id", myId)
        .is("read_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });

  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("total-unread-count")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        qc.invalidateQueries({ queryKey: ["total_unread_count", myId] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  return { count: data ?? 0 };
}
