import {
  OpenAttestationEthereumDocumentStoreStatusCode,
  OpenAttestationEthereumTokenRegistryStatusCode,
} from "@tradetrust-tt/tt-verify";
import {
  VerificationFragment,
  utils,
  w3cCredentialStatusRevoked,
  w3cCredentialStatusSuspended,
} from "@trustvc/trustvc";

// this function check if the reason of the error is that the document store or token registry is invalid
export const addressInvalid = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  const tokenRegistryMintedFragment = utils.getOpenAttestationEthereumTokenRegistryStatusFragment(fragments);
  // 2 is the error code used by oa-verify in case of invalid address
  return (
    (documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_NOT_ISSUED &&
      documentStoreIssuedFragment?.reason?.message.toLowerCase() === "Invalid document store address".toLowerCase()) ||
    (tokenRegistryMintedFragment?.reason?.code === OpenAttestationEthereumTokenRegistryStatusCode.DOCUMENT_NOT_MINTED &&
      tokenRegistryMintedFragment?.reason?.message.toLowerCase() === "Invalid token registry address".toLowerCase())
  );
};

// this function check if the reason of the error is that the document store
export const contractNotFound = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  // 404 is the error code used by oa-verify in case of contract not found
  return (
    documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_NOT_ISSUED &&
    documentStoreIssuedFragment?.reason?.message.toLowerCase() === "Contract is not found".toLowerCase()
  );
};

// this function check if the reason of the error is that the document store or token has not been issued
export const certificateNotIssued = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  const tokenRegistryMintedFragment = utils.getOpenAttestationEthereumTokenRegistryStatusFragment(fragments);
  // 1 is the error code used by oa-verify in case of document / token not issued / minted
  return (
    documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_NOT_ISSUED ||
    tokenRegistryMintedFragment?.reason?.code === OpenAttestationEthereumTokenRegistryStatusCode.DOCUMENT_NOT_MINTED
  );
};

// this function check if the reason of the error is that the document store or token has not been issued
export const certificateRevoked = (fragments: VerificationFragment[]): boolean => {
  const didSignedFragment = utils.getOpenAttestationDidSignedDocumentStatusFragment(fragments);
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  // 1 is the error code used by oa-verify in case of document / token not issued / minted
  return (
    didSignedFragment?.data?.revokedOnAny === true ||
    documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_REVOKED
  );
};

// this function check if the error is caused by an invalid merkle root (incorrect length/odd length/invalid characters)
export const invalidArgument = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  const tokenRegistryMintedFragment = utils.getOpenAttestationEthereumTokenRegistryStatusFragment(fragments);
  // why INVALID_ARGUMENT is because we follow the error codes returned by Ethers (https://docs.ethers.io/v5/api/utils/logger/#errors)
  return (
    (documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_NOT_ISSUED &&
      documentStoreIssuedFragment?.reason?.message.toLowerCase() === "Invalid call arguments".toLowerCase()) ||
    (tokenRegistryMintedFragment?.reason?.code === OpenAttestationEthereumTokenRegistryStatusCode.INVALID_ARGUMENT &&
      tokenRegistryMintedFragment?.reason?.message.toLowerCase() === "Invalid contract arguments".toLowerCase())
  );
};

// this function check if the reason of the error is that we can't connect to Ethereum (due to any HTTP 4xx or 5xx errors)
export const serverError = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  const tokenRegistryMintedFragment = utils.getOpenAttestationEthereumTokenRegistryStatusFragment(fragments);
  // 429 is the error code used by oa-verify in case of Ethers returning a missing response error
  const serverErrValue = OpenAttestationEthereumDocumentStoreStatusCode.SERVER_ERROR;
  return (
    documentStoreIssuedFragment?.data?.error?.code === OpenAttestationEthereumDocumentStoreStatusCode[serverErrValue] ||
    documentStoreIssuedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.SERVER_ERROR ||
    tokenRegistryMintedFragment?.reason?.code === OpenAttestationEthereumTokenRegistryStatusCode.SERVER_ERROR
  );
};

// this function catches all other unhandled errors
export const unhandledError = (fragments: VerificationFragment[]): boolean => {
  const documentStoreIssuedFragment = utils.getOpenAttestationEthereumDocumentStoreStatusFragment(fragments);
  const tokenRegistryMintedFragment = utils.getOpenAttestationEthereumTokenRegistryStatusFragment(fragments);
  // 3 is the error code used by oa-verify in case of weird errors that we didn't foresee to handle
  return (
    documentStoreIssuedFragment?.reason?.code ===
      OpenAttestationEthereumDocumentStoreStatusCode.ETHERS_UNHANDLED_ERROR ||
    tokenRegistryMintedFragment?.reason?.code === OpenAttestationEthereumDocumentStoreStatusCode.ETHERS_UNHANDLED_ERROR
  );
};

const W3C_CREDENTIAL_STATUS_FRAGMENT = "W3CCredentialStatus";
// W3CCredentialStatusCode.UNEXPECTED_ERROR in @trustvc/trustvc. The enum is declared in the
// package's types but not exported at runtime, so the value is mirrored here.
const W3C_CREDENTIAL_STATUS_UNEXPECTED_ERROR = 4;

const getW3CCredentialStatusFragment = (fragments: VerificationFragment[]): VerificationFragment | undefined =>
  fragments.find((fragment) => fragment.name === W3C_CREDENTIAL_STATUS_FRAGMENT);

// A W3C credential whose status list marks it revoked — on its own, or both revoked and suspended,
// which is reported as revoked.
export const w3cCredentialRevoked = (fragments: VerificationFragment[]): boolean =>
  w3cCredentialStatusRevoked(fragments);

// A W3C credential whose status list marks it suspended, and not also revoked.
export const w3cCredentialSuspended = (fragments: VerificationFragment[]): boolean =>
  !w3cCredentialStatusRevoked(fragments) && w3cCredentialStatusSuspended(fragments);

// The W3C credential's status could not be checked: the status list was unreachable, malformed or
// failed its own verification. trustvc reports this as an ERROR fragment with code UNEXPECTED_ERROR.
export const w3cCredentialStatusUnavailable = (fragments: VerificationFragment[]): boolean => {
  const fragment = getW3CCredentialStatusFragment(fragments);
  if (fragment?.status !== "ERROR") return false;
  // The base VerificationFragment type has no reason; its ERROR variant always carries one.
  const { reason } = fragment as VerificationFragment & { reason?: { code?: number } };
  return reason?.code === W3C_CREDENTIAL_STATUS_UNEXPECTED_ERROR;
};

/**
 * The analytics code for a failed W3C credential's status, or undefined when its status is not
 * one of the failures OpenCerts reports on its own (callers fall back to INVALID_DOCUMENT).
 */
export const getW3CCredentialStatusErrorCode = (fragments: VerificationFragment[]): string | undefined => {
  if (w3cCredentialRevoked(fragments)) return "REVOKED_CERTIFICATE";
  if (w3cCredentialSuspended(fragments)) return "SUSPENDED_CERTIFICATE";
  if (w3cCredentialStatusUnavailable(fragments)) return "CERTIFICATE_STATUS_UNAVAILABLE";
  return undefined;
};
