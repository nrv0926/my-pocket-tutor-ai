import { describe, expect, it } from "vitest";
import { MAX_EDGE, shrinkImage, targetSize } from "@/lib/imageShrink";

/**
 * The drawing itself needs a browser. What can be checked here is the
 * arithmetic that decides the size, and the promise that shrinking is never
 * the reason an upload fails.
 */
describe("the size a photo is sent at", () => {
  it("leaves a photo that is already small enough exactly as it is", () => {
    expect(targetSize(1600, 1200)).toEqual({ width: 1600, height: 1200, scaled: false });
    expect(targetSize(MAX_EDGE, 100)).toEqual({ width: MAX_EDGE, height: 100, scaled: false });
  });

  it("brings the long edge down to the most the model reads, keeping the shape", () => {
    // A 12-megapixel phone photo, landscape and portrait.
    expect(targetSize(4032, 3024)).toEqual({ width: 2576, height: 1932, scaled: true });
    expect(targetSize(3024, 4032)).toEqual({ width: 1932, height: 2576, scaled: true });
  });

  it("never enlarges, and never rounds a side away to nothing", () => {
    expect(targetSize(10, 10).scaled).toBe(false);
    expect(targetSize(20000, 3)).toEqual({ width: 2576, height: 1, scaled: true });
  });

  it("has nothing to do with a size that makes no sense", () => {
    expect(targetSize(0, 0).scaled).toBe(false);
    expect(targetSize(Number.NaN, 100).scaled).toBe(false);
  });
});

describe("when shrinking is not possible", () => {
  it("hands back the original file rather than failing", async () => {
    // No canvas, no createImageBitmap: this is what an old browser looks like.
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG_0001.jpg", { type: "image/jpeg" });
    expect(await shrinkImage(photo)).toBe(photo);
  });

  it("does not touch a PDF or a text file", async () => {
    const pdf = new File(["%PDF-1.7"], "report.pdf", { type: "application/pdf" });
    expect(await shrinkImage(pdf)).toBe(pdf);
  });
});
