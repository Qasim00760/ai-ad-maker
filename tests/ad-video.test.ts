import { describe, expect, it } from "vitest";
import { buildArgs, CAPTION_Y, FPS, H, MAX_ZOOM, motionFilter, PRODUCT_BOX, videoLength, W } from "../src/lib/adVideo";

describe("video building", () => {
  it("makes the video as long as the voice plus a short tail", () => {
    expect(videoLength(10)).toBe(11.2);
  });

  it("zooms in, zooms out or pans over exactly the number of frames needed", () => {
    expect(motionFilter("zoom-in", 250)).toBe(`zoompan=z='1+0.120*on/249':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=250:s=${W}x${H}:fps=${FPS}`);
    expect(motionFilter("zoom-out", 250)).toContain("z='1.12-0.120*on/249'");
    expect(motionFilter("pan", 250)).toContain("x='(iw-iw/zoom)*on/249'");
  });

  it("shows each caption only between its start and end, and adds the voice", () => {
    const args = buildArgs({ duration: 10, motion: "zoom-in" }, [
      { start: 1, end: 4, y: 994 },
      { start: 4.1, end: 10, y: 994 },
    ]);
    const graph = args[args.indexOf("-filter_complex") + 1];
    expect(graph).toContain("d=280"); // 11.2 s at 25 fps
    expect(graph).toContain("enable='between(t,1.00,4.00)'");
    expect(graph).toContain("enable='between(t,4.10,9.60)'"); // the last caption makes room for the closing card
    expect(args).toContain("cap1.png");
    expect(args.slice(args.indexOf("-map"), args.indexOf("-map") + 4)).toEqual(["-map", "[out]", "-map", "1:a"]);
    expect(args.at(-1)).toBe("ad.mp4");
  });

  it("skips a caption that the closing card would leave too little time for", () => {
    const graph = buildArgs({ duration: 10, motion: "pan" }, [{ start: 9.4, end: 10, y: 994 }]).join(" ");
    expect(graph).not.toContain("[c0]");
  });

  it("keeps the product clear of the title and the captions even at full zoom", () => {
    const mid = H / 2;
    const zoomed = (y: number) => mid + (y - mid) * MAX_ZOOM;
    expect(zoomed(PRODUCT_BOX.y + PRODUCT_BOX.h) + 20).toBeLessThanOrEqual(CAPTION_Y + 10); // 20 px gap at least
    expect(zoomed(PRODUCT_BOX.y)).toBeGreaterThan(200); // the title ends near y = 200
    expect(CAPTION_Y + 260).toBeLessThan(H); // a three-line caption still fits
  });
});
