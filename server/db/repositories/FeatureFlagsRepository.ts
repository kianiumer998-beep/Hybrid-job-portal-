import { AdminFeatureFlags } from '../../../src/types/job';
import { getMongoDb, isMongoConfigured, withMongoTimeout } from '../mongodb';

const COLLECTION_NAME = 'system_settings';
const DOC_KEY = 'admin_feature_flags';

export const DEFAULT_FEATURE_FLAGS: AdminFeatureFlags = {
  enableWebScraper: true,
  enableUniversalKeywordlessScraper: true,
  enableNewspaperClippings: true,
  enableScraperAutoApprove: false,
  enableGovtJobsPortal: true,
  enablePostingFeePaywall: true,
  enableCvBuilderPaywall: true,
  enableLiveSupportChat: true,
  deduplicationEnabled: true,
  enableEmailAlerts: false,
  enableWhatsAppAlerts: false,
  // Preserve legacy SMS availability; actual sending still requires an explicitly configured SMS gateway.
  enableSmsAlerts: true,
};

export class FeatureFlagsRepository {
  private static inFlightFlagsPromise: Promise<AdminFeatureFlags> | null = null;

  static sanitizeFlags(raw: any, current: AdminFeatureFlags = DEFAULT_FEATURE_FLAGS): AdminFeatureFlags {
    const result: AdminFeatureFlags = { ...current };
    if (!raw || typeof raw !== 'object') {
      return result;
    }
    for (const key of Object.keys(DEFAULT_FEATURE_FLAGS) as (keyof AdminFeatureFlags)[]) {
      if (raw[key] !== undefined) {
        if (typeof raw[key] === 'boolean') {
          result[key] = raw[key];
        }
      }
    }
    return result;
  }

  static async getFlags(): Promise<AdminFeatureFlags> {
    if (!isMongoConfigured()) {
      return { ...DEFAULT_FEATURE_FLAGS };
    }
    if (FeatureFlagsRepository.inFlightFlagsPromise) {
      return FeatureFlagsRepository.inFlightFlagsPromise;
    }
    const fetchPromise = (async () => {
      try {
        const db = await getMongoDb();
        const coll = db.collection(COLLECTION_NAME);
        const doc = await withMongoTimeout(
          coll.findOne({ key: DOC_KEY }, { maxTimeMS: 6000 }),
          8000,
          'fetch feature flags',
          { collection: COLLECTION_NAME, slowThresholdMs: 300 }
        );
        if (!doc || !doc.flags) {
          return { ...DEFAULT_FEATURE_FLAGS };
        }
        return this.sanitizeFlags(doc.flags, DEFAULT_FEATURE_FLAGS);
      } finally {
        if (FeatureFlagsRepository.inFlightFlagsPromise === fetchPromise) {
          FeatureFlagsRepository.inFlightFlagsPromise = null;
        }
      }
    })();
    FeatureFlagsRepository.inFlightFlagsPromise = fetchPromise;
    return fetchPromise;
  }

  static async saveFlags(updates: Partial<AdminFeatureFlags>, currentFlags?: AdminFeatureFlags): Promise<AdminFeatureFlags> {
    if (!isMongoConfigured()) {
      throw new Error('Database unavailable: Cannot persist feature flags when MongoDB is not configured.');
    }

    FeatureFlagsRepository.inFlightFlagsPromise = null;
    const db = await getMongoDb();
    const coll = db.collection(COLLECTION_NAME);

    // 1. Ensure document exists first using atomic upsert with $setOnInsert for defaults
    const setOnInsertFields: Record<string, any> = {
      key: DOC_KEY,
      updatedAt: new Date().toISOString()
    };
    for (const key of Object.keys(DEFAULT_FEATURE_FLAGS) as (keyof AdminFeatureFlags)[]) {
      setOnInsertFields[`flags.${key}`] = DEFAULT_FEATURE_FLAGS[key];
    }

    await withMongoTimeout(
      coll.updateOne(
        { key: DOC_KEY },
        { $setOnInsert: setOnInsertFields },
        { upsert: true, maxTimeMS: 6000 }
      ),
      8000,
      'ensure feature flags document',
      { collection: COLLECTION_NAME, slowThresholdMs: 300 }
    );

    // 2. Perform separate atomic $set update
    const setFields: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };

    let hasValidUpdates = false;
    if (updates && typeof updates === 'object') {
      for (const key of Object.keys(DEFAULT_FEATURE_FLAGS) as (keyof AdminFeatureFlags)[]) {
        if (updates[key] !== undefined && typeof updates[key] === 'boolean') {
          setFields[`flags.${key}`] = updates[key];
          hasValidUpdates = true;
        }
      }
    }

    if (hasValidUpdates) {
      const updateResult = await withMongoTimeout(
        coll.updateOne(
          { key: DOC_KEY },
          { $set: setFields },
          { upsert: false, maxTimeMS: 6000 }
        ),
        8000,
        'update feature flags',
        { collection: COLLECTION_NAME, slowThresholdMs: 300 }
      );

      if (updateResult.matchedCount === 0) {
        await withMongoTimeout(
          coll.updateOne(
            { key: DOC_KEY },
            { $setOnInsert: setOnInsertFields },
            { upsert: true, maxTimeMS: 6000 }
          ),
          8000,
          're-ensure feature flags document',
          { collection: COLLECTION_NAME, slowThresholdMs: 300 }
        );

        const retryResult = await withMongoTimeout(
          coll.updateOne(
            { key: DOC_KEY },
            { $set: setFields },
            { upsert: false, maxTimeMS: 6000 }
          ),
          8000,
          'retry update feature flags',
          { collection: COLLECTION_NAME, slowThresholdMs: 300 }
        );

        if (retryResult.matchedCount === 0) {
          throw new Error('Persistence Error: Failed to update feature flags document in MongoDB after recovery attempt.');
        }
      }
    }

    FeatureFlagsRepository.inFlightFlagsPromise = null;
    return await this.getFlags();
  }
}
