import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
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
  for (let i=0;i<100 && mongoose.connection.readyState!==1;i++) await new Promise(r=>setTimeout(r,100));
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/health`).catch(()=>{}); // warm DB connection
  for (let i=0;i<100 && !mongoose.connection.db;i++) await new Promise(r=>setTimeout(r,100));
});
after(async () => { if (server) await new Promise(r => server.close(r)); await mongoose.disconnect(); await mongo?.stop(); });
async function req(path, body) {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}
const users = () => mongoose.connection.db.collection('users');
let n = 0;
// Insert a pre-feature Google account exactly as it exists in production:
// NO emailVerifiedAt field at all, created long ago.
async function legacyGoogleUser() {
  const name = `googleuser_${++n}`;
  const hash = await bcrypt.hash(randomBytes(16).toString('hex'), 10);
  await users().insertOne({ username: name, email: `${name}@gmail.com`, password: hash, role: 'user', profileId: randomBytes(4).toString('hex'), displayName: name, tokenVersion: 0, createdAt: new Date(Date.now() - 60 * 86400e3), updatedAt: new Date() });
  return name;
}

test('signup with existing Google email (no emailVerifiedAt field, old) -> 409, account NOT deleted, no pending record', async () => {
  const name = await legacyGoogleUser();
  const r = await req('/auth/register', { username: `newname_${++n}`, email: `${name}@gmail.com`, password: 'Initial123!' });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.code, 'EMAIL_ALREADY_REGISTERED');
  assert.match(r.data.message, /already registered/i);
  assert.match(r.data.message, /Google/);
  const still = await users().findOne({ email: `${name}@gmail.com` });
  assert.ok(still, 'existing Google account must survive signup attempt');
  assert.equal(still.username, name);
  assert.equal('emailVerifiedAt' in still, false);
  assert.equal(await users().countDocuments({ email: `${name}@gmail.com` }), 1);
});

test('duplicate check is case-insensitive for Google email', async () => {
  const name = await legacyGoogleUser();
  const r = await req('/auth/register', { username: `newname_${++n}`, email: `${name.toUpperCase()}@GMAIL.COM`, password: 'Initial123!' });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.code, 'EMAIL_ALREADY_REGISTERED');
  assert.ok(await users().findOne({ email: `${name}@gmail.com` }));
});

test('signup reusing a legacy username (different email) -> 409 username taken, account survives', async () => {
  const name = await legacyGoogleUser();
  const r = await req('/auth/register', { username: name, email: `someone_${++n}@gmail.com`, password: 'Initial123!' });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.code, 'USERNAME_TAKEN');
  assert.ok(await users().findOne({ username: name }));
});

test('normal new signup still works and stale explicit-null pending still frees email', async () => {
  const name = `fresh_${++n}`;
  const r = await req('/auth/register', { username: name, email: `${name}@gmail.com`, password: 'Initial123!' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.code, 'EMAIL_VERIFICATION_SENT');
  await users().updateOne({ email: `${name}@gmail.com` }, { $set: { createdAt: new Date(Date.now() - 8 * 86400e3) } });
  const again = await req('/auth/register', { username: name, email: `${name}@gmail.com`, password: 'Initial123!' });
  assert.equal(again.status, 201, JSON.stringify(again.data));
});
