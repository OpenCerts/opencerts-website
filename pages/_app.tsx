import { captureException } from "@sentry/nextjs";
import { mapValues } from "lodash";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore repository has been archived, will wait to upgrade to fix
import App from "next/app";
import { DefaultSeo } from "next-seo";
import React from "react";
import { useDispatch } from "react-redux";
import { MigrationBannerContainer } from "../src/components/MigrationBanner";
import { DEFAULT_SEO, ENVIRONMENT } from "../src/config";
import { updateFeatureToggles } from "../src/reducers/featureToggle.slice";
import { wrapper } from "../src/store";
import "../src/tailwind.css";

const FeatureFlagLoader: React.FunctionComponent<{
  children: React.ReactNode;
}> = ({ children }) => {
  const dispatch = useDispatch();
  React.useEffect(() => {
    const run = async (): Promise<void> => {
      const featureToggle = await window
        .fetch("https://s3-ap-southeast-1.amazonaws.com/opencerts.io/feature-toggle.json", {
          method: "GET",
          // The file has no Cache-Control header: always revalidate so that a toggle change reaches returning visitors
          cache: "no-cache",
        })
        .then((response) => response.json());
      dispatch(updateFeatureToggles(mapValues(featureToggle, ENVIRONMENT)));
    };
    run().catch((e) => captureException(e, { tags: { area: "featureFlags" } }));
  }, [dispatch]);
  return <>{children}</>;
};

class MyApp extends App {
  render(): JSX.Element {
    const { Component, pageProps } = this.props;
    return (
      <FeatureFlagLoader>
        <DefaultSeo {...DEFAULT_SEO} />
        <MigrationBannerContainer />
        <Component {...pageProps} />
      </FeatureFlagLoader>
    );
  }
}

export default wrapper.withRedux(MyApp);
