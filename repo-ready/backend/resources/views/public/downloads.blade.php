@extends('public.layout')

@section('meta_title', 'BrathaMatu downloads')
@section('meta_description', 'Download the approved BrathaMatu desktop app for Windows, macOS or Linux, or open the web app.')
@section('meta_robots', 'index, follow')

@section('content')
    @php
        $appUrl = rtrim($chrome['app_url'], '/');
        $webAppUrl = $appUrl === ''
            ? url('/app')
            : (str_ends_with($appUrl, '/app') ? $appUrl : $appUrl.'/app');
        $platforms = [
            'windows' => [
                'label' => 'Windows',
                'instructions' => [
                    'exe' => ['Open the EXE and follow the setup prompts.', 'Launch BrathaMatu from the Start menu or desktop shortcut.'],
                    'msi' => ['Open the MSI and follow the setup prompts.', 'Launch BrathaMatu from the Start menu or desktop shortcut.'],
                ],
            ],
            'macos' => [
                'label' => 'macOS',
                'instructions' => [
                    'dmg' => ['Open the DMG and drag BrathaMatu into Applications.', 'Launch only after macOS confirms the developer signature.'],
                    'pkg' => ['Open the PKG and follow the installer prompts.', 'Launch only after macOS confirms the developer signature.'],
                    'zip' => ['Extract the ZIP and move BrathaMatu into Applications.', 'Launch only after macOS confirms the developer signature.'],
                ],
            ],
            'linux' => [
                'label' => 'Linux',
                'instructions' => [
                    'appimage' => ['Save the AppImage, mark it executable in your file manager, then open it.', 'Verify the published signature before trusting the application.'],
                    'deb' => ['Open the DEB with your Linux package installer and follow its prompts.', 'Launch BrathaMatu from your applications menu.'],
                    'rpm' => ['Open the RPM with your Linux package installer and follow its prompts.', 'Launch BrathaMatu from your applications menu.'],
                ],
            ],
        ];
    @endphp

    <section class="section" aria-labelledby="download-title">
        <div class="container">
            <header class="article-header">
                <p class="eyebrow">BrathaMatu applications</p>
                <h1 id="download-title">Choose your BrathaMatu app</h1>
                <p class="article-lede">Download the signed desktop installer for your operating system, or open BrathaMatu as a web app.</p>
            </header>

            <nav class="button-row" aria-label="Choose app type">
                <a class="button button--primary" href="#desktop-downloads">Desktop app</a>
                <a class="button button--secondary" href="#web-app">Web app (PWA)</a>
            </nav>

            <section id="web-app" class="card" aria-labelledby="web-app-title">
                <h2 id="web-app-title">Web app (PWA)</h2>
                <p>Open BrathaMatu in your browser. On supported devices, use the browser’s Install app option to add it to your home screen or desktop.</p>
                <a class="button button--secondary" href="{{ $webAppUrl }}">Open BrathaMatu</a>
            </section>

            <section id="desktop-downloads" class="section" aria-labelledby="desktop-title">
                <h2 id="desktop-title">Desktop installers</h2>

                @if ($release === null)
                    <div class="card" role="status">
                        <h3>No approved desktop release is available yet</h3>
                        <p>Desktop installers will appear here after signed release files are uploaded, verified and published. You can use the web app above in the meantime.</p>
                    </div>
                @else
                    <div class="card">
                        <p class="eyebrow">Latest stable release</p>
                        <h3>BrathaMatu {{ $release['version'] }}</h3>
                        @if ($release['released_at'])
                            <p>Released {{ \Illuminate\Support\Carbon::parse($release['released_at'])->format('j M Y') }}</p>
                        @endif
                        @if ($release['minimum_supported_version'])
                            <p>Minimum supported version: {{ $release['minimum_supported_version'] }}</p>
                        @endif
                        <p class="prose">{{ $release['release_notes'] }}</p>
                    </div>

                    @foreach ($platforms as $platform => $details)
                        @php
                            $artifacts = collect($release['artifacts'])->where('platform', $platform);
                        @endphp
                        <section class="section" aria-labelledby="downloads-{{ $platform }}">
                            <h3 id="downloads-{{ $platform }}">{{ $details['label'] }}</h3>
                            @if ($artifacts->isEmpty())
                                <p class="resources-empty">No {{ $details['label'] }} installer is available for this release. Choose another app type or operating system.</p>
                            @else
                                <div class="article-grid">
                                    @foreach ($artifacts as $artifact)
                                        <article class="card">
                                            <h4>{{ $details['label'] }} · {{ strtoupper($artifact['architecture']) }} · {{ strtoupper($artifact['format']) }}</h4>
                                            <p>
                                                {{ $artifact['file_size_bytes'] < 1048576
                                                    ? number_format(max(1, round($artifact['file_size_bytes'] / 1024))).' KB'
                                                    : number_format($artifact['file_size_bytes'] / 1048576, 1).' MB' }}
                                            </p>
                                            <p class="article-meta">SHA-256 checksum</p>
                                            <code class="download-checksum">{{ $artifact['sha256'] }}</code>
                                            <p>Signature identity: {{ $artifact['signer'] }}@if ($artifact['signature_fingerprint']) · {{ $artifact['signature_fingerprint'] }}@endif</p>
                                            <ol>
                                                @foreach ($details['instructions'][$artifact['format']] ?? ['Open the downloaded installer and follow your operating system’s prompts.'] as $instruction)
                                                    <li>{{ $instruction }}</li>
                                                @endforeach
                                            </ol>
                                            <a class="button button--primary" href="{{ $artifact['download_url'] }}" rel="noopener">
                                                Download {{ strtoupper($artifact['format']) }} for {{ $details['label'] }}
                                            </a>
                                        </article>
                                    @endforeach
                                </div>
                            @endif
                        </section>
                    @endforeach

                    <p class="resources-note">Before installing, verify that the downloaded file’s checksum and operating-system signature match the release details. Never bypass an operating-system warning about an untrusted publisher.</p>
                @endif
            </section>
        </div>
    </section>
@endsection
