/**
 * Step 1: flatten the checklist. Code only.
 * Walk blocks, segments and items. Keep ids, type, title, description, parts, `required` and the chain of
 * conditionalAction rules (block, segment, item). Drop nothing, but mark Title, Description, Signature and
 * the layout items as not fillable. Output one flat item per item and one photo slot per Image part.
 */
import { segmentKey, slotId, type Checklist, type ConditionalAction, type FlatChecklist, type FlatItem, type PhotoSlot } from "@onsite/shared";

/** Types the pipeline fills. A Signature gets an answer row too, but only a person can fill it. */
const FILLABLE = new Set(["Radio", "Checkbox", "Freetext", "Image"]);

export function flattenChecklist(checklist: Checklist): FlatChecklist {
  const flat: FlatChecklist = { segments: [], items: [], slots: [] };
  let order = 0;

  checklist.blocks.forEach((block, blockIndex) => {
    block.segments.forEach((segment, segmentIndex) => {
      const key = segmentKey(blockIndex, segmentIndex);
      const outer: ConditionalAction[] = [block.conditionalAction, segment.conditionalAction].filter((rule) => rule !== undefined);
      flat.segments.push({
        segmentKey: key,
        blockIndex,
        blockName: block.name,
        segmentIndex,
        segmentName: segment.name,
        itemIds: segment.items.map((item) => item.id),
      });

      for (const item of segment.items) {
        const flatItem: FlatItem = {
          itemId: item.id,
          type: item.type,
          title: item.title,
          description: "description" in item ? item.description : "",
          segmentKey: key,
          order: order++,
          fillable: FILLABLE.has(item.type),
          required: false,
          options: [],
          conditions: item.conditionalAction ? [...outer, item.conditionalAction] : [...outer],
          raw: item,
        };

        switch (item.type) {
          case "Radio":
            flatItem.required = item.required;
            flatItem.options = item.parts.map((part) => ({ partId: part.id, text: part.text }));
            break;
          case "Checkbox":
            flatItem.required = item.parts.some((part) => part.required);
            flatItem.options = item.parts.map((part) => ({ partId: part.id, text: part.text, required: part.required }));
            break;
          case "Image":
            flatItem.required = item.parts.some((part) => part.required);
            for (const part of item.parts) {
              const slot: PhotoSlot = {
                slotId: slotId(item.id, part.id),
                itemId: item.id,
                partId: part.id,
                itemTitle: item.title,
                title: part.title,
                description: part.description || item.description,
                required: part.required,
                maxAttachments: part.maxAttachments,
                allowedAttachmentType: part.allowedAttachmentType,
                segmentKey: key,
              };
              flat.slots.push(slot);
            }
            break;
          case "Freetext":
          case "Signature":
            flatItem.required = item.required;
            break;
          default:
            break;
        }
        flat.items.push(flatItem);
      }
    });
  });

  return flat;
}
