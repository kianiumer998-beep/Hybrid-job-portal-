import assert from 'node:assert/strict';
import { AdRepository } from '../db/repositories/AdRepository';
import { PaymentRepository } from '../db/repositories/PaymentRepository';
import { SubscriptionUsageRepository } from '../db/repositories/SubscriptionUsageRepository';

async function run() {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousIsTest = process.env.IS_TEST;
  const previousRender = process.env.RENDER;
  const previousRenderServiceId = process.env.RENDER_SERVICE_ID;
  const previousVercel = process.env.VERCEL;
  const previousMongoUri = process.env.MONGODB_URI;
  const previousMongoAlias = process.env.MONGO_URI;

  try {
    process.env.IS_TEST = 'false';
    delete process.env.MONGODB_URI;
    delete process.env.MONGO_URI;

    // Cover both conventional production mode and Render's runtime markers.
    for (const runtime of [
      { NODE_ENV: 'production', RENDER: undefined, RENDER_SERVICE_ID: undefined, VERCEL: undefined },
      { NODE_ENV: undefined, RENDER: 'true', RENDER_SERVICE_ID: 'srv-test', VERCEL: undefined }
    ]) {
      if (runtime.NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = runtime.NODE_ENV;
      if (runtime.RENDER === undefined) delete process.env.RENDER;
      else process.env.RENDER = runtime.RENDER;
      if (runtime.RENDER_SERVICE_ID === undefined) delete process.env.RENDER_SERVICE_ID;
      else process.env.RENDER_SERVICE_ID = runtime.RENDER_SERVICE_ID;
      if (runtime.VERCEL === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = runtime.VERCEL;

      await assert.rejects(
        () => AdRepository.getAllAsync(),
        /MongoDB is not configured/,
        'production campaign reads must fail clearly instead of silently reading ephemeral ads.json'
      );

      await assert.rejects(
        () => PaymentRepository.createAsync({
          amount: 300,
          currency: 'PKR',
          type: 'Wallet Deposit',
          status: 'Pending',
          userId: 'storage-guard-test-user'
        }),
        /Transaction storage is temporarily not ready/,
        'production payment transactions must fail clearly instead of silently falling back to transactions.json'
      );

      await assert.rejects(
        () => SubscriptionUsageRepository.consumeCampaignCredit(
          'storage-guard-test-user',
          'feed-inline',
          24,
          'storage-guard-test-campaign'
        ),
        /MongoDB is not configured/,
        'production subscription credits must fail clearly instead of silently mutating users.json'
      );
    }

    console.log('Ad repository production storage guard tests passed.');
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousIsTest === undefined) delete process.env.IS_TEST;
    else process.env.IS_TEST = previousIsTest;
    if (previousRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = previousRender;
    if (previousRenderServiceId === undefined) delete process.env.RENDER_SERVICE_ID;
    else process.env.RENDER_SERVICE_ID = previousRenderServiceId;
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
    if (previousMongoAlias === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = previousMongoAlias;
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
