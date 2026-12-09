// Provides deterministic environment variables before any application module is
// imported. Jest has already set NODE_ENV=test at this point.

process.env.NODE_ENV = 'test';
process.env.PORT = '5001';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/sentinelai_test';
process.env.MONGODB_DB_NAME = 'sentinelai_test';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.BETTER_AUTH_URL = 'http://localhost:5001';
process.env.BETTER_AUTH_SECRET = 'sentinelai-test-better-auth-secret-0123456789';
process.env.FRONTEND_URL = 'http://localhost:3000';
delete process.env.OPENAI_API_KEY;
