import { captureException, captureMessage } from "@sentry/nextjs";
import {
  VerificationFragment,
  encryptString,
  isValidOpenCert,
  openAttestationVerifiers,
  verificationBuilder,
  w3cVerifiers,
} from "@trustvc/trustvc";
import Router from "next/router";
import { call, put, select, takeEvery } from "redux-saga/effects";
import { triggerV2ErrorLogging, triggerV3ErrorLogging, triggerW3CErrorLogging } from "../components/Analytics";
import w3cPresentation from "../components/tests/fixture/presentations/valid/single_credential.json";
import v2Document from "../components/tests/fixture/sample-dns-verified.json";
import amoyDocument from "../integration/fixture/amoy/oa-amoy-minted.json";
import polDocument from "../integration/fixture/pol/oa-pol-minted.json";
import v3Document from "../integration/v3/fixture/dns-did-signed.json";
import { getCertificate } from "../reducers/certificate.selectors";
import {
  generateShareLink,
  generateShareLinkFailure,
  generateShareLinkReset,
  generateShareLinkSuccess,
  retrieveCertificateByAction,
  retrieveCertificateByActionFailure,
  retrieveCertificateByActionPending,
  retrieveCertificateByActionSuccess,
  sendCertificate,
  sendCertificateFailure,
  updateCertificate,
  verifyingCertificate,
  verifyingCertificateCompleted,
  verifyingCertificateErrored,
} from "../reducers/certificate.slice";
import { OAFailoverProvider } from "../services/failover-provider";
import { generateLink } from "../services/link";
import { pushVerificationEvent } from "../services/verificationAnalytics";
import { getVerificationErrors } from "../services/verificationErrors";
import { WrappedOrSignedOpenCertsDocument } from "../shared";
import {
  generateShareLinkSaga,
  getNetworkName,
  retrieveCertificateByActionSaga,
  sagas,
  sendCertificateSaga,
  verifyCertificateSaga,
} from "./certificate";

// Network settings are read at call time through getters, so each test can pick its environment.
const mockConfig: { IS_MAINNET: boolean; NETWORK_NAME: unknown } = { IS_MAINNET: false, NETWORK_NAME: "sepolia" };
jest.mock("../config", () => ({
  get IS_MAINNET() {
    return mockConfig.IS_MAINNET;
  },
  get NETWORK_NAME() {
    return mockConfig.NETWORK_NAME;
  },
}));

const mockVerify = jest.fn();
jest.mock("@trustvc/trustvc", () => ({
  ...jest.requireActual("@trustvc/trustvc"),
  isValidOpenCert: jest.fn(),
  verificationBuilder: jest.fn(() => mockVerify),
}));

jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock("next/router", () => ({ __esModule: true, default: { push: jest.fn() } }));
jest.mock("../services/failover-provider", () => ({ OAFailoverProvider: jest.fn() }));
jest.mock("@tradetrust-tt/tt-verify/node_modules/did-resolver", () => ({ Resolver: jest.fn() }));
jest.mock("@tradetrust-tt/tt-verify/node_modules/ethr-did-resolver", () => ({ getResolver: jest.fn(() => ({})) }));
jest.mock("../components/Analytics", () => ({
  triggerV2ErrorLogging: jest.fn(),
  triggerV3ErrorLogging: jest.fn(),
  triggerW3CErrorLogging: jest.fn(),
}));
jest.mock("../services/verificationAnalytics", () => ({ pushVerificationEvent: jest.fn() }));
jest.mock("../services/verificationErrors", () => ({ getVerificationErrors: jest.fn() }));
jest.mock("../services/link", () => ({ generateLink: jest.fn() }));

const asDocument = (document: unknown): WrappedOrSignedOpenCertsDocument =>
  document as WrappedOrSignedOpenCertsDocument;
const v2 = asDocument(v2Document);
const v3 = asDocument(v3Document);
const w3c = asDocument([w3cPresentation.verifiableCredential].flat()[0]);

const FRAGMENTS = [{ name: "Fragment", type: "DOCUMENT_INTEGRITY", status: "VALID" }] as VerificationFragment[];

const setNetwork = (isMainnet: boolean, networkName: unknown): void => {
  mockConfig.IS_MAINNET = isMainnet;
  mockConfig.NETWORK_NAME = networkName;
};

/** The urls and network the verification provider (the first OAFailoverProvider built) was given. */
const verificationProviderArgs = (): [{ url: string }[], unknown] => {
  const [urls, network] = (OAFailoverProvider as unknown as jest.Mock).mock.calls[0];
  return [urls, network];
};

/** Steps verifyCertificateSaga through verification and returns the generator for the caller to finish. */
const runVerification = (document: WrappedOrSignedOpenCertsDocument) => {
  const saga = verifyCertificateSaga({ payload: document });
  expect(saga.next().value).toStrictEqual(put(verifyingCertificate()));
  expect(saga.next().value).toStrictEqual(call(mockVerify, document));
  expect(saga.next(FRAGMENTS as never).value).toStrictEqual(put(verifyingCertificateCompleted(FRAGMENTS)));
  return saga;
};

describe("sagas/certificate", () => {
  // eslint-disable-next-line jest/no-hooks
  beforeEach(() => {
    setNetwork(false, "sepolia");
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  // eslint-disable-next-line jest/no-hooks
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("getNetworkName", () => {
    it("returns matic for a Polygon mainnet document on mainnet", () => {
      setNetwork(true, "homestead");

      expect(getNetworkName(asDocument(polDocument))).toBe("matic");
    });

    it("returns amoy for a Polygon testnet document off mainnet", () => {
      expect(getNetworkName(asDocument(amoyDocument))).toStrictEqual({ chainId: 80002, name: "amoy" });
    });

    it("reads a W3C credential's chain from credentialStatus.tokenNetwork", () => {
      const credential = asDocument({ credentialStatus: { tokenNetwork: { chainId: 80002 } } });

      expect(getNetworkName(credential)).toStrictEqual({ chainId: 80002, name: "amoy" });
    });

    it("falls back to the default network, and says so, for a network outside the whitelist", () => {
      // A Polygon mainnet document is not whitelisted off mainnet
      expect(getNetworkName(asDocument(polDocument))).toBe("sepolia");
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining("is not a whitelisted network"));
    });

    it("uses the default network quietly for a document without one", () => {
      expect(getNetworkName(v2)).toBe("sepolia");
      expect(console.log).not.toHaveBeenCalled();
    });
  });

  describe("verifyCertificateSaga", () => {
    it("verifies, records the result and opens the viewer for a valid certificate", () => {
      (isValidOpenCert as jest.Mock).mockReturnValue(true);

      const saga = runVerification(v2);

      expect(saga.next().done).toBe(true);
      expect(verificationBuilder).toHaveBeenCalledWith(openAttestationVerifiers, expect.any(Object));
      expect(pushVerificationEvent).toHaveBeenCalledWith(v2, FRAGMENTS, true);
      expect(Router.push).toHaveBeenCalledWith("/viewer");
      expect(getVerificationErrors).not.toHaveBeenCalled();
    });

    it("builds the W3C verifier for a W3C credential", () => {
      (isValidOpenCert as jest.Mock).mockReturnValue(true);

      runVerification(w3c).next();

      expect(verificationBuilder).toHaveBeenCalledWith(w3cVerifiers, expect.any(Object));
    });

    it("resolves DIDs against mainnet whatever the document's network", () => {
      (isValidOpenCert as jest.Mock).mockReturnValue(true);

      runVerification(v2).next();

      const [resolverUrls, resolverNetwork] = (OAFailoverProvider as unknown as jest.Mock).mock.calls[1];
      expect(resolverNetwork).toBe("mainnet");
      expect(resolverUrls[0].url).toContain("https://mainnet.infura.io/v3/");
    });

    it.each([
      ["a v2", v2, triggerV2ErrorLogging],
      ["a v3", v3, triggerV3ErrorLogging],
      ["a W3C", w3c, triggerW3CErrorLogging],
    ])("reports the reasons %s certificate is invalid", (_, document, logger) => {
      (isValidOpenCert as jest.Mock).mockReturnValue(false);
      (getVerificationErrors as jest.Mock).mockReturnValue(["REVOKED", "HASH"]);

      expect(runVerification(document).next().done).toBe(true);

      expect(Router.push).not.toHaveBeenCalled();
      expect(pushVerificationEvent).toHaveBeenCalledWith(document, FRAGMENTS, false);
      expect(logger).toHaveBeenCalledWith(document, ["REVOKED", "HASH"]);
      expect(captureMessage).toHaveBeenCalledWith(
        "Certificate verification failed",
        expect.objectContaining({
          extra: { reasons: ["REVOKED", "HASH"] },
          fingerprint: ["opencerts-verification-failed", "HASH", "REVOKED"],
        })
      );
    });

    it("reports nothing for an invalid certificate without classified errors", () => {
      (isValidOpenCert as jest.Mock).mockReturnValue(false);
      (getVerificationErrors as jest.Mock).mockReturnValue([]);

      runVerification(v2).next();

      expect(captureMessage).not.toHaveBeenCalled();
      expect(triggerV2ErrorLogging).not.toHaveBeenCalled();
    });

    it("puts the error message when verification throws", () => {
      const saga = verifyCertificateSaga({ payload: v2 });
      saga.next();
      saga.next();
      const error = new Error("network down");

      expect(saga.throw(error).value).toStrictEqual(put(verifyingCertificateErrored("network down")));
      expect(captureException).toHaveBeenCalledWith(error, { tags: { saga: "verifyCertificate" } });
    });

    it("serialises a non-Error thrown during verification", () => {
      const saga = verifyCertificateSaga({ payload: v2 });
      saga.next();
      saga.next();

      expect(saga.throw({ code: 42 }).value).toStrictEqual(put(verifyingCertificateErrored('{"code":42}')));
    });

    describe("provider network whitelist", () => {
      it.each([
        [true, "homestead", "https://mainnet.infura.io/v3/", 4],
        [true, "mainnet", "https://mainnet.infura.io/v3/", 4],
        [true, "matic", "https://polygon-mainnet.infura.io/v3/", 2],
        [true, 137, "https://polygon-mainnet.infura.io/v3/", 2],
        [false, "sepolia", "https://sepolia.infura.io/v3/", 3],
        [false, "amoy", "https://polygon-amoy.infura.io/v3/", 4],
        [false, { chainId: 80002, name: "amoy" }, "https://polygon-amoy.infura.io/v3/", 4],
      ])("mainnet=%s network=%p uses the matching rpc urls", (isMainnet, network, firstUrl, count) => {
        setNetwork(isMainnet, network);

        runVerification(v2);

        const [urls, providerNetwork] = verificationProviderArgs();
        expect(providerNetwork).toStrictEqual(network);
        expect(urls).toHaveLength(count);
        expect(urls[0].url).toContain(firstUrl);
      });

      it.each([
        [true, "sepolia"],
        [false, "homestead"],
      ])("mainnet=%s rejects network %s", (isMainnet, network) => {
        setNetwork(isMainnet, network);
        const saga = verifyCertificateSaga({ payload: v2 });
        saga.next();

        expect(saga.next().value).toStrictEqual(put(verifyingCertificateErrored(`Unrecognised network: ${network}`)));
        expect(OAFailoverProvider).not.toHaveBeenCalled();
      });
    });
  });

  describe("sendCertificateSaga", () => {
    it("fails when there is no certificate", () => {
      const saga = sendCertificateSaga({ payload: { email: "a@b.c", captcha: "x" } });

      expect(saga.next().value).toStrictEqual(select(getCertificate));
      expect(saga.next(null as never).value).toStrictEqual(put(sendCertificateFailure("No certificate")));
    });

    it("serialises a non-Error failure", () => {
      const saga = sendCertificateSaga({ payload: { email: "a@b.c", captcha: "x" } });
      saga.next();

      expect(saga.throw("boom").value).toStrictEqual(put(sendCertificateFailure('"boom"')));
    });
  });

  describe("generateShareLinkSaga", () => {
    const link = { id: "abc", key: "def" };

    it("puts the generated link", () => {
      (generateLink as jest.Mock).mockReturnValue(link);
      const saga = generateShareLinkSaga();

      expect(saga.next().value).toStrictEqual(put(generateShareLinkReset()));
      expect(saga.next().value).toStrictEqual(select(getCertificate));
      expect(saga.next(v2 as never).value).toBe(link);
      expect(generateLink).toHaveBeenCalledWith(v2);
      expect(saga.next(link as never).value).toStrictEqual(put(generateShareLinkSuccess(link)));
      expect(saga.next().done).toBe(true);
    });

    it("fails when there is no certificate", () => {
      const saga = generateShareLinkSaga();
      saga.next();
      saga.next();

      expect(saga.next(null as never).value).toStrictEqual(put(generateShareLinkFailure("No certificate")));
      expect(captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { saga: "generateShareLink" } });
    });

    it("fails when no link comes back", () => {
      const saga = generateShareLinkSaga();
      saga.next();
      saga.next();
      saga.next(v2 as never);

      expect(saga.next(undefined as never).value).toStrictEqual(
        put(generateShareLinkFailure("Fail to generate certificate share link"))
      );
    });

    it("serialises a non-Error failure", () => {
      const saga = generateShareLinkSaga();
      saga.next();

      expect(saga.throw({ status: 500 }).value).toStrictEqual(put(generateShareLinkFailure('{"status":500}')));
    });
  });

  describe("retrieveCertificateByActionSaga", () => {
    const URI = "https://storage.example/cert";
    let fetchStub: jest.SpyInstance;

    // eslint-disable-next-line jest/no-hooks
    beforeEach(() => {
      fetchStub = jest.spyOn(window, "fetch");
    });

    const respond = (body: unknown, status = 200): void => {
      fetchStub.mockResolvedValue({ status, json: () => Promise.resolve(body) });
    };

    /** Runs the saga up to the fetch and resolves it, returning the generator and the next effect. */
    const retrieve = async (payload: { uri: string; key?: string; anchorKey?: string }) => {
      const saga = retrieveCertificateByActionSaga({ payload });
      expect(saga.next().value).toStrictEqual(put(retrieveCertificateByActionPending()));
      const fetched = saga.next().value as unknown as Promise<unknown>;
      try {
        const body = await fetched;
        return { saga, effect: saga.next(body as never).value };
      } catch (e) {
        return { saga, effect: saga.throw(e).value };
      }
    };

    it("stores a plain certificate", async () => {
      respond(v2Document);

      const { saga, effect } = await retrieve({ uri: URI });

      expect(fetchStub).toHaveBeenCalledWith(URI);
      expect(effect).toStrictEqual(put(updateCertificate(v2)));
      expect(saga.next().value).toStrictEqual(put(retrieveCertificateByActionSuccess()));
      expect(saga.next().done).toBe(true);
    });

    it("unwraps a certificate nested in a document object", async () => {
      respond({ document: v2Document });

      const { effect } = await retrieve({ uri: URI });

      expect(effect).toStrictEqual(put(updateCertificate(v2)));
    });

    it("fails on an HTTP error status", async () => {
      respond({}, 404);

      const { effect } = await retrieve({ uri: URI });

      expect(effect).toStrictEqual(
        put(retrieveCertificateByActionFailure(`Unable to load the certificate from ${URI}`))
      );
      expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { saga: "retrieveCertificateByAction" },
      });
    });

    it("fails on an empty certificate", async () => {
      respond("");

      const { effect } = await retrieve({ uri: URI });

      expect(effect).toStrictEqual(put(retrieveCertificateByActionFailure(`Certificate at address ${URI} is empty`)));
    });

    describe("encrypted certificates", () => {
      const { key, ...encrypted } = encryptString(JSON.stringify(v2Document));

      it.each([
        ["the payload key", { key }],
        ["the anchor key", { key: "wrong", anchorKey: key }],
      ])("decrypts with %s", async (_, keys) => {
        respond(encrypted);

        const { effect } = await retrieve({ uri: URI, ...keys });

        expect(effect).toStrictEqual(put(updateCertificate(v2)));
      });

      it("fails without a key", async () => {
        respond(encrypted);

        const { effect } = await retrieve({ uri: URI });

        expect(effect).toStrictEqual(
          put(
            retrieveCertificateByActionFailure(
              `Key is required to decrypt certificate but received key=undefined and type=${encrypted.type}`
            )
          )
        );
      });

      it("fails with the wrong key", async () => {
        respond(encrypted);
        const wrongKey = "0".repeat(64);

        const { effect } = await retrieve({ uri: URI, key: wrongKey });

        expect(effect).toStrictEqual(
          put(
            retrieveCertificateByActionFailure(
              `Error decrypting message with key=${wrongKey} and type=${encrypted.type}`
            )
          )
        );
      });
    });

    it("serialises a non-Error failure", () => {
      const saga = retrieveCertificateByActionSaga({ payload: { uri: URI } });
      saga.next();

      expect(saga.throw("offline").value).toStrictEqual(put(retrieveCertificateByActionFailure('"offline"')));
    });
  });

  describe("sagas", () => {
    it("wires each action to its saga", () => {
      expect(sagas).toStrictEqual([
        takeEvery(retrieveCertificateByAction, retrieveCertificateByActionSaga),
        takeEvery(updateCertificate, verifyCertificateSaga),
        takeEvery(sendCertificate, sendCertificateSaga),
        takeEvery(generateShareLink, generateShareLinkSaga),
      ]);
    });
  });
});
