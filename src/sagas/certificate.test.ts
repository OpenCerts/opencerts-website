import { captureMessage } from "@sentry/nextjs";
import { errorMessages, fragments as trustvcFragments, VerificationFragment } from "@trustvc/trustvc";
import { put, select } from "redux-saga/effects";
import { triggerW3CErrorLogging } from "../components/Analytics";
import twoCredentials from "../components/tests/fixture/presentations/valid/two_credentials.json";
import { getCertificate } from "../reducers/certificate.selectors";
import {
  sendCertificateFailure,
  sendCertificateSuccess,
  verifyingCertificateCompleted,
} from "../reducers/certificate.slice";
import { WrappedOrSignedOpenCertsDocument } from "../shared";
import { sendCertificateSaga, verifyCertificateSaga } from "./certificate";
import { MakeCertUtil } from "./testutils";

jest.mock("../components/Analytics", () => ({
  triggerV2ErrorLogging: jest.fn(),
  triggerV3ErrorLogging: jest.fn(),
  triggerW3CErrorLogging: jest.fn(),
}));
jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock("../services/verificationAnalytics", () => ({ pushVerificationEvent: jest.fn() }));

jest.mock("@trustvc/trustvc", () => {
  // Require the original module to not be mocked...
  const originalModule = jest.requireActual("@trustvc/trustvc");

  return {
    __esModule: true,
    ...originalModule,
    verifySignature: jest.fn(),
  };
});

function whenThereIsOneEthereumAddressIssuer() {
  const ethereumAddresses = ["0xd2536C3cc7eb51447F6dA8d60Ba6344A79590b4F"];
  const testCert = new MakeCertUtil().addIssuer(ethereumAddresses[0]).finish();
  return { testCert, ethereumAddresses };
}

describe("sagas/certificate", () => {
  describe("sendCertificate", () => {
    let fetchStub: jest.SpyInstance;
    // eslint-disable-next-line jest/no-hooks
    beforeEach(() => {
      fetchStub = jest.spyOn(window, "fetch");
    });
    // eslint-disable-next-line jest/no-hooks
    afterEach(() => {
      fetchStub.mockRestore();
    });
    it("should put SENDING_CERTIFICATE_SUCCESS on success", () => {
      const { testCert } = whenThereIsOneEthereumAddressIssuer();
      const email = "admin@opencerts.io";
      const captcha = "ABCD";
      const saga = sendCertificateSaga({ payload: { email, captcha } });
      fetchStub.mockResolvedValue({ status: 200 });

      expect(saga.next().value).toStrictEqual(select(getCertificate));
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      saga.next(testCert);
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      expect(saga.next(true).value).toStrictEqual(put(sendCertificateSuccess()));
      expect(saga.next().done).toBe(true);
    });

    it("should put SENDING_CERTIFICATE_SUCCESS on failure", () => {
      const { testCert } = whenThereIsOneEthereumAddressIssuer();
      const email = "admin@opencerts.io";
      const captcha = "ABCD";
      const saga = sendCertificateSaga({ payload: { email, captcha } });
      fetchStub.mockResolvedValue({ status: 200 });

      expect(saga.next().value).toStrictEqual(select(getCertificate));
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      saga.next(testCert);
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      expect(saga.next(false).value).toStrictEqual(put(sendCertificateFailure("Fail to send certificate")));
      expect(saga.next().done).toBe(true);
    });

    it("should put SENDING_CERTIFICATE_SUCCESS on error", () => {
      const { testCert } = whenThereIsOneEthereumAddressIssuer();
      const email = "admin@opencerts.io";
      const captcha = "ABCD";
      const errorMsg = "Some unknown error has occured";
      const saga = sendCertificateSaga({ payload: { email, captcha } });
      fetchStub.mockResolvedValue({ status: 200 });

      expect(saga.next().value).toStrictEqual(select(getCertificate));
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      saga.next(testCert);
      expect(saga.throw(new Error(errorMsg)).value).toStrictEqual(put(sendCertificateFailure(errorMsg)));
      expect(saga.next().done).toBe(true);
    });
  });

  describe("verifyCertificateSaga, W3C documents", () => {
    const { W3CVpCode } = trustvcFragments as unknown as { W3CVpCode: Record<string, number> };

    /** Drives the saga past the verifier call, feeding it `fragments` as the result. */
    const runWith = (certificate: unknown, fragments: VerificationFragment[]) => {
      const saga = verifyCertificateSaga({ payload: certificate as WrappedOrSignedOpenCertsDocument });
      saga.next(); // put(verifyingCertificate())
      saga.next(); // call(verify, certificate)
      expect(saga.next(fragments as never).value).toStrictEqual(put(verifyingCertificateCompleted(fragments)));
      expect(saga.next().done).toBe(true);
    };

    // eslint-disable-next-line jest/no-hooks
    beforeEach(() => {
      (triggerW3CErrorLogging as jest.Mock).mockClear();
      (captureMessage as jest.Mock).mockClear();
    });

    it("reports a failed presentation by trustvc's own type key, without a PRESENTATION_ prefix", () => {
      const fragments = [
        { name: "W3CVpSignatureIntegrity", type: "DOCUMENT_INTEGRITY", status: "VALID" },
        {
          name: "W3CVpCredentialStatus",
          type: "DOCUMENT_STATUS",
          status: "INVALID",
          reason: { code: W3CVpCode.CREDENTIAL_REVOKED, codeString: "x", message: "y" },
          data: { credentialIndices: [0] },
        },
        { name: "W3CVpIssuerIdentity", type: "ISSUER_IDENTITY", status: "VALID" },
      ] as unknown as VerificationFragment[];
      runWith(twoCredentials, fragments);
      expect(triggerW3CErrorLogging).toHaveBeenCalledWith(twoCredentials, [errorMessages.TYPES.CREDENTIAL_REVOKED]);
    });

    it("reports INVALID_DOCUMENT for a failed W3C credential that is not a presentation", () => {
      const credential = twoCredentials.verifiableCredential[0];
      const fragments = [
        { name: "W3CSignatureIntegrity", type: "DOCUMENT_INTEGRITY", status: "INVALID" },
      ] as unknown as VerificationFragment[];
      runWith(credential, fragments);
      expect(triggerW3CErrorLogging).toHaveBeenCalledWith(credential, ["INVALID_DOCUMENT"]);
    });

    it.each([
      ["revoked", "INVALID", 11, "REVOKED_CERTIFICATE"],
      ["suspended", "INVALID", 12, "SUSPENDED_CERTIFICATE"],
      ["revoked and suspended", "INVALID", 101, "REVOKED_CERTIFICATE"],
      ["status unavailable", "ERROR", 4, "CERTIFICATE_STATUS_UNAVAILABLE"],
    ])("reports a %s W3C credential by its status failure", (_label, status, code, expected) => {
      const credential = twoCredentials.verifiableCredential[0];
      const fragments = [
        { name: "EcdsaW3CSignatureIntegrity", type: "DOCUMENT_INTEGRITY", status: "VALID", data: true },
        {
          name: "W3CCredentialStatus",
          type: "DOCUMENT_STATUS",
          status,
          reason: { code, codeString: "x", message: "y" },
        },
        { name: "W3CIssuerIdentity", type: "ISSUER_IDENTITY", status: "VALID", data: true },
      ] as unknown as VerificationFragment[];
      runWith(credential, fragments);
      expect(triggerW3CErrorLogging).toHaveBeenCalledWith(credential, [expected]);
      expect(captureMessage).toHaveBeenCalledWith(
        "Certificate verification failed",
        expect.objectContaining({ extra: { reasons: [expected] } })
      );
    });
  });
});
