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
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(r => server.close(r)); await mongoose.disconnect(); await mongo?.stop(); });

async function req(path, body) {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}
let n = 0;
const fresh = () => { const name = `validuser_${++n}`; return { username: name, email: `${name}@gmail.com`, password: 'River-Moon-42!Sky', confirmPassword: 'River-Moon-42!Sky' }; };

test('duplicate verified email and duplicate username get clear field errors', async () => {
  const a = fresh();
  const created = await req('/auth/register', a);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const token = created.data.verificationUrl.split('/').pop();
  assert.equal((await req('/auth/email/verify', { token })).status, 200);

  const dupEmail = await req('/auth/register', { ...fresh(), email: a.email });
  assert.equal(dupEmail.status, 409);
  assert.equal(dupEmail.data.field, 'email');
  assert.equal(dupEmail.data.code, 'EMAIL_ALREADY_REGISTERED');
  assert.match(dupEmail.data.message, /already registered.*sign in/i);

  const dupName = await req('/auth/register', { ...fresh(), username: a.username.toUpperCase() });
  assert.equal(dupName.status, 409);
  assert.equal(dupName.data.field, 'username');
  assert.equal(dupName.data.code, 'USERNAME_TAKEN');
  assert.match(dupName.data.message, /already taken/i);
});

test('duplicate pending (unverified) email points to verification/resend', async () => {
  const a = fresh();
  assert.equal((await req('/auth/register', a)).status, 201);
  const again = await req('/auth/register', { ...fresh(), email: a.email });
  assert.equal(again.status, 409);
  assert.equal(again.data.code, 'EMAIL_NOT_VERIFIED');
  assert.equal(again.data.field, 'email');
  assert.match(again.data.message, /waiting for verification.*resend/i);
  const nameAgain = await req('/auth/register', { ...fresh(), username: a.username });
  assert.equal(nameAgain.status, 409);
  assert.equal(nameAgain.data.code, 'USERNAME_TAKEN');
});

test('password mismatch, weak, common and personal passwords are rejected', async () => {
  const mismatch = await req('/auth/register', { ...fresh(), confirmPassword: 'Different-42!Sky' });
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.data.field, 'confirmPassword');
  assert.equal(mismatch.data.code, 'PASSWORD_MISMATCH');

  for (const [password, pattern] of [
    ['Ab1!xyz', /at least 8/],
    ['river-moon-42!sky', /uppercase/],
    ['RIVER-MOON-42!SKY', /lowercase/],
    ['River-Moon-Sky!', /number/],
    ['RiverMoon42Sky', /symbol/],
    ['Password123', /symbol|too common/],
  ]) {
    const r = await req('/auth/register', { ...fresh(), password, confirmPassword: password });
    assert.equal(r.status, 400, password);
    assert.equal(r.data.field, 'password');
    assert.match(r.data.message, pattern);
  }

  const personal = fresh();
  const pw = `${personal.username}X9!`;
  const r = await req('/auth/register', { ...personal, password: pw, confirmPassword: pw });
  assert.equal(r.status, 400);
  assert.match(r.data.message, /must not contain your username/);
});

test('empty fields, invalid username and invalid email get field errors', async () => {
  const empty = await req('/auth/register', {});
  assert.equal(empty.status, 400); assert.equal(empty.data.field, 'username');

  const badName = await req('/auth/register', { ...fresh(), username: 'bad name!' });
  assert.equal(badName.status, 400); assert.equal(badName.data.field, 'username');
  assert.match(badName.data.message, /3-32 characters/);

  const badEmail = await req('/auth/register', { ...fresh(), email: 'not-an-email' });
  assert.equal(badEmail.status, 400); assert.equal(badEmail.data.field, 'email');
  assert.match(badEmail.data.message, /valid Gmail/);

  const otherDomain = await req('/auth/register', { ...fresh(), email: 'someone@yahoo.com' });
  assert.equal(otherDomain.status, 400); assert.equal(otherDomain.data.field, 'email');
});

test('strong password signup still works; old weak password still logs in', async () => {
  const a = fresh();
  assert.equal((await req('/auth/register', a)).status, 201);

  // Existing user created before the strong-password policy: login unaffected.
  const name = `legacyweak_${++n}`;
  const hash = await bcrypt.hash('oldpass', 10);
  await mongoose.connection.db.collection('users').insertOne({ username: name, email: `${name}@gmail.com`, password: hash, role: 'user', profileId: randomBytes(4).toString('hex'), displayName: name, tokenVersion: 0, createdAt: new Date(), updatedAt: new Date() });
  const login = await req('/auth/login', { email: `${name}@gmail.com`, password: 'oldpass' });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.ok(login.data.token);
});
