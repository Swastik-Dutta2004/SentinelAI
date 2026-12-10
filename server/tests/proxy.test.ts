import request from 'supertest';
import { app } from '../src/app.js';

describe('proxy forwarding headers', () => {
  it('accepts a comma-separated X-Forwarded-Proto without a 500', async () => {
    const response = await request(app)
      .get('/api/auth/ok')
      .set('Host', 'example.ngrok-free.dev')
      .set('X-Forwarded-Proto', 'https, https');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it('drops an invalid X-Forwarded-Proto instead of crashing', async () => {
    const response = await request(app).get('/api/auth/ok').set('X-Forwarded-Proto', 'garbage');

    expect(response.status).toBe(200);
  });
});
