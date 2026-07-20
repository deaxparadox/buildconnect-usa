import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useNotificationCount() {
  const { user } = useAuth();
  const myId = user?.id;
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["notification_count", myId],
    enabled: !!myId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc(
        "get_unread_notification_count"
      );
      if (error) throw error;
      return (data as number) ?? 0;
    },
  });

  // Realtime: new notification row → invalidate count instantly (no refresh)
  useEffect(() => {
    if (!myId) return;
    const channel = supabase
      .channel("notification-count")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${myId}`,
        },
        () => {
          qc.invalidateQueries({ queryKey: ["notification_count", myId] });
          // Also bust the notifications list so the dropdown shows fresh data
          // when opened after a new notification arrives.
          qc.invalidateQueries({ queryKey: ["notifications"] });
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [myId, qc]);

  return { count: data ?? 0 };
}
