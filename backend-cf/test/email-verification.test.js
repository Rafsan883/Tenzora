import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

let mongo, server, base, User;
before(async () => {
  process.env.MONGOMS_DOWNLOAD_DIR ||= '/tmp/omnirush/mongodb-binaries';
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, { MONGO_URI: mongo.getUri(), JWT_SECRET: randomBytes(32).toString('hex'), NODE_ENV: 'development', LOCAL_PREVIEW: 'true', TURNSTILE_SECRET_KEY: '', FRONTEND_URL: 'http://localhost:5173' });
  delete process.env.RESEND_API_KEY; delete process.env.RESEND_FROM;
  ({ default: User } = await import('../src/models/User.js'));
  const { default: app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(r => server.close(r)); await mongoose.disconnect(); await mongo?.stop(); });
async function req(path, body, token) {
  const res = await fetch(`${base}${path}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, data: await res.json() };
}
let n = 0;
async function signup() {
  const name = `verifyuser_${++n}`;
  const body = { username: name, email: `${name}@gmail.com`, password: 'Initial123!' };
  const r = await req('/auth/register', body);
  return { ...body, r, token: r.data.verificationUrl?.split('/').pop() };
}

test('fake/gibberish gmail signup gets NO token and cannot login before verify', async () => {
  const u = await signup();
  assert.equal(u.r.status, 201);
  assert.equal(u.r.data.code, 'EMAIL_VERIFICATION_SENT');
  assert.equal('token' in u.r.data, false);
  assert.ok(u.token && /^[a-f0-9]{64}$/.test(u.token));
  const login = await req('/auth/login', { email: u.email, password: u.password });
  assert.equal(login.status, 403);
  assert.equal(login.data.code, 'EMAIL_NOT_VERIFIED');
  const stored = await User.findOne({ email: u.email });
  assert.equal(stored.emailVerifiedAt, null);
  assert.notEqual(stored.emailVerifyTokenHash, u.token); // only hash stored
  assert.equal(stored.emailVerifyTokenHash, createHash('sha256').update(u.token).digest('hex'));
});

test('valid token verifies once, auto-logs in, reuse fails', async () => {
  const u = await signup();
  const v = await req('/auth/email/verify', { token: u.token });
  assert.equal(v.status, 200); assert.ok(v.data.token); assert.equal(v.data.user.emailVerified, true);
  const me = await req('/auth/me', null, v.data.token);
  assert.equal(me.status, 200);
  const reuse = await req('/auth/email/verify', { token: u.token });
  assert.equal(reuse.status, 400);
  const login = await req('/auth/login', { email: u.email, password: u.password });
  assert.equal(login.status, 200);
});

test('expired and garbage tokens fail', async () => {
  const u = await signup();
  await User.updateOne({ email: u.email }, { $set: { emailVerifyExpire: new Date(Date.now() - 1000) } });
  assert.equal((await req('/auth/email/verify', { token: u.token })).status, 400);
  assert.equal((await req('/auth/email/verify', { token: 'zz' })).status, 400);
  assert.equal((await req('/auth/email/verify', { token: 'a'.repeat(64) })).status, 400);
});

test('resend: cooldown blocks instant second mail, generic anti-enumeration response', async () => {
  const u = await signup();
  const r1 = await req('/auth/email/resend', { email: u.email });
  assert.equal(r1.status, 200);
  assert.equal('verificationUrl' in r1.data, false); // cooldown: no new token issued
  const ghost = await req('/auth/email/resend', { email: 'nobody_here@gmail.com' });
  assert.equal(ghost.status, 200);
  assert.equal(ghost.data.message, r1.data.message);
  // after cooldown a fresh token is issued and old one dies
  await User.updateOne({ email: u.email }, { $set: { emailVerifySentAt: new Date(Date.now() - 61_000) } });
  const r2 = await req('/auth/email/resend', { email: u.email });
  const newToken = r2.data.verificationUrl?.split('/').pop();
  assert.ok(newToken && newToken !== u.token);
  assert.equal((await req('/auth/email/verify', { token: u.token })).status, 400);
  assert.equal((await req('/auth/email/verify', { token: newToken })).status, 200);
});

test('existing pre-feature user (no emailVerifiedAt field) still logs in - grandfathered', async () => {
  const name = `legacy_${++n}`;
  const hash = await bcrypt.hash('Initial123!', 10);
  await mongoose.connection.db.collection('users').insertOne({ username: name, email: `${name}@gmail.com`, password: hash, role: 'user', profileId: randomBytes(4).toString('hex'), displayName: name, tokenVersion: 0, createdAt: new Date(), updatedAt: new Date() });
  const login = await req('/auth/login', { email: `${name}@gmail.com`, password: 'Initial123!' });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.ok(login.data.token);
});

test('re-register same unverified email prompts verify/resend, stale pending frees email+username', async () => {
  const u = await signup();
  const again = await req('/auth/register', { username: `other_${++n}`, email: u.email, password: 'Initial123!' });
  assert.equal(again.status, 409); assert.equal(again.data.code, 'EMAIL_NOT_VERIFIED');
  await mongoose.connection.db.collection('users').updateOne({ email: u.email }, { $set: { createdAt: new Date(Date.now() - 8 * 86400e3) } });
  const fresh = await req('/auth/register', { username: u.username, email: u.email, password: 'Initial123!' });
  assert.equal(fresh.status, 201, JSON.stringify(fresh.data));
});
