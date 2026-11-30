import assert from 'node:assert/strict';
import { AdRepository } from '../db/repositories/AdRepository';

async function run() {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousIsTest = process.env.IS_TEST;
  const previousMongoUri = process.env.MONGODB_URI;
  const previousMongoAlias = process.env.MONGO_URI;

  try {
    process.env.NODE_ENV = 'production';
    process.env.IS_TEST = 'false';
    delete process.env.MONGODB_URI;
    delete process.env.MONGO_URI;

    await assert.rejects(
      () => AdRepository.getAllAsync(),
      /MongoDB is not configured/,
      'production campaign reads must fail clearly instead of silently reading ephemeral ads.json'
    );

    console.log('Ad repository production storage guard tests passed.');
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousIsTest === undefined) delete process.env.IS_TEST;
    else process.env.IS_TEST = previousIsTest;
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
