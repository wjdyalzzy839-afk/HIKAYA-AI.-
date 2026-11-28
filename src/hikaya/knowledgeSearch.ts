import fs from 'node:fs';
import path from 'node:path';

export interface KnowledgeRecord {
  id: string;
  category?: string;
  topic?: string;
  fact: string;
  source?: string;
  source_url?: string;
  status: string;
  reviewed_by?: string;
  review_note?: string;
  reviewed_at?: string;
}

export interface SearchResultItem {
  id: string;
  fact: string;
  topic: string;
  source: string;
  source_url: string;
  status: string;
  verified: boolean;
  score: number;
  origin?: 'knowledge' | 'memory';
}

export function normalizeArabic(text: unknown): string {
  let value = String(text ?? '').normalize('NFKC');
  value = value.replace(/[\u064B-\u065F\u0670]/g, '');
  value = value.replace(/[أإآ]/g, 'ا');
  value = value.replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  return value.toLowerCase();
}

export function tokenizeArabic(text: string): Set<string> {
  const normalized = normalizeArabic(text);
  const matches = normalized.match(/[\p{L}\p{N}_]+/gu);
  return new Set(matches ?? []);
}

export class KnowledgeSearch {
  private records: KnowledgeRecord[];

  constructor(knowledgePathOrRecords: string | KnowledgeRecord[]) {
    if (typeof knowledgePathOrRecords === 'string') {
      const raw = fs.readFileSync(path.resolve(knowledgePathOrRecords), 'utf-8');
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error('قاعدة المعرفة يجب أن تكون قائمة.');
      }
      this.records = parsed;
    } else {
      if (!Array.isArray(knowledgePathOrRecords)) {
        throw new Error('قاعدة المعرفة يجب أن تكون قائمة.');
      }
      this.records = knowledgePathOrRecords;
    }
  }

  setRecords(records: KnowledgeRecord[]): void {
    this.records = records;
  }

  search(query: string, topK = 5): SearchResultItem[] {
    const queryWords = tokenizeArabic(query);
    if (queryWords.size === 0) {
      return [];
    }

    const results: SearchResultItem[] = [];

    for (const item of this.records) {
      const searchable = [item.fact ?? '', item.category ?? '', item.topic ?? ''].join(' ');
      const recordWords = tokenizeArabic(searchable);

      let matchCount = 0;
      for (const word of queryWords) {
        if (recordWords.has(word)) {
          matchCount += 1;
        }
      }

      if (matchCount === 0) {
        continue;
      }

      results.push({
        id: item.id,
        fact: item.fact,
        topic: item.topic ?? item.category ?? '',
        source: item.source ?? '',
        source_url: item.source_url ?? '',
        status: item.status ?? 'unknown',
        verified: item.status === 'verified',
        score: Math.round((matchCount / queryWords.size) * 1000) / 1000,
      });
    }

    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return Number(b.verified) - Number(a.verified);
    });

    return results.slice(0, Math.max(0, topK));
  }
}
