import { describe, expect, it } from "vitest";
import { decode } from "@cf-wasm/png";
import { renderPreview } from "../src/preview";
import { tinyPdf } from "./fixtures";

describe("poster preview", () => {
  it("renders the first page to a PNG", async () => {
    const png = await renderPreview(tinyPdf());
    expect(png).toBeTruthy();
    const img = decode(png!);
    expect([img.width, img.height]).toEqual([1200, 600]);
    const px = (x: number, y: number) => Array.from(img.image.slice((y * img.width + x) * 3, (y * img.width + x) * 3 + 3));
    expect(px(10, 590)).toEqual([255, 0, 0]);
    expect(px(1100, 100)).toEqual([255, 255, 255]);
  });

  it("returns null for a broken PDF", async () => {
    expect(await renderPreview(new TextEncoder().encode("%PDF-1.4 nope"))).toBeNull();
  });
});
