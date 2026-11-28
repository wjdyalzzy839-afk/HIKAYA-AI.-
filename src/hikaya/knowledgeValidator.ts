import type { KnowledgeRecord } from './knowledgeSearch.ts';

export interface KnowledgeValidationResult {
  id: string;
  valid: boolean;
  errors: string[];
}

export function validateKnowledge(records: KnowledgeRecord[]): KnowledgeValidationResult[] {
  return records.map((item) => {
    const errors: string[] = [];

    if (!item.fact) {
      errors.push('المعلومة فارغة');
    }

    if (!item.source_url) {
      errors.push('المصدر مفقود');
    }

    if (item.status !== 'verified') {
      errors.push('المعلومة لم تعتمد بعد');
    }

    return {
      id: item.id,
      valid: errors.length === 0,
      errors,
    };
  });
}
