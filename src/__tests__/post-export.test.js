// post-export.js runs on require, so each test loads a fresh copy with generateSitemap stubbed.
const runPostExport = async (generateSitemap) => {
  jest.isolateModules(() => {
    jest.doMock("../../generate-sitemap", () => ({ generateSitemap }));
    require("../../post-export");
  });
  // let the script's promise chain settle
  await new Promise((resolve) => setImmediate(resolve));
};

describe("post-export", () => {
  const originalNet = process.env.NET;

  // eslint-disable-next-line jest/no-hooks
  afterEach(() => {
    if (originalNet === undefined) delete process.env.NET;
    else process.env.NET = originalNet;
    process.exitCode = undefined;
  });

  it.each([
    ["mainnet", "https://opencerts.io"],
    ["sepolia", "https://dev.opencerts.io"],
    [undefined, "https://rinkeby.opencerts.io"],
  ])("generates the sitemap for NET=%s at %s", async (net, url) => {
    if (net === undefined) delete process.env.NET;
    else process.env.NET = net;
    const generateSitemap = jest.fn().mockResolvedValue(undefined);

    await runPostExport(generateSitemap);

    expect(generateSitemap).toHaveBeenCalledWith(url, "./out/static/");
    expect(process.exitCode).toBeUndefined();
  });

  it("logs and sets a failing exit code when the sitemap cannot be written", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new Error("disk full");

    await runPostExport(jest.fn().mockRejectedValue(error));

    expect(consoleError).toHaveBeenCalledWith("Failed to generate sitemap:", error);
    expect(process.exitCode).toBe(1);
    consoleError.mockRestore();
  });
});
