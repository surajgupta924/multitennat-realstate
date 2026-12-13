<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Validator;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('platform:operator {email} {--name=}', function () {
    $password = $this->secret('Password (12 to 72 characters)');
    $data = Validator::make([
        'email' => $this->argument('email'), 'name' => $this->option('name') ?: $this->ask('Full name'),
        'password' => $password,
    ], [
        'email' => 'required|email|max:200|unique:users', 'name' => 'required|string|max:200',
        'password' => 'required|string|min:12|max:72',
    ])->validate();
    if (strlen($password) > 72) {
        $this->error('Password must contain at most 72 bytes.');
        return 1;
    }
    DB::table('users')->insert([
        'email' => $data['email'], 'name' => $data['name'], 'password' => Hash::make($password),
        'role' => 'superadmin', 'active' => true, 'created_at' => now(), 'updated_at' => now(),
    ]);
    $this->info('Platform operator created.');
})->purpose('Provision a real Super Admin account without demo data');

Artisan::command('platform:operator-security {email} {--permissions=}', function () {
    $operator = DB::table('users')->where('email', $this->argument('email'))->where('role', 'superadmin')->whereNull('tenant_id')->first();
    if (!$operator) {
        $this->error('Operator not found.');
        return 1;
    }
    $data = Validator::make([
        'key' => strtoupper(trim((string) $this->secret('Authenticator Base32 key (from your security administrator)'))),
        'permissions' => $this->option('permissions') === null ? null : array_values(array_filter(array_map('trim', explode(',', $this->option('permissions'))))),
    ], [
        'key' => ['required', 'regex:/^[A-Z2-7]{32,104}$/D'], 'permissions' => 'nullable|array',
        'permissions.*' => [\Illuminate\Validation\Rule::in(\App\Services\OperatorSecurity::PERMISSIONS), 'distinct'],
    ])->validate();
    DB::transaction(function () use ($operator, $data) {
        $query = DB::table('users')->where('id', $operator->id);
        $query->lockForUpdate()->first();
        $query->update([
            'operator_totp' => Crypt::encryptString($data['key']), 'operator_totp_counter' => null,
            'platform_permissions' => $data['permissions'] === null ? $operator->platform_permissions : json_encode($data['permissions'], JSON_THROW_ON_ERROR),
            'updated_at' => now(),
        ]);
        DB::table('access_tokens')->where('user_id', $operator->id)->delete();
        \App\Services\PlatformAudit::write(request(), 'operator.security_updated', null, null, $operator->id);
    });
    $this->info('Operator security settings saved and existing sessions revoked.');
    return 0;
})->purpose('Enroll an operator authenticator and set platform capabilities');

Schedule::call(fn () => DB::table('access_tokens')->where('expires_at', '<=', now())->delete())
    ->name('prune-expired-access-tokens')->daily();
Schedule::call(fn () => \App\Services\SubscriptionLifecycle::run())
    ->name('subscription-lifecycle')->daily();
