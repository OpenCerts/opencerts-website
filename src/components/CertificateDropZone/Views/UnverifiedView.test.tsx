import { render, screen } from "@testing-library/react";
import { OpenAttestationEthereumDocumentStoreStatusCode } from "@tradetrust-tt/tt-verify";
import { fragments as trustvcFragments, VerificationFragment } from "@trustvc/trustvc";

const { W3CVpCode } = trustvcFragments as unknown as { W3CVpCode: Record<string, number> };
import React from "react";
import { MESSAGES, TYPES } from "../../../constants/VerificationErrorMessages";
import singleCredential from "../../tests/fixture/presentations/valid/single_credential.json";
import { UnverifiedView } from "./UnverifiedView";

const invalid = (name: string, type: string, message: string, code = 0, credentialIndices: number[] = []) =>
  ({
    name,
    type,
    status: "INVALID",
    reason: { code, codeString: String(code), message },
    data: { credentialIndices },
  } as unknown as VerificationFragment);

const valid = (name: string, type: string): VerificationFragment =>
  ({ name, type, status: "VALID", data: true } as VerificationFragment);

describe("unverifiedView", () => {
  it("reports a certificate failure with the certificate copy", () => {
    const fragments = [
      invalid("OpenAttestationHash", "DOCUMENT_INTEGRITY", "Certificate has been tampered with"),
      valid("OpenAttestationEthereumDocumentStoreStatus", "DOCUMENT_STATUS"),
      valid("OpenAttestationDnsTxtIdentityProof", "ISSUER_IDENTITY"),
    ];

    render(<UnverifiedView resetData={jest.fn()} verificationStatus={fragments} />);

    expect(screen.getByText("This certificate is not valid")).toBeInTheDocument();
    expect(screen.getByText(MESSAGES[TYPES.HASH].failureTitle)).toBeInTheDocument();
  });

  /**
   * A presentation's fragments land on the same types a certificate's do, so without the
   * presentation rules a revoked embedded credential reads as "Certificate not issued" and
   * points the holder at the wrong party.
   */
  it("blames the embedded credential, and its issuer, for a revoked credential", () => {
    const fragments = [
      valid("W3CVpSignatureIntegrity", "DOCUMENT_INTEGRITY"),
      invalid("W3CVpCredentialStatus", "DOCUMENT_STATUS", "verifier prose, never shown", W3CVpCode.CREDENTIAL_REVOKED, [
        0,
      ]),
      valid("W3CVpIssuerIdentity", "ISSUER_IDENTITY"),
    ];

    render(
      <UnverifiedView resetData={jest.fn()} verificationStatus={fragments} document={singleCredential as never} />
    );

    expect(screen.getByText("Credential revoked")).toBeInTheDocument();
    expect(screen.getByText(/Credential 1/)).toBeInTheDocument();
    expect(screen.getByText(/issuing authority/)).toBeInTheDocument();
    // The credential-shaped copy must not appear alongside it.
    expect(screen.queryByText("Certificate not issued")).not.toBeInTheDocument();
  });

  it("sends an expired presentation back to the holder", () => {
    const fragments = [
      invalid(
        "W3CVpCredentialStatus",
        "DOCUMENT_STATUS",
        "verifier prose, never shown",
        W3CVpCode.PRESENTATION_EXPIRED
      ),
    ];

    render(
      <UnverifiedView resetData={jest.fn()} verificationStatus={fragments} document={singleCredential as never} />
    );

    expect(screen.getByText("Presentation expired")).toBeInTheDocument();
    expect(screen.getByText(/ask the holder to present the credentials again/)).toBeInTheDocument();
  });

  describe("a single W3C credential whose status check failed", () => {
    // trustvc's W3CCredentialStatusCode values.
    const REVOKED = 11;
    const SUSPENDED = 12;
    const REVOKED_AND_SUSPENDED = 101;
    const UNEXPECTED_ERROR = 4;

    const w3cCredential = (status: VerificationFragment): VerificationFragment[] => [
      valid("EcdsaW3CSignatureIntegrity", "DOCUMENT_INTEGRITY"),
      status,
      valid("W3CIssuerIdentity", "ISSUER_IDENTITY"),
    ];
    const statusError = {
      name: "W3CCredentialStatus",
      type: "DOCUMENT_STATUS",
      status: "ERROR",
      reason: { code: UNEXPECTED_ERROR, codeString: "ERROR", message: "verifier prose, never shown" },
    } as unknown as VerificationFragment;

    const renderFailure = (fragments: VerificationFragment[]) => {
      render(<UnverifiedView resetData={jest.fn()} verificationStatus={fragments} />);
      expect(screen.getByText("This certificate is not valid")).toBeInTheDocument();
      expect(screen.getAllByTestId("invalid-message")).toHaveLength(1);
      expect(screen.queryByText(MESSAGES[TYPES.ETHERS_UNHANDLED_ERROR].failureTitle)).not.toBeInTheDocument();
    };

    it("shows the revoked message for a revoked credential", () => {
      renderFailure(w3cCredential(invalid("W3CCredentialStatus", "DOCUMENT_STATUS", "prose", REVOKED)));
      expect(screen.getByText("Certificate has been revoked")).toBeInTheDocument();
      expect(screen.getByText(MESSAGES[TYPES.REVOKED].failureMessage)).toBeInTheDocument();
    });

    it("shows the suspended message for a suspended credential", () => {
      renderFailure(w3cCredential(invalid("W3CCredentialStatus", "DOCUMENT_STATUS", "prose", SUSPENDED)));
      expect(screen.getByText("Certificate has been suspended")).toBeInTheDocument();
      expect(
        screen.getByText(
          "This certificate has been suspended by your issuing institution. Please contact your issuing institution for more details."
        )
      ).toBeInTheDocument();
    });

    it("shows only the revoked message for a credential that is both revoked and suspended", () => {
      renderFailure(w3cCredential(invalid("W3CCredentialStatus", "DOCUMENT_STATUS", "prose", REVOKED_AND_SUSPENDED)));
      expect(screen.getByText("Certificate has been revoked")).toBeInTheDocument();
      expect(screen.queryByText("Certificate has been suspended")).not.toBeInTheDocument();
    });

    it("says the status could not be checked when the status list errored", () => {
      renderFailure(w3cCredential(statusError));
      expect(screen.getByText("Unable to check certificate status")).toBeInTheDocument();
      expect(
        screen.getByText(
          "We could not check whether this certificate has been revoked or suspended. Please try again later. If this issue persists, contact your issuing institution."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText("verifier prose, never shown")).not.toBeInTheDocument();
    });

    it("still reports a tampered credential as tampered", () => {
      render(
        <UnverifiedView
          resetData={jest.fn()}
          verificationStatus={[
            invalid("EcdsaW3CSignatureIntegrity", "DOCUMENT_INTEGRITY", "prose"),
            valid("W3CCredentialStatus", "DOCUMENT_STATUS"),
            valid("W3CIssuerIdentity", "ISSUER_IDENTITY"),
          ]}
        />
      );
      expect(screen.getByText(MESSAGES[TYPES.HASH].failureTitle)).toBeInTheDocument();
      expect(screen.getAllByTestId("invalid-message")).toHaveLength(1);
    });

    it("still reports an unidentified issuer as an invalid issuer identity", () => {
      render(
        <UnverifiedView
          resetData={jest.fn()}
          verificationStatus={[
            valid("EcdsaW3CSignatureIntegrity", "DOCUMENT_INTEGRITY"),
            valid("W3CCredentialStatus", "DOCUMENT_STATUS"),
            invalid("W3CIssuerIdentity", "ISSUER_IDENTITY", "prose"),
          ]}
        />
      );
      expect(screen.getByText(MESSAGES[TYPES.IDENTITY].failureTitle)).toBeInTheDocument();
      expect(screen.getAllByTestId("invalid-message")).toHaveLength(1);
    });
  });

  describe("regressions outside single W3C credentials", () => {
    it("still shows the revoked message for a revoked OpenAttestation certificate", () => {
      const fragments = [
        valid("OpenAttestationHash", "DOCUMENT_INTEGRITY"),
        invalid(
          "OpenAttestationEthereumDocumentStoreStatus",
          "DOCUMENT_STATUS",
          "Certificate has been revoked",
          OpenAttestationEthereumDocumentStoreStatusCode.DOCUMENT_REVOKED
        ),
        valid("OpenAttestationDnsTxtIdentityProof", "ISSUER_IDENTITY"),
      ];

      render(<UnverifiedView resetData={jest.fn()} verificationStatus={fragments} />);

      expect(screen.getByText("This certificate is not valid")).toBeInTheDocument();
      expect(screen.getByText(MESSAGES[TYPES.REVOKED].failureTitle)).toBeInTheDocument();
      expect(screen.getAllByTestId("invalid-message")).toHaveLength(1);
    });

    it("still shows the presentation copy, not the certificate copy, for a revoked credential in a presentation", () => {
      const fragments = [
        valid("W3CVpSignatureIntegrity", "DOCUMENT_INTEGRITY"),
        invalid("W3CVpCredentialStatus", "DOCUMENT_STATUS", "prose", W3CVpCode.CREDENTIAL_REVOKED, [0]),
        valid("W3CVpIssuerIdentity", "ISSUER_IDENTITY"),
      ];

      render(
        <UnverifiedView resetData={jest.fn()} verificationStatus={fragments} document={singleCredential as never} />
      );

      expect(screen.getByText("This presentation is not valid")).toBeInTheDocument();
      expect(screen.getByText("Credential revoked")).toBeInTheDocument();
      expect(screen.queryByText(MESSAGES[TYPES.REVOKED].failureTitle)).not.toBeInTheDocument();
    });
  });
});
