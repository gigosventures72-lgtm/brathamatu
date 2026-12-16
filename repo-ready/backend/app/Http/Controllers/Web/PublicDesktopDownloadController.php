<?php

namespace App\Http\Controllers\Web;

use App\Http\Controllers\Controller;
use App\Services\PublicDesktopReleaseCatalog;
use Illuminate\Contracts\View\View;

final class PublicDesktopDownloadController extends Controller
{
    public function __invoke(PublicDesktopReleaseCatalog $catalog): View
    {
        $title = 'Download BrathaMatu';
        $description = 'Download the approved BrathaMatu desktop app for Windows, macOS or Linux, or open the web app.';
        $indexable = (bool) config('marketing.indexable');

        return view('public.downloads', [
            'page' => [
                'preview' => false,
                'structured_data' => [],
                'seo' => [
                    'title' => $title,
                    'description' => $description,
                    'canonical' => url('/download'),
                    'robots' => ($indexable ? 'index' : 'noindex').', follow',
                    'og_type' => 'website',
                    'og_title' => $title,
                    'og_description' => $description,
                ],
            ],
            'release' => $catalog->latestStable(),
        ]);
    }
}
