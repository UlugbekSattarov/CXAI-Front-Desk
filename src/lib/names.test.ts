import { describe, expect, it } from "vitest";
import { compareId, editDistance, licenceName, nameAppearsIn, nameParts } from "./names";

describe("names", () => {
  it("ignores case, accents, apostrophes and hyphens", () => {
    expect(nameParts("  Zoë O'Brien-Smith ")).toEqual(["ZOE", "OBRIEN", "SMITH"]);
    expect(nameAppearsIn("zoe obrien-smith", nameParts("SMITH ZOË"))).toBe(true);
  });
  it("counts edits", () => {
    expect(editDistance("SMITH", "SMYTHE")).toBe(2);
    expect(editDistance("", "AB")).toBe(2);
  });
  it.each([
    ["Jane Smith", "SMITH JANE MARIE", true],
    ["Jane Marie Smith", "JANE SMITH", true],
    ["Jonathon Smith", "JONATHAN SMITH", true], // one letter off in a long word
    ["Jane Smith", "JOHN SMITH", false],
    ["Ann Lee", "ANA LEE", false], // short words must be exact
    ["Mike Smith", "MICHAEL SMITH", false],
    ["John John", "JOHN SMITH", false],
    ["Jane", "JANE SMITH", false],
  ])("%s on an ID saying %s: %s", (typed, id, ok) => {
    expect(nameAppearsIn(typed, nameParts(id))).toBe(ok);
  });
});

describe("comparing with the ID", () => {
  it("lets a barcode say yes or no", () => {
    expect(compareId("Jane Smith", { barcodeName: "JANE SMITH", words: [] }).check).toBe("match");
    expect(compareId("Bob Jones", { barcodeName: "JANE SMITH", words: [] })).toEqual({ check: "mismatch", name: "JANE SMITH" });
  });
  it("never calls a mismatch from a photo alone", () => {
    expect(compareId("Jane Smith", { barcodeName: null, words: ["ONTARIO", "SMITH", "JANE"] }).check).toBe("match");
    expect(compareId("Bob Jones", { barcodeName: null, words: ["ONTARIO", "SMITH", "JANE"] })).toEqual({ check: "unreadable", name: "" });
    expect(compareId("Bob Jones", null).check).toBe("unreadable");
  });
});

const LICENCE =
  "@\n\x1e\rANSI 636012080002DL00410234ON02750010DLDCSSMITH\nDDEN\nDACJANE\nDDFN\nDADMARIE\nDDGN\nDCAG\nDBB19900102\nDAQS1234-56789-00102\nDCFXX1234567\r";

describe("licence barcodes", () => {
  it("reads only the name", () => {
    expect(licenceName(LICENCE)).toBe("JANE MARIE SMITH");
  });
  it("reads older layouts", () => {
    expect(licenceName("@\nANSI 6360\nDCSSMITH\nDCTJANE,MARIE\n")).toBe("JANE MARIE SMITH");
    expect(licenceName("@\nAAMVA6360\nDAASMITH,JANE,MARIE\n")).toBe("JANE MARIE SMITH");
  });
  it("skips placeholders and other barcodes", () => {
    expect(licenceName("@\nANSI 6360\nDCSSMITH\nDACJANE\nDADNONE\n")).toBe("JANE SMITH");
    expect(licenceName("parcel 1234 DCSSMITH")).toBeNull();
  });
});
