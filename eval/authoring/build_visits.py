#!/usr/bin/env python3
"""
Builds the test visits 06 and later from the short specs in eval/authoring/specs/.

A spec names checklist items by their title and transcript lines by a label, which is much easier to write and
to review than item ids and segment numbers. This script turns a spec into the same four things every visit
folder holds: photos/, transcript.json, expected.json and visit.json. The results are committed, so nobody
needs to run this to use the eval. Run it again only after changing a spec.

    python3 eval/authoring/build_visits.py [visit-06 ...]      needs Pillow, makes no network calls

Photos come from three places, all local:
  - Reonic's example photos  (REONIC_PHOTOS=/path/to/"Hackathon Images", short code like "jqbxgm")
  - eval/generated/*.jpg     (made once by eval/generate-images.ts)
  - a local effect on one of those: blur, dark, glare, crop (subject cut off), dup (near-duplicate copy)

What a spec leaves out is filled in by rule:
  - Signatures are needs_human
  - items a show/hide rule hides (given the expected answers) are hidden
  - Radio, Checkbox and Freetext items the spec does not mention are missing, except the SOFT titles below,
    which have no single right answer and go to notScored
  - photo slots the spec does not mention are missing and must stay empty
"""
import glob
import importlib.util
import json
import os
import random
import re
import sys

from PIL import Image, ImageEnhance, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
EVAL = os.path.dirname(HERE)
REONIC = os.environ.get("REONIC_PHOTOS", "")
ANSWERABLE = {"Radio", "Checkbox", "Freetext", "Image", "Signature"}
SOFT = {
    "Other customer wishes",
    "More information about the building",
    "More information about the hot water",
    "Anything else noticeable",
    "More information about the outdoor area",
    "Photo quality check",
    "Meter cabinet replacement",
    "Meters need merging?",
    "Meter change needed?",
    "Apply for a meter?",
    "Meter location",
    "Meter number",
    "If meters are merged: both meter numbers",
}
CONVENTIONS = (
    "Statuses: filled | missing | conflict | needs_human | hidden. A status given as a list means any of them is right. "
    "Transcript segments are 0-based indexes into transcript.json segments[]. Items listed under notScored have no fixed right answer."
)


def flatten(checklist):
    for block in checklist["blocks"]:
        for segment in block["segments"]:
            for item in segment["items"]:
                yield block, segment, item


def visibility(checklist, filled):
    visible = {}

    def holds(rule):
        if not rule:
            return True
        c = rule["condition"]
        is_filled = visible.get(c["itemId"], False) and c["partId"] in filled
        ok = is_filled == c["filled"]
        return ok if rule["action"] == "show" else not ok

    for block in checklist["blocks"]:
        bv = holds(block.get("conditionalAction"))
        for segment in block["segments"]:
            sv = bv and holds(segment.get("conditionalAction"))
            for item in segment["items"]:
                visible[item["id"]] = sv and holds(item.get("conditionalAction"))
    return visible


def parse_transcript(text):
    segments, labels, t = [], {}, 3.0
    for raw in text.strip().splitlines():
        raw = raw.strip()
        if not raw:
            continue
        m = re.match(r"^(\d+)(?:\s+@([\w-]+))?:\s*(.+)$", raw)
        if not m:
            raise SystemExit(f"bad transcript line: {raw[:80]}")
        speaker, label, body = m.groups()
        if label:
            if label in labels:
                raise SystemExit(f"label used twice: {label}")
            labels[label] = len(segments)
        segments.append({"timeSeconds": round(t, 2), "speaker": f"Speaker {speaker}", "text": body})
        t += len(body) / 14 + 1.1
    return segments, labels


def source_image(src):
    if src.startswith("hard/"):
        # one of the 80 generated hard photos (eval/hard-photos, made with an image model on 28 Nov 2026)
        return Image.open(os.path.join(EVAL, "hard-photos", "photos", src[5:] + ".jpg")).convert("RGB"), "generated-hard", None
    if src.startswith("visit/"):
        # a photo that is already in another visit folder, so the 48 originals are not needed to build
        visit, name = src[6:].split("/")
        return Image.open(os.path.join(EVAL, "visits", visit, "photos", name)).convert("RGB"), "reused", None
    if src.startswith("generated/"):
        return Image.open(os.path.join(EVAL, src + ".jpg")).convert("RGB"), "gemini", None
    matches = glob.glob(os.path.join(REONIC, f"Gemini_Generated_Image_{src}*.jpeg")) if REONIC else []
    if len(matches) != 1:
        raise SystemExit(f"Reonic photo {src} not found. Set REONIC_PHOTOS to the folder with the 48 example photos.")
    return Image.open(matches[0]).convert("RGB"), "reonic", os.path.basename(matches[0])


def apply_effect(image, fx, seed):
    rng = random.Random(seed)
    if fx == "blur":
        # camera shake: a long horizontal smear plus defocus, so no text survives
        w, h = image.size
        smear = image.resize((w // 26, h), Image.BILINEAR).resize((w, h), Image.BILINEAR)
        return smear.filter(ImageFilter.GaussianBlur(11))
    if fx == "dark":
        dark = ImageEnhance.Brightness(image).enhance(0.07)
        noise = Image.effect_noise(dark.size, 9).convert("RGB")
        return Image.blend(dark, noise, 0.06)
    if fx == "crop":
        # the subject is cut off: keep only the left 42 % of the frame
        w, h = image.size
        return image.crop((0, 0, int(w * 0.42), h))
    if fx == "dup":
        # second shot of the same thing: a hair tighter, slightly different exposure
        w, h = image.size
        dx, dy = int(w * 0.012), int(h * 0.012)
        return ImageEnhance.Brightness(image.crop((dx, dy, w - dx, h - dy)).resize((w, h), Image.LANCZOS)).enhance(1.0 + rng.uniform(0.01, 0.03))
    if fx == "screen":
        # the generated carport came out as a photo of a phone showing the carport: keep only the picture on it
        w, h = image.size
        return image.crop((int(w * 0.145), int(h * 0.09), int(w * 0.835), int(h * 0.97)))
    if fx == "glare":
        # flash reflection: a white bloom over the upper middle, where the printed rating is
        from PIL import ImageDraw

        w, h = image.size
        bloom = Image.new("L", (w, h), 0)
        draw = ImageDraw.Draw(bloom)
        cx, cy, r = int(w * 0.5), int(h * 0.36), int(h * 0.55)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
        bloom = bloom.filter(ImageFilter.GaussianBlur(h * 0.12))
        return Image.composite(Image.new("RGB", (w, h), (255, 255, 255)), image, bloom)
    if fx is None:
        return image
    raise SystemExit(f"unknown effect {fx}")


def build(spec):
    vid = spec["id"]
    out = os.path.join(EVAL, "visits", vid)
    os.makedirs(os.path.join(out, "photos"), exist_ok=True)
    checklist_rel = f"../../checklists/{spec['checklist']}.en.json"
    checklist = json.load(open(os.path.join(EVAL, "checklists", f"{spec['checklist']}.en.json")))
    segments, labels = parse_transcript(spec["transcript"])

    def evidence(ev):
        if not ev:
            return None
        e = {}
        if ev.get("photos"):
            e["photos"] = list(ev["photos"])
        if ev.get("segs"):
            idx = [labels[s] if isinstance(s, str) else s for s in ev["segs"]]
            e["segments"] = idx
            e["quotes"] = [segments[i]["text"] for i in idx]
        return e or None

    # photos
    photo_meta = []
    for old in glob.glob(os.path.join(out, "photos", "*")):
        os.remove(old)
    for p in spec["photos"]:
        image, origin, original = source_image(p["src"])
        image = apply_effect(image, p.get("fx"), p["file"])
        image.save(os.path.join(out, "photos", p["file"]), quality=85)
        entry = {"file": p["file"], "origin": origin + (f"+local {p['fx']}" if p.get("fx") else "")}
        if original:
            entry["originalFile"] = original
        else:
            entry["generatedFile"] = p["src"] + ".jpg"
        entry["shows"] = p["shows"]
        entry["quality"] = p.get("quality", "ok")
        photo_meta.append(entry)
    files = {p["file"] for p in spec["photos"]}

    by_title, part_titles = {}, {}
    for _b, _s, item in flatten(checklist):
        if item["type"] in ANSWERABLE:
            by_title.setdefault(item.get("title", ""), []).append(item)
            if item["type"] == "Image":
                for part in item.get("parts", []):
                    part_titles.setdefault(part.get("title", ""), []).append((item, part))
    for title in spec.get("items", {}):
        if title not in by_title:
            raise SystemExit(f"{vid}: no item titled {title!r}")
    for title in spec.get("slots", {}):
        if title not in part_titles:
            raise SystemExit(f"{vid}: no photo slot titled {title!r}")

    def part_id(item, text):
        hits = [p for p in item.get("parts", []) if (p.get("text") or p.get("title")) == text]
        if len(hits) != 1:
            raise SystemExit(f"{vid}: item {item['title']!r} has no option {text!r}")
        return hits[0]["id"]

    # first pass: which parts are ticked, to work out what the rules hide
    filled = set()
    for title, s in spec.get("items", {}).items():
        statuses = s["status"] if isinstance(s.get("status"), list) else [s.get("status")]
        if "missing" in statuses or s.get("value") is None:
            continue
        for item in by_title[title]:
            for text in s["value"] if isinstance(s["value"], list) else [s["value"]]:
                filled.add(part_id(item, text))
    visible = visibility(checklist, filled)

    items, not_scored = {}, []
    hidden_case = spec.get("hiddenCase")
    for _b, _s, item in flatten(checklist):
        if item["type"] not in ANSWERABLE:
            continue
        title, kind = item.get("title", ""), item["type"]
        s = spec.get("items", {}).get(title)
        if not visible[item["id"]]:
            if s and len(by_title[title]) == 1:
                raise SystemExit(f"{vid}: {title!r} is given in the spec but a rule hides it")
            exp = {"type": kind, "title": title, "status": "hidden"}
            if kind == "Image":
                exp["parts"] = {}
                for p in item.get("parts", []):
                    if spec.get("slots", {}).get(p.get("title", "")) and len(part_titles[p["title"]]) == 1:
                        raise SystemExit(f"{vid}: slot {p['title']!r} is given in the spec but a rule hides it")
                    exp["parts"][p["id"]] = {"title": p.get("title", ""), "status": "hidden", "photos": [], "alsoOk": []}
            case = spec.get("hiddenCases", {}).get(title, hidden_case)
            if case:
                exp["case"] = case
            items[item["id"]] = exp
            continue
        if kind == "Signature":
            items[item["id"]] = {"type": kind, "title": title, "status": "needs_human", "note": "Signatures are never filled by the pipeline."}
            continue
        if kind == "Image":
            exp = {"type": kind, "title": title, "parts": {}}
            for p in item.get("parts", []):
                slot = spec.get("slots", {}).get(p.get("title", ""), {"status": "missing"})
                part = {"title": p.get("title", "")}
                if slot.get("status"):
                    part["status"] = slot["status"]
                part["photos"] = list(slot.get("photos", []))
                part["alsoOk"] = list(slot.get("alsoOk", []))
                if slot.get("anyOf"):
                    part["anyOf"] = list(slot["anyOf"])
                for f in part["photos"] + part["alsoOk"] + part.get("anyOf", []):
                    if f not in files:
                        raise SystemExit(f"{vid}: slot {p['title']!r} names unknown photo {f}")
                exp["parts"][p["id"]] = part
                if slot.get("case"):
                    exp["case"] = slot["case"]
                if slot.get("ev"):
                    exp["evidence"] = evidence(slot["ev"])
                if slot.get("note"):
                    exp["note"] = slot["note"]
            items[item["id"]] = exp
            continue
        if s is None:
            if title in SOFT or title in spec.get("notScored", []):
                not_scored.append({"itemId": item["id"], "title": title})
            else:
                items[item["id"]] = {"type": kind, "title": title, "status": "missing"}
            continue
        exp = {"type": kind, "title": title}
        if s.get("status"):
            exp["status"] = s["status"]
        if s.get("case"):
            exp["case"] = s["case"]
        if s.get("note"):
            exp["note"] = s["note"]
        ev = evidence(s.get("ev"))
        if ev:
            exp["evidence"] = ev
        if s.get("value") is not None:
            if kind == "Radio":
                exp["value"] = {"partId": part_id(item, s["value"]), "text": s["value"]}
            elif kind == "Checkbox":
                exp["value"] = {"partIds": [part_id(item, t) for t in s["value"]], "texts": list(s["value"])}
        if s.get("accept"):
            exp["acceptPartIds"] = [part_id(item, t) for t in s["accept"]]
        if s.get("include"):
            exp["mustInclude"] = [{"partId": part_id(item, t), "text": t} for t in s["include"]]
        if s.get("exclude"):
            exp["mustExclude"] = [{"partId": part_id(item, t), "text": t} for t in s["exclude"]]
        if s.get("facts"):
            exp["keyFacts"] = s["facts"]
        items[item["id"]] = exp

    def flag(f):
        e = {"ruleId": f["rule"], "level": f["level"]}
        ev = evidence(f.get("ev"))
        if ev:
            e["evidence"] = ev
        if f.get("case"):
            e["case"] = f["case"]
        return e

    flags = spec.get("flags", {})
    expected = {
        "visitId": vid,
        "checklist": checklist_rel,
        "conventions": CONVENTIONS,
        "items": items,
        "flags": {
            "required": [flag(f) for f in flags.get("required", [])],
            "optional": list(flags.get("optional", [])),
            "forbidden": [{"ruleId": r, **({"case": c} if c else {})} for r, c in flags.get("forbidden", [])],
        },
    }
    kc = spec.get("keyConflicts")
    if kc:
        required = []
        for c in kc.get("required", []):
            e = {"key": c["key"]}
            if c.get("preferred"):
                e["preferred"] = c["preferred"]
            ev = evidence(c.get("ev"))
            if ev:
                e["evidence"] = ev
            if c.get("case"):
                e["case"] = c["case"]
            required.append(e)
        expected["keyConflicts"] = {"required": required, "forbidden": [{"key": k, **({"case": c} if c else {})} for k, c in kc.get("forbidden", [])]}
    expected["unsortedPhotos"] = list(spec.get("unsorted", []))
    expected["unsortedCase"] = spec.get("unsortedCase")
    expected["badPhotos"] = [{"file": f, "problem": problem, **({"case": c} if c else {})} for f, problem, c in spec.get("bad", [])]
    expected["notScored"] = not_scored

    meta = {
        "visitId": vid,
        "title": spec["title"],
        "profile": spec["profile"],
        "checklist": checklist_rel,
        "photosDir": "./photos",
        "transcript": "./transcript.json",
        "language": spec.get("language", "en"),
        "speakerRoles": spec["speakers"],
        "plantedCases": [{"id": k, "description": v} for k, v in spec["cases"].items()],
        "photos": photo_meta,
    }
    if spec.get("emptyIsNearlyRight"):
        meta["emptyIsNearlyRight"] = True

    def dump(name, data):
        with open(os.path.join(out, name), "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2, ensure_ascii=False)
            fh.write("\n")

    dump("transcript.json", {"meetingName": spec.get("meetingName", f"Site visit {vid}"), "segments": segments})
    dump("expected.json", expected)
    dump("visit.json", meta)
    print(f"built {vid}: {len(photo_meta)} photos, {len(segments)} segments, {len(items)} expected items")


def main():
    only = set(sys.argv[1:])
    for path in sorted(glob.glob(os.path.join(HERE, "specs", "visit_*.py"))):
        module_spec = importlib.util.spec_from_file_location(os.path.basename(path)[:-3], path)
        module = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(module)
        if only and module.VISIT["id"] not in only:
            continue
        build(module.VISIT)


if __name__ == "__main__":
    main()
