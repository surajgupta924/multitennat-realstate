<?php

use App\Http\Controllers\WorkspaceController;
use App\Http\Controllers\PlatformController;
use App\Http\Controllers\SupportController;
use App\Http\Controllers\OnboardingController;
use App\Http\Controllers\IntegrationController;
use App\Http\Controllers\LeadPipelineController;
use App\Http\Controllers\WhatsAppWebhookController;
use App\Http\Controllers\OrganizationImageController;
use Illuminate\Support\Facades\Route;

Route::post('/login', [WorkspaceController::class, 'login'])->middleware('throttle:10,1');
Route::get('/workspace', [WorkspaceController::class, 'workspace']);
Route::delete('/session', [WorkspaceController::class, 'logout']);
Route::get('/webhooks/whatsapp/{tenant}', [WhatsAppWebhookController::class, 'verify'])->whereNumber('tenant');
Route::post('/webhooks/whatsapp/{tenant}', [WhatsAppWebhookController::class, 'receive'])->whereNumber('tenant');
Route::prefix('leads')->controller(LeadPipelineController::class)->group(function () {
    Route::get('/pipeline', 'overview');
    Route::get('/{id}', 'show')->whereNumber('id');
    Route::patch('/{id}/stage', 'move')->whereNumber('id');
    Route::post('/{id}/interactions', 'interaction')->whereNumber('id');
    Route::post('/{id}/whatsapp', 'reply')->whereNumber('id')->middleware('throttle:30,1');
});
Route::match(['post', 'patch', 'delete'], '/records/{kind}/{id?}', [WorkspaceController::class, 'records'])->whereNumber('id');
Route::match(['post', 'patch'], '/tenants/{id?}', [WorkspaceController::class, 'tenants'])->whereNumber('id');
Route::match(['post', 'patch'], '/members/{id?}', [WorkspaceController::class, 'members'])->whereNumber('id');

Route::prefix('platform')->controller(PlatformController::class)->group(function () {
    Route::get('/summary', 'summary');
    Route::get('/health', 'health');
    Route::get('/billing-defaults', 'billingDefaults');
    Route::match(['get', 'put'], '/settings', 'settings');
    Route::post('/announcements', 'announce');
    Route::post('/cloudinary/upload', 'uploadToCloudinary')->middleware('throttle:30,1');
    Route::get('/directory/{resource}', 'index');
    Route::get('/subscription-plan-options', 'planOptions');
    Route::match(['post', 'patch'], '/plans/{id?}', 'plan')->whereNumber('id');
    Route::post('/tenants/{tenant}/subscription', 'subscription')->whereNumber('tenant');
    Route::post('/tenants/{tenant}/control', 'tenantControl')->whereNumber('tenant');
    Route::post('/tenants/bulk-status', 'bulkTenantStatus');
    Route::post('/members/{member}/transfer', 'transferMember')->whereNumber('member');
    Route::get('/tenants/{tenant}/export', 'exportTenant')->whereNumber('tenant');
    Route::delete('/sessions/{session}', 'revoke')->whereUuid('session');
    Route::post('/failed-jobs/{job}/retry', 'retryJob')->whereUuid('job');
    Route::match(['post', 'patch'], '/billing/{id?}', 'billing')->whereNumber('id');
    Route::match(['put', 'delete'], '/tenants/{tenant}/integrations/{provider}', 'integration')->whereNumber('tenant');
    Route::post('/tenants/{tenant}/integrations/{provider}/test', 'testIntegration')->whereNumber('tenant')->middleware('throttle:15,1');
});
Route::get('/branding', [PlatformController::class, 'publicSettings']);
Route::post('/platform/organization-images/{kind}', [OrganizationImageController::class, 'upload'])->whereIn('kind', ['logo', 'owner-photo'])->middleware('throttle:30,1');
Route::get('/organization-images/{kind}/{name}', [OrganizationImageController::class, 'show'])->whereIn('kind', ['logo', 'owner-photo']);
Route::get('/platform/onboarding', [OnboardingController::class, 'drafts']);
Route::get('/platform/onboarding/{draft}', [OnboardingController::class, 'readDraft'])->whereUuid('draft');
Route::put('/platform/onboarding/{draft}', [OnboardingController::class, 'save'])->whereUuid('draft');
Route::get('/platform/tenants/{tenant}/profile', [OnboardingController::class, 'profile'])->whereNumber('tenant');
Route::get('/platform/tenants/{tenant}/documents/{kind}', [OnboardingController::class, 'download'])->whereNumber('tenant');
Route::get('/workspace/integrations', [IntegrationController::class, 'index']);
Route::match(['put', 'delete'], '/workspace/integrations/{provider}', [IntegrationController::class, 'update']);

Route::controller(SupportController::class)->group(function () {
    Route::get('/support', 'tickets');
    Route::post('/support', 'createTicket');
    Route::get('/support/{id}', 'ticket')->whereNumber('id');
    Route::patch('/support/{id}', 'updateTicket')->whereNumber('id');
    Route::post('/support/{id}/messages', 'reply')->whereNumber('id');
});
