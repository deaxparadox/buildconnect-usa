import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useIsAdmin() {
  const { user } = useAuth();
  const userId = user?.id;

  const { data, isLoading } = useQuery({
    queryKey: ["is_admin", userId],
    enabled: !!userId,
    queryFn: async () => {
      // Cast needed because userId is typed string | undefined (it comes from
      // useAuth()'s User | null) even though `enabled: !!userId` guarantees
      // it's defined whenever this actually runs -- same cast pattern
      // use-unread-count.ts uses for the analogous myId case.
      const { data, error } = await (supabase as any)
        .from("user_roles")
        .select("role")
        .eq("user_id", userId)
        .eq("role", "admin");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },
  });

  return { isAdmin: data ?? false, isLoading: !userId ? false : isLoading };
}
