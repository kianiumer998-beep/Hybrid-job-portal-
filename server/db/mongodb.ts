import { MongoClient, Db, Collection } from 'mongodb';

let cachedClient: MongoClient | null = null;
let cachedDb: Db | null = null;
let clientPromise: Promise<MongoClient> | null = null;
let lastConnectFailureTime = 0;
let lastConnectError: Error | null = null;
const CONNECT_COOLDOWN_MS = 3000; // 3-second minimal cooldown before retrying after unexpected disconnect
let hasLoggedFallbackNotice = false;

export function isMongoAvailable(): boolean {
  return Boolean(cachedClient && cachedDb);
}

export function getMongoUri(): string {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri || !uri.trim()) {
    throw new Error(
      'MongoDB is not configured. Please define the MONGODB_URI environment variable (e.g. mongodb+srv://... or mongodb://...).'
    );
  }
  return uri.trim();
}

export function isMongoConfigured(): boolean {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  return Boolean(uri && uri.trim());
}

/**
 * Safe logging helper for MongoDB connection events.
 * Does NOT forcibly close active MongoClient instances during server execution,
 * allowing the official driver's automatic reconnection and socket-pool recovery to function.
 */
export function resetMongoClient(err?: any): void {
  if (err) {
    console.warn(`[MongoDB] Connection notice: ${err?.message || err}`);
  }
}

export interface WithMongoTimeoutOptions {
  cursor?: { close?: () => Promise<any> | void };
  onTimeout?: () => Promise<any> | void;
  collection?: string;
  slowThresholdMs?: number;
}

const DEFAULT_SLOW_MONGO_THRESHOLD_MS = 500;

function logMongoTiming(payload: {
  event: 'slow_query' | 'timeout' | 'index_check';
  label: string;
  collection?: string;
  durationMs: number;
  timeoutMs?: number;
  details?: Record<string, number | boolean>;
}): void {
  try {
    console.info('[MongoTiming]', JSON.stringify(payload));
  } catch {
    // Ignore logging serialization failures
  }
}

/**
 * Safely executes a MongoDB promise with an enforced timeout, slow-query timing logs,
 * and optional cursor/resource cleanup on timeout so aborted operations stop tying up sockets.
 */
export async function withMongoTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 10000,
  label = 'Operation',
  options?: WithMongoTimeoutOptions
): Promise<T> {
  const startedAt = Date.now();
  const slowThresholdMs = options?.slowThresholdMs ?? DEFAULT_SLOW_MONGO_THRESHOLD_MS;
  let timer: NodeJS.Timeout | null = null;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      const durationMs = Date.now() - startedAt;
      logMongoTiming({
        event: 'timeout',
        label,
        ...(options?.collection ? { collection: options.collection } : {}),
        durationMs,
        timeoutMs
      });

      // Prevent late driver/cursor close rejections from causing unhandled rejections
      promise.catch(() => {});

      try {
        if (options?.cursor && typeof options.cursor.close === 'function') {
          Promise.resolve(options.cursor.close()).catch(() => {});
        }
      } catch {
        // Ignore cursor cleanup errors
      }
      try {
        if (typeof options?.onTimeout === 'function') {
          Promise.resolve(options.onTimeout()).catch(() => {});
        }
      } catch {
        // Ignore custom timeout cleanup errors
      }

      const timeoutErr = new Error(`MongoDB ${label} timed out after ${timeoutMs}ms`);
      timeoutErr.name = 'MongoNetworkTimeoutError';
      reject(timeoutErr);
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    const durationMs = Date.now() - startedAt;
    if (!timedOut && durationMs >= slowThresholdMs) {
      logMongoTiming({
        event: 'slow_query',
        label,
        ...(options?.collection ? { collection: options.collection } : {}),
        durationMs,
        timeoutMs
      });
    }
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function getMongoClient(): Promise<MongoClient> {
  if (cachedClient) {
    return cachedClient;
  }

  const now = Date.now();
  // Circuit breaker: If connection recently failed, prevent long repeated blocking stalls
  if (lastConnectFailureTime && now - lastConnectFailureTime < CONNECT_COOLDOWN_MS) {
    const remainingSeconds = Math.ceil((CONNECT_COOLDOWN_MS - (now - lastConnectFailureTime)) / 1000);
    if (!hasLoggedFallbackNotice) {
      console.warn(`[MongoDB] Database is temporarily unreachable (${lastConnectError?.message || 'Connection failed'}). Operating on in-memory cache fallback (reconnect retry in ${remainingSeconds}s).`);
      hasLoggedFallbackNotice = true;
    }
    const cooldownErr = new Error(`MongoDB connection cooldown active (${remainingSeconds}s remaining). Serving local fallback.`);
    cooldownErr.name = 'MongoConnectionUnavailableError';
    throw cooldownErr;
  }

  if (!clientPromise) {
    const uri = getMongoUri();
    const client = new MongoClient(uri, {
      maxPoolSize: 25,
      minPoolSize: 2,
      maxIdleTimeMS: 60000,
      waitQueueTimeoutMS: 10000,
      maxConnecting: 4,
      serverSelectionTimeoutMS: 12000,
      connectTimeoutMS: 12000,
      socketTimeoutMS: 30000,
      retryWrites: true,
      retryReads: true
    });

    clientPromise = client.connect().then((connectedClient) => {
      cachedClient = connectedClient;
      cachedDb = connectedClient.db();
      lastConnectFailureTime = 0;
      lastConnectError = null;
      hasLoggedFallbackNotice = false;
      console.log(`[MongoDB] Connected successfully to database "${cachedDb.databaseName}"`);

      // Clear cached client on connection loss so reconnect can be attempted cleanly
      connectedClient.on('close', () => {
        console.warn('[MongoDB] Connection closed by remote server. Reconnection will be attempted on next query.');
        cachedClient = null;
        cachedDb = null;
        clientPromise = null;
      });

      // Verify missing indexes in background without flooding Atlas with redundant DDL
      initMongoIndexes(cachedDb).catch((err) => {
        console.warn('[MongoDB] Background index setup note:', err?.message || err);
      });
      return connectedClient;
    }).catch((err) => {
      clientPromise = null;
      cachedClient = null;
      cachedDb = null;
      lastConnectFailureTime = Date.now();
      lastConnectError = err;
      if (!hasLoggedFallbackNotice) {
        console.warn(`[MongoDB] Initial connection unavailable: ${err?.message || err}. Operating in resilient fallback mode using in-memory cache.`);
        hasLoggedFallbackNotice = true;
      }
      throw err;
    });
  }

  return clientPromise;
}

export async function getMongoDb(): Promise<Db> {
  if (cachedDb) {
    return cachedDb;
  }
  const client = await getMongoClient();
  cachedDb = client.db();
  return cachedDb;
}

export async function getJobsCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('jobs');
}

export async function getPendingJobsCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('pending_jobs');
}

export async function getScraperSourcesCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('scraper_sources');
}

export async function getScraperRunsCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('scraper_runs');
}

export async function getScraperGroupsCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('scraper_groups');
}

export async function getUsersCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('users');
}

export async function getAdsCollection(): Promise<Collection<any>> {
  const db = await getMongoDb();
  return db.collection('ads');
}

/**
 * Executes a MongoDB operation with automated retry logic on transient failures.
 */
export async function executeWithMongoRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 500): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      if (attempt < retries) {
        await new Promise(res => setTimeout(res, delayMs * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

export interface DesiredMongoIndexSpec {
  key: Record<string, 1 | -1>;
  options?: Record<string, any>;
}

function normalizeIndexKeySignature(key: Record<string, any> | undefined): string {
  if (!key || typeof key !== 'object') return '';
  return JSON.stringify(Object.entries(key));
}

/**
 * Checks existing indexes via listIndexes() before issuing any createIndex DDL.
 * Existing key patterns are skipped cleanly so server restarts do not flood Atlas.
 */
export async function ensureCollectionIndexesIfMissing(
  coll: Pick<Collection<any>, 'collectionName' | 'listIndexes' | 'createIndex'>,
  specs: DesiredMongoIndexSpec[]
): Promise<{ checked: number; created: number }> {
  const collectionName = coll.collectionName || 'unknown';
  let existingIndexes: any[] = [];
  try {
    existingIndexes = await withMongoTimeout(
      coll.listIndexes().toArray(),
      8000,
      `listIndexes:${collectionName}`,
      { collection: collectionName }
    );
  } catch (err: any) {
    // NamespaceNotFound (code 26) means the collection does not exist yet and will be created on createIndex
    if (err?.code === 26 || err?.codeName === 'NamespaceNotFound') {
      existingIndexes = [];
    } else {
      throw err;
    }
  }

  const existingSignatures = new Set(
    (Array.isArray(existingIndexes) ? existingIndexes : [])
      .map((idx: any) => normalizeIndexKeySignature(idx?.key))
      .filter(Boolean)
  );

  let created = 0;
  for (const spec of specs) {
    const signature = normalizeIndexKeySignature(spec.key);
    if (!signature || existingSignatures.has(signature)) {
      continue;
    }
    try {
      await coll.createIndex(spec.key, spec.options || {});
      existingSignatures.add(signature);
      created += 1;
    } catch (e: any) {
      console.warn(`[MongoDB] Index setup note (${collectionName} ${signature}):`, e?.message || e);
    }
  }
  return { checked: specs.length, created };
}

let indexesInitialized = false;
async function initMongoIndexes(db: Db): Promise<void> {
  if (indexesInitialized) return;
  indexesInitialized = true;
  const startedAt = Date.now();
  let totalChecked = 0;
  let totalCreated = 0;
  try {
    const campaignOwnerFields = [
      'submittedByUserId',
      'ownerUserId',
      'advertiserUserId',
      'createdByUserId',
      'userId'
    ];

    const collectionSpecs: Array<{ name: string; specs: DesiredMongoIndexSpec[] }> = [
      {
        name: 'jobs',
        specs: [
          { key: { id: 1 }, options: { unique: true } },
          { key: { slug: 1 } },
          { key: { status: 1, createdAt: -1 } },
          { key: { isSuspended: 1, status: 1, isPinnedTop: -1, createdAt: -1 } },
          { key: { company: 1 } },
          { key: { region: 1 } },
          { key: { city: 1 } },
          { key: { jobType: 1 } }
        ]
      },
      {
        name: 'pending_jobs',
        specs: [
          { key: { id: 1 }, options: { unique: true } },
          { key: { status: 1, createdAt: -1 } },
          { key: { createdAt: -1 } }
        ]
      },
      {
        name: 'scraper_sources',
        specs: [{ key: { id: 1 }, options: { unique: true } }]
      },
      {
        name: 'scraper_runs',
        specs: [
          { key: { id: 1 }, options: { unique: true } },
          { key: { startedAt: -1 } }
        ]
      },
      {
        name: 'scraper_groups',
        specs: [{ key: { id: 1 }, options: { unique: true } }]
      },
      {
        name: 'scraper_settings',
        specs: [{ key: { id: 1 } }]
      },
      {
        name: 'users',
        specs: [{ key: { id: 1 }, options: { unique: true } }]
      },
      {
        name: 'payment_settings',
        specs: [{ key: { key: 1 } }]
      },
      {
        name: 'system_settings',
        specs: [{ key: { key: 1 } }]
      },
      {
        name: 'subscribers',
        specs: [
          { key: { id: 1 }, options: { unique: true } },
          { key: { normalizedEmail: 1 }, options: { sparse: true } },
          { key: { normalizedPhone: 1 }, options: { sparse: true } },
          { key: { paymentTransactionId: 1 }, options: { sparse: true } },
          { key: { transactionRef: 1 }, options: { sparse: true } }
        ]
      },
      {
        name: 'ads',
        specs: [
          ...campaignOwnerFields.map((ownerField): DesiredMongoIndexSpec => ({
            key: { [ownerField]: 1, createdAt: -1 }
          })),
          { key: { idempotencyKey: 1 } },
          { key: { status: 1, approvalStatus: 1, createdAt: -1 } },
          { key: { status: 1, approvalStatus: 1, placement: 1, createdAt: -1 } },
          { key: { createdAt: -1 } },
          { key: { status: 1, createdAt: -1 } },
          { key: { placement: 1, createdAt: -1 } }
        ]
      }
    ];

    for (const entry of collectionSpecs) {
      try {
        const res = await ensureCollectionIndexesIfMissing(db.collection(entry.name), entry.specs);
        totalChecked += res.checked;
        totalCreated += res.created;
      } catch (e: any) {
        console.warn(`[MongoDB] Index check note (${entry.name}):`, e?.message || e);
      }
    }

    logMongoTiming({
      event: 'index_check',
      label: 'initMongoIndexes',
      durationMs: Date.now() - startedAt,
      details: {
        collections: collectionSpecs.length,
        checked: totalChecked,
        created: totalCreated
      }
    });
    console.log(`[MongoDB] Collections indexes verified (${totalCreated} created, ${totalChecked - totalCreated} existing).`);
  } catch (err: any) {
    console.warn('[MongoDB] Index creation notice:', err?.message || err);
  }
}

/**
 * Normalizes a MongoDB document into a clean frontend Job object.
 * Removes internal MongoDB _id and guarantees valid array formats.
 */
function normalizeJobRegion(region: any, country: any): string | undefined {
  const aliases: Record<string, string> = {
    'pakistan': 'Pakistan', 'pk': 'Pakistan',
    'united arab emirates': 'UAE', 'uae': 'UAE', 'ae': 'UAE',
    'united states': 'US', 'united states of america': 'US', 'usa': 'US', 'us': 'US',
    'united kingdom': 'UK', 'great britain': 'UK', 'uk': 'UK', 'gb': 'UK',
    'saudi arabia': 'Saudi Arabia', 'ksa': 'Saudi Arabia', 'sa': 'Saudi Arabia',
    'canada': 'Canada', 'ca': 'Canada',
    'australia': 'Australia', 'au': 'Australia',
    'germany': 'Europe', 'de': 'Europe', 'france': 'Europe', 'europe': 'Europe',
    'qatar': 'Qatar', 'qa': 'Qatar',
    'oman': 'Oman', 'om': 'Oman',
    'kuwait': 'Kuwait', 'kw': 'Kuwait',
    'bahrain': 'Bahrain', 'bh': 'Bahrain',
    'global': 'Global', 'global / worldwide': 'Global', 'worldwide': 'Global'
  };
  const rawRegion = typeof region === 'string' ? region.trim() : '';
  if (rawRegion && rawRegion.toLowerCase() !== 'all') return aliases[rawRegion.toLowerCase()] || rawRegion;
  const rawCountry = typeof country === 'string' ? country.trim() : '';
  if (!rawCountry) return undefined;
  return aliases[rawCountry.toLowerCase()] || rawCountry;
}

export function normalizeMongoJob(doc: any): any {
  if (!doc) return null;
  const { _id, ...job } = doc;
  
  return {
    ...job,
    region: normalizeJobRegion(job.region, job.country),
    id: job.id || (_id ? _id.toString() : `job-${Date.now()}`),
    tags: Array.isArray(job.tags)
      ? job.tags
      : typeof job.tags === 'string'
        ? job.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
        : [],
    requirements: Array.isArray(job.requirements)
      ? job.requirements
      : typeof job.requirements === 'string'
        ? job.requirements.split('\n').map((r: string) => r.trim()).filter(Boolean)
        : [],
    benefits: Array.isArray(job.benefits)
      ? job.benefits
      : typeof job.benefits === 'string'
        ? job.benefits.split('\n').map((b: string) => b.trim()).filter(Boolean)
        : [],
    applicationsCount: typeof job.applicationsCount === 'number' ? job.applicationsCount : 0,
    status: job.status || 'Approved'
  };
}
