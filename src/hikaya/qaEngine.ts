import { KnowledgeSearch } from './knowledgeSearch.ts';
import type { SearchResultItem } from './knowledgeSearch.ts';
import { HikayaMemory } from './memoryStore.ts';
import type { AddMemoryResult, MemoryItem } from './memoryStore.ts';

export interface RememberResponse {
  success: boolean;
  message: string;
  memory?: AddMemoryResult;
}

export interface AnswerResponse {
  success: boolean;
  message: string;
  results: SearchResultItem[];
}

export class KnowledgeQA {
  readonly searchEngine: KnowledgeSearch;
  readonly memory: HikayaMemory | null;

  constructor(searchEngine: KnowledgeSearch, memory: HikayaMemory | null = null) {
    this.searchEngine = searchEngine;
    this.memory = memory;
  }

  remember(
    content: string,
    category = 'عام',
    source = '',
    sourceUrl = '',
  ): RememberResponse {
    if (!this.memory) {
      return {
        success: false,
        message: 'الذاكرة غير مفعلة.',
      };
    }

    const result = this.memory.addMemory(content, category, source, sourceUrl, 'unverified');
    return {
      success: true,
      message: 'تم حفظ المعلومة في الذاكرة.',
      memory: result,
    };
  }

  answer(question: string, topK = 5): AnswerResponse {
    if (typeof question !== 'string' || !question.trim()) {
      return {
        success: false,
        message: 'يرجى إدخال سؤال واضح.',
        results: [],
      };
    }

    const results: SearchResultItem[] = this.searchEngine.search(question, topK).map((item) => ({
      ...item,
      origin: 'knowledge',
    }));

    if (this.memory) {
      const words = new Set(question.match(/[\p{L}\p{N}_]+/gu) ?? []);
      const foundMemory = new Map<string, MemoryItem>();

      for (const word of words) {
        for (const item of this.memory.search(word, 100)) {
          foundMemory.set(item.id, item);
        }
      }

      for (const item of foundMemory.values()) {
        const contentWords = new Set(item.content.match(/[\p{L}\p{N}_]+/gu) ?? []);
        let matchCount = 0;
        for (const w of words) {
          if (contentWords.has(w)) matchCount += 1;
        }
        if (matchCount === 0 || words.size === 0) {
          continue;
        }

        results.push({
          id: item.id,
          fact: item.content,
          topic: item.category,
          source: item.source,
          source_url: item.source_url,
          status: item.status,
          verified: item.status === 'verified',
          score: Math.round((matchCount / words.size) * 1000) / 1000,
          origin: 'memory',
        });
      }
    }

    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return Number(b.verified) - Number(a.verified);
    });

    const sliced = results.slice(0, Math.max(0, topK));

    if (sliced.length === 0) {
      return {
        success: false,
        message: 'لم أعثر على معلومات مطابقة.',
        results: [],
      };
    }

    return {
      success: true,
      message: 'تم العثور على معلومات من مصادر المعرفة والذاكرة.',
      results: sliced,
    };
  }
}
