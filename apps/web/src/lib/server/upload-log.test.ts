import { describe, expect, it } from "vitest";
import {
  dayStart,
  formatSize,
  logHref,
  parseLogQuery,
  toCsv,
  typeLabel,
  uploadHref,
} from "./upload-log.ts";

const parse = (search: string) => parseLogQuery(new URLSearchParams(search));

describe("parseLogQuery", () => {
  it("starts with the newest uploads", () => {
    expect(parse("")).toEqual({
      q: "",
      kind: null,
      person: null,
      status: null,
      from: null,
      to: null,
      sort: "uploaded",
      dir: "desc",
      page: 1,
    });
  });

  it("reads every filter", () => {
    expect(
      parse(
        "q=+IMG_1+&kind=video&person=abc&status=home&from=2026-12-01&to=2026-12-16&sort=size&dir=asc&page=3",
      ),
    ).toEqual({
      q: "IMG_1",
      kind: "video",
      person: "abc",
      status: "home",
      from: "2026-12-01",
      to: "2026-12-16",
      sort: "size",
      dir: "asc",
      page: 3,
    });
  });

  it("sorts each column its usual way unless told", () => {
    expect(parse("sort=name").dir).toBe("asc");
    expect(parse("sort=size").dir).toBe("desc");
  });

  it("puts dates the right way round", () => {
    const query = parse("from=2026-12-16&to=2026-12-01");
    expect([query.from, query.to]).toEqual(["2026-12-01", "2026-12-16"]);
  });

  it("leaves out what makes no sense", () => {
    expect(
      parse(
        "kind=cat&person=a%20b&status=pending&from=2026-02-30&to=x&sort=toString&dir=up&page=-2",
      ),
    ).toEqual(parse(""));
  });
});

describe("logHref", () => {
  it("leaves out defaults", () => {
    expect(logHref(parse(""))).toBe("/admin/uploads");
    expect(logHref(parse("kind=photo"), "/uploads")).toBe(
      "/uploads?kind=photo",
    );
  });
  it("round-trips", () => {
    const query = parse(
      "q=a%26b&status=deleted&from=2026-12-01&sort=name&dir=desc&page=2",
    );
    expect(parse(logHref(query).split("?")[1]!)).toEqual(query);
  });
});

describe("dayStart", () => {
  const iso = (day: string, plus?: number) =>
    new Date(dayStart(day, plus)).toISOString();
  it("is midnight in New York, winter and summer", () => {
    expect(iso("2026-12-16")).toBe("2026-12-16T05:00:00.000Z");
    expect(iso("2026-07-04")).toBe("2026-07-04T04:00:00.000Z");
  });
  it("is right on and after the days the clocks change", () => {
    expect(iso("2026-03-08")).toBe("2026-03-08T05:00:00.000Z");
    expect(iso("2026-03-08", 1)).toBe("2026-03-09T04:00:00.000Z");
    expect(iso("2026-11-01")).toBe("2026-11-01T04:00:00.000Z");
    expect(iso("2026-11-01", 1)).toBe("2026-11-02T05:00:00.000Z");
  });
});

describe("toCsv", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(
      toCsv([
        ["a", 'b,"c"'],
        ["d", ""],
      ]),
    ).toBe('\uFEFFa,"b,""c"""\r\nd,\r\n');
  });
  it("never lets a file name run as a formula", () => {
    expect(toCsv([["=1+1"]])).toBe("\uFEFF'=1+1\r\n");
    expect(toCsv([["-2,3"]])).toBe('\uFEFF"\'-2,3"\r\n');
  });
});

describe("labels", () => {
  it("names file types", () => {
    expect(typeLabel("image/jpeg")).toBe("JPEG");
    expect(typeLabel("video/quicktime")).toBe("MOV");
    expect(typeLabel("image/x-adobe-dng")).toBe("DNG");
  });
  it("writes sizes", () => {
    expect(formatSize(200)).toBe("1 KB");
    expect(formatSize(3.25 * 1024 ** 2)).toBe("3.3 MB");
    expect(formatSize(1.25 * 1024 ** 3)).toBe("1.25 GB");
  });
  it("links deleted photos to Recently deleted", () => {
    expect(uploadHref({ id: "x", status: "deleted" })).toBe("/trash");
    expect(uploadHref({ id: "x", status: "home" })).toBe("/?photo=x");
  });
});
