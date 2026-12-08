<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\Role;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Identity\EmailVerification;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

final class WorkforceSignupController extends Controller
{
    public function __invoke(
        Request $request,
        EmailVerification $verification,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)->letters()->numbers()],
        ]);
        $email = strtolower(trim($data['email']));

        if (User::query()->whereRaw('LOWER(email) = ?', [$email])->exists()) {
            throw ValidationException::withMessages([
                'email' => ['This email address is already registered. Kindly use another email address — or sign in if this is your account.'],
            ]);
        }

        [$user, $token] = DB::transaction(function () use ($data, $email, $request): array {
            $applicant = Role::query()
                ->where('slug', 'applicant')
                ->where('scope', 'workforce')
                ->first();

            if ($applicant === null) {
                throw new \LogicException('The workforce Applicant role has not been configured.');
            }

            $user = User::create([
                'name' => trim($data['name']),
                'email' => $email,
                'password' => $data['password'],
            ]);
            $user->roles()->attach($applicant->id, ['tenant_id' => null]);
            $token = $user->createToken($request->string('device_name')->toString() ?: 'web');

            return [$user, $token];
        });

        $code = $verification->issue($user);
        $audit->log('workforce.registration.created', $user, actorId: $user->id);

        return ApiResponse::success(array_filter([
            'user' => new UserResource($user),
            'token' => $token->plainTextToken,
            'verification_test_code' => $verification->testMode() ? $code : null,
        ], fn ($value) => $value !== null), 201);
    }
}
