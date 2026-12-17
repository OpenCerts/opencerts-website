/**
 * @jest-environment node
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { generateSitemap } = require("../../generate-sitemap");

const DOMAIN = "https://opencerts.io";

describe("generateSitemap", () => {
  let targetFolder;

  // eslint-disable-next-line jest/no-hooks
  beforeEach(() => {
    targetFolder = fs.mkdtempSync(path.join(os.tmpdir(), "sitemap-"));
  });

  // eslint-disable-next-line jest/no-hooks
  afterEach(() => {
    fs.rmSync(targetFolder, { recursive: true, force: true });
  });

  const readSitemap = () => fs.readFileSync(path.join(targetFolder, "sitemap.xml"), "utf8");

  it("rejects a missing domain", async () => {
    await expect(generateSitemap(undefined, targetFolder)).rejects.toThrow("No domain provided!");
  });

  it("rejects a missing target folder", async () => {
    await expect(generateSitemap(DOMAIN, undefined)).rejects.toThrow("No targetFolder provided!");
  });

  it("writes a url entry for every exported page", async () => {
    await generateSitemap(DOMAIN, targetFolder);

    const sitemap = readSitemap();
    expect(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(sitemap.trim().endsWith("</urlset>")).toBe(true);
    const locs = [...sitemap.matchAll(/<loc>(.*)<\/loc>/g)].map(([, loc]) => loc);
    expect(locs).toStrictEqual([
      "https://opencerts.io/",
      "https://opencerts.io/privacy/",
      "https://opencerts.io/terms/",
      "https://opencerts.io/viewer/",
      "https://opencerts.io/faq/",
      "https://opencerts.io/collaborator/",
    ]);
  });

  it("ranks pages by depth and stamps them with an ISO date", async () => {
    await generateSitemap(DOMAIN, targetFolder);

    const sitemap = readSitemap();
    expect(sitemap).toContain("<loc>https://opencerts.io/</loc>\n  <lastmod>");
    const priorities = [...sitemap.matchAll(/<priority>(.*)<\/priority>/g)].map(([, priority]) => priority);
    // "/" sits at depth 0, every other page at depth 1
    expect(priorities).toStrictEqual(["1.00", "0.90", "0.90", "0.90", "0.90", "0.90"]);
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0:00<\/lastmod>/);
  });
});
