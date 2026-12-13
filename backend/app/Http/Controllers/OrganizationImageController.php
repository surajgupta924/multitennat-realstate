<?php

namespace App\Http\Controllers;

use App\Services\OperatorSecurity;
use App\Services\PlatformAudit;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Validator;

class OrganizationImageController extends WorkspaceController
{
    private const TYPES = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    private const FILE = '[a-f0-9-]{36}\.(?:jpg|png|webp)';

    public function upload(Request $request, string $kind): array
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'tenants'), 403);
        $file = $request->validate(['file' => 'required|image|mimes:jpg,jpeg,png,webp|max:2048|dimensions:max_width=6000,max_height=6000'])['file'];
        $extension = array_search($file->getMimeType(), self::TYPES, true);
        abort_unless($extension, 422, 'Choose a JPG, PNG, or WEBP image.');
        $name = Str::uuid().'.'.$extension;
        abort_unless(Storage::disk('local')->putFileAs('organization-images/'.$kind, $file, $name), 503, 'Image storage is unavailable.');
        PlatformAudit::write($request, 'media.uploaded', $actor->id, details: ['kind' => $kind, 'bytes' => $file->getSize()]);
        return ['url' => '/api/organization-images/'.$kind.'/'.$name];
    }

    public function show(Request $request, string $kind, string $name)
    {
        abort_unless(preg_match('~^'.self::FILE.'$~D', $name), 404);
        if ($kind === 'owner-photo') {
            abort_unless(OperatorSecurity::permitted($request, $this->actor($request), 'tenants'), 403);
        }
        $storage = Storage::disk('local');
        $path = 'organization-images/'.$kind.'/'.$name;
        abort_unless($storage->exists($path), 404);
        return $storage->response($path, null, [
            'Content-Type' => self::TYPES[pathinfo($name, PATHINFO_EXTENSION)],
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => $kind === 'logo' ? 'public, max-age=86400' : 'private, no-store',
        ]);
    }

    public static function referenceRule(string $kind): Closure
    {
        return function (string $attribute, string $value, Closure $fail) use ($kind) {
            if (preg_match('~^/api/organization-images/'.$kind.'/('.self::FILE.')$~D', $value, $matches)) {
                if (!Storage::disk('local')->exists('organization-images/'.$kind.'/'.$matches[1])) {
                    $fail('Upload the image again. The stored image could not be found.');
                }
            } elseif (Validator::make(['image' => $value], ['image' => 'url:https'])->fails()) {
                $fail('Upload a valid image.');
            }
        };
    }
}
