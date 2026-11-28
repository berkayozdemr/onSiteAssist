# Prompts

One file per Gemini prompt, named after the step that uses it, for example `02-photo-vision.ts`.
Each file exports the system text, a function that builds the user prompt, and the Zod schema of the reply.
Build the fact list for a prompt with `factVocabularyForPrompt` from `@onsite/shared`, so prompts never drift from the vocabulary.
