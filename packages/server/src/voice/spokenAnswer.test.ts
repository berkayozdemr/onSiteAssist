import { describe, expect, it } from "vitest";
import { optionsNamed } from "./spokenAnswer";

describe("optionsNamed: matching spoken words to options without a model", () => {
  it("finds an option by its own wording, whatever the case and punctuation", () => {
    expect(optionsNamed(["Gas", "Oil", "Heat pump"], "it's a heat pump")).toEqual([2]);
    expect(optionsNamed(["Single-family house", "Apartment"], "single family house")).toEqual([0]);
  });

  it("does not count a short option inside a longer spoken one", () => {
    expect(optionsNamed(["Oil", "Oil and gas"], "oil and gas")).toEqual([1]);
    expect(optionsNamed(["No", "No, but planned"], "no but planned")).toEqual([1]);
  });

  it("maps yes and no words to a Yes or No option, and refuses mixed signals", () => {
    expect(optionsNamed(["Yes", "No"], "yeah they do")).toEqual([0]);
    expect(optionsNamed(["Yes", "No"], "nope")).toEqual([1]);
    expect(optionsNamed(["Yes", "No"], "yes no I am not sure")).toEqual([0, 1]);
    expect(optionsNamed(["Under 5 m", "5 to 10 m"], "yes")).toEqual([]);
    expect(optionsNamed(["Gas", "Oil"], "something else")).toEqual([]);
  });

  it("does not match part of a word", () => {
    expect(optionsNamed(["Oil", "Gas"], "boiler in the basement")).toEqual([]);
  });
});
