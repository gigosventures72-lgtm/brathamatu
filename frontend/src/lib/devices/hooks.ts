import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, getStoredToken } from "../api/client";

const desktopDeviceSchema = z.object({
  id: z.string(),
  tenant: z.object({ id: z.string(), name: z.string() }).nullable(),
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  platform: z.enum(["windows", "macos", "linux"]),
  architecture: z.enum(["x64", "arm64"]),
  app_version: z.string(),
  last_seen_at: z.string().nullable(),
  last_sync_at: z.string().nullable(),
  update_failure_count: z.number(),
  last_update_failure_code: z.string().nullable(),
  last_update_failed_at: z.string().nullable(),
  reauth_required: z.boolean(),
  revoked_at: z.string().nullable(),
});

const deviceCollectionSchema = z.object({
  summary: z.object({
    total_devices: z.number(),
    active_devices: z.number(),
    revoked_devices: z.number(),
    update_failures: z.number(),
    by_platform: z.array(z.object({ platform: z.string(), total: z.number() })),
    by_version: z.array(z.object({ version: z.string(), total: z.number() })),
  }),
  devices: z.array(desktopDeviceSchema),
  pagination: z.object({
    current_page: z.number(),
    last_page: z.number(),
    per_page: z.number(),
    total: z.number(),
  }),
});

export type DesktopDevice = z.infer<typeof desktopDeviceSchema>;
export type DesktopDeviceCollection = z.infer<typeof deviceCollectionSchema>;

const devicesKey = ["platform", "desktop-devices"] as const;

export function useDesktopDevices(page = 1) {
  return useQuery({
    queryKey: [...devicesKey, page],
    queryFn: async () =>
      deviceCollectionSchema.parse(
        await api.get<unknown>(`/platform/desktop-devices?page=${page}`),
      ),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function useRevokeDesktopDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post<{ device: DesktopDevice }>(`/platform/desktop-devices/${id}/revoke`, { reason }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: devicesKey }),
  });
}
