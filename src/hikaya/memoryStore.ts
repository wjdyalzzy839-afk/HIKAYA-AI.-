import crypto from 'node:crypto';

export type MemoryStatus = 'unverified' | 'needs_review' | 'verified';

export interface MemoryItem {
  id: string;
  category: string;
  content: string;
  source: string;
  source_url: string;
  status: MemoryStatus;
  created_at: string;
}

export interface AddMemoryResult {
  success: boolean;
  inserted: boolean;
  id: string;
  status: MemoryStatus;
}

const ALLOWED_MEMORY_STATUSES = new Set<string>(['unverified', 'needs_review', 'verified']);

/**
 * In-memory store replacing SQLite (`HikayaMemory`) for AI Studio Node.js runtime.
 */
export class HikayaMemory {
  private memories = new Map<string, MemoryItem>();

  addMemory(
    content: string,
    category = 'عام',
    source = '',
    sourceUrl = '',
    status: MemoryStatus = 'unverified',
  ): AddMemoryResult {
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('محتوى الذاكرة لا يمكن أن يكون فارغاً.');
    }

    if (!ALLOWED_MEMORY_STATUSES.has(status)) {
      throw new Error('حالة التوثيق غير معروفة.');
    }

    const trimmed = content.trim();
    const normalized = trimmed.normalize('NFKC').toLowerCase();
    const memoryId = crypto
      .createHash('sha256')
      .update(`${category}|${normalized}`, 'utf-8')
      .digest('hex');

    const alreadyExists = this.memories.has(memoryId);
    if (!alreadyExists) {
      this.memories.set(memoryId, {
        id: memoryId,
        category: category.trim() || 'عام',
        content: trimmed,
        source: source.trim(),
        source_url: sourceUrl.trim(),
        status,
        created_at: new Date().toISOString(),
      });
    }

    return {
      success: true,
      inserted: !alreadyExists,
      id: memoryId,
      status,
    };
  }

  search(query: string, limit = 10): MemoryItem[] {
    if (typeof query !== 'string' || !query.trim()) {
      return [];
    }

    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), 100));
    const term = query.trim().toLowerCase();

    return Array.from(this.memories.values())
      .filter(
        (item) =>
          item.content.toLowerCase().includes(term) ||
          item.category.toLowerCase().includes(term),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, boundedLimit);
  }

  listAll(limit = 100): MemoryItem[] {
    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit), 200));
    return Array.from(this.memories.values())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, boundedLimit);
  }

  count(): number {
    return this.memories.size;
  }
}
