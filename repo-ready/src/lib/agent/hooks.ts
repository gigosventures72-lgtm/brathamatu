import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchAgentDashboard,
  fetchAgentEarnings,
  fetchAgentPayouts,
  fetchAgentReferrals,
  requestAgentPayout,
  updateAgentProfile,
} from "../api/agents";

const key = (...parts: unknown[]) => ["agent", ...parts] as const;

export function useAgentDashboard() {
  return useQuery({ queryKey: key("dashboard"), queryFn: fetchAgentDashboard, retry: false });
}

export function useAgentReferrals(page: number) {
  return useQuery({
    queryKey: key("referrals", page),
    queryFn: () => fetchAgentReferrals({ page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useAgentEarnings(status: string, page: number) {
  return useQuery({
    queryKey: key("earnings", status, page),
    queryFn: () => fetchAgentEarnings({ status: status || undefined, page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useAgentPayouts(page: number) {
  return useQuery({
    queryKey: key("payouts", page),
    queryFn: () => fetchAgentPayouts({ page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useRequestAgentPayout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: requestAgentPayout,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key("dashboard") });
      queryClient.invalidateQueries({ queryKey: key("payouts") });
      queryClient.invalidateQueries({ queryKey: key("earnings") });
    },
  });
}

export function useUpdateAgentProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAgentProfile,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key("dashboard") });
    },
  });
}
