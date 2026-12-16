<?php

namespace App\Http\Requests\Auth;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

final class LoginRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:120'],
            'desktop_device' => ['sometimes', 'array:installation_id,platform,architecture,app_version'],
            'desktop_device.installation_id' => ['required_with:desktop_device', 'uuid'],
            'desktop_device.platform' => ['required_with:desktop_device', Rule::in(['windows', 'macos', 'linux'])],
            'desktop_device.architecture' => ['required_with:desktop_device', Rule::in(['x64', 'arm64'])],
            'desktop_device.app_version' => [
                'required_with:desktop_device',
                'string',
                'max:64',
                'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/',
            ],
        ];
    }
}
