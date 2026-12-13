<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        DB::transaction(function () {
            if (DB::table('users')->where('email', 'super@estateflow.demo')->exists()) {
                return;
            }
            $now = now();
            foreach (['Horizon Realty', 'Meridian Homes', 'Oak & Key', 'Cedar Estates'] as $index => $name) {
                $tenants[] = DB::table('tenants')->insertGetId([
                    'name' => $name, 'email' => "office$index@estateflow.demo",
                    'active' => $index !== 3, 'created_at' => $now->copy()->subDays($index * 7), 'updated_at' => $now,
                ]);
            }
            $password = Hash::make('EstateDemo24!');
            foreach ([
                ['Alex Morgan', 'super', 'superadmin', null],
                ['Olivia Bennett', 'admin', 'admin', $tenants[0]],
                ['Jordan Lee', 'employee', 'employee', $tenants[0]],
                ['Maya Patel', 'maya', 'employee', $tenants[0]],
                ['Noah Williams', 'noah', 'employee', $tenants[0]],
                ['Avery Chen', 'meridian', 'admin', $tenants[1]],
            ] as [$name, $email, $role, $tenant]) {
                $users[$email] = DB::table('users')->insertGetId([
                    'name' => $name, 'email' => "$email@estateflow.demo", 'password' => $password,
                    'role' => $role, 'tenant_id' => $tenant, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }
            $examples = [
                'properties' => [
                    ['The Westbridge Residence', 'Available', 'Tribeca, New York · 4 beds', 1250000],
                    ['Parkside Loft', 'Under offer', 'Brooklyn, New York · 2 beds', 780000],
                    ['The Willow House', 'Sold', 'Queens, New York · 3 beds', 965000],
                    ['Harbor View Apartment', 'Available', 'Jersey City · 2 beds', 620000],
                    ['Atlas Studio', 'Leased', 'Manhattan · 1 bed', 3200],
                ],
                'leads' => [
                    ['Sarah Mitchell', 'Cool', 'Website inquiry · Westbridge'],
                    ['Daniel Reed', 'Warm', 'Referral · Brooklyn apartments'],
                    ['Emma Wilson', 'Hot', 'Open house · Willow House'],
                    ['James Brooks', 'Completed', 'Direct inquiry · Harbor View'],
                    ['Aisha Khan', 'New', 'Social referral · Parkside Loft'],
                ],
                'clients' => [
                    ['Emily Carter', 'Scheduled', 'Buyer · Willow House tour'],
                    ['Michael Owen', 'Visit completed', 'Seller · Harbor View walkthrough'],
                    ['Chloe Rivera', 'Scheduled', 'Investor · Parkside Loft'],
                ],
                'deals' => [
                    ['Westbridge Residence', 'Negotiation', 'Sarah Mitchell', 1250000],
                    ['Parkside Loft', 'Contract', 'Daniel Reed', 780000],
                    ['Willow House closing', 'Won', 'Emma Wilson', 965000],
                    ['Harbor View closing', 'Won', 'James Brooks', 620000],
                ],
                'appointments' => [
                    ['Westbridge property tour', 'Scheduled', '10:30 AM · Sarah Mitchell'],
                    ['Parkside offer review', 'Scheduled', '2:00 PM · Daniel Reed'],
                    ['Willow closing meeting', 'Completed', '11:00 AM · Emma Wilson'],
                ],
                'tasks' => [
                    ['Follow up with Sarah Mitchell', 'To do', 'Confirm the property tour'],
                    ['Prepare Parkside offer', 'In progress', 'Send a draft to Daniel'],
                    ['Upload closing notes', 'Completed', 'Willow House'],
                ],
                'payments' => [
                    ['Westbridge retainer', 'Pending', 'Invoice EF-1001', 12500],
                    ['Willow commission', 'Paid', 'Invoice EF-1002', 28950],
                    ['Harbor commission', 'Paid', 'Invoice EF-1003', 18600],
                    ['Parkside photography', 'Overdue', 'Invoice EF-1004', 650],
                    ['Atlas leasing fee', 'Paid', 'Invoice EF-1005', 13200],
                    ['Elm Street commission', 'Paid', 'Invoice EF-1006', 32100],
                    ['Riverside commission', 'Paid', 'Invoice EF-1007', 21800],
                ],
            ];
            foreach ($examples as $kind => $records) {
                foreach ($records as $index => [$name, $status, $detail]) {
                    $closed = in_array($status, ['Paid', 'Won', 'Completed']);
                    DB::table('estate_records')->insert([
                        'tenant_id' => $tenants[0], 'kind' => $kind, 'name' => $name,
                        'status' => $status, 'detail' => $detail, 'amount' => $records[$index][3] ?? null,
                        'assignee_id' => $users[$index % 3 === 1 ? 'maya' : 'employee'],
                        'due_on' => $closed ? $now->copy()->subDays(1 + $index * 4)->toDateString() : $now->copy()->addDays($index)->toDateString(),
                        'created_at' => $now->copy()->subDays(1 + $index * 4), 'updated_at' => $now,
                    ]);
                }
            }
            DB::table('estate_records')->insert([
                'tenant_id' => $tenants[1], 'kind' => 'properties', 'name' => 'Meridian Garden Townhouse',
                'status' => 'Available', 'detail' => 'Boston · 3 beds', 'amount' => 820000,
                'created_at' => $now, 'updated_at' => $now,
            ]);
        });
    }
}
