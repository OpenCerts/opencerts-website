import { VerificationFragment, isValidOpenCert, isWrappedV2Document, isWrappedV3Document } from "@trustvc/trustvc";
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

/** The single DOCUMENT_STATUS failure reason, most specific first. */
const getDocumentStatusError = (fragments: VerificationFragment[]): string => {
  if (certificateNotIssued(fragments)) return "UNISSUED_CERTIFICATE";
  if (certificateRevoked(fragments)) return "REVOKED_CERTIFICATE";
  if (serverError(fragments)) return "SERVER_ERROR";
  if (invalidArgument(fragments)) return "INVALID_ARGUMENT";
  if (contractNotFound(fragments)) return "CERTIFICATE_STORE_NOT_FOUND";
  return "ETHERS_UNHANDLED_ERROR";
};

/**
 * The error codes for a certificate that failed verification, as reported to Sentry (saga)
 * and analytics (error_code). Empty when no individual check failed.
 */
export const getVerificationErrors = (
  certificate: WrappedOrSignedOpenCertsDocument,
  fragments: VerificationFragment[]
): string[] => {
  if (!isWrappedV2Document(certificate) && !isWrappedV3Document(certificate)) {
    // A presentation's fragments land on the same three types as a credential's, so the
    // OpenAttestation checks would report a revoked credential as an unissued certificate.
    // Report the failure the presentation verifier actually found instead.
    const presentationFailure = isVerifiablePresentation(certificate) ? matchPresentationFailure(fragments) : undefined;
    // trustvc's own type keys already carry their subject — PRESENTATION_UNSIGNED,
    // CREDENTIAL_REVOKED — so prefixing again would report PRESENTATION_PRESENTATION_UNSIGNED.
    if (presentationFailure) return [presentationFailure.type];
    // A single credential reports its status failure — revoked, suspended, or status unavailable —
    // and falls back to the catch-all code otherwise.
    return [getW3CCredentialStatusErrorCode(fragments) ?? "INVALID_DOCUMENT"];
  }

  const errors: string[] = [];
  if (!isValidOpenCert(fragments, ["DOCUMENT_INTEGRITY"])) errors.push("CERTIFICATE_HASH");
  if (!isValidOpenCert(fragments, ["DOCUMENT_STATUS"])) errors.push(getDocumentStatusError(fragments));
  if (!isValidOpenCert(fragments, ["ISSUER_IDENTITY"])) errors.push("ISSUER_IDENTITY");
  return errors;
};
