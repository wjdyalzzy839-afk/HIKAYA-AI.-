import type { KnowledgeRecord } from './knowledgeSearch.ts';

export interface SourceRecordQuality {
  id: string;
  valid: boolean;
  ready_for_manual_review: boolean;
  automatically_verified: boolean;
  issues: string[];
}

export interface SourceQualityReport {
  total: number;
  ready_for_review: number;
  needs_repair: number;
  verified: number;
  records: SourceRecordQuality[];
}

export function validateSourceRecord(record: KnowledgeRecord): SourceRecordQuality {
  const issues: string[] = [];

  if (typeof record.fact !== 'string' || !record.fact.trim()) {
    issues.push('المعلومة مفقودة');
  }

  if (typeof record.source !== 'string' || !record.source.trim()) {
    issues.push('اسم المصدر مفقود');
  }

  let validUrl = false;
  if (typeof record.source_url === 'string' && record.source_url.trim()) {
    try {
      const parsed = new URL(record.source_url.trim());
      validUrl =
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        Boolean(parsed.hostname) &&
        !parsed.username &&
        !parsed.password;
    } catch {
      validUrl = false;
    }
  }

  if (!validUrl) {
    issues.push('رابط المصدر غير صالح');
  }

  const ready = issues.length === 0;

  return {
    id: record.id,
    valid: ready,
    ready_for_manual_review: ready,
    automatically_verified: false,
    issues,
  };
}

export function sourceQualityReport(records: KnowledgeRecord[]): SourceQualityReport {
  const results = records.map((record) => validateSourceRecord(record));
  return {
    total: results.length,
    ready_for_review: results.filter((item) => item.ready_for_manual_review).length,
    needs_repair: results.filter((item) => !item.valid).length,
    verified: results.filter((item) => item.automatically_verified).length,
    records: results,
  };
}
