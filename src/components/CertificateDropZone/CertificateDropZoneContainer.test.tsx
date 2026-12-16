import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Router from "next/router";
import React from "react";
import { Provider } from "react-redux";
import { NETWORK_NAME } from "../../config";
import { rootReducer } from "../../reducers";
import { getCertificate } from "../../reducers/certificate.selectors";
import {
  retrieveCertificateByActionFailure,
  updateCertificate,
  verifyingCertificate,
} from "../../reducers/certificate.slice";
import { CertificateDropZoneContainer } from "./CertificateDropZoneContainer";

jest.mock("next/router", () => ({ __esModule: true, default: { prefetch: jest.fn() } }));

// The status views are tested on their own; this stand-in shows the props the container hands them.
jest.mock("./CertificateVerificationStatus", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  CertificateVerificationStatus: (props: any) => (
    <div data-testid="status">
      <span data-testid="file-error">{String(props.fileError)}</span>
      <span data-testid="verifying">{String(props.verifying)}</span>
      <span data-testid="retrieval-error">{String(props.retrieveCertificateByActionError)}</span>
      <button type="button" onClick={props.resetData}>
        reset
      </button>
    </div>
  ),
}));

const DEMO_CERT = `/static/demo/${NETWORK_NAME}.opencert`;
const CERTIFICATE = { version: "https://schema.openattestation.com/2.0/schema.json", data: { id: "demo" } };

// jsdom 16 has no Blob#text, which the container reads files with.
if (!Blob.prototype.text) {
  Blob.prototype.text = function text(this: Blob): Promise<string> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(this);
    });
  };
}

/** A dropped file whose contents are the given text. */
const fileOf = (text: string, name = "cert.opencert"): File =>
  ({ name, type: "", size: text.length, text: () => Promise.resolve(text) } as unknown as File);

const renderDropZone = () => {
  const store = configureStore({ reducer: rootReducer });
  const view = render(
    <Provider store={store}>
      <CertificateDropZoneContainer />
    </Provider>
  );
  // The drop target is react-dropzone's root div, which has no role or label to query by.
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  const dropZone = view.container.querySelector("#certificate-dropzone") as HTMLElement;
  return { store, dropZone };
};

const drop = async (target: HTMLElement, files: File[], getData: (format: string) => string = () => "") => {
  await act(async () => {
    fireEvent.drop(target, { dataTransfer: { files, types: ["Files"], items: [], getData } });
  });
};

describe("certificateDropZoneContainer", () => {
  it("prefetches the viewer on mount", () => {
    renderDropZone();

    expect(Router.prefetch).toHaveBeenCalledWith("/viewer");
  });

  it("passes the store's verification state to the status view", () => {
    const { store } = renderDropZone();

    act(() => {
      store.dispatch(verifyingCertificate());
      store.dispatch(retrieveCertificateByActionFailure("Unable to load"));
    });

    expect(screen.getByTestId("verifying")).toHaveTextContent("true");
    expect(screen.getByTestId("retrieval-error")).toHaveTextContent("Unable to load");
  });

  it("loads a dropped certificate into the store", async () => {
    const { store, dropZone } = renderDropZone();

    await drop(dropZone, [fileOf(JSON.stringify(CERTIFICATE))]);

    await waitFor(() => expect(getCertificate(store.getState())).toStrictEqual(CERTIFICATE));
    expect(screen.getByTestId("file-error")).toHaveTextContent("false");
  });

  it("loads a certificate chosen with the file picker", async () => {
    const { store, dropZone } = renderDropZone();
    // react-dropzone's hidden file input has no accessible role
    // eslint-disable-next-line testing-library/no-node-access
    const input = dropZone.querySelector("input") as HTMLInputElement;

    await act(async () => {
      fireEvent.change(input, { target: { files: [fileOf(JSON.stringify(CERTIFICATE))] } });
    });

    await waitFor(() => expect(getCertificate(store.getState())).toStrictEqual(CERTIFICATE));
  });

  it("shows a file error for a file that is not JSON", async () => {
    const { store, dropZone } = renderDropZone();

    await drop(dropZone, [fileOf("not json")]);

    await waitFor(() => expect(screen.getByTestId("file-error")).toHaveTextContent("true"));
    expect(getCertificate(store.getState())).toBeNull();
  });

  it("clears an earlier file error once a valid certificate is dropped", async () => {
    const { dropZone } = renderDropZone();
    await drop(dropZone, [fileOf("not json")]);
    await waitFor(() => expect(screen.getByTestId("file-error")).toHaveTextContent("true"));

    await drop(dropZone, [fileOf(JSON.stringify(CERTIFICATE))]);

    await waitFor(() => expect(screen.getByTestId("file-error")).toHaveTextContent("false"));
  });

  it("ignores a drop with no files", async () => {
    const { store, dropZone } = renderDropZone();

    await drop(dropZone, []);

    expect(getCertificate(store.getState())).toBeNull();
    expect(screen.getByTestId("file-error")).toHaveTextContent("false");
  });

  it("fetches the demo certificate when the demo is dragged in", async () => {
    const originalFetch = window.fetch;
    const fetchStub = jest
      .fn()
      .mockResolvedValue({ blob: () => Promise.resolve(new Blob([JSON.stringify(CERTIFICATE)])) });
    window.fetch = fetchStub;
    const { store, dropZone } = renderDropZone();

    await drop(dropZone, [], (format) => (format === DEMO_CERT ? "true" : ""));

    await waitFor(() => expect(getCertificate(store.getState())).toStrictEqual(CERTIFICATE));
    expect(fetchStub).toHaveBeenCalledWith(DEMO_CERT);
    window.fetch = originalFetch;
  });

  it("resets the certificate state when the status view asks to", () => {
    const { store } = renderDropZone();
    act(() => {
      store.dispatch(updateCertificate(CERTIFICATE as never));
    });

    fireEvent.click(screen.getByRole("button", { name: "reset" }));

    expect(getCertificate(store.getState())).toBeNull();
  });
});
