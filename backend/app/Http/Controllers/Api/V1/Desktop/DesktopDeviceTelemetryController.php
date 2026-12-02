<?php

namespace App\Http\Controllers\Api\V1\Desktop;

use App\Http\Controllers\Controller;
use App\Models\DesktopDevice;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Laravel\Sanctum\PersonalAccessToken;

final class DesktopDeviceTelemetryController extends Controller
{
    private const TOKEN_PREFIX = 'brathamatu-desktop:';

    public function __invoke(Request $request): JsonResponse
    {
        $unexpectedFields = array_diff(
            array_keys($request->all()),
            ['event', 'failure_code'],
        );
        if ($unexpectedFields !== []) {
            return ApiResponse::error(
                'UNSUPPORTED_DEVICE_TELEMETRY',
                'Only allowlisted device health fields are accepted.',
                422,
            );
        }

        $data = $request->validate([
            'event' => ['required', Rule::in(['sync_attempt_completed', 'update_failed'])],
            'failure_code' => [
                'required_if:event,update_failed',
                'prohibited_unless:event,update_failed',
                Rule::in(['update_error']),
            ],
        ]);

        $user = $request->user();
        $token = $user?->currentAccessToken();
        if (! $user || ! ($token instanceof PersonalAccessToken) || ! str_starts_with($token->name, self::TOKEN_PREFIX)) {
            return ApiResponse::error(
                'DESKTOP_DEVICE_TOKEN_REQUIRED',
                'Device telemetry is accepted only from a registered desktop installation.',
                403,
            );
        }

        $installationId = substr($token->name, strlen(self::TOKEN_PREFIX));
        $device = DesktopDevice::query()
            ->where('installation_id', $installationId)
            ->where('user_id', $user->id)
            ->first();

        if (! $device || $device->revoked_at !== null || $device->reauth_required) {
            return ApiResponse::error(
                'DESKTOP_DEVICE_REAUTH_REQUIRED',
                'This desktop installation must be reauthorized before reporting device health.',
                401,
            );
        }

        if ($data['event'] === 'sync_attempt_completed') {
            $device->last_sync_at = now();
        } else {
            $device->update_failure_count++;
            $device->last_update_failure_code = $data['failure_code'];
            $device->last_update_failed_at = now();
        }

        $device->last_seen_at = now();
        $device->save();

        return ApiResponse::success(['accepted' => true]);
    }
}
