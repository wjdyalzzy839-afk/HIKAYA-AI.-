import type { AnswerResponse } from './qaEngine.ts';

export interface EvaluationResult {
  valid: boolean;
  score: number;
  issues: string[];
}

export class AnswerEvaluator {
  evaluate(answer: Partial<AnswerResponse> | null | undefined): EvaluationResult {
    if (!answer || typeof answer !== 'object') {
      return {
        valid: false,
        score: 0,
        issues: ['صيغة الإجابة غير صحيحة'],
      };
    }

    const results = Array.isArray(answer.results) ? answer.results : [];
    const issues: string[] = [];

    if (!answer.success) {
      issues.push('لم يتم العثور على معلومات');
    }

    if (results.length === 0) {
      issues.push('لا توجد نتائج');
    }

    for (const item of results) {
      if (!item.fact) {
        issues.push('توجد معلومة فارغة');
      }
      if (!item.source_url) {
        issues.push('توجد معلومة بلا مصدر');
      }
      if (item.verified !== true) {
        issues.push('توجد معلومة غير موثقة');
      }
    }

    const score = issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 20);

    return {
      valid: issues.length === 0,
      score,
      issues,
    };
  }
}
