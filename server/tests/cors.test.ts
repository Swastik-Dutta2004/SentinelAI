import request from 'supertest';
import { app } from '../src/app.js';

const allowedOrigin = process.env.FRONTEND_URL as string;
const disallowedOrigin = 'https://evil.example';

describe('CORS and credentialed requests', () => {
  it('allows the configured frontend origin with credentials', async () => {
    const response = await request(app).get('/api/v1/health').set('Origin', allowedOrigin);

    expect(response.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an arbitrary origin', async () => {
    const response = await request(app).get('/api/v1/health').set('Origin', disallowedOrigin);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers preflight requests for Better Auth routes', async () => {
    const response = await request(app)
      .options('/api/auth/sign-in/email')
      .set('Origin', allowedOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-methods']).toContain('POST');
  });

  it('does not answer preflight requests from an arbitrary origin', async () => {
    const response = await request(app)
      .options('/api/auth/sign-in/email')
      .set('Origin', disallowedOrigin)
      .set('Access-Control-Request-Method', 'POST');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});
