/* eslint-disable @typescript-eslint/explicit-function-return-type */

import { captureException, captureMessage } from "@sentry/nextjs";
import { Resolver } from "@tradetrust-tt/tt-verify/node_modules/did-resolver";
import { getResolver } from "@tradetrust-tt/tt-verify/node_modules/ethr-did-resolver";
import {
  type VerificationFragment,
  decryptString,
  isValidOpenCert,
  isWrappedV2Document,
  isWrappedV3Document,
  openAttestationVerifiers,
  v2,
  v3,
  verificationBuilder,
  w3cVerifiers,
} from "@trustvc/trustvc";
import Router from "next/router";
import { call, put, select, takeEvery } from "redux-saga/effects";
import "isomorphic-fetch";

import { triggerV2ErrorLogging, triggerV3ErrorLogging, triggerW3CErrorLogging } from "../components/Analytics";
import { NETWORK_NAME, IS_MAINNET } from "../config";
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
  sendCertificateSuccess,
  updateCertificate,
  verifyingCertificate,
  verifyingCertificateCompleted,
  verifyingCertificateErrored,
} from "../reducers/certificate.slice";
import { sendEmail } from "../services/email";
import { OAFailoverProvider } from "../services/failover-provider";
import {
  certificateNotIssued,
  certificateRevoked,
  contractNotFound,
  invalidArgument,
  serverError,
} from "../services/fragment";
import { generateLink } from "../services/link";
import { matchPresentationFailure } from "../services/presentationFragment";
import { pushVerificationEvent } from "../services/verificationAnalytics";
import { WrappedOrSignedOpenCertsDocument, isEncrypted } from "../shared";
import { getLogger } from "../utils/logger";
import { isVerifiablePresentation } from "../utils/presentation";
import { opencertsGetData } from "../utils/utils";

const { trace } = getLogger("saga:certificate");

const getUrls = (options: {
  network: ConstructorParameters<typeof OAFailoverProvider>[1];
  isProduction: boolean;
}): ConstructorParameters<typeof OAFailoverProvider>[0] => {
  const { network, isProduction } = options;
  const networkString =
    typeof network === "string" ? network : typeof network === "number" ? network.toString() : network.name;

  if (isProduction) {
    /* Production Network Whitelist */
    switch (networkString) {
      // Ethereum mainnet/homestead
      case "mainnet":
      case "homestead":
        return [
          { url: `https://mainnet.infura.io/v3/${process.env.INFURA_API_KEY_PROVIDER}` },
          { url: `https://eth-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` },
          { url: `https://cloudflare-eth.com/` },
          { url: `https://ethereum-rpc.publicnode.com/` },
        ];
      // Polygon mainnet
      case "pol":
      case "matic":
      case "137":
        return [
          { url: `https://polygon-mainnet.infura.io/v3/${process.env.INFURA_API_KEY_PROVIDER}` },
          { url: `https://polygon-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` },
        ];
      default:
        console.error(`Unrecognised network: ${network}`);
        throw new Error(`Unrecognised network: ${network}`);
    }
  } else {
    /* Non-production Network Whitelist */
    switch (networkString) {
      // Ethereum testnet
      case "sepolia":
        return [
          { url: `https://sepolia.infura.io/v3/${process.env.INFURA_API_KEY_PROVIDER}` },
          { url: `https://eth-sepolia.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` },
          { url: `https://ethereum-sepolia-rpc.publicnode.com/` },
        ];
      // Polygon testnet
      case "amoy":
      case "80002":
        return [
          { url: `https://polygon-amoy.infura.io/v3/${process.env.INFURA_API_KEY_PROVIDER}` },
          { url: `https://polygon-amoy.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` },
          { url: `https://rpc-amoy.polygon.technology/` },
          { url: `https://polygon-amoy-bor-rpc.publicnode.com/` },
        ];
      default:
        console.error(`Unrecognised network: ${network}`);
        throw new Error(`Unrecognised network: ${network}`);
    }
  }
};

export const getNetworkName = (
  certificate: WrappedOrSignedOpenCertsDocument
): ConstructorParameters<typeof OAFailoverProvider>[1] => {
  const data = opencertsGetData(certificate) as v2.OpenAttestationDocument | v3.WrappedDocument;
  // W3C credentials store chainId in credentialStatus.tokenNetwork.chainId; OA v2 uses data.network.chainId
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chainId = data.network?.chainId ?? (certificate as any).credentialStatus?.tokenNetwork?.chainId?.toString();

  if (IS_MAINNET) {
    /* Production Network Whitelist */
    switch (chainId) {
      case "137":
        return "matic";
    }
  } else {
    /* Non-production Network Whitelist */
    switch (chainId) {
      case "80002":
        return { chainId: 80002, name: "amoy" };
    }
  }

  // A network is specified in the certificate but not in the above whitelist
  if (data.network) {
    console.log(`"${JSON.stringify(data.network)}" is not a whitelisted network. Reverting back to "${NETWORK_NAME}".`);
  }

  return NETWORK_NAME;
};

/** Builds the verifier for the certificate's network: OpenAttestation (v2/v3) or W3C. */
const buildVerifier = (certificate: WrappedOrSignedOpenCertsDocument) => {
  const network = getNetworkName(certificate);
  const urls = getUrls({ network, isProduction: IS_MAINNET });

  const providerWithFailover = new OAFailoverProvider(urls, network, { shuffle: false });
  const resolverWithFailover = new Resolver(
    /**
     * Regardless of mainnet or testnet, OA only uses mainnet DIDs
     * As such, resolver should always resolve against a mainnet provider
     * Specifying a static provider for resolver will also prevent unnecessary "eth_chainId" calls to providers
     * ✅ did:ethr:0x1245e5b64d785b25057f7438f715f4aa5d965733
     * ❌ did:ethr:sepolia:0x1245e5b64d785b25057f7438f715f4aa5d965733
     */
    getResolver({
      name: "mainnet",
      provider: new OAFailoverProvider(
        [
          { url: `https://mainnet.infura.io/v3/${process.env.INFURA_API_KEY_RESOLVER}` },
          { url: `https://eth-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}` },
        ],
        "mainnet",
        { shuffle: false }
      ),
    })
  );

  const verifiers =
    isWrappedV2Document(certificate) || isWrappedV3Document(certificate) ? openAttestationVerifiers : w3cVerifiers;
  return verificationBuilder(verifiers, { provider: providerWithFailover, resolver: resolverWithFailover });
};

/** The single DOCUMENT_STATUS failure reason, most specific first. */
const getDocumentStatusError = (fragments: VerificationFragment[]): string => {
  if (certificateNotIssued(fragments)) return "UNISSUED_CERTIFICATE";
  if (certificateRevoked(fragments)) return "REVOKED_CERTIFICATE";
  if (serverError(fragments)) return "SERVER_ERROR";
  if (invalidArgument(fragments)) return "INVALID_ARGUMENT";
  if (contractNotFound(fragments)) return "CERTIFICATE_STORE_NOT_FOUND";
  return "ETHERS_UNHANDLED_ERROR";
};

/** The error codes reported to Sentry and analytics for a certificate that failed verification. */
export const getVerificationErrors = (
  certificate: WrappedOrSignedOpenCertsDocument,
  fragments: VerificationFragment[]
): string[] => {
  if (!isWrappedV2Document(certificate) && !isWrappedV3Document(certificate)) {
    // A presentation's fragments land on the same three types as a credential's, so the
    // OpenAttestation checks would report a revoked credential as an unissued certificate.
    // Report the failure the presentation verifier actually found instead.
    const presentationFailure = isVerifiablePresentation(certificate) ? matchPresentationFailure(fragments) : undefined;
    return [presentationFailure ? `PRESENTATION_${presentationFailure.type}` : "INVALID_DOCUMENT"];
  }

  const errors: string[] = [];
  if (!isValidOpenCert(fragments, ["DOCUMENT_INTEGRITY"])) errors.push("CERTIFICATE_HASH");
  if (!isValidOpenCert(fragments, ["DOCUMENT_STATUS"])) errors.push(getDocumentStatusError(fragments));
  if (!isValidOpenCert(fragments, ["ISSUER_IDENTITY"])) errors.push("ISSUER_IDENTITY");
  return errors;
};

const reportVerificationErrors = (certificate: WrappedOrSignedOpenCertsDocument, errors: string[]): void => {
  captureMessage("Certificate verification failed", {
    level: "error",
    tags: {
      saga: "verifyCertificate",
      outcome: "invalid_certificate",
      priority: "low",
    },
    extra: { reasons: errors },
    fingerprint: ["opencerts-verification-failed", ...[...errors].sort((a, b) => a.localeCompare(b, "en"))],
  });
  if (isWrappedV2Document(certificate)) {
    triggerV2ErrorLogging(certificate, errors);
  } else if (isWrappedV3Document(certificate)) {
    triggerV3ErrorLogging(certificate, errors);
  } else {
    triggerW3CErrorLogging(certificate, errors);
  }
};

export function* verifyCertificateSaga({ payload: certificate }: { payload: WrappedOrSignedOpenCertsDocument }) {
  try {
    yield put(verifyingCertificate());

    // https://github.com/redux-saga/redux-saga/issues/884
    const fragments: VerificationFragment[] = yield call(buildVerifier(certificate), certificate);
    trace(`Verification Status: ${JSON.stringify(fragments)}`);
    yield put(verifyingCertificateCompleted(fragments));

    const isValid = isValidOpenCert(fragments);
    // Push DOCUMENT_VERIFICATION_COMPLETED first so the GTM model reflects the current
    // verification result before any legacy analytics events (CERTIFICATE_ERROR) fire.
    pushVerificationEvent(certificate, fragments, isValid);

    if (isValid) {
      Router.push("/viewer");
      return;
    }
    const errors = getVerificationErrors(certificate, fragments);
    if (errors.length > 0) reportVerificationErrors(certificate, errors);
  } catch (e) {
    captureException(e, { tags: { saga: "verifyCertificate" } });
    yield put(verifyingCertificateErrored(e instanceof Error ? e.message : JSON.stringify(e)));
  }
}

export function* sendCertificateSaga({ payload }: { payload: { email: string; captcha: string } }) {
  try {
    // https://github.com/redux-saga/redux-saga/issues/884
    const certificate: ReturnType<typeof getCertificate> = yield select(getCertificate);
    if (!certificate) throw new Error("No certificate");
    const { email, captcha } = payload;
    const success: boolean = yield sendEmail({
      certificate,
      email,
      captcha,
    });

    if (!success) {
      throw new Error("Fail to send certificate");
    }

    yield put(sendCertificateSuccess());
  } catch (e) {
    captureException(e, { tags: { saga: "sendCertificate" } });
    if (e instanceof Error) yield put(sendCertificateFailure(e.message));
    else yield put(sendCertificateFailure(JSON.stringify(e)));
  }
}
type Await<T> = T extends PromiseLike<infer U> ? U : T;

export function* generateShareLinkSaga() {
  try {
    yield put(generateShareLinkReset());
    // https://github.com/redux-saga/redux-saga/issues/884
    const certificate: ReturnType<typeof getCertificate> = yield select(getCertificate);
    if (!certificate) {
      throw new Error("No certificate");
    }
    const success: Await<ReturnType<typeof generateLink>> = yield generateLink(certificate);

    if (!success) {
      throw new Error("Fail to generate certificate share link");
    }

    yield put(generateShareLinkSuccess(success));
  } catch (e) {
    captureException(e, { tags: { saga: "generateShareLink" } });
    if (e instanceof Error) yield put(generateShareLinkFailure(e.message));
    else yield put(generateShareLinkFailure(JSON.stringify(e)));
  }
}

export function* retrieveCertificateByActionSaga({
  payload: { uri, key: payloadKey, anchorKey },
}: {
  payload: { uri: string; key?: string; anchorKey?: string };
}) {
  try {
    yield put(retrieveCertificateByActionPending());

    // TODO fix the type :)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let certificate: Record<string, any> = yield window.fetch(uri).then((response) => {
      if (response.status >= 400 && response.status < 600) {
        throw new Error(`Unable to load the certificate from ${uri}`);
      }
      return response.json();
    });
    certificate = certificate.document || certificate; // opencerts-function returns the document in a nested document object

    if (!certificate) {
      throw new Error(`Certificate at address ${uri} is empty`);
    }

    const key = anchorKey || payloadKey;

    if (isEncrypted(certificate)) {
      if (!key) {
        // key is missing, throw error
        throw new Error(`Key is required to decrypt certificate but received key=${key} and type=${certificate.type}`);
      }

      // Key is provided, decrypt document
      try {
        certificate = JSON.parse(
          decryptString({
            tag: certificate.tag,
            cipherText: certificate.cipherText,
            iv: certificate.iv,
            key,
            type: certificate.type,
          })
        );
      } catch (e) {
        throw new Error(`Error decrypting message with key=${key} and type=${certificate.type}`);
      }
    }

    yield put(updateCertificate(certificate as WrappedOrSignedOpenCertsDocument));
    yield put(retrieveCertificateByActionSuccess());
  } catch (e) {
    captureException(e, { tags: { saga: "retrieveCertificateByAction" } });
    if (e instanceof Error) yield put(retrieveCertificateByActionFailure(e.message));
    else yield put(retrieveCertificateByActionFailure(JSON.stringify(e)));
  }
}

export const sagas = [
  takeEvery(retrieveCertificateByAction, retrieveCertificateByActionSaga),
  takeEvery(updateCertificate, verifyCertificateSaga),
  takeEvery(sendCertificate, sendCertificateSaga),
  takeEvery(generateShareLink, generateShareLinkSaga),
];
