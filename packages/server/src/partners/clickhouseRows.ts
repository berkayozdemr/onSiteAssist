/**
 * Converts between the shared types (camelCase, nested values) and ClickHouse rows (snake_case, nested values
 * as JSON text). The column lists follow packages/server/db/schema.sql. Used by clickhouse.ts only.
 */
import {
  AnswerSchema,
  FactSchema,
  FlagSchema,
  OutreachRequestSchema,
  PhotoRecordSchema,
  ProgressEventSchema,
  RoleSchema,
  TranscriptSegmentSchema,
  VisitClosureSchema,
  type Answer,
  type Fact,
  type Flag,
  type OutreachRequest,
  type PhotoRecord,
  type ProgressEvent,
  type TranscriptSegment,
  type VisitAddress,
  type VisitClosure,
  VisitAddressSchema,
} from "@onsite/shared";
import type { SettingRow, Tables, UserRow, VisitRow, WebLookupRow } from "./clickhouse";

export type Row = Record<string, unknown>;

const str = (value: unknown): string => (value === null || value === undefined ? "" : String(value));
const strOrNull = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));
const json = (value: unknown): unknown => (typeof value === "string" && value !== "" ? JSON.parse(value) : null);
/** The stored address of a visit. Null for an older row, and for text that is not an address. */
const addressOf = (value: unknown): VisitAddress | null => {
  if (typeof value !== "string" || value === "") return null;
  try {
    const parsed = VisitAddressSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};
/** Float32 columns come back as 0.8999999761581421. Four decimals are plenty for a confidence. */
const round = (value: unknown): number => Math.round(Number(value) * 10000) / 10000;

/** ClickHouse may answer "2026-11-28 16:00:00.000" or ISO, depending on settings. The shared types want ISO in UTC. */
export function isoTime(value: unknown): string {
  const text = str(value);
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text) ? `${text.replace(" ", "T")}Z` : text;
  return new Date(iso).toISOString();
}
const isoOrNull = (value: unknown): string | null => (value === null || value === undefined || value === "" ? null : isoTime(value));

export const toRow: { [T in keyof Tables]: (value: Tables[T]) => Row } = {
  visits: (v) => ({ visit_id: v.visitId, name: v.name ?? null, checklist_json: v.checklistJson, homeowner_phone: v.homeownerPhone, address_json: v.address ? JSON.stringify(v.address) : null, created_at: v.createdAt }),
  photos: (p) => ({
    visit_id: p.visitId,
    photo_id: p.photoId,
    file_path: p.filePath,
    file_hash: p.fileHash,
    mime_type: p.mimeType,
    origin: p.origin,
    uploaded_at: p.uploadedAt,
    file_name: p.fileName ?? null,
    category: p.category,
    caption: p.caption,
    quality_json: p.quality ? JSON.stringify(p.quality) : null,
    quality_score: p.quality?.score ?? null,
    usable: p.quality?.usable ?? null,
    readable_text_json: JSON.stringify(p.readableText),
    duplicate_of_photo_id: p.duplicateOfPhotoId,
    model: p.model,
    analyzed_at: p.analyzedAt,
  }),
  transcript_segments: (s) => ({
    visit_id: s.visitId,
    segment_index: s.segmentIndex,
    speaker: s.speaker,
    speaker_role: s.speakerRole,
    text: s.text,
    time_seconds: s.timeSeconds,
    origin: s.origin,
  }),
  facts: (f) => ({
    visit_id: f.visitId,
    fact_id: f.factId,
    key: f.key,
    value: f.value,
    confidence: f.confidence,
    source_type: f.source.type,
    source_ref: f.source.type === "photo" ? f.source.photoId : f.source.type === "transcript" ? String(f.source.segmentIndex) : f.source.type === "web" ? f.source.url : (f.source.photoId ?? f.source.url ?? f.source.method),
    quote: f.source.type === "transcript" ? f.source.quote : null,
    source_json: JSON.stringify(f.source),
    supersedes: f.supersedes,
    run_id: null,
    created_at: f.createdAt,
  }),
  answers: (a) => ({
    visit_id: a.visitId,
    item_id: a.itemId,
    part_id: a.type === "Image" ? a.partId : "",
    version: a.version,
    type: a.type,
    value_json: a.value === null ? null : JSON.stringify(a.value),
    alternatives_json: "alternatives" in a && a.alternatives ? JSON.stringify(a.alternatives) : null,
    status: a.status,
    confidence: a.confidence,
    evidence_fact_ids: a.evidenceFactIds,
    source: a.source,
    note: a.note,
    run_id: a.runId,
    created_at: a.createdAt,
  }),
  slot_assignments: (s) => ({ visit_id: s.visitId, run_id: s.runId, item_id: s.itemId, part_id: s.partId, photo_ids: s.photoIds, reason: s.reason }),
  flags: (f) => ({
    visit_id: f.visitId,
    run_id: f.runId,
    rule_id: f.ruleId,
    level: f.level,
    text: f.text,
    evidence_json: JSON.stringify(f.evidence),
    evidence_fact_ids: f.evidenceFactIds,
    source_url: f.sourceUrl ?? null,
  }),
  progress_events: (e) => ({
    visit_id: e.visitId,
    run_id: e.runId,
    seq: e.seq,
    type: e.type,
    step: "step" in e ? (e.step ?? null) : null,
    event_json: JSON.stringify(e),
    at: e.at,
  }),
  outreach: (o) => ({
    visit_id: o.visitId,
    request_id: o.requestId,
    item_id: o.itemId,
    part_id: o.partId,
    token: o.token,
    message: o.message,
    status: o.status,
    homeowner_phone: o.homeownerPhone ?? null,
    vonage_message_id: o.vonageMessageId ?? null,
    channel: o.channel ?? null,
    chat_json: o.chat ? JSON.stringify(o.chat) : null,
    prep_json: o.prep ? JSON.stringify(o.prep) : null,
    created_at: o.createdAt,
    expires_at: o.expiresAt,
    // Written by us, not by the column default, so two status changes in a row keep their order.
    updated_at: new Date().toISOString(),
  }),
  llm_calls: (c) => ({
    visit_id: c.visitId,
    run_id: c.runId,
    step: c.step,
    model: c.model,
    input_tokens: Math.round(c.inputTokens),
    output_tokens: Math.round(c.outputTokens),
    duration_ms: Math.round(c.durationMs),
  }),
  web_lookups: (w) => ({ cache_key: w.cacheKey, query: w.query, results_json: w.resultsJson }),
  users: (u) => ({ phone: u.phone, name: u.name, role: u.role, removed: u.removed, updated_by: u.updatedBy, updated_at: u.updatedAt }),
  settings: (s) => ({ key: s.key, value: s.value, updated_by: s.updatedBy, updated_at: s.updatedAt }),
  visit_closures: (c) => ({ visit_id: c.visitId, status: c.status, override_reason: c.overrideReason, open_gaps_json: JSON.stringify(c.openGaps), at: c.at }),
};

export const fromRow = {
  visit: (r: Row): VisitRow => ({
    visitId: str(r.visit_id),
    name: strOrNull(r.name),
    checklistJson: str(r.checklist_json),
    homeownerPhone: strOrNull(r.homeowner_phone),
    address: addressOf(r.address_json),
    createdAt: isoTime(r.created_at),
  }),
  photo: (r: Row): PhotoRecord =>
    PhotoRecordSchema.parse({
      photoId: r.photo_id,
      visitId: r.visit_id,
      filePath: r.file_path,
      fileHash: r.file_hash,
      mimeType: r.mime_type,
      origin: r.origin,
      uploadedAt: isoTime(r.uploaded_at),
      fileName: strOrNull(r.file_name) ?? undefined,
      category: strOrNull(r.category),
      caption: strOrNull(r.caption),
      quality: json(r.quality_json),
      readableText: json(r.readable_text_json) ?? [],
      duplicateOfPhotoId: strOrNull(r.duplicate_of_photo_id),
      model: strOrNull(r.model),
      analyzedAt: isoOrNull(r.analyzed_at),
    }),
  segment: (r: Row): TranscriptSegment =>
    TranscriptSegmentSchema.parse({
      visitId: r.visit_id,
      segmentIndex: Number(r.segment_index),
      speaker: r.speaker,
      speakerRole: r.speaker_role,
      text: r.text,
      timeSeconds: r.time_seconds === null || r.time_seconds === undefined ? null : Number(r.time_seconds),
      origin: r.origin,
    }),
  fact: (r: Row): Fact =>
    FactSchema.parse({
      factId: r.fact_id,
      visitId: r.visit_id,
      key: r.key,
      value: r.value,
      confidence: round(r.confidence),
      source: json(r.source_json),
      supersedes: strOrNull(r.supersedes),
      createdAt: isoTime(r.created_at),
    }),
  answer: (r: Row): Answer => {
    const alternatives = json(r.alternatives_json);
    return AnswerSchema.parse({
      visitId: r.visit_id,
      itemId: r.item_id,
      ...(r.type === "Image" ? { partId: r.part_id } : {}),
      version: Number(r.version),
      type: r.type,
      value: json(r.value_json),
      ...(alternatives ? { alternatives } : {}),
      status: r.status,
      confidence: round(r.confidence),
      evidenceFactIds: r.evidence_fact_ids ?? [],
      source: r.source,
      note: strOrNull(r.note),
      runId: strOrNull(r.run_id),
      createdAt: isoTime(r.created_at),
    });
  },
  flag: (r: Row): Flag =>
    FlagSchema.parse({
      ruleId: r.rule_id,
      level: r.level,
      text: r.text,
      evidence: json(r.evidence_json) ?? [],
      evidenceFactIds: r.evidence_fact_ids ?? [],
      ...(r.source_url ? { sourceUrl: r.source_url } : {}),
    }),
  progress: (r: Row): ProgressEvent => ProgressEventSchema.parse(json(r.event_json)),
  outreach: (r: Row): OutreachRequest =>
    OutreachRequestSchema.parse({
      requestId: r.request_id,
      visitId: r.visit_id,
      itemId: r.item_id,
      partId: strOrNull(r.part_id),
      token: r.token,
      message: r.message,
      status: r.status,
      createdAt: isoTime(r.created_at),
      expiresAt: isoTime(r.expires_at),
      homeownerPhone: strOrNull(r.homeowner_phone),
      vonageMessageId: strOrNull(r.vonage_message_id),
      // Both columns are newer than the table. Without them a request reads as an SMS request with no chat.
      channel: strOrNull(r.channel),
      chat: json(r.chat_json),
      prep: json(r.prep_json),
    }),
  closure: (r: Row): VisitClosure =>
    VisitClosureSchema.parse({ status: r.status, at: isoTime(r.at), overrideReason: strOrNull(r.override_reason), openGaps: json(r.open_gaps_json) ?? [] }),
  webLookup: (r: Row): WebLookupRow & { at: string } => ({
    cacheKey: str(r.cache_key),
    query: str(r.query),
    resultsJson: str(r.results_json),
    at: isoTime(r.at),
  }),
  /** A role this version does not know reads as an installer, the role with the fewest rights. */
  user: (r: Row): UserRow => ({
    phone: str(r.phone),
    name: strOrNull(r.name),
    role: RoleSchema.catch("installer").parse(r.role),
    removed: r.removed === true || r.removed === 1 || r.removed === "true",
    updatedBy: strOrNull(r.updated_by),
    updatedAt: isoTime(r.updated_at),
  }),
  setting: (r: Row): SettingRow => ({ key: str(r.key), value: str(r.value), updatedBy: strOrNull(r.updated_by), updatedAt: isoTime(r.updated_at) }),
};
