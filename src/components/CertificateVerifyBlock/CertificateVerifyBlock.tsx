import { ValidDnsDidVerificationStatus, ValidDnsTxtVerificationStatus } from "@tradetrust-tt/tt-verify";
import {
  getDataV2,
  isWrappedV2Document,
  isWrappedV3Document,
  SignedVerifiableCredential,
  utils,
  v2,
  v3,
  VerificationFragment,
  WrappedDocument,
  getOpencertsRegistryVerifierFragment,
  OpencertsRegistryVerificationValidData,
  vc,
} from "@trustvc/trustvc";
import React, { useState } from "react";
import { WrappedOrSignedOpenCertsDocument } from "../../shared";
import { getPresentationHolder, isVerifiablePresentation } from "../../utils/presentation";
import { icons } from "../ViewerPageImages";
import { DetailedCertificateVerifyBlock } from "./DetailedCertificateVerifyBlock";

interface IssuerIdentity {
  name: string;
  location: string;
  from: "registry" | "dns-txt" | "dns-did" | "unknown";
  // Position in the document's issuers array: fixed and unique, unlike name or location (two
  // issuers can share a domain), so it is what the rendered list is keyed by.
  issuerIndex: number;
}

export const getV2IdentityVerificationText = (
  verificationStatus: VerificationFragment[],
  document: WrappedDocument<v2.OpenAttestationDocument>
): JSX.Element => {
  const data = getDataV2(document);
  const registryFragment = getOpencertsRegistryVerifierFragment(verificationStatus);
  const dnsTxtFragment = utils.getOpenAttestationDnsTxtIdentityProofFragment(verificationStatus);
  const dnsDidFragment = utils.getOpenAttestationDnsDidIdentityProofFragment(verificationStatus);

  const identities = data.issuers
    .map((issuer, index): IssuerIdentity => {
      // retrieve the issuer identity from the fragment. for each issuer, only one identity must be retrieved
      // 1. check registry fragment and return the location if the fragment is valid
      // 2. otherwise check dns fragment and return the location if the fragment is valid
      // 2. otherwise check did-dns fragment and return the location if the fragment is valid
      // 3. otherwise return default value
      const indexedRegistryFragment = Array.isArray(registryFragment?.data) ? registryFragment?.data[index] : undefined;
      const indexedDnsTxtFragment = Array.isArray(dnsTxtFragment?.data) ? dnsTxtFragment?.data[index] : undefined;
      const indexedDnsDidFragment = Array.isArray(dnsDidFragment?.data) ? dnsDidFragment?.data[index] : undefined;

      if (OpencertsRegistryVerificationValidData.guard(indexedRegistryFragment))
        return {
          name: indexedRegistryFragment.name.toUpperCase(),
          location: issuer.identityProof?.location?.toUpperCase() || "",
          from: "registry",
          issuerIndex: index,
        };
      else if (ValidDnsTxtVerificationStatus.guard(indexedDnsTxtFragment))
        return {
          name: issuer.name.toUpperCase(),
          location: indexedDnsTxtFragment.location.toUpperCase(),
          from: "dns-txt",
          issuerIndex: index,
        };
      else if (ValidDnsDidVerificationStatus.guard(indexedDnsDidFragment))
        return {
          name: issuer.name.toUpperCase(),
          location: indexedDnsDidFragment.location.toUpperCase(),
          from: "dns-did",
          issuerIndex: index,
        };
      else return { name: "", location: "", from: "unknown", issuerIndex: index };
    })
    .filter((id) => id.from !== "unknown")
    // sort by registry first. then by location
    .sort((id1, id2) => {
      if (id1.from === "registry" && id2.from === "registry") return id1.name.localeCompare(id2.name);
      else if (id1.from === "registry") return -1;
      else if (id2.from === "registry") return 1;
      else return id1.location.localeCompare(id2.location);
    });

  if (identities.length > 0) {
    const isTrusted = (location: string): boolean => {
      const TRUSTED_TLDS = process.env.TRUSTED_TLDS?.split(",");
      return TRUSTED_TLDS ? TRUSTED_TLDS.some((tld) => location.toUpperCase().endsWith(tld.toUpperCase())) : false;
    };

    return (
      <ol>
        {identities.map((id, i) => {
          const props = { ...(i !== identities.length - 1 && { className: "my-2" }) };

          if (id.location && (id.from === "registry" || isTrusted(id.location)))
            return (
              <li key={id.issuerIndex} {...props}>
                {id.location}
                <br />
                {id.name}
              </li>
            );
          else if (id.from === "registry")
            return (
              <li key={id.issuerIndex} {...props}>
                {id.name}
              </li>
            );
          else
            return (
              <li key={id.issuerIndex} {...props}>
                {id.location}
              </li>
            );
        })}
      </ol>
    );
  }

  return <>Unknown</>;
};

export const getV3IdentityVerificationText = (document: WrappedDocument<v3.OpenAttestationDocument>): string => {
  return document.openAttestationMetadata.identityProof.identifier.toUpperCase();
};

export const getW3CIdentityVerificationText = (document: SignedVerifiableCredential): string => {
  return (typeof document?.issuer === "string" ? document?.issuer : document?.issuer?.id)?.toUpperCase();
};

/** Who issued (or, for a presentation, presented) the document, as shown on the status block. */
const getIdentityText = (
  document: WrappedOrSignedOpenCertsDocument,
  verificationStatus: VerificationFragment[]
): React.ReactNode => {
  if (isVerifiablePresentation(document)) return getPresentationHolder(document);
  if (isWrappedV2Document(document)) return getV2IdentityVerificationText(verificationStatus, document);
  if (isWrappedV3Document(document)) return getV3IdentityVerificationText(document);
  if (vc.isSignedDocument(document)) {
    return getW3CIdentityVerificationText(document as unknown as SignedVerifiableCredential);
  }
  return "Unknown";
};

interface SimpleVerifyBlockProps {
  detailedViewVisible: boolean;
  verificationStatus: VerificationFragment[];
  toggleDetailedViewVisible: () => void;
  document: WrappedOrSignedOpenCertsDocument;
}
const SimpleVerifyBlock: React.FunctionComponent<SimpleVerifyBlockProps> = (props) => {
  // Not a native <button>: it wraps block content (a heading and, for v2, an issuer list),
  // which a <button> may not contain. So it gets the button role and keyboard support instead.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault(); // stop Space from scrolling the page
      props.toggleDetailedViewVisible();
    }
  };

  return (
    <div
      id="certificate-status"
      role="button"
      tabIndex={0}
      aria-expanded={props.detailedViewVisible}
      className={`p-2 pointer bg-white text-green border border-green rounded cursor-pointer transition-shadow duration-200 ease-out shadow-sm hover:shadow-md ${
        props.detailedViewVisible ? "rounded-bl-none rounded-br-none xl:rounded-tr-none xl:rounded-bl" : ""
      }`}
      onClick={props.toggleDetailedViewVisible}
      onKeyDown={handleKeyDown}
    >
      <div className="flex flex-row items-center">
        <div className="px-2 w-auto">{icons.checkCircle()}</div>
        <h1 className="px-2 w-full font-bold text-base">
          {/* A presentation has no issuer of its own: the HOLDER asserts it, and each embedded
              credential names its own issuer on its tab. */}
          {isVerifiablePresentation(props.document) ? "Certificates presented by" : "Certificate issued by"}
          {/* break-words, not break-normal, from md up: #577 only fixed mobile, so on desktop a
              single unbroken identity — every did: issuer or holder — overflowed the frame and
              ran under the arrow. break-words leaves a domain name intact and breaks only what
              cannot fit on a line of its own. */}
          <div className="break-all md:break-words">{getIdentityText(props.document, props.verificationStatus)}</div>
        </h1>
        <div className="px-2 w-auto">
          <div className="transform rotate-90 xl:rotate-0">{icons.arrow()}</div>
        </div>
      </div>
    </div>
  );
};

interface CertificateVerifyBlockProps {
  verificationStatus: VerificationFragment[];
  document: WrappedOrSignedOpenCertsDocument;
}
export const CertificateVerifyBlock: React.FunctionComponent<CertificateVerifyBlockProps> = (props) => {
  const [detailedViewVisible, setDetailedViewVisible] = useState(false);
  const toggleDetailedViewVisible = (): void => setDetailedViewVisible(!detailedViewVisible);

  const { verificationStatus } = props;
  return (
    <div className="relative mb-4 lg:mb-0">
      <SimpleVerifyBlock
        verificationStatus={verificationStatus}
        toggleDetailedViewVisible={toggleDetailedViewVisible}
        detailedViewVisible={detailedViewVisible}
        document={props.document}
      />
      {detailedViewVisible ? (
        <DetailedCertificateVerifyBlock verificationStatus={verificationStatus} document={props.document} />
      ) : (
        ""
      )}
    </div>
  );
};
