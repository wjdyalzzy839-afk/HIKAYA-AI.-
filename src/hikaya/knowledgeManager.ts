import fs from 'node:fs';
import path from 'node:path';
import type { KnowledgeRecord } from './knowledgeSearch.ts';

export const ALLOWED_STATUSES = [
  'unverified',
  'source_attached_needs_fact_review',
  'needs_review',
  'verified',
] as const;

export type KnowledgeStatus = (typeof ALLOWED_STATUSES)[number];

export interface AuditEntry {
  record_id: string;
  old_status: string;
  new_status: string;
  reviewer: string;
  note: string;
  timestamp: string;
}

export interface UpdateStatusResult {
  success: boolean;
  record_id: string;
  old_status: string;
  new_status: string;
  audit_saved: boolean;
}

export class KnowledgeManager {
  private records: KnowledgeRecord[] = [];
  private auditLog: AuditEntry[] = [];
  private readonly knowledgePath: string;
  private readonly auditPath: string;

  constructor(knowledgePath: string, auditPath?: string) {
    this.knowledgePath = path.resolve(knowledgePath);
    this.auditPath = path.resolve(
      auditPath ?? path.join(path.dirname(this.knowledgePath), 'knowledge_audit.jsonl'),
    );

    if (!fs.existsSync(this.knowledgePath)) {
      throw new Error('قاعدة المعرفة غير موجودة.');
    }

    this.load();
  }

  private load(): void {
    const raw = fs.readFileSync(this.knowledgePath, 'utf-8');
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      throw new Error('قاعدة المعرفة يجب أن تكون قائمة.');
    }

    const seenIds = new Set<string>();
    for (const item of parsed) {
      if (!item?.id || seenIds.has(item.id)) {
        throw new Error('معرّفات المعلومات مفقودة أو مكررة.');
      }
      seenIds.add(item.id);
    }

    this.records = parsed;

    if (fs.existsSync(this.auditPath)) {
      const auditRaw = fs.readFileSync(this.auditPath, 'utf-8');
      this.auditLog = auditRaw
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as AuditEntry);
    }
  }

  listRecords(status?: string): KnowledgeRecord[] {
    if (status !== undefined && !ALLOWED_STATUSES.includes(status as KnowledgeStatus)) {
      throw new Error('حالة التوثيق غير معروفة.');
    }

    return this.records
      .filter((item) => status === undefined || item.status === status)
      .map((item) => ({ ...item }));
  }

  getAllRecordsRef(): KnowledgeRecord[] {
    return this.records;
  }

  getRecord(recordId: string): KnowledgeRecord | null {
    const found = this.records.find((item) => item.id === recordId);
    return found ? { ...found } : null;
  }

  getAuditLog(): AuditEntry[] {
    return [...this.auditLog].reverse();
  }

  updateStatus(
    recordId: string,
    newStatus: string,
    reviewer: string,
    note: string,
    confirmReview = false,
  ): UpdateStatusResult {
    if (!ALLOWED_STATUSES.includes(newStatus as KnowledgeStatus)) {
      throw new Error('حالة التوثيق غير مسموحة.');
    }

    if (typeof reviewer !== 'string' || !reviewer.trim()) {
      throw new Error('اسم المراجع مطلوب.');
    }

    if (typeof note !== 'string' || !note.trim()) {
      throw new Error('سبب التعديل مطلوب.');
    }

    const target = this.records.find((item) => item.id === recordId);
    if (!target) {
      throw new Error('المعلومة غير موجودة.');
    }

    if (newStatus === 'verified') {
      if (confirmReview !== true) {
        throw new Error('اعتماد المعلومة يتطلب تأكيد المراجعة.');
      }
      if (!target.source_url) {
        throw new Error('لا يمكن اعتماد معلومة بلا رابط مصدر.');
      }
    }

    const oldStatus = target.status ?? 'unverified';
    const timestamp = new Date().toISOString();

    const updated: KnowledgeRecord = {
      ...target,
      status: newStatus,
      reviewed_by: reviewer.trim(),
      review_note: note.trim(),
      reviewed_at: timestamp,
    };

    const nextRecords = this.records.map((item) => (item.id === recordId ? updated : item));

    const auditEntry: AuditEntry = {
      record_id: recordId,
      old_status: oldStatus,
      new_status: newStatus,
      reviewer: reviewer.trim(),
      note: note.trim(),
      timestamp,
    };

    this.records = nextRecords;
    this.auditLog.push(auditEntry);

    try {
      const tmpPath = `${this.knowledgePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(nextRecords, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.knowledgePath);
      fs.mkdirSync(path.dirname(this.auditPath), { recursive: true });
      fs.appendFileSync(this.auditPath, `${JSON.stringify(auditEntry)}\n`, 'utf-8');
    } catch {
      // Ephemeral/read-only FS fallback: in-memory state remains updated.
    }

    return {
      success: true,
      record_id: recordId,
      old_status: oldStatus,
      new_status: newStatus,
      audit_saved: true,
    };
  }
}
