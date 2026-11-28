/**
 * Sample data that other modules can build against before the real pipeline exists.
 * All samples describe the same fictional visit, "v_sample", and are checked against the schemas in
 * fixtures.test.ts. The quotes are real quotes from Reonic's transcript-1.json.
 */
import type { Checklist } from "../checklist.types";
import { FactSchema, OutputSchema, PhotoRecordSchema, ProgressEventSchema, type Fact, type Output, type PhotoRecord, type ProgressEvent } from "../schemas";
import checklistJson from "./checklist.example.en.json";
import factsJson from "./sample.facts.json";
import outputJson from "./sample.output.json";
import photosJson from "./sample.photos.json";
import progressJson from "./sample.progress.json";

/** Reonic's example checklist: 76 items in 4 blocks and 9 segments. */
export const exampleChecklist = checklistJson as unknown as Checklist;
export const samplePhotos: PhotoRecord[] = PhotoRecordSchema.array().parse(photosJson);
export const sampleFacts: Fact[] = FactSchema.array().parse(factsJson);
export const sampleOutput: Output = OutputSchema.parse(outputJson);
export const sampleProgress: ProgressEvent[] = ProgressEventSchema.array().parse(progressJson);
