/**
 * Admin console e2e: staff-only access, suspending users, team rules (super admin only), audit log, password change.
 * Needs a running API with a seeded DB (SEED_DEMO=true):  npm run test:e2e
 */
import 'dotenv/config'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from './http-client'

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-password-1'

async function signIn(email: string, password: string) {
  const client = new Client()
  const res = await client.call('POST', '/auth/sign-in', { email, password })
  assert.equal(res.status, 200, `sign-in ${email}: ${JSON.stringify(res.data)}`)
  return client
}

test('super admin, admin and customer permissions + admin features', async () => {
  const superAdmin = await signIn(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
  assert.equal((await superAdmin.call('GET', '/auth/me')).data.user.role, 'SUPER_ADMIN')
  const admin = await signIn('selam@demo.meri.local', DEMO_PASSWORD)
  const customer = await signIn('ava@demo.meri.local', DEMO_PASSWORD)

  // Staff tools are for staff only
  assert.equal((await customer.call('GET', '/admin/users')).status, 403)
  assert.equal((await customer.call('GET', '/admin/subscriptions')).status, 403)

  // Suspending a customer ends their sessions and shows in the audit log
  const stamp = Date.now()
  const target = new Client()
  assert.equal((await target.call('POST', '/auth/sign-up', { name: 'Suspend Me', email: `suspend${stamp}@test.local`, password: 'correct-horse-1' })).status, 201)
  const targetId = (await target.call('GET', '/auth/me')).data.user.id
  assert.equal((await admin.call('PATCH', `/admin/users/${targetId}`, { status: 'SUSPENDED' })).data.status, 'SUSPENDED')
  assert.equal((await target.call('GET', '/auth/me')).status, 401)
  const audit = await admin.call('GET', '/admin/audit?entity=User')
  assert.ok(audit.data.items.some((item: { action: string; entityId: string }) => item.action === 'user.status' && item.entityId === targetId))

  // Team: only super admins
  assert.equal((await admin.call('GET', '/admin/team')).status, 403)
  const team = await superAdmin.call('GET', '/admin/team')
  assert.equal(team.status, 200)
  assert.ok(team.data.items.length >= 3)
  const invite = await superAdmin.call('POST', '/admin/team', { email: `staff${stamp}@test.local`, role: 'ADMIN', name: 'E2E Staff', password: 'temporary-pass-1' })
  assert.equal(invite.status, 201, JSON.stringify(invite.data))
  assert.equal(invite.data.created, true)
  const staff = await signIn(`staff${stamp}@test.local`, 'temporary-pass-1')
  assert.equal((await staff.call('GET', '/admin/users')).status, 200)
  // Removing access ends their session immediately
  assert.equal((await superAdmin.call('PATCH', `/admin/team/${invite.data.id}`, { role: 'CUSTOMER' })).status, 200)
  assert.equal((await staff.call('GET', '/admin/users')).status, 401)
  // Cannot change yourself; admins cannot suspend staff from the customer screen
  const me = (await superAdmin.call('GET', '/auth/me')).data.user
  assert.equal((await superAdmin.call('PATCH', `/admin/team/${me.id}`, { role: 'ADMIN' })).status, 400)
  const yonas = team.data.items.find((member: { email: string }) => member.email === 'yonas@demo.meri.local')
  assert.equal((await admin.call('PATCH', `/admin/users/${yonas.id}`, { status: 'SUSPENDED' })).status, 403)

  // Customer list excludes staff
  const users = (await admin.call('GET', '/admin/users')).data.items
  assert.ok(users.every((user: { role: string }) => user.role === 'CUSTOMER'))
})

test('password change signs out other devices', async () => {
  const stamp = Date.now()
  const email = `pw${stamp}@test.local`
  const first = new Client()
  assert.equal((await first.call('POST', '/auth/sign-up', { name: 'Password Tester', email, password: 'first-password' })).status, 201)
  const second = await signIn(email, 'first-password')

  assert.equal((await first.call('POST', '/auth/password', { currentPassword: 'wrong', newPassword: 'second-password' })).status, 400)
  assert.equal((await first.call('POST', '/auth/password', { currentPassword: 'first-password', newPassword: 'second-password' })).status, 204)
  assert.equal((await first.call('GET', '/auth/me')).status, 200, 'current device stays signed in')
  assert.equal((await second.call('GET', '/auth/me')).status, 401, 'other device is signed out')
  await signIn(email, 'second-password')
})
