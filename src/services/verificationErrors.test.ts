import { isValidOpenCert, isWrappedV2Document, isWrappedV3Document } from "@trustvc/trustvc";
import { WrappedOrSignedOpenCertsDocument } from "../shared";
import { isVerifiablePresentation } from "../utils/presentation";
import {
  certificateNotIssued,
  certificateRevoked,
  contractNotFound,
  getW3CCredentialStatusErrorCode,
  invalidArgument,
  serverError,
} from "./fragment";
import { matchPresentationFailure } from "./presentationFragment";
import { getVerificationErrors } from "./verificationErrors";

jest.mock("@trustvc/trustvc", () => ({
  ...jest.requireActual("@trustvc/trustvc"),
  isValidOpenCert: jest.fn(),
  isWrappedV2Document: jest.fn(),
  isWrappedV3Document: jest.fn(),
}));
jest.mock("./fragment");
jest.mock("./presentationFragment");
jest.mock("../utils/presentation");

// Jest 26 has no jest.mocked
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mocked = <T extends (...args: any[]) => any>(fn: T) => fn as unknown as jest.MockedFunction<T>;

const document = {} as WrappedOrSignedOpenCertsDocument;
const fragments = [] as never[];

/** Every check passes except the fragment types listed. */
const failing = (...types: string[]): void => {
  mocked(isValidOpenCert).mockImplementation((_, checks) => !types.includes((checks as string[])[0]));
};

/** Fresh mocks: an OpenAttestation (v2) document on which every check passes. */
const reset = (): void => {
  jest.resetAllMocks();
  mocked(isWrappedV2Document).mockReturnValue(true);
  mocked(isWrappedV3Document).mockReturnValue(false);
  failing();
};

/** Fresh mocks for a W3C document, optionally a verifiable presentation. */
const resetAsW3C = (presentation: boolean): void => {
  reset();
  mocked(isWrappedV2Document).mockReturnValue(false);
  mocked(isVerifiablePresentation).mockReturnValue(presentation);
};

describe("getVerificationErrors", () => {
  describe("openAttestation documents", () => {
    it("reports nothing when every check passes", () => {
      reset();
      expect(getVerificationErrors(document, fragments)).toStrictEqual([]);
    });

    it("reports a tampered document", () => {
      reset();
      failing("DOCUMENT_INTEGRITY");
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["CERTIFICATE_HASH"]);
    });

    it("reports an unverified issuer identity", () => {
      reset();
      failing("ISSUER_IDENTITY");
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["ISSUER_IDENTITY"]);
    });

    it.each([
      ["UNISSUED_CERTIFICATE", certificateNotIssued],
      ["REVOKED_CERTIFICATE", certificateRevoked],
      ["SERVER_ERROR", serverError],
      ["INVALID_ARGUMENT", invalidArgument],
      ["CERTIFICATE_STORE_NOT_FOUND", contractNotFound],
    ])("reports %s as the document status failure", (expected, predicate) => {
      reset();
      failing("DOCUMENT_STATUS");
      mocked(predicate).mockReturnValue(true);
      expect(getVerificationErrors(document, fragments)).toStrictEqual([expected]);
    });

    it("falls back to ETHERS_UNHANDLED_ERROR for an unrecognised status failure", () => {
      reset();
      failing("DOCUMENT_STATUS");
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["ETHERS_UNHANDLED_ERROR"]);
    });

    it("reports only the most specific status failure when several match", () => {
      reset();
      failing("DOCUMENT_STATUS");
      mocked(certificateRevoked).mockReturnValue(true);
      mocked(serverError).mockReturnValue(true);
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["REVOKED_CERTIFICATE"]);
    });

    it("reports integrity, status and identity failures together, in that order", () => {
      reset();
      failing("DOCUMENT_INTEGRITY", "DOCUMENT_STATUS", "ISSUER_IDENTITY");
      mocked(certificateNotIssued).mockReturnValue(true);
      expect(getVerificationErrors(document, fragments)).toStrictEqual([
        "CERTIFICATE_HASH",
        "UNISSUED_CERTIFICATE",
        "ISSUER_IDENTITY",
      ]);
    });
  });

  describe("w3C documents", () => {
    it("reports the failure the presentation verifier found, not the OpenAttestation checks", () => {
      resetAsW3C(true);
      failing("DOCUMENT_STATUS");
      mocked(certificateNotIssued).mockReturnValue(true);
      mocked(matchPresentationFailure).mockReturnValue({ type: "CREDENTIAL_REVOKED", reason: "revoked" });
      // trustvc's type keys already name their subject, so no PRESENTATION_ prefix is added
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["CREDENTIAL_REVOKED"]);
    });

    it("reports INVALID_DOCUMENT for a presentation with no recognised failure", () => {
      resetAsW3C(true);
      mocked(matchPresentationFailure).mockReturnValue(undefined);
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["INVALID_DOCUMENT"]);
    });

    it("reports INVALID_DOCUMENT for a credential that is not a presentation", () => {
      resetAsW3C(false);
      failing("DOCUMENT_INTEGRITY");
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["INVALID_DOCUMENT"]);
      expect(matchPresentationFailure).not.toHaveBeenCalled();
    });

    it("reports a credential's status failure instead of the catch-all code", () => {
      resetAsW3C(false);
      failing("DOCUMENT_STATUS");
      mocked(getW3CCredentialStatusErrorCode).mockReturnValue("SUSPENDED_CERTIFICATE");
      expect(getVerificationErrors(document, fragments)).toStrictEqual(["SUSPENDED_CERTIFICATE"]);
    });
  });
});
