import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMPORT_OPTIONS,
  albumOf,
  appleDates,
  inTrash,
  parseAppleDate,
  planExport,
  sidecarFor,
  takeoutTakenAt,
} from "./takeout.ts";

describe("sidecarFor", () => {
  it("finds both of Google's naming styles", () => {
    expect(sidecarFor("IMG_1234.JPG", ["IMG_1234.JPG.json"])).toBe(
      "IMG_1234.JPG.json",
    );
    expect(
      sidecarFor("IMG_1234.HEIC", ["IMG_1234.HEIC.supplemental-metadata.json"]),
    ).toBe("IMG_1234.HEIC.supplemental-metadata.json");
    // Older exports dropped the extension.
    expect(sidecarFor("IMG_1234.JPG", ["IMG_1234.json"])).toBe("IMG_1234.json");
  });

  it("matches names Google cut short", () => {
    const name = "PXL_20190704_101010123.PORTRAIT-01.COVER.jpg";
    expect(
      sidecarFor(name, [
        "PXL_20190704_101010123.PORTRAIT-01.COVER.jpg.supple.json",
      ]),
    ).toBe("PXL_20190704_101010123.PORTRAIT-01.COVER.jpg.supple.json");
    expect(
      sidecarFor("a_very_long_file_name_from_a_camera_app_2019.jpg", [
        "a_very_long_file_name_from_a_camera_app_2.json",
      ]),
    ).toBe("a_very_long_file_name_from_a_camera_app_2.json");
  });

  it("pairs duplicate names, whose (1) moves after the extension", () => {
    const jsons = ["IMG_1234.JPG.json", "IMG_1234.JPG(1).json"];
    expect(sidecarFor("IMG_1234(1).JPG", jsons)).toBe("IMG_1234.JPG(1).json");
    expect(sidecarFor("IMG_1234.JPG", jsons)).toBe("IMG_1234.JPG.json");
  });

  it("gives an edited copy its original's details", () => {
    expect(sidecarFor("IMG_1234-edited.JPG", ["IMG_1234.JPG.json"])).toBe(
      "IMG_1234.JPG.json",
    );
  });

  it("doesn't match a different photo with a similar name", () => {
    expect(sidecarFor("IMG_12.JPG", ["IMG_1.JPG.json", "metadata.json"])).toBe(
      null,
    );
  });
});

describe("planExport", () => {
  const root = "Memoria_Import/Takeout/Google Photos";
  const paths = [
    `${root}/Photos from 2019/IMG_1.HEIC`,
    `${root}/Photos from 2019/IMG_1.HEIC.supplemental-metadata.json`,
    `${root}/Photos from 2019/IMG_1.MP4`,
    `${root}/Photos from 2019/IMG_2.JPG`,
    `${root}/Photos from 2019/IMG_2-edited.JPG`,
    `${root}/Photos from 2019/clip.mp4`,
    `${root}/Beach 2019/IMG_2.JPG`,
    `${root}/Beach 2019/metadata.json`,
    `${root}/Trash/IMG_9.JPG`,
    `${root}/print-subscriptions.json`,
    `Memoria_Import/archive_browser.html`,
    `Memoria_Import/iCloud Photos/Photo Details.csv`,
  ];

  it("leaves out edited copies, Live Photo videos and the trash by default", () => {
    const plan = planExport(paths, DEFAULT_IMPORT_OPTIONS);
    expect(plan.media).toEqual([
      { path: `${root}/Photos from 2019/IMG_1.HEIC`, album: null },
      { path: `${root}/Photos from 2019/IMG_2.JPG`, album: null },
      { path: `${root}/Photos from 2019/clip.mp4`, album: null },
      { path: `${root}/Beach 2019/IMG_2.JPG`, album: "Beach 2019" },
    ]);
    expect(plan.leftOut).toEqual({
      edited: 1,
      livePhotoVideos: 1,
      trash: 1,
      other: 1,
    });
    expect(plan.sidecars.get(`${root}/Photos from 2019/IMG_1.HEIC`)).toBe(
      `${root}/Photos from 2019/IMG_1.HEIC.supplemental-metadata.json`,
    );
    expect(plan.detailFiles).toEqual([
      "Memoria_Import/iCloud Photos/Photo Details.csv",
    ]);
  });

  it("keeps them all when asked to", () => {
    const plan = planExport(paths, {
      skipEdited: false,
      skipLivePhotoVideos: false,
      makeAlbums: false,
    });
    expect(plan.media).toHaveLength(6);
    expect(plan.media.every((m) => m.album === null)).toBe(true);
    expect(plan.leftOut.trash).toBe(1);
  });
});

describe("albumOf and inTrash", () => {
  it("names albums after their folder, but not catch-all folders", () => {
    expect(albumOf("Import/Takeout/Google Photos/Grandma's 90th/a.jpg")).toBe(
      "Grandma's 90th",
    );
    expect(albumOf("Import/Takeout/Google Photos/Photos from 2020/a.jpg")).toBe(
      null,
    );
    expect(albumOf("Import/iCloud Photos Part 1 of 3/a.jpg")).toBe(null);
    expect(albumOf("Import/a.jpg")).toBe(null);
  });

  it("spots Google's trash", () => {
    expect(inTrash("Import/Takeout/Google Photos/Trash/a.jpg")).toBe(true);
    expect(inTrash("Import/Takeout/Google Photos/Trashy album/a.jpg")).toBe(
      false,
    );
  });
});

describe("dates", () => {
  it("reads Takeout's photoTakenTime", () => {
    expect(
      takeoutTakenAt('{"photoTakenTime":{"timestamp":"1562234410"}}'),
    ).toBe(1562234410000);
    expect(takeoutTakenAt('{"photoTakenTime":{"timestamp":"0"}}')).toBe(null);
    expect(takeoutTakenAt("not json")).toBe(null);
  });

  it("reads iCloud's dates", () => {
    expect(parseAppleDate("Saturday June 15,2019 3:45 PM GMT")).toBe(
      Date.UTC(2019, 5, 15, 15, 45),
    );
    expect(parseAppleDate("Tuesday January 1,2019 12:05 AM GMT")).toBe(
      Date.UTC(2019, 0, 1, 0, 5),
    );
    expect(parseAppleDate("whenever")).toBe(null);
  });

  it("reads iCloud's Photo Details CSV, with the comma in its dates", () => {
    const csv = [
      "imgName,fileChecksum,favorite,hidden,deleted,originalCreationDate,viewCount,importDate",
      "IMG_0001.HEIC,abc=,no,no,no,Saturday June 15,2019 3:45 PM GMT,3,Sunday June 16,2019 1:00 AM GMT",
      'IMG_0002.JPG,def=,yes,no,no,"Monday July 1,2019 9:00 AM GMT",0,',
    ].join("\n");
    const dates = appleDates(csv);
    expect(dates.get("img_0001.heic")).toBe(Date.UTC(2019, 5, 15, 15, 45));
    expect(dates.get("img_0002.jpg")).toBe(Date.UTC(2019, 6, 1, 9, 0));
  });
});
