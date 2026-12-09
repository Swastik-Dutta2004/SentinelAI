import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';

const PASSWORD = 'correct-horse-battery-staple';
const FRONTEND_ORIGIN = process.env.FRONTEND_URL as string;

const uniqueEmail = (): string => `user-${randomUUID()}@example.com`;

const signUp = (email: string, name = 'Ada Lovelace') =>
  request(app).post('/api/auth/sign-up/email').send({ name, email, password: PASSWORD });

const sessionCookieFrom = (response: request.Response): string => {
  const header = response.headers['set-cookie'] as unknown as string[] | string | undefined;
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const sessionCookie = cookies.find((cookie) => cookie.includes('session_token')) ?? cookies[0];

  if (!sessionCookie) {
    throw new Error('Expected a session cookie in the response');
  }

  return sessionCookie.split(';')[0] ?? sessionCookie;
};

describe('Better Auth', () => {
  it('mounts the Better Auth handler at /api/auth/*', async () => {
    const response = await request(app).get('/api/auth/ok');

    expect(response.status).toBe(200);
  });

  it('returns no session for an unauthenticated request', async () => {
    const response = await request(app).get('/api/auth/get-session');

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
  });

  it('protects application routes that require a session', async () => {
    const response = await request(app).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        statusCode: 401,
      },
    });
  });

  it('signs up, reads the session, returns the current user, and signs out', async () => {
    const agent = request.agent(app);
    const email = uniqueEmail();

    const signUpResponse = await agent
      .post('/api/auth/sign-up/email')
      .send({ name: 'Ada Lovelace', email, password: PASSWORD });

    expect(signUpResponse.status).toBe(200);
    expect(signUpResponse.body.user.email).toBe(email);
    expect(signUpResponse.headers['set-cookie']).toBeDefined();

    const session = await agent.get('/api/auth/get-session');

    expect(session.status).toBe(200);
    expect(session.body.user.email).toBe(email);
    expect(session.body.session.id).toBeDefined();

    const me = await agent.get('/api/v1/auth/me');

    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ name: 'Ada Lovelace', email, emailVerified: false });
    expect(me.body.session.id).toBe(session.body.session.id);
    expect(me.body.session.expiresAt).toBeDefined();
    expect(JSON.stringify(me.body)).not.toContain('token');

    const signOutResponse = await agent.post('/api/auth/sign-out').set('Origin', FRONTEND_ORIGIN);

    expect(signOutResponse.status).toBe(200);

    const afterSignOut = await agent.get('/api/auth/get-session');

    expect(afterSignOut.status).toBe(200);
    expect(afterSignOut.body).toBeNull();
  });

  it('rejects invalid sign-up input without creating a session', async () => {
    const response = await request(app)
      .post('/api/auth/sign-up/email')
      .send({ name: '', email: 'not-an-email', password: 'short' });

    expect(response.status).toBe(400);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('short');
  });

  it('rejects duplicate email registration', async () => {
    const email = uniqueEmail();

    expect((await signUp(email)).status).toBe(200);

    const duplicate = await signUp(email, 'Ada Again');

    expect([400, 409, 422]).toContain(duplicate.status);
    expect(duplicate.body.user).toBeUndefined();
  });

  it('signs in with valid credentials and sets a secure-by-default session cookie', async () => {
    const email = uniqueEmail();

    expect((await signUp(email)).status).toBe(200);

    const signIn = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD });

    expect(signIn.status).toBe(200);
    expect(signIn.body.user.email).toBe(email);

    const rawCookie = (signIn.headers['set-cookie'] as unknown as string[]).join(';');
    expect(rawCookie).toMatch(/HttpOnly/i);
    expect(rawCookie).toMatch(/SameSite=Lax/i);
    expect(rawCookie).toMatch(/Path=\//);
    // The test base URL is HTTP, so Secure must be absent locally.
    expect(rawCookie).not.toMatch(/;\s*Secure/i);

    const cookie = sessionCookieFrom(signIn);
    const session = await request(app).get('/api/auth/get-session').set('Cookie', cookie);

    expect(session.status).toBe(200);
    expect(session.body.user.email).toBe(email);
  });

  it('does not reveal whether an email account exists', async () => {
    const email = uniqueEmail();

    expect((await signUp(email)).status).toBe(200);

    const wrongPassword = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'definitely-the-wrong-password' });
    const unknownEmail = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email: uniqueEmail(), password: 'definitely-the-wrong-password' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it('invalidates a previously issued cookie after sign-out', async () => {
    const email = uniqueEmail();

    expect((await signUp(email)).status).toBe(200);

    const signIn = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD });
    const cookie = sessionCookieFrom(signIn);

    const signOut = await request(app)
      .post('/api/auth/sign-out')
      .set('Origin', FRONTEND_ORIGIN)
      .set('Cookie', cookie);

    expect(signOut.status).toBe(200);

    const after = await request(app).get('/api/auth/get-session').set('Cookie', cookie);

    expect(after.status).toBe(200);
    expect(after.body).toBeNull();
  });
});
