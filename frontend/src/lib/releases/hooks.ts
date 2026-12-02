import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, getStoredToken } from "../api/client";

const releaseArtifactSchema = z.object({
  id: z.string(),
  platform: z.enum(["windows", "macos", "linux"]),
  architecture: z.enum(["x64", "arm64", "universal"]),
  format: z.string(),
  download_url: z.string().url(),
  file_size_bytes: z.number(),
  sha256: z.string(),
  signer: z.string(),
  signature_fingerprint: z.string().nullable(),
  signature_method: z.string(),
  signature_reviewed_at: z.string().nullable(),
  signature_reviewed_by: z.number().nullable(),
});

const desktopReleaseSchema = z.object({
  id: z.string(),
  version: z.string(),
  channel: z.enum(["stable", "beta", "internal"]),
  status: z.enum(["draft", "published", "paused", "withdrawn"]),
  release_notes: z.string(),
  minimum_supported_version: z.string().nullable(),
  mandatory: z.boolean(),
  rollout_percent: z.number(),
  released_at: z.string().nullable(),
  artifacts: z.array(releaseArtifactSchema),
});

const desktopReleaseCollectionSchema = z.object({
  releases: z.array(desktopReleaseSchema),
  artifact_storage_configured: z.boolean(),
  allowed_hosts: z.array(z.string()),
});

const publicDesktopReleaseSchema = z.object({
  release: z
    .object({
      id: z.string(),
      version: z.string(),
      release_notes: z.string(),
      minimum_supported_version: z.string().nullable(),
      mandatory: z.boolean(),
      released_at: z.string().nullable(),
      artifacts: z.array(
        releaseArtifactSchema.omit({
          signature_reviewed_at: true,
          signature_reviewed_by: true,
        }),
      ),
    })
    .nullable(),
});

export type DesktopRelease = z.infer<typeof desktopReleaseSchema>;
export type DesktopReleaseArtifact = z.infer<typeof releaseArtifactSchema>;
export type PublicDesktopRelease = NonNullable<
  z.infer<typeof publicDesktopReleaseSchema>["release"]
>;
export type DesktopReleaseInput = {
  version: string;
  channel: "stable" | "beta" | "internal";
  release_notes: string;
  minimum_supported_version?: string;
  mandatory: boolean;
  rollout_percent: number;
  reason: string;
};
export type DesktopArtifactInput = {
  platform: "windows" | "macos" | "linux";
  architecture: "x64" | "arm64" | "universal";
  format: string;
  download_url: string;
  file_size_bytes: number;
  sha256: string;
  signer: string;
  signature_fingerprint?: string;
  signature_method: "authenticode" | "codesign" | "gpg" | "manual";
  reason: string;
};

function invalidateReleaseQueries(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ["desktop-releases"] });
}

export function useDesktopReleases() {
  return useQuery({
    queryKey: ["desktop-releases", "admin"],
    queryFn: async () =>
      desktopReleaseCollectionSchema.parse(await api.get<unknown>("/platform/desktop-releases")),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function usePublicDesktopRelease() {
  return useQuery({
    queryKey: ["desktop-releases", "public"],
    queryFn: async ({ signal }) => {
      const controller = new AbortController();
      const abortFromQuery = () => controller.abort(signal.reason);
      if (signal.aborted) abortFromQuery();
      else signal.addEventListener("abort", abortFromQuery, { once: true });

      const timeoutReason = new Error("Desktop release lookup timed out.");
      timeoutReason.name = "TimeoutError";
      const timeoutId = setTimeout(() => controller.abort(timeoutReason), 12_000);

      try {
        return publicDesktopReleaseSchema.parse(
          await api.get<unknown>("/public/desktop-releases", { signal: controller.signal }),
        );
      } finally {
        clearTimeout(timeoutId);
        signal.removeEventListener("abort", abortFromQuery);
      }
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useCreateDesktopRelease() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DesktopReleaseInput) =>
      api.post<{ release: DesktopRelease }>("/platform/desktop-releases", input),
    onSuccess: () => invalidateReleaseQueries(queryClient),
  });
}

export function useRegisterDesktopArtifact(releaseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DesktopArtifactInput) =>
      api.post<{ artifact: DesktopReleaseArtifact }>(
        `/platform/desktop-releases/${releaseId}/artifacts`,
        input,
      ),
    onSuccess: () => invalidateReleaseQueries(queryClient),
  });
}

export function useReviewDesktopArtifactSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      releaseId: string;
      artifactId: string;
      verification_notes: string;
      reason: string;
    }) =>
      api.post<{ artifact: DesktopReleaseArtifact }>(
        `/platform/desktop-releases/${input.releaseId}/artifacts/${input.artifactId}/review-signature`,
        { verification_notes: input.verification_notes, reason: input.reason },
      ),
    onSuccess: () => invalidateReleaseQueries(queryClient),
  });
}

export type DesktopReleaseAction = "publish" | "pause" | "resume" | "withdraw";

export function useDesktopReleaseAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      releaseId,
      action,
      reason,
    }: {
      releaseId: string;
      action: DesktopReleaseAction;
      reason: string;
    }) =>
      api.post<{ release: DesktopRelease }>(`/platform/desktop-releases/${releaseId}/${action}`, {
        reason,
      }),
    onSuccess: () => invalidateReleaseQueries(queryClient),
  });
}
