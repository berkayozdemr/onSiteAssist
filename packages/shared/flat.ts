/**
 * The flattened checklist: the output of pipeline step 1 and the shape the app renders from.
 * These are plain types, not Zod schemas, because they are produced by our own code from a typed checklist.
 */
import type { AllowedAttachmentType, ChecklistItem, ChecklistItemType, ConditionalAction } from "./checklist.types";

/** "b<blockIndex>.s<segmentIndex>", for example "b1.s0". Block and segment names repeat, so never key by name. */
export type SegmentKey = string;

export type FlatSegment = {
  segmentKey: SegmentKey;
  blockIndex: number;
  blockName: string;
  segmentIndex: number;
  segmentName: string;
  itemIds: string[];
};

export type FlatItem = {
  itemId: string;
  type: ChecklistItemType;
  title: string;
  description: string;
  segmentKey: SegmentKey;
  /** Position in the whole checklist, starting at 0. Items are filled in this order. */
  order: number;
  /** False for Title, Description, Signature and the layout items. Their text is still useful prompt context. */
  fillable: boolean;
  /** For Radio, Freetext and Signature: the item's flag. For Checkbox and Image: true when any part is required. */
  required: boolean;
  /** Options of a Radio or Checkbox item. Empty for other types. */
  options: { partId: string; text: string; required?: boolean }[];
  /**
   * Every show/hide rule that applies, outermost first: the block's, the segment's, then the item's own.
   * The item is visible only when every rule in the chain lets it through. See pipeline/visibility.ts.
   */
  conditions: ConditionalAction[];
  /** The untouched item from the checklist. */
  raw: ChecklistItem;
};

/** One upload slot: one part of an Image item. */
export type PhotoSlot = {
  /** "<itemId>:<partId>" */
  slotId: string;
  itemId: string;
  partId: string;
  itemTitle: string;
  title: string;
  description: string;
  required: boolean;
  maxAttachments: number;
  allowedAttachmentType: AllowedAttachmentType;
  segmentKey: SegmentKey;
};

export type FlatChecklist = {
  segments: FlatSegment[];
  items: FlatItem[];
  slots: PhotoSlot[];
};

export function slotId(itemId: string, partId: string): string {
  return `${itemId}:${partId}`;
}

export function segmentKey(blockIndex: number, segmentIndex: number): SegmentKey {
  return `b${blockIndex}.s${segmentIndex}`;
}
