# Site Visit Copilot: technical architecture

Nov 28, 2026 · Design only, nothing is built yet. Edit anything.

Viewable version: https://claude.ai/artifact/EsA8B8rFRs8umR6Zq5XKSu

## 1. What we are building

A phone or tablet web app that turns one site visit (a pile of unsorted photos plus the conversation transcript) into a filled Reonic checklist, where every answer shows its evidence and every gap can be fixed on the spot with a guided camera.

The consultant's flow has four moments:

1. **Upload.** Right after the visit, still on site, they upload all photos at once and attach the transcript (or record a voice note).
2. **Auto-fill.** The pipeline sorts photos into slots and fills each item as *filled*, *missing*, *conflict* or *needs human*, with evidence and a confidence.
3. **Fix.** Tapping a flagged item opens the guided camera. The new photo re-runs the pipeline for that item only.
4. **Hand over.** Gaps the consultant cannot close go to the homeowner by SMS. The planner gets the checklist JSON plus a short list of risk flags.

### What the challenge data tells us

| Finding | What it means for the design |
| --- | --- |
| The example checklist has 76 items in 4 blocks and 9 segments. 55 need an answer: 20 Radio, 16 Freetext, 16 Image (18 photo slots), 3 Checkbox. | Small enough to fill segment by segment, one Gemini call per segment. |
| Two blocks have the same name ("Step 1 - Grid operator registration") and titles repeat ("Meter number" appears twice). | Never key by title. Answers are keyed by item id and part id. |
| The example has zero `conditionalAction` rules, but the types file defines them. | We still build show/hide, and our test checklists must add conditions to prove it works. |
| There are 7 Signature items and 14 display-only items (Title, Description). | Signatures are always left for a human. Display items are skipped but their text is useful prompt context. |
| Transcripts have 292 to 334 segments and speakers are only "Speaker 1" and "Speaker 2". | The whole transcript fits in one Gemini call. We must infer who is the consultant and who is the homeowner. |
| The 48 photos have generic file names (`Gemini_Generated_Image_...`). | File names carry no meaning. Sorting must come from looking at the image. |
| The photos already contain the demo moments: wooden-board meter cabinets with screw fuses, a corrugated fibre cement roof, existing PV, solar thermal, a half-timbered house, a wallbox, a meter with flash glare, a photo with a finger and sun flare, a closed service box in the dark, and a fuse box labelled 3 x 35 A. | We can build a convincing demo visit from the provided photos before generating our own. |
| The photos come from many different houses. | A coherent "visit" has to be hand-picked or generated. That is what the test harness is for. |

## 2. System overview

There are three parts: the app on the phone, one backend server that runs the pipeline, and the partner services the backend calls. The phone never talks to a partner directly, so all API keys stay on the server.

```mermaid
flowchart LR
  subgraph Phone["Consultant phone or tablet (PWA)"]
    UI["Checklist view<br/>status, evidence, edit"]
    UP["Bulk photo upload"]
    CAM["Guided camera<br/>overlay, brightness, blur, flash"]
    MIC["Voice note recorder"]
  end

  subgraph Server["Backend server"]
    API["HTTP API + live progress"]
    PIPE["Pipeline, steps 1 to 8"]
    RULES["Risk flag rules"]
    FILES[("Photo files<br/>Cloud Storage")]
  end

  subgraph Partners["Partner services"]
    GEM["Gemini<br/>vision, text, camera hints"]
    GRA["Gradium<br/>spoken fixes in, spoken hints out"]
    VON["Vonage<br/>SMS out and in"]
    CH[("ClickHouse<br/>visits, answers, evidence, evals")]
    TAV["Tavily<br/>flag sources, nameplate lookup"]
  end

  HO["Homeowner phone"]
  DASH["Eval dashboard"]

  UI --> API
  UP --> API
  CAM --> API
  MIC --> API
  API --> PIPE
  PIPE --> RULES
  API --> FILES
  PIPE --> GEM
  API --> GRA
  API --> VON
  PIPE --> CH
  RULES --> TAV
  PIPE --> TAV
  VON --> HO
  HO -->|"upload link or SMS reply"| API
  CH --> DASH
```

| Part | Job | Why it is separate |
| --- | --- | --- |
| PWA | Shows the checklist, uploads photos, runs the guided camera, records voice notes. | Installable from the browser, no app store. Needs HTTPS for the camera. |
| Backend API | Receives uploads, starts pipeline runs, streams progress, stores corrections, receives Vonage webhooks. | One place for keys, validation and the Vonage callback address. |
| Pipeline | Eight small steps, each with a typed input and output. | Judges ask for separate steps over one giant prompt. Each step can be tested and re-run alone. |
| Risk flag rules | Plain code, no AI. Reads the extracted facts and raises flags. | The asbestos or old-cabinet flag must fire every time, not most of the time. |
| ClickHouse | Stores every visit, photo analysis, answer version, flag and test result. | Append-only history gives us the audit trail and the eval dashboard for free. |

### Partner use (minimum four required)

| Partner | Used for | Must-have or extra |
| --- | --- | --- |
| Gemini | Per-photo vision, photo-to-slot matching, transcript understanding, item filling, cross-check, live camera hints, generating test images | Must-have |
| ClickHouse | All storage and the eval dashboard | Must-have |
| Vonage | Fallback that avoids a second visit: SMS to the homeowner for the few gaps that cannot be closed on site, inbound reply webhook | Must-have |
| Gradium | The hands-free layer of the fix loop. Speech to text: the consultant speaks a fix for a flagged item instead of typing. Text to speech: camera hints are read aloud. Reonic already transcribes the meeting, so Gradium never touches that. Optional: test audio for the harness | Must-have (it is our fourth partner) |
| Tavily | A source link on each risk flag, looked up once per rule and cached. Nameplate lookup: search the heating model read from the nameplate to confirm fuel type and find the data sheet | Extra |
| Aikido | Security scan of the repo before submitting | Extra |

### Many visits at the same time

The backend is built so that ten consultants in ten houses can upload at once. The rule that makes this work is that the server remembers nothing between requests: every piece of state lives in ClickHouse or Cloud Storage and carries a `visit_id`.

| Design choice | Why it scales |
| --- | --- |
| Stateless server | Cloud Run starts more copies of the server when traffic grows. Any copy can serve any request because none of them holds visit data in memory or on disk. |
| Photos in Cloud Storage | Cloud Run copies do not share a disk, so files on the server would be invisible to the other copies. A bucket is shared by all. |
| Each pipeline run is a job with its own run id | Runs for different visits never touch the same rows. Two runs for the same visit are prevented by a simple "run in progress" check. |
| Shared limit on Gemini calls | Each visit may run about 8 photo calls in parallel, and there is a total cap across all visits. One 48-photo visit cannot starve the others, and we stay under the rate limit. |
| Retry with back-off | A "too many requests" or "model busy" reply is retried after a short, growing wait instead of failing the visit. |
| Steps are safe to repeat | Photo results are cached by file hash and answers are versioned rows, so a run that crashes halfway can simply be started again. |
| Progress stored as rows | Each finished step writes a progress row. The live progress stream reads those rows, so it works no matter which server copy the phone is connected to. |
| Webhooks look everything up | A Vonage reply is matched to its visit through the stored request, not through server memory. |

For the hackathon the run executes inside the server process, with Cloud Run set to keep the processor on and one copy always warm. In production the same `run` function would be started from a job queue (Google Cloud Tasks) on separate worker copies. The pipeline code stays the same, only the thing that calls it changes.

We can show this in the demo: the eval runner starts several test visits in parallel, and the dashboard shows them finishing side by side.

## 3. The pipeline

The pipeline is eight steps. Steps 2 and 4 turn raw input into small **facts** with a source attached. Steps 5 to 7 only ever read facts, never raw photos or raw transcript text. That is what makes every answer traceable to its evidence.

```mermaid
flowchart TD
  IN1[/"Checklist JSON"/] --> S1
  IN2[/"Photos, unsorted"/] --> S2
  IN3[/"Transcript and voice notes"/] --> S4

  S1["1 Flatten checklist<br/>code only"]
  S2["2 Look at each photo<br/>Gemini vision, in parallel"]
  S3["3 Match photos to slots<br/>Gemini text + code rules"]
  S4["4 Understand transcript<br/>Gemini text, one call"]
  S5["5 Fill items in checklist order<br/>Gemini text, one call per segment"]
  S6["6 Cross-check sources<br/>code + Gemini for unclear cases"]
  S7["7 Risk flags<br/>code only"]
  S8["8 Output JSON"]

  S1 -->|"flat items and slots"| S3
  S1 -->|"flat items"| S5
  S2 -->|"photo facts, quality"| S3
  S2 -->|"photo facts"| S5
  S3 -->|"photos per slot"| S5
  S4 -->|"transcript facts with quotes"| S5
  S5 -->|"draft answers"| S6
  S6 -->|"answers with status"| S7
  S6 --> S8
  S7 -->|"flags"| S8
  S8 --> OUT[/"Filled checklist + flags"/]

  FIX["Fix loop: new photo or human edit"] -.->|"re-run for one item"| S2
  OUT -.-> FIX
```

| Step | Input | What happens | Output |
| --- | --- | --- | --- |
| 1 Flatten | Checklist JSON | Walk blocks, segments, items. Keep ids, type, title, description, parts, `required`, and the chain of `conditionalAction` rules (block, segment, item). Drop nothing, but mark Title, Description and Signature as not fillable. | A flat list of items and a flat list of photo slots (one per Image part). |
| 2 Look at each photo | One photo | One Gemini call per photo with a fixed JSON schema: `category`, `caption`, `quality` (blur, glare, dark, obstruction, usable yes/no), `facts` from a fixed vocabulary, and any readable text (meter number, fuse rating, nameplate). A cheap local check also scores sharpness and finds near-duplicates. Results are cached by file hash. | One photo record with facts. |
| 3 Match photos to slots | Photo records, slots | One Gemini text call sees the slot titles and descriptions plus each photo's category and caption, and proposes photo to slot assignments with a reason. Code then enforces `maxAttachments`, ranks by quality, lets one photo sit in several slots (meter 1.8.0 appears in two blocks), and lists leftovers as unsorted. | Photos per slot. Slots with no usable photo. |
| 4 Understand transcript | All segments, numbered | One Gemini call. It first decides who is the consultant and who is the homeowner. Then it extracts facts, each with segment index, exact quote, who said it, and how sure it is (measured, stated, guessed). When a wish changes during the talk, the later statement is marked final and linked to the one it replaces. Code then checks every quote really appears in the cited segment and drops facts that fail. | Transcript facts with quotes. |
| 5 Fill items | Flat items, all facts, slot assignments | Go segment by segment in checklist order. Before each segment, evaluate show/hide rules against answers so far and skip hidden items. One Gemini call per segment returns, for each item, a part id (Radio), part ids (Checkbox) or text (Freetext), plus the ids of the facts it used and a confidence. Code rejects any part id or fact id that does not exist. | Draft answers with evidence. |
| 6 Cross-check | Draft answers, facts | For each item, compare the photo facts and transcript facts behind it. If they disagree, status becomes *conflict*, both pieces of evidence are kept, and the photo value is pre-selected unless the photo is poor or the spoken value was measured by the consultant. A short key-facts list is always compared even when no item asks: heating fuel, roof material, main fuse rating, hot water supply. | Answers with a final status. |
| 7 Risk flags | Facts and answers | Plain rules, see the table below. | Flags with level, text and evidence. |
| 8 Output | Everything | Build the output JSON, write all rows to ClickHouse, push the result to the app. | Filled checklist + flags. |

### How a status is decided

Status is set by code, not by the model, so it is predictable:

| Status | Rule |
| --- | --- |
| filled | Has a value, has evidence, confidence at least 0.7, and sources agree. |
| needs human | Has a value but confidence is below 0.7, or the only photo is poor quality, or the item is a Signature. |
| missing | The item is visible and no fact supports any value, or a photo slot has no photo. |
| conflict | Photo and transcript support different values. |
| hidden | A show/hide rule hides it. Never reported as missing. |

A human edit always wins. It is stored with source `human` and later pipeline re-runs do not overwrite it.

### Risk flag rules (step 7)

| Rule | Fires when | Level |
| --- | --- | --- |
| Possible asbestos | A photo shows a corrugated fibre cement roof, or the transcript mentions Eternit or fibre cement. | High |
| Old meter cabinet | A photo shows a wooden board, screw-in fuses or no free meter space. | High |
| Weak main fuse | The main fuse rating is read as below the threshold we set (to confirm with Reonic) while a heat pump or wallbox is planned. Also fires as "unknown" when the service box cover was closed. | Medium |
| No hot water tank | Hot water comes from a combi boiler or instantaneous heater and a heat pump is planned. | Medium |
| Heat pump near neighbours | The distance answer is under 5 m or 5 to 10 m. | Medium |
| Existing PV or solar thermal | Seen on a roof photo or mentioned in the talk. | Info |
| Existing wallbox | Seen in a photo or mentioned. | Info |
| Tight access | The narrowest passage is below the threshold we set (to confirm with Reonic), or steep stairs are mentioned. | Medium |
| Possible listed building | A half-timbered or visibly historic facade while the heritage item says No or is empty. | Medium |

The two thresholds are left open on purpose. Ask a Reonic expert on site for real numbers before hard-coding them.

### Web lookups (Tavily)

Tavily adds a third kind of evidence beside photo and transcript: a web source. It is used in two places, and both are optional extras that the pipeline works without.

| Use | When it runs | What it gives |
| --- | --- | --- |
| Source links on flags | Once per risk rule, then saved. Not during a visit. | Each flag shows a link to guidance, for example on handling fibre cement roofs or on the § 14a rules the checklist asks about. |
| Nameplate lookup | After step 2, only when a photo yields a readable heating brand and model. | A fact with source type `web`: fuel type, typical output and a data sheet link. Step 6 compares it with what the homeowner said, so "gas" in the talk against an oil boiler model becomes a conflict. |

A web fact never fills an item on its own. It can only confirm or contradict a photo or transcript fact, and the link is shown as evidence.

### Keeping cost per visit low

Reonic would run this on every site visit, so tokens per visit is a product number, not a detail. The design spends tokens once per input and then works on small facts. A full visit with 48 photos is roughly 60 to 70 Gemini calls, and most of them are small.

| Measure | How it saves |
| --- | --- |
| Each photo is read once | Step 2 turns a photo into a few lines of facts. Steps 3, 5, 6 and 7 read those lines and never see the image again. |
| The transcript is read once | Step 4 turns about 300 segments into a short fact list. The nine fill calls get the facts, not the transcript. |
| Photos are shrunk before sending | A copy of about 1024 pixels on the long side is enough to classify and read labels. A full-size crop is sent only when small text such as a meter number could not be read. |
| Cheap model first, strong model only when needed | The fast model handles every photo and every camera hint. The strong model handles the transcript and the fill. A photo goes to the strong model only if the fast one reports low confidence. |
| Code does what code can do | Flattening, show/hide, slot limits, status, quote checking and risk flags use no tokens at all. |
| Nothing is done twice | Photo results are cached by file hash. Near-duplicate photos are detected locally and analysed once. A fix re-runs one segment, not the visit. |
| Camera hints are gated | Frames are small, sent only when sharp, bright and changed, and capped per camera session. |
| Second opinion only where it pays | Only items below the confidence threshold are filled a second time. |

Every Gemini call writes one row to ClickHouse with visit, step, model, input tokens, output tokens and duration. The dashboard then shows **tokens and cost per visit** and per step, next to accuracy. That gives the pitch a concrete line: what one auto-filled checklist costs compared with the consultant time it saves.

## 4. Guided camera and fix loop

A flagged item opens a camera that coaches the consultant until the photo is good, then re-runs the pipeline for that one item. Two kinds of checks run side by side: fast local checks on the phone several times a second, and a Gemini check on the server about once a second.

```mermaid
sequenceDiagram
  actor C as Consultant
  participant App as PWA camera
  participant API as Backend
  participant G as Gemini
  participant DB as ClickHouse

  C->>App: Tap a flagged item (missing, blurry or conflict)
  App->>App: Open camera with outline overlay for the target
  loop Several times a second, on the phone
    App->>App: Measure brightness and blur
    App-->>C: "Too dark, tap flash" or "Hold still"
  end
  loop About once a second
    App->>API: Small frame + which slot we want
    API->>G: Is the target visible and complete?
    G-->>API: ok or one hint
    API-->>App: "Move right", "Open the cover", "Shoot the right side"
  end
  C->>App: Shutter (enabled when checks pass, can be forced)
  App->>API: Upload full photo for this slot
  API->>G: Step 2 for this photo only
  API->>API: Steps 3, 5, 6 for the affected items, step 7 for flags
  API->>DB: New answer version, old one kept
  API-->>App: Updated item and flags
  App-->>C: Item turns green, evidence shows the new photo
```

| Piece | How it works | Limit to know about |
| --- | --- | --- |
| Outline overlay | A simple shape per target type (cabinet, meter display, service box, nameplate, roof tile, wall area) drawn over the live video. | A fixed set of about six shapes. Unknown slots get a plain frame. |
| Brightness check | Average pixel brightness of a small copy of the frame. | Runs on the phone, no network. |
| Blur check | Edge sharpness of the same small frame (variance of the Laplacian). | Needs a threshold tuned on real phones. |
| Flash button | Turns on the phone torch through the browser camera API. | As far as I know this works in Chrome on Android but not in Safari on iPhone. Pick the demo phone accordingly. |
| Gemini hint | One request at a time. A downscaled frame plus the slot title and what was wrong before. The reply is `ok` or one hint from a fixed list, plus a short sentence. | A frame is only sent when the local checks pass and the picture has changed, at most one every 1 to 2 seconds, and only while the camera is open. This keeps request counts normal. If the network is slow the local checks still work. |
| Shutter | Enabled when brightness, blur and the last Gemini reply are all ok. A long press forces capture. | The consultant is never blocked by the AI. |

### Hands-free with voice (Gradium)

Reonic already records and transcribes the conversation, so that transcript arrives ready-made and Gradium is not used for it. Gradium covers the moments after the pipeline has run, when the consultant is in a cellar or on a ladder with their hands and eyes busy.

| Direction | What happens | Example |
| --- | --- | --- |
| Voice in (speech to text) | The consultant taps a flagged item and speaks. The audio goes to Gradium, the text becomes a fact with source "consultant voice note", and steps 5 to 7 re-run for that segment. A consultant's spoken measurement is trusted more than a homeowner's guess. | "Door is 71 wide, beam at 1.85." fills the narrowest passage item. |
| Voice out (text to speech) | Each new camera hint is also read aloud, so the consultant can look at the meter instead of the screen. Repeated hints are not spoken twice. | "Move right." "Open the cover." "Good, hold still." |

### What gets re-run after a fix

| Change | Steps that run again | Scope |
| --- | --- | --- |
| New photo for a slot | 2, then 3, 5, 6, 7 | That photo, that slot, and items in the same segment |
| Human edits a value | 7 only, plus show/hide re-check | Flags and visibility |
| New voice note | 4 for the note, then 5, 6, 7 | Items the new facts touch |
| Homeowner reply arrives | Same as new photo or new voice note | Same |

Re-running a whole segment instead of a single item keeps the logic simple and costs one extra Gemini call.

## 5. Homeowner loop (Vonage)

The goal is still to finish on site, and the guided camera does that. Vonage is the fallback for the few items that cannot be closed during the visit, and its job is to avoid a second visit. At the end of the visit the app shows what is still open, one tap sends the homeowner an SMS, and the reply lands in the same fix loop as a consultant photo.

| What cannot be closed on site | Example from the checklist |
| --- | --- |
| Documents the homeowner does not have at hand | Power of attorney with IBAN and BIC |
| Locked, sealed or hidden things | Closed service connection box, nameplate behind a tank, attic key with a relative |
| Facts the homeowner has to look up | Date of birth of the contract holder, year and inverter type of an existing PV system |
| Gaps found later by the planner | A photo turns out unusable the next day. Today that means a phone call or a second trip. |

One design point to decide: a normal SMS cannot carry a photo. As far as I know Vonage only supports picture messages (MMS) on US numbers, so in Germany the SMS should carry a **link** to a small upload page. That page is the same guided camera, opened without login through a one-time token. Short text answers can come back as a plain SMS reply.

```mermaid
sequenceDiagram
  actor C as Consultant
  participant API as Backend
  participant V as Vonage
  actor H as Homeowner
  participant P as Pipeline

  C->>API: "Ask homeowner" on a missing item
  API->>API: Create request with one-time token, write the SMS text
  API->>V: Send SMS with question and upload link
  V->>H: SMS arrives
  alt Photo needed
    H->>API: Opens link, takes photo with guided camera
    API->>P: Fix loop for that slot
  else Short answer needed
    H->>V: Replies by SMS
    V->>API: Inbound webhook with the reply text
    API->>P: Reply becomes a fact with source "homeowner SMS"
  end
  P-->>API: Updated item
  API-->>C: Item updates in the app, request marked answered
```

| Detail | Choice |
| --- | --- |
| Message text | Written by Gemini from the item title and description, in plain words, one question per SMS. The consultant sees and can edit it before sending. |
| Sending needs approval | Always a human tap. The system never texts a homeowner on its own. |
| Token | Random, single visit, expires after a few days, only allows uploading to the requested slot. |
| Matching a reply to a request | By the sender's phone number and the latest open request for that visit. |
| Trust level | A homeowner photo is treated like any photo. A homeowner text answer is treated like a transcript statement, so a photo can still overrule it. |
| Webhooks | Vonage needs a public HTTPS address for inbound messages and delivery status. That is one reason to deploy the backend instead of running it only on a laptop. |

### Pre-visit prep

The same bot can also ask before the visit, so the consultant arrives with part of the checklist filled and nothing has to be fetched in a second trip. `POST /api/visits/:id/previsit` (a tick box when the visit is created, or a button on the visit page) starts it:

1. One Gemini call picks, from the visit's own checklist, at most six entries a homeowner can give alone and safely (a photo of the open meter cabinet, the meter, the heating's nameplate, a few facts about the house) and writes the question for each. Anything that needs judgment, measuring, climbing or a signature is left out. Without Gemini a fixed list of topics is used.
2. The questions are stored as ordinary requests that carry their place in the row (`prep`). The first goes out with a greeting; the others wait as drafts.
3. Each answer is handled exactly like any other reply (photo check, answer written to the item, fix loop). When a question is closed, the next one goes out in the same message as the thank-you. "Skip" or "I do not know" closes the question unanswered and moves on; "stop" closes all that were not asked yet.

Only one prep question is open at a time, and nothing more is sent until the homeowner answers. The code is in `outreach/previsit.ts`.

## 6. Data model

Everything hangs off a **visit**, and the central idea is the **fact**: one small claim ("roof material = fibre cement") with exactly one source, either a photo or a transcript segment. Answers point at facts, and flags point at facts. That is the evidence chain.

```mermaid
erDiagram
  VISIT ||--o{ PHOTO : has
  VISIT ||--o{ TRANSCRIPT_SEGMENT : has
  VISIT ||--o{ FACT : has
  VISIT ||--o{ ANSWER : has
  VISIT ||--o{ FLAG : has
  VISIT ||--o{ OUTREACH : has
  PHOTO ||--o{ FACT : "source of"
  TRANSCRIPT_SEGMENT ||--o{ FACT : "source of"
  FACT }o--o{ ANSWER : "evidence for"
  FACT }o--o{ FLAG : "evidence for"
  PHOTO }o--o{ ANSWER : "assigned to slot"
  OUTREACH }o--|| ANSWER : "asks about"
  EVAL_RUN ||--o{ EVAL_ITEM_RESULT : has
  VISIT ||--o{ EVAL_RUN : "tested by"

  VISIT {
    string visit_id
    string checklist_json
    string homeowner_phone
    datetime created_at
  }
  PHOTO {
    string photo_id
    string file_path
    string category
    string caption
    float quality_score
    bool usable
    string origin "upload, guided camera, homeowner"
  }
  TRANSCRIPT_SEGMENT {
    int segment_index
    string speaker_role
    string text
    string origin "meeting, voice note, sms"
  }
  FACT {
    string fact_id
    string key
    string value
    float confidence
    string source_type "photo or transcript"
    string source_ref "photo_id or segment_index"
    string quote
  }
  ANSWER {
    string item_id
    string part_id
    int version
    string value
    string status
    float confidence
    string evidence_fact_ids
    string source "ai or human"
  }
  FLAG {
    string rule_id
    string level
    string text
    string evidence_fact_ids
    string source_url
  }
  OUTREACH {
    string request_id
    string item_id
    string token
    string status "sent, answered, expired"
  }
  EVAL_RUN {
    string run_id
    string pipeline_version
    datetime started_at
  }
  EVAL_ITEM_RESULT {
    string item_id
    string expected
    string actual
    bool correct
    string error_type
  }
```

ClickHouse is built for adding rows, not changing them. So an answer is never updated in place. Each change (AI fill, re-run, human edit) is a new row with a higher `version`, and the app reads the latest version per item. The older rows are the audit trail: who changed what, and what the AI first said.

### Output JSON

The output follows the brief's suggested format, but keyed by ids instead of readable names because titles repeat in the checklist.

```json
{
  "visitId": "v_123",
  "items": {
    "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b": {
      "type": "Radio",
      "title": "Tile type",
      "status": "filled",
      "value": { "partId": "1b6d6905-c58b-4505-88e7-330c4eeaa753", "text": "Beaver tail" },
      "confidence": 0.9,
      "source": "ai",
      "evidence": [
        { "type": "photo", "photoId": "p_07", "fact": "tile_type = beaver tail" }
      ]
    },
    "<checkbox item id>": {
      "type": "Checkbox",
      "title": "How is hot water supplied?",
      "status": "conflict",
      "value": { "partIds": ["<part id of Hot water storage tank>"] },
      "confidence": 0.6,
      "evidence": [
        { "type": "transcript", "segment": 14, "quote": "we just have a small heater under the sink" },
        { "type": "photo", "photoId": "p_23", "fact": "hot_water_tank_visible = yes" }
      ],
      "note": "Homeowner mentions an instantaneous heater, but the photo shows a tank."
    },
    "<image item id>": {
      "type": "Image",
      "title": "Photos of the current heating system",
      "parts": {
        "<part id of Current heating system>": { "status": "filled", "photoIds": ["p_05"] },
        "<part id of Nameplate>": { "status": "missing", "note": "No nameplate photo. Retake or ask the homeowner." }
      }
    }
  },
  "flags": [
    {
      "ruleId": "old_meter_cabinet",
      "level": "high",
      "text": "Old meter cabinet with screw fuses: replacement likely needed.",
      "evidence": [{ "type": "photo", "photoId": "p_01" }],
      "sourceUrl": "<link found by Tavily>"
    }
  ],
  "unsortedPhotoIds": ["p_31"]
}
```

## 7. Suggested tech stack

I suggest TypeScript for both the app and the server, because Reonic ships the checklist as TypeScript types and we can import `checklist.types.ts` directly on both sides. This is a suggestion and it is the first open choice at the end.

| Layer | Suggestion | Why |
| --- | --- | --- |
| App | React + Vite, with the Vite PWA plugin, Tailwind for styling | Fast to scaffold, installable on the phone home screen. |
| Camera | Browser camera API (`getUserMedia`) with a canvas for the brightness and blur checks | No native app needed. Requires HTTPS. |
| Server | Node.js with Hono (a small web framework) | Same language as the app, simple file uploads and webhooks. |
| Shared types | One `shared` package with the Reonic checklist types plus Zod schemas for facts, answers and flags | Zod checks every Gemini reply against the schema, so bad output is caught, not stored. |
| AI | Google Gen AI SDK for JavaScript with structured JSON output. A fast Flash-class model for per-photo and camera hints, a stronger Pro-class model for transcript and filling, the image model for test photos | The hackathon account unlocks the paid models. Take exact model names from Google's Gemini skill and keep them in one config file. |
| Live progress | Server-Sent Events | One-way progress stream ("photo 12 of 48"), simpler than WebSockets. Progress is read from stored rows, so any server copy can answer. |
| Storage | ClickHouse Cloud for all rows, photo files in a Google Cloud Storage bucket | One database. Nothing is kept on the server itself, so any number of server copies can run side by side. |
| Speech | Gradium API from the server | Audio goes phone to server to Gradium, so the key stays private. |
| SMS | Vonage server SDK for Node | Send plus two webhook routes. |
| Hosting | Google Cloud Run on the hackathon account, one small container | Gives the HTTPS address that the camera, the PWA install and Vonage all need. |
| Tests | Vitest for code steps, our own eval runner for pipeline accuracy | See section 10. |
| Security | Aikido scan on the GitHub repo, keys only in server environment variables | Covers the sixth partner and a real concern with customer photos. |

### What the Google hackathon account changes

Google's guide for the temporary account gives high limits, not unlimited use, and it comes with three rules that shape the build.

| From Google's guide | What we do |
| --- | --- |
| Paid models, image generation and Cloud Run are included, with high (Tier 3) rate limits. | Free quota does not change the design: we still build for low cost per visit, because Reonic would pay for every token in production. Host on Cloud Run. Generate test photos with the image model. |
| Unusual volume, such as thousands of requests, can get a team disqualified. | Keep a request budget. A full run on 48 photos is roughly 60 to 70 calls. Cache photo results by file hash, throttle camera hints, and keep the eval set to about five visits. |
| The account is deleted the day after the hackathon. | Keep code on GitHub, copy the test visits and ClickHouse results out, and record the fallback video before submitting. The live link will stop working after the event. |
| A leaked API key gets the project's keys killed. | Keys live only in server environment variables and a local `.env` that is in `.gitignore`. The Aikido scan checks for secrets before each push. |
| Antigravity and AI Studio Build are available for coding, with Stitch for screen designs. | These are tools for building faster. They are not part of the product. |

With the extra quota, one accuracy feature becomes affordable: a **second opinion** for items that come out below the confidence threshold. The segment is filled a second time, and if the two answers differ the item stays *needs human*. This is limited to low-confidence items so the request count stays small.

## 8. Repo structure

One repository with three packages: the app, the server and the shared types. Each pipeline step is its own file with its own prompt, so a step can be read, tested and changed alone.

```text
site-visit-copilot/
  README.md                    setup, pipeline design, known limitations
  docs/architecture.md         this document
  packages/
    shared/
      checklist.types.ts       from Reonic, unchanged
      schemas.ts               Zod: PhotoRecord, Fact, Answer, Flag, Output
      factKeys.ts              the fixed fact vocabulary
    server/
      src/
        index.ts               routes
        pipeline/
          01-flatten.ts
          02-photo-vision.ts
          03-slot-matching.ts
          04-transcript.ts
          05-fill-items.ts
          06-cross-check.ts
          07-risk-flags.ts
          08-output.ts
          run.ts               runs steps in order, full or partial
          visibility.ts        conditionalAction show/hide logic
          status.ts            status rules
        prompts/               one file per Gemini prompt
        partners/
          gemini.ts
          gradium.ts
          vonage.ts
          tavily.ts
          clickhouse.ts
        camera/hint.ts         live hint endpoint logic
        outreach/              SMS requests, tokens, webhooks
      db/schema.sql            ClickHouse tables
    web/
      src/
        pages/                 VisitList, Checklist, Camera, HomeownerUpload, EvalDashboard
        components/            ItemCard, EvidenceDrawer, PhotoSlot, FlagList, StatusBadge
        camera/                overlay shapes, brightness, blur, torch
  eval/
    visits/                    one folder per generated test visit
      visit-01/
        photos/
        transcript.json
        expected.json          the answers we decided in advance
    generate.ts                builds a test visit with Gemini
    run.ts                     runs the pipeline and scores it
```

## 9. API endpoints

The API has five groups: visits, the pipeline, fixing, the homeowner loop and evals. All paths start with `/api` except the Vonage webhooks.

| Method and path | What it does |
| --- | --- |
| **Visits** |  |
| `POST /api/visits` | Create a visit from a checklist template, optional homeowner phone number. |
| `GET /api/visits` | List visits with counts per status. |
| `GET /api/visits/:id` | Full state: checklist, latest answers, photos, flags, open requests. |
| `POST /api/visits/:id/photos` | Bulk photo upload (many files in one request). |
| `POST /api/visits/:id/transcript` | Attach a transcript in Reonic's format. |
| `POST /api/visits/:id/voice-notes` | Upload a spoken fix, optionally tied to one item. The server sends it to Gradium for speech to text and stores the text as a consultant fact. |
| `GET /api/photos/:photoId` | Serve a photo or thumbnail for the evidence view. |
| **Pipeline** |  |
| `POST /api/visits/:id/run` | Start a full pipeline run. Returns at once. |
| `GET /api/visits/:id/events` | Live progress stream (Server-Sent Events). |
| `GET /api/visits/:id/export` | The output JSON from section 6. |
| **Fixing** |  |
| `PATCH /api/visits/:id/items/:itemId` | Human correction of a value. Also used to confirm one side of a conflict. |
| `POST /api/visits/:id/items/:itemId/parts/:partId/photos` | Add a photo to one slot and re-run for that item. |
| `DELETE /api/visits/:id/items/:itemId/parts/:partId/photos/:photoId` | Remove a wrongly sorted photo from a slot. |
| `POST /api/camera/hint` | One camera frame plus the target slot in, `ok` or one hint out. The hint also comes back as Gradium audio. |
| **Homeowner loop** |  |
| `POST /api/visits/:id/outreach` | Draft the SMS for an item. With `send: true`, send it through Vonage. |
| `POST /api/visits/:id/previsit` | Start the pre-visit prep: the bot asks the homeowner a few questions before the visit, one after the other, and the answers fill the checklist. |
| `GET /api/h/:token` | What the homeowner upload page needs: the question and the target. |
| `POST /api/h/:token/photo` | Homeowner photo upload, feeds the fix loop. |
| `POST /webhooks/vonage/inbound` | Vonage calls this when the homeowner replies by SMS. |
| `POST /webhooks/vonage/status` | Vonage calls this with delivery status. |
| **CRM integration** (docs/integration-api.md) |  |
| `PUT /api/integration/v1/visits/:externalId` | A CRM creates or changes a visit under its own id, with an API key. Safe to repeat. |
| `GET /api/integration/v1/visits/:externalId` | The visit as the CRM sees it: status, progress, installer. |
| `GET /api/integration/v1/visits/:externalId/export` | The filled checklist for the CRM. |
| `GET /api/integration/v1/openapi.json`, `/docs` | The OpenAPI file and a short page for developers. No key needed. |
| `GET, POST /api/admin/integrations`, `PUT, DELETE /api/admin/integrations/:id` | Admins manage integrations, their keys and webhooks. Also `rotate-key` and `test-webhook`. |
| **Evals** |  |
| `POST /api/eval/runs` | Run the pipeline on all test visits and score it. |
| `GET /api/eval/runs` | Past runs with accuracy per run. |
| `GET /api/eval/runs/:runId` | Per-item results for one run: expected, actual, error type. |

## 10. Test harness

We prove the pipeline works by running it on fictional visits where we decided the right answers first, then scoring every item. The brief says teams that do this well will stand out, and it is step 4 of the demo they ask for.

1. **Write the truth first.** For each test visit, write a short house profile (for example: 1960s house, fibre cement roof, old meter cabinet, oil heating, wants PV and a heat pump) and the `expected.json` with the right answer per item id.
2. **Plant traps.** Each visit gets a few deliberate problems: a homeowner statement that contradicts a photo, a wish that changes mid-conversation, a missing photo, a blurry photo, and one item that a show/hide rule should hide.
3. **Generate the inputs.** Gemini writes the transcript in Reonic's format from the profile. Photos come from the 48 provided images where they fit, and from Gemini image generation for the rest. Gradium turns part of a transcript into audio to test the voice note path.
4. **Run and score.** The eval runner calls the same pipeline the app uses and compares actual to expected per item.
5. **Store and show.** Every result row goes to ClickHouse. The dashboard shows accuracy per run, per item type and per step, and lists the misses.

| What we score | How |
| --- | --- |
| Radio and Checkbox | Exact match on part ids. |
| Freetext | Gemini judges whether the answer contains the expected key facts. Reported separately because it is a softer score. |
| Photo slots | Is each expected photo in the right slot? Counted per photo. |
| Status | Did planted conflicts come out as *conflict*, planted gaps as *missing*, hidden items as *hidden*? |
| Flags | Did each planted risk raise its flag, and were there false alarms? |
| Evidence | Does the cited photo or segment match the one we planted? |

Three visits are enough for the demo: an easy modern house, a hard old house full of risks, and one built around conflicts and gaps. Because results are stored per pipeline version, the dashboard can show accuracy improving as we tune prompts, which is a strong "how we know it works" slide.

## 11. Build plan for the deadline

Submission is Sunday 29 November at 14:00 Berlin time, about 22 hours from when this was written. The order below reaches the brief's minimum goals first, then adds the parts that make the demo stand out. Times are Berlin time and are a suggestion.

| When | Goal | Done when |
| --- | --- | --- |
| Sat 16:30 to 17:30 | Scaffold repo, get all partner keys, deploy an empty app with HTTPS, create ClickHouse tables | The phone opens the deployed page and a test row is in ClickHouse. |
| Sat 17:30 to 21:00 | Pipeline core from the command line: steps 1, 2, 4, 5, 8 | One hand-picked visit (provided photos + transcript 1) produces output JSON with evidence. |
| Sat 21:00 to 23:30 | Steps 3, 6, 7 and the status rules | Photos land in slots, a planted conflict shows as conflict, asbestos and old-cabinet flags fire. |
| Sat 23:30 to Sun 01:30 | App: upload, run with live progress, checklist view with status and evidence, edit a value | The first three demo steps work on the phone. Minimum goals met. |
| Sleep |  |  |
| Sun 07:30 to 09:30 | Guided camera with local checks, Gemini hints, and the fix loop | A missing slot is fixed with a new photo and the item turns green. |
| Sun 09:30 to 10:30 | Vonage SMS with upload link, Gradium spoken fixes and spoken camera hints | A real SMS arrives and the reply updates an item. A spoken note fills a field. |
| Sun 10:30 to 12:00 | Test harness: three visits, eval runner, dashboard | Accuracy numbers on screen from ClickHouse. |
| Sun 12:00 to 13:00 | Aikido scan, Tavily links on flags and nameplate lookup, README, known limitations | Repo is clean and documented. |
| Sun 13:00 to 13:45 | Feature freeze. Record the fallback demo video, finish the pitch deck | Video and deck exist. |
| Sun 14:00 | Submit |  |

### If time runs short, cut in this order

1. Tavily nameplate lookup, then Tavily source links (the pipeline works without both).
2. Gradium text to speech for test audio (keep speech to text, it is the fourth partner).
3. Gemini live camera hints (keep the overlay plus local brightness and blur checks).
4. The dashboard page (show a ClickHouse query result instead).
5. SMS text replies (keep the upload link).

Never cut: evidence on every answer, the conflict and missing statuses, the asbestos and meter cabinet flags, and one working fix. Those are what the judges say they look for.

## 12. Open choices for you

These are the decisions I could not make for you. Each has a recommendation, and the build can start on the recommended option while you think.

| # | Choice | Options | Recommendation |
| --- | --- | --- | --- |
| 1 | Language | TypeScript everywhere, or a Python server with a TypeScript app | TypeScript everywhere, unless you are clearly faster in Python. |
| 2 | Where it runs | One deployed server, or your laptop with a tunnel | Deployed on Cloud Run with the hackathon account. The camera, PWA install and Vonage all need a stable HTTPS address. The account is deleted the day after, so record the demo video while it is live. |
| 3 | Homeowner reply channel | SMS with an upload link, or WhatsApp through Vonage where a photo can be sent in the chat | SMS with link. It works on any phone and reuses the guided camera. Check with the Vonage team on site whether WhatsApp is easy to switch on. |
| 4 | Demo phone | Android or iPhone | Android with Chrome, because the flash button likely does not work in iPhone Safari. If you only have an iPhone, the button becomes a "find more light" hint. |
| 5 | Camera hints | One Gemini request per second, or Gemini's live streaming API | One request per second. Much less to build, and good enough for hints. |
| 6 | Database | ClickHouse only, or SQLite for app state plus ClickHouse for analytics | ClickHouse only, using append-only answer versions. |
| 7 | Conflict behaviour | Pre-select the photo's value and keep status *conflict* until a human confirms, or auto-resolve to the photo | Pre-select and keep the conflict visible. It shows the feature in the demo and matches "trust the result". |
| 8 | Confidence threshold | 0.7 below which an item becomes *needs human* | Start at 0.7, tune with the test harness. |
| 9 | Demo visit | Hand-pick an "old house" from the 48 provided photos, or use a fully generated visit | Hand-picked old house for the live demo (old cabinet, fibre cement roof, oil boiler), generated visits for the evals. |
| 10 | Login | None, or a simple PIN | None for the hackathon. Say so under known limitations in the README. |
| 11 | Risk thresholds | The main fuse rating and passage width that trigger a flag | Ask a Reonic expert on site and put the numbers in one config file. |

Things I assumed without asking: the app is in English only, one consultant per visit, and the transcript arrives as a JSON file in Reonic's format (the voice note is the only audio path).
