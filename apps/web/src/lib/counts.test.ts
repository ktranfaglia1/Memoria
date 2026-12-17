import { describe, expect, it } from "vitest";
import { countItems, countMedia, nameItems, theseItems } from "./counts.ts";

describe("countMedia", () => {
  it("names photos and videos for what they are", () => {
    expect(countMedia(1, 0)).toBe("1 photo");
    expect(countMedia(0, 1)).toBe("1 video");
    expect(countMedia(0, 3)).toBe("3 videos");
    expect(countMedia(1200, 1)).toBe("1,200 photos and 1 video");
    expect(countMedia(0, 0)).toBe("0 photos");
  });
});

describe("items", () => {
  const photo = { contentType: "image/jpeg" };
  const video = { contentType: "video/quicktime" };

  it("names one by what it is, and several by how many of each", () => {
    expect(theseItems([video])).toBe("this video");
    expect(nameItems([photo])).toBe("Photo");
    expect(nameItems([video])).toBe("Video");
    expect(theseItems([video, video])).toBe("2 videos");
    expect(countItems([photo, video, photo])).toBe("2 photos and 1 video");
  });
});
