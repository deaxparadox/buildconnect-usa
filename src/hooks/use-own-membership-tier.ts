import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useOwnMembershipTier() {
  const { user } = useAuth();
  const userId = user?.id;

  const { data, isLoading } = useQuery({
    queryKey: ["own_membership_tier", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      // A brand-new user with no profile row yet gets an object with every
      // field null (not JSON null) back from this non-SETOF function --
      // same shape quirk as dashboard/index.tsx's use of this RPC.
      return (data?.membership_tier ?? null) as "free" | "pro" | "elite" | null;
    },
  });

  return { tier: data ?? null, isLoading: !userId ? false : isLoading };
}
