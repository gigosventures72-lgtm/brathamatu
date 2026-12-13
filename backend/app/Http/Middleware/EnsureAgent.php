<?php

namespace App\Http\Middleware;

use App\Models\AgentProfile;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Agent endpoints require a user account holding the referral-agent role and
 * an agent profile. Suspended profiles are blocked from every agent route.
 */
final class EnsureAgent
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $profile = $user?->agentProfile;

        if ($user === null || $profile === null || ! $user->hasPlatformRole('referral-agent')) {
            abort(403, 'This area is only available to referral agents.');
        }

        if ($profile->status === AgentProfile::STATUS_SUSPENDED) {
            abort(403, 'Your agent account has been suspended.');
        }

        $request->attributes->set('agent_profile', $profile);

        return $next($request);
    }
}
