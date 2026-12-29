import React, { useState } from "react";
import { ArrowRight, Info, X } from "react-feather";
import { FeatureFlagContainer } from "../FeatureFlag";

export const MIGRATION_BANNER_FLAG = "MIGRATION_BANNER";
export const MIGRATION_BANNER_DISMISSED_KEY = "migrationBannerDismissed";
export const MIGRATION_GUIDE_URL = "https://docs.opencerts.io/docs/migrations/oa_to_trustvc";

// Accessing localStorage throws when the browser blocks site data: the banner must never break the page
const isDismissed = (): boolean => {
  try {
    return window.localStorage.getItem(MIGRATION_BANNER_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
};

const rememberDismissal = (): void => {
  try {
    window.localStorage.setItem(MIGRATION_BANNER_DISMISSED_KEY, "true");
  } catch {
    // the banner stays closed until the next page load only
  }
};

export const MigrationBanner: React.FunctionComponent = () => {
  const [dismissed, setDismissed] = useState(isDismissed);
  if (dismissed) return null;

  const onClose = (): void => {
    rememberDismissal();
    setDismissed(true);
  };

  return (
    <section aria-label="Migration notice" className="bg-blue text-white text-sm print:hidden">
      <div className="container flex items-start py-3">
        <Info className="flex-shrink-0 mr-3" size={24} aria-hidden="true" />
        {/* The wording is agreed with DIVC: any change has to go back through them */}
        <p className="flex-1 mb-0">
          <strong>Issuers:</strong> OpenCerts is moving to TrustVC. Organisations currently issuing OpenCerts using
          legacy frameworks are required to migrate to TrustVC by 30 June 2027. Previously issued certificates remain
          valid and verifiable.{" "}
          <a
            href={MIGRATION_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-white font-bold underline whitespace-nowrap"
          >
            Learn more
            <ArrowRight className="inline ml-1" size={16} aria-hidden="true" />
          </a>
        </p>
        <button type="button" className="flex-shrink-0 ml-3" aria-label="Close migration notice" onClick={onClose}>
          <X size={24} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};

export const MigrationBannerContainer: React.FunctionComponent = () => (
  <FeatureFlagContainer name={MIGRATION_BANNER_FLAG} render={() => <MigrationBanner />} />
);
