import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, readConfigFile } from "./config.ts";

const token = "t".repeat(43);

describe("loadConfig", () => {
  it("uses the production API by default", () => {
    const config = loadConfig({}, { libraryDir: "D:\\Memoria", token });
    expect(config.apiUrl).toBe("https://memoria.kyletranfaglia.top");
  });

  it("lets environment variables override the file", () => {
    const config = loadConfig(
      { MEMORIA_LIBRARY_DIR: "E:\\Other" },
      { libraryDir: "D:\\Memoria", token },
    );
    expect(config.libraryDir).toBe("E:\\Other");
  });

  it("requires a library folder and a token", () => {
    expect(() => loadConfig({}, { token })).toThrow(/libraryDir/);
    expect(() => loadConfig({}, { libraryDir: "D:\\Memoria" })).toThrow(
      /token/,
    );
  });

  it("explains a token that was cut off when pasting", () => {
    expect(() =>
      loadConfig({}, { libraryDir: "D:\\", token: token.slice(0, 20) }),
    ).toThrow(/whole 43-character token/);
  });

  it("ignores the old pollMinutes setting", () => {
    const config = loadConfig(
      {},
      { libraryDir: "D:\\", token, pollMinutes: 5 },
    );
    expect(config).not.toHaveProperty("pollMinutes");
  });

  it("rejects an invalid API URL", () => {
    expect(() =>
      loadConfig(
        { MEMORIA_API_URL: "not a url" },
        { libraryDir: "D:\\", token },
      ),
    ).toThrow();
  });
});

describe("readConfigFile", () => {
  it("accepts a file saved with a UTF-8 byte-order mark", async () => {
    const dir = await mkdtemp(join(tmpdir(), "memoria-config-"));
    try {
      const path = join(dir, "config.json");
      await writeFile(path, `\uFEFF${JSON.stringify({ libraryDir: "D:\\" })}`);
      expect(readConfigFile(path)).toEqual({ libraryDir: "D:\\" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns nothing for a missing file", () => {
    expect(readConfigFile(join(tmpdir(), "memoria-missing.json"))).toEqual({});
  });
});
