<?php

namespace App\Mail;

use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

final class PasswordResetMail extends TrackedMailable
{
    public function __construct(
        public readonly string $recipientName,
        public readonly string $resetUrl,
        public readonly int $expiresInMinutes,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Reset your BrathaMatu password');
    }

    public function content(): Content
    {
        return new Content(view: 'emails.auth.password-reset');
    }
}
