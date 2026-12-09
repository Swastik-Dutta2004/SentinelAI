import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app.js';

const PASSWORD = 'correct-horse-battery-staple';

const uniqueEmail = (): string => `user-${randomUUID()}@example.com`;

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

    const signUp = await agent
      .post('/api/auth/sign-up/email')
      .send({ name: 'Ada Lovelace', email, password: PASSWORD });

    expect(signUp.status).toBe(200);
    expect(signUp.body.user.email).toBe(email);
    expect(signUp.headers['set-cookie']).toBeDefined();

    const session = await agent.get('/api/auth/get-session');

    expect(session.status).toBe(200);
    expect(session.body.user.email).toBe(email);
    expect(session.body.session.id).toBeDefined();

    const me = await agent.get('/api/v1/auth/me');

    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ name: 'Ada Lovelace', email, emailVerified: false });
    expect(me.body.session.id).toBe(session.body.session.id);
    expect(me.body.session.expiresAt).toBeDefined();

    const signOut = await agent.post('/api/auth/sign-out');

    expect(signOut.status).toBe(200);

    const afterSignOut = await agent.get('/api/auth/get-session');

    expect(afterSignOut.status).toBe(200);
    expect(afterSignOut.body).toBeNull();
  });

  it('signs in with valid credentials and rejects an invalid password', async () => {
    const email = uniqueEmail();
    const signUp = await request(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Grace Hopper', email, password: PASSWORD });

    expect(signUp.status).toBe(200);

    const badSignIn = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'not-the-right-password' });

    expect(badSignIn.status).toBe(401);

    const goodSignIn = await request(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD });

    expect(goodSignIn.status).toBe(200);
    expect(goodSignIn.body.user.email).toBe(email);
  });
});
