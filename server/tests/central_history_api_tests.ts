import assert from 'assert';
import express from 'express';
import { createServer, Server } from 'http';

process.env.IS_TEST = 'true';
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = '';
process.env.MONGO_URI = '';

import { centralHistoryRouter } from '../routes/centralHistoryRoutes';
import { authMiddleware, createToken } from '../auth/authManager';
import { UserRepository } from '../db/repositories/UserRepository';

async function run(): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/central-history', centralHistoryRouter);

  let server: Server | null = null;
  try {
    await new Promise<void>((resolve) => {
      server = createServer(app);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as any;
    const endpoint = `http://127.0.0.1:${address.port}/api/central-history`;

    const admin = UserRepository.create({
      id: 'central-history-super-admin',
      name: 'Central History Test Admin',
      email: 'central-history-admin@example.test',
      role: 'Super Admin'
    });
    const seeker = UserRepository.create({
      id: 'central-history-job-seeker',
      name: 'Central History Test Seeker',
      email: 'central-history-seeker@example.test',
      role: 'Job Seeker'
    });
    const adminToken = createToken({ userId: admin.id, email: admin.email, role: admin.role });
    const seekerToken = createToken({ userId: seeker.id, email: seeker.email, role: seeker.role });

    const unauthenticated = await fetch(endpoint);
    assert.strictEqual(unauthenticated.status, 401, 'Unauthenticated Central History reads must be rejected');

    const forbidden = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${seekerToken}` }
    });
    assert.strictEqual(forbidden.status, 403, 'Non-admin Central History reads must be rejected');

    const unavailable = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(unavailable.status, 503, 'Authorized reads must fail closed when MongoDB is unavailable');
    const unavailableBody = await unavailable.json();
    assert.strictEqual(unavailableBody.success, false);
    assert.match(unavailableBody.message, /MongoDB/i);

    const invalidDates = await fetch(`${endpoint}?from=not-a-date`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(invalidDates.status, 400, 'Malformed date filters must return 400 before database access');
    const reversedDates = await fetch(`${endpoint}?from=2026-12-20&to=2026-12-01`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(reversedDates.status, 400, 'Reversed date ranges must return 400 before database access');

    console.log('Central History API security and filter-validation integration tests passed (5 assertions).');
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
}

run().catch((error) => {
  console.error('[CENTRAL HISTORY API TEST FAILURE]', error);
  process.exit(1);
});
