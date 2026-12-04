import { Collection, Db } from 'mongodb';
import { getMongoDb, withMongoTimeout, isMongoConfigured } from '../mongodb';
import { ChatMessage } from '../../../src/types/job';

let testMessages: ChatMessage[] = [];

export class ChatMessageRepository {
  private static collectionName = 'chat_messages';

  private static indexesInitialized = false;
  private static indexInitPromise: Promise<void> | null = null;

  private static async ensureIndexes(): Promise<void> {
    if (this.indexesInitialized) return;
    if (!isMongoConfigured()) return;

    if (!this.indexInitPromise) {
      this.indexInitPromise = (async () => {
        try {
          const db: Db = await getMongoDb();
          const collection = db.collection<ChatMessage>(this.collectionName);
          await collection.createIndex({ userId: 1, id: 1 }, { unique: true });
          // The user inbox query filters by userId and sorts by timestamp. The
          // unique (userId, id) index does not support that sort efficiently.
          // This compound index keeps the per-user chat read bounded and avoids
          // collection scans as chat history grows.
          await collection.createIndex({ userId: 1, timestamp: 1 }, { name: 'chat_user_timestamp_asc' });
          // Admin conversation history is ordered by timestamp without a user filter.
          await collection.createIndex({ timestamp: -1 }, { name: 'chat_timestamp_desc' });
          this.indexesInitialized = true;
        } catch (err: any) {
          console.error('[ChatMessageRepository] Index initialization error:', err?.message || err);
          this.indexInitPromise = null;
          throw new Error(`Database index initialization failed: unique compound index { userId: 1, id: 1 } could not be established (${err?.message || err})`);
        }
      })();
    }
    await this.indexInitPromise;
  }

  private static async getCollection(): Promise<Collection<ChatMessage>> {
    await this.ensureIndexes();
    const db: Db = await getMongoDb();
    return db.collection<ChatMessage>(this.collectionName);
  }

  private static matchesMigrationFields(
    stored: ChatMessage,
    incoming: ChatMessage,
    options?: { ignoreTimestamp?: boolean }
  ): boolean {
    if (stored.userId !== incoming.userId) return false;
    if (stored.id !== incoming.id) return false;
    if (stored.senderRole !== incoming.senderRole) return false;
    if (stored.text !== incoming.text) return false;

    if (!options?.ignoreTimestamp) {
      const storedTime = new Date(stored.timestamp).getTime();
      const incomingTime = new Date(incoming.timestamp).getTime();
      if (isNaN(storedTime) || isNaN(incomingTime) || storedTime !== incomingTime) return false;
    }

    const storedUser = (stored.userName || '').trim();
    const incomingUser = (incoming.userName || '').trim();
    if (storedUser !== incomingUser) return false;

    const storedJobRef = stored.jobTitleRef?.trim() || undefined;
    const incomingJobRef = incoming.jobTitleRef?.trim() || undefined;
    if (storedJobRef !== incomingJobRef) return false;

    return true;
  }

  static async saveWithDetails(
    message: ChatMessage,
    options?: { ignoreTimestamp?: boolean }
  ): Promise<{ message: ChatMessage; isNew: boolean; conflict: boolean; existing?: ChatMessage }> {
    if (process.env.IS_TEST === 'true' && !isMongoConfigured()) {
      const existing = testMessages.find(m => m.userId === message.userId && m.id === message.id);
      if (existing) {
        const match = this.matchesMigrationFields(existing, message, options);
        return { message: existing, isNew: false, conflict: !match, existing };
      }
      const cloned = { ...message };
      testMessages.push(cloned);
      return { message: cloned, isNew: true, conflict: false };
    }

    if (!isMongoConfigured()) {
      throw new Error('Database unavailable: MongoDB is not configured.');
    }

    const collection = await this.getCollection();
    let isNew = false;

    try {
      // User-scoped idempotency: use updateOne with upsert and $setOnInsert to prevent duplicates for same user
      const updateResult = await withMongoTimeout(
        collection.updateOne(
          { userId: message.userId, id: message.id },
          { $setOnInsert: message },
          { upsert: true }
        ),
        5000,
        'SaveChatMessage'
      );

      // Determine whether the message was actually inserted using the authoritative MongoDB write result
      isNew = (updateResult.upsertedCount ?? 0) > 0 || updateResult.upsertedId != null;
    } catch (err: any) {
      // Handle MongoDB duplicate-key errors from concurrent upserts safely
      if (err?.code === 11000 || String(err?.message || '').includes('E11000')) {
        isNew = false;
      } else {
        throw err;
      }
    }

    // Always retrieve the final authoritative stored document
    const stored = await withMongoTimeout(
      collection.findOne({ userId: message.userId, id: message.id }),
      2000,
      'FindAuthoritativeChatMessage'
    );

    if (!stored) {
      throw new Error('Failed to retrieve authoritative chat message after save.');
    }

    const normalizedStored = this.normalize(stored);

    // If the operation inserted a new document, it is newly imported
    if (isNew) {
      return { message: normalizedStored, isNew: true, conflict: false };
    }

    // Whenever the operation did NOT insert a new document, compare all migration-relevant fields
    const match = this.matchesMigrationFields(normalizedStored, message, options);
    if (match) {
      return { message: normalizedStored, isNew: false, conflict: false };
    } else {
      return { message: normalizedStored, isNew: false, conflict: true, existing: normalizedStored };
    }
  }

  static async save(message: ChatMessage, options?: { ignoreTimestamp?: boolean }): Promise<ChatMessage> {
    const res = await this.saveWithDetails(message, options);
    if (res.conflict) {
      const err: any = new Error(`Message conflict: message with ID '${message.id}' already exists for user '${message.userId}' with conflicting content.`);
      err.status = 409;
      err.conflict = true;
      err.existing = res.existing;
      throw err;
    }
    return res.message;
  }

  static async getByUserId(userId: string): Promise<ChatMessage[]> {
    if (process.env.IS_TEST === 'true' && !isMongoConfigured()) {
      return testMessages
        .filter(m => m.userId === userId)
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    }

    if (!isMongoConfigured()) {
      throw new Error('Database unavailable: MongoDB is not configured.');
    }

    const collection = await this.getCollection();
    const messages = await withMongoTimeout(
      collection.find({ userId }).sort({ timestamp: 1 }).toArray(),
      5000,
      'GetChatByUserId'
    );

    return messages.map(this.normalize);
  }

  static async getAll(limit = 1000): Promise<ChatMessage[]> {
    if (process.env.IS_TEST === 'true' && !isMongoConfigured()) {
      return [...testMessages]
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        .slice(-limit);
    }

    if (!isMongoConfigured()) {
      throw new Error('Database unavailable: MongoDB is not configured.');
    }

    const collection = await this.getCollection();
    // To get the latest N messages in chronological order:
    // 1. Sort by timestamp DESC to get the newest ones
    // 2. Limit to the requested count
    // 3. Reverse the array to restore chronological order
    const messages = await withMongoTimeout(
      collection.find().sort({ timestamp: -1 }).limit(limit).toArray(),
      10000,
      'GetAllChatMessages'
    );

    return messages.map(this.normalize).reverse();
  }

  static async deleteByUserId(userId: string): Promise<number> {
    if (process.env.IS_TEST === 'true' && !isMongoConfigured()) {
      const initialCount = testMessages.length;
      testMessages = testMessages.filter(m => m.userId !== userId);
      return initialCount - testMessages.length;
    }

    if (!isMongoConfigured()) {
      throw new Error('Database unavailable: MongoDB is not configured.');
    }

    const collection = await this.getCollection();
    const result = await withMongoTimeout(
      collection.deleteMany({ userId }),
      5000,
      'DeleteChatByUserId'
    );

    return result.deletedCount;
  }

  private static normalize(doc: any): ChatMessage {
    const { _id, ...message } = doc;
    return message as ChatMessage;
  }

  static resetTestStore(): void {
    testMessages = [];
  }
}
