import type { AllowedAttachmentType } from "@onsite/shared";

/**
 * Slots that can hold a photo at all. A slot for PDFs or videos only never gets one: not from the matching, not
 * from the guided camera and not from the homeowner's page. Every way a photo reaches a slot asks this.
 */
export function acceptsPhotos(slot: { allowedAttachmentType: AllowedAttachmentType }): boolean {
  return slot.allowedAttachmentType === "Image" || slot.allowedAttachmentType === "Both" || slot.allowedAttachmentType === "All";
}
