import { captureException } from "@sentry/nextjs";
import { OAFailoverProvider } from "./failover-provider";

jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));

const URLS = [{ url: "https://one.example" }, { url: "https://two.example" }, { url: "https://three.example" }];

const urlsOf = (provider: OAFailoverProvider): string[] => provider.failoverProviders.map((p) => p.connection.url);

type Outcome = { ok: unknown } | { fail: unknown };
const ok = (value: unknown): Outcome => ({ ok: value });
const fail = (reason: unknown): Outcome => ({ fail: reason });

/** Replaces each backend's perform with a stub that settles with the given outcome. */
const stubBackends = (provider: OAFailoverProvider, outcomes: Outcome[]): jest.Mock[] =>
  provider.failoverProviders.map((backend, i) => {
    const outcome = outcomes[i];
    const perform = jest.fn(() => ("ok" in outcome ? Promise.resolve(outcome.ok) : Promise.reject(outcome.fail)));
    backend.perform = perform;
    return perform;
  });

describe("oAFailoverProvider", () => {
  // eslint-disable-next-line jest/no-hooks
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("constructor", () => {
    it("keeps the given order when shuffle is off", () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });

      expect(urlsOf(provider)).toStrictEqual(URLS.map(({ url }) => url));
      expect(provider.connection.url).toBe(URLS[0].url);
    });

    it("shuffles a copy by default, leaving the input untouched", () => {
      // With Math.random always 0, Fisher–Yates swaps each slot with index 0: [a,b,c] -> [c,b,a] -> [b,c,a]
      jest.spyOn(Math, "random").mockReturnValue(0);
      const input = [...URLS];

      const provider = new OAFailoverProvider(input, "sepolia");

      expect(urlsOf(provider)).toStrictEqual(["https://two.example", "https://three.example", "https://one.example"]);
      expect(input).toStrictEqual(URLS);
    });

    it("applies the default connection info to every backend", () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });

      provider.failoverProviders.forEach((backend) => {
        expect(backend.connection).toMatchObject(OAFailoverProvider.DEAFULT_CONNECTION_INFO);
      });
    });
  });

  describe("perform", () => {
    it("returns the first backend's answer without trying the others", async () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });
      const [first, second] = stubBackends(provider, [ok("0x1"), ok("0x2"), ok("0x3")]);

      await expect(provider.perform("getBlockNumber", {})).resolves.toBe("0x1");
      expect(first).toHaveBeenCalledWith("getBlockNumber", {});
      expect(second).not.toHaveBeenCalled();
    });

    it("fails over to the next backend when one errors", async () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });
      const [, , third] = stubBackends(provider, [fail(new Error("down")), fail(new Error("rate limited")), ok("0x3")]);

      await expect(provider.perform("call", { transaction: { data: "0xdeadbeef" } })).resolves.toBe("0x3");
      expect(third).toHaveBeenCalledTimes(1);
      expect(captureException).not.toHaveBeenCalled();
    });

    it("reports and rethrows when the last backend fails", async () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });
      const lastError = new Error("all down");
      stubBackends(provider, [fail(new Error("a")), fail(new Error("b")), fail(lastError)]);

      await expect(provider.perform("getBlockNumber", {})).rejects.toBe(lastError);
      expect(captureException).toHaveBeenCalledWith(lastError, {
        tags: { component: "OAFailoverProvider" },
        extra: { rpcMethod: "getBlockNumber", providerIndex: 3, providerCount: 3 },
      });
    });

    it("wraps a non-Error rejection from the last backend before reporting it", async () => {
      const provider = new OAFailoverProvider([URLS[0]], "sepolia", { shuffle: false });
      stubBackends(provider, [fail("plain string failure")]);

      await expect(provider.perform("getBlockNumber", undefined)).rejects.toBe("plain string failure");
      expect(captureException).toHaveBeenCalledWith(new Error("plain string failure"), expect.any(Object));
    });

    it("does not retry a supportsInterface(bytes4) call", async () => {
      const provider = new OAFailoverProvider(URLS, "sepolia", { shuffle: false });
      const error = new Error("execution reverted");
      const [, second] = stubBackends(provider, [fail(error), ok("0x2"), ok("0x3")]);

      await expect(
        provider.perform("call", { transaction: { data: "0x01ffc9a7dcfd0745000000000000000000000000" } })
      ).rejects.toBe(error);
      expect(second).not.toHaveBeenCalled();
      expect(captureException).not.toHaveBeenCalled();
    });
  });
});
