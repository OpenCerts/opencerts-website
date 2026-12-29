import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";
import { rootReducer } from "../../reducers";
import { updateFeatureToggles } from "../../reducers/featureToggle.slice";
import { MigrationBanner, MigrationBannerContainer } from "./MigrationBanner";

const WORDING =
  "Issuers: OpenCerts is moving to TrustVC. Organisations currently issuing OpenCerts using legacy frameworks are required to migrate to TrustVC by 30 June 2027. Previously issued certificates remain valid and verifiable. Learn more";

const getBanner = () => screen.queryByRole("region", { name: "Migration notice" });
const close = () => fireEvent.click(screen.getByRole("button", { name: "Close migration notice" }));

describe("migrationBanner", () => {
  // eslint-disable-next-line jest/no-hooks
  beforeEach(() => window.localStorage.clear());
  // eslint-disable-next-line jest/no-hooks
  afterEach(() => jest.restoreAllMocks());

  it("should show the exact wording agreed with DIVC", () => {
    render(<MigrationBanner />);
    expect(getBanner()?.textContent).toBe(WORDING);
  });

  it("should open the migration guide in a new tab", () => {
    render(<MigrationBanner />);
    const link = screen.getByRole("link", { name: "Learn more" });
    expect(link).toHaveAttribute("href", "https://docs.opencerts.io/docs/migrations/oa_to_trustvc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("should stay closed on the next visit once closed", () => {
    const { unmount } = render(<MigrationBanner />);
    close();
    expect(getBanner()).toBeNull();
    unmount();
    render(<MigrationBanner />);
    expect(getBanner()).toBeNull();
  });

  it("should still show and close when the browser blocks storage", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<MigrationBanner />);
    expect(getBanner()).toBeInTheDocument();
    close();
    expect(getBanner()).toBeNull();
  });

  it.each([
    ["shown when the flag is on", { MIGRATION_BANNER: true }, true],
    ["hidden when the flag is off", { MIGRATION_BANNER: false }, false],
    ["hidden when the flag is missing", {}, false],
  ])("should be %s", (_, toggles, visible) => {
    const store = configureStore({ reducer: rootReducer });
    store.dispatch(updateFeatureToggles(toggles as Record<string, boolean>));
    render(
      <Provider store={store}>
        <MigrationBannerContainer />
      </Provider>
    );
    expect(getBanner() !== null).toBe(visible);
  });
});
