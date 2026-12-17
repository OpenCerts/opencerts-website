import { isValidOpenCert, VerificationFragment } from "@trustvc/trustvc";
import Link from "next/link";
import React from "react";
import { useDropzone } from "react-dropzone";
import { MESSAGES, TYPES } from "../../../constants/VerificationErrorMessages";
import {
  addressInvalid,
  certificateNotIssued,
  certificateRevoked,
  contractNotFound,
  invalidArgument,
  serverError,
  unhandledError,
  w3cCredentialRevoked,
  w3cCredentialStatusUnavailable,
  w3cCredentialSuspended,
} from "../../../services/fragment";
import { getPresentationFailureMessage } from "../../../services/presentationFragment";
import { WrappedOrSignedOpenCertsDocument } from "../../../shared";
import { isVerifiablePresentation } from "../../../utils/presentation";

interface DetailedErrorsProps {
  verificationStatus: VerificationFragment[];
}
const DetailedErrors: React.FunctionComponent<DetailedErrorsProps> = ({ verificationStatus }) => {
  const errors = [];
  if (!isValidOpenCert(verificationStatus, ["DOCUMENT_INTEGRITY"])) {
    errors.push(TYPES.HASH);
  }
  if (!isValidOpenCert(verificationStatus, ["ISSUER_IDENTITY"])) {
    errors.push(TYPES.IDENTITY);
  }

  if (!isValidOpenCert(verificationStatus, ["DOCUMENT_STATUS"])) {
    if (certificateRevoked(verificationStatus) || w3cCredentialRevoked(verificationStatus)) errors.push(TYPES.REVOKED);
    else if (w3cCredentialSuspended(verificationStatus)) errors.push(TYPES.SUSPENDED);
    else if (w3cCredentialStatusUnavailable(verificationStatus)) errors.push(TYPES.STATUS_UNAVAILABLE);
    else if (addressInvalid(verificationStatus)) {
      // if the error is because the address is invalid, then get rid of all errors and only keep this one
      errors.splice(0, errors.length);
      errors.push(TYPES.ADDRESS_INVALID);
    } else if (contractNotFound(verificationStatus)) {
      // if the error is because the contract cannot be found, then get rid of all errors and only keep this one
      errors.splice(0, errors.length);
      errors.push(TYPES.CONTRACT_NOT_FOUND);
    } else if (serverError(verificationStatus)) {
      // if the error is because cannot connect to Ethereum, then get rid of all errors and only keep this one
      errors.splice(0, errors.length);
      errors.push(TYPES.SERVER_ERROR);
    } else if (invalidArgument(verificationStatus)) {
      // this error is caused when the merkle root is wrong, and should always be shown with the DOCUMENT_INTEGRITY error
      errors.push(TYPES.INVALID_ARGUMENT);
    } else if (certificateNotIssued(verificationStatus)) errors.push(TYPES.ISSUED);
    else {
      // if it's some unhandled error that we didn't foresee, then get rid of all errors and only keep this one
      errors.splice(0, errors.length);
      errors.push(TYPES.ETHERS_UNHANDLED_ERROR);
    }
  }
  const renderedError = errors.map((errorType) => (
    <div data-testid="invalid-message" className="text-pink mt-4 mb-8" key={errorType}>
      <p className="text-md font-bold">{MESSAGES[errorType].failureTitle}</p>
      <p>{MESSAGES[errorType].failureMessage}</p>
    </div>
  ));
  return <div id="error-tab">{renderedError}</div>;
};

/**
 * A presentation's fragments land on the same three types a credential's do, so DetailedErrors
 * would report a revoked credential as "Certificate not issued" and an unresolvable issuer as
 * tampering. The presentation rules match on the verifier's own reason instead.
 */
interface PresentationErrorProps {
  verificationStatus: VerificationFragment[];
  document: unknown;
}
const PresentationError: React.FunctionComponent<PresentationErrorProps> = ({ verificationStatus, document }) => {
  const failure = getPresentationFailureMessage(verificationStatus, document);
  if (!failure) return null;
  return (
    <div id="error-tab">
      <div data-testid="invalid-message" className="text-pink mt-4 mb-8">
        <p className="text-md font-bold">{failure.failureTitle}</p>
        <p>{failure.failureMessage}</p>
      </div>
    </div>
  );
};

interface UnverifiedViewProps {
  resetData: () => void;
  verificationStatus: VerificationFragment[];
  document?: WrappedOrSignedOpenCertsDocument | null;
}
export const UnverifiedView: React.FunctionComponent<UnverifiedViewProps> = ({
  resetData,
  verificationStatus,
  document,
}) => {
  const isPresentation = isVerifiablePresentation(document);
  let label = isPresentation ? "This presentation is not valid" : "This certificate is not valid";
  if (serverError(verificationStatus)) {
    label = "Connection error";
  } else if (unhandledError(verificationStatus)) {
    label = "Unhandled error";
  }

  return (
    <>
      <ErrorHeading title={label} />

      {isPresentation ? (
        <PresentationError verificationStatus={verificationStatus} document={document} />
      ) : (
        <DetailedErrors verificationStatus={verificationStatus} />
      )}

      <WhatShouldIDo />

      <TryAnother resetData={resetData} />
    </>
  );
};

interface ErrorHeadingProps {
  title: string;
}

export const ErrorHeading: React.FunctionComponent<ErrorHeadingProps> = ({ title }: ErrorHeadingProps) => {
  return (
    <div className="flex flex-nowrap items-center justify-center">
      <div className="w-auto mr-4">
        <img src="/static/images/dropzone/invalid.svg" alt="error" />
      </div>
      <div className="w-auto">
        <h2 className="text-black text-lg">{title}</h2>
      </div>
    </div>
  );
};

export const WhatShouldIDo: React.FunctionComponent = () => {
  // see https://stackoverflow.com/questions/64091060/react-dropzone-prevent-inner-element-from-showing-file-picker
  const { getRootProps } = useDropzone({ noClick: true }); // doesn't work
  return (
    <Link href="/faq">
      <div
        className="button bg-pink hover:bg-pink-600 w-56 mx-auto mb-8"
        {...getRootProps({
          onClick: (event) => event.stopPropagation(), // this is bad, but we'll use it for now until there's a fix
        })}
      >
        What should I do?
      </div>
    </Link>
  );
};

interface TryAnotherProps {
  resetData: () => void;
}

export const TryAnother: React.FunctionComponent<TryAnotherProps> = ({ resetData }: TryAnotherProps) => {
  return (
    <button
      type="button"
      className="ease-colors text-gray-700 hover:text-gray-900 underline block mx-auto"
      onClick={() => {
        resetData();
      }}
    >
      Try another
    </button>
  );
};
