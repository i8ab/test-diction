import { describe, it, expect } from "vitest";
import { grammarSetLabel } from "./elMoasser";

describe("the name a grammar set shows", () => {
  it("uses the printed grammar topic", () => {
    expect(
      grammarSetLabel([
        { grammar_topic: "Relative Clauses", grammar_heading: "1 Getting Started" },
        { grammar_topic: "Relative Clauses", grammar_heading: "2 Special Cases" },
      ])
    ).toBe("Relative Clauses");
  });

  it("names a page the book prints no topic for by its banner", () => {
    expect(grammarSetLabel([{ grammar_topic: null, grammar_heading: "3 Check Your Understanding" }])).toBe(
      "3 Check Your Understanding"
    );
  });

  it("prints both when a slot holds two topics", () => {
    expect(
      grammarSetLabel([
        { grammar_topic: "Fronting" },
        { grammar_topic: "Adverbs" },
        { grammar_topic: "Fronting" },
      ])
    ).toBe("Fronting · Adverbs");
  });

  it("says nothing rather than inventing a name", () => {
    expect(grammarSetLabel([])).toBe("");
    expect(grammarSetLabel([{ stem: "x" }])).toBe("");
  });
});
