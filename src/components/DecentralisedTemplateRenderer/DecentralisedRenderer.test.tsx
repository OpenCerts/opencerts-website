import { act, fireEvent, render, screen } from "@testing-library/react";
import { WrappedDocument, getDataV2, obfuscateDocument, v2 as oaV2 } from "@trustvc/trustvc";
import React, { createRef } from "react";
import { ANALYTICS_EVENTS } from "../../constants/analyticsEvents";
import v3Fixture from "../../integration/v3/fixture/dns-did-signed.json";
import { WrappedOrSignedOpenCertsDocument } from "../../shared";
import {
  analyticsEvent,
  sendEventCertificateDetails,
  triggerV2RendererTimeoutLogging,
  triggerV3RendererTimeoutLogging,
  triggerW3CRendererTimeoutLogging,
} from "../Analytics";
import w3cPresentation from "../tests/fixture/presentations/valid/single_credential.json";
import v2Fixture from "../tests/fixture/sample-dns-verified.json";
import DecentralisedRenderer from "./DecentralisedRenderer";

// The frame connector mounts a cross-origin iframe; the stand-in exposes the callbacks the renderer
// hands it so tests can play the frame's side of the conversation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFrame: { dispatch?: (action: any) => void; onConnected?: (toFrame: any) => void; props?: any } = {};
jest.mock("@trustvc/decentralized-renderer-react-components", () => ({
  print: () => ({ type: "PRINT" }),
  selectTemplate: (payload: string) => ({ type: "SELECT_TEMPLATE", payload }),
  renderDocument: (payload: unknown) => ({ type: "RENDER_DOCUMENT", payload }),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  FrameConnector: (props: any) => {
    mockFrame.dispatch = props.dispatch;
    mockFrame.onConnected = props.onConnected;
    mockFrame.props = props;
    return <iframe title="renderer" src={props.source} />;
  },
}));

jest.mock("@trustvc/trustvc", () => {
  const actual = jest.requireActual("@trustvc/trustvc");
  return { ...actual, obfuscateDocument: jest.fn((document) => ({ ...document, obfuscated: true })) };
});

jest.mock("../Analytics", () => ({
  analyticsEvent: jest.fn(),
  sendEventCertificateDetails: jest.fn(),
  triggerV2RendererTimeoutLogging: jest.fn(),
  triggerV3RendererTimeoutLogging: jest.fn(),
  triggerW3CRendererTimeoutLogging: jest.fn(),
}));

jest.mock("../MultiTabs", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  MutiTabsContainer: ({ templates, onSelectTemplate, showViewAnother }: any) => (
    <div data-testid="tabs" data-show-view-another={String(showViewAnother)}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {templates.map((template: any) => (
        <button type="button" key={template.id} onClick={() => onSelectTemplate(template.id)}>
          {template.label}
        </button>
      ))}
    </div>
  ),
}));

const asDocument = (document: unknown): WrappedOrSignedOpenCertsDocument =>
  document as WrappedOrSignedOpenCertsDocument;
const v2 = asDocument(v2Fixture);
const v2Data = getDataV2(v2Fixture as unknown as WrappedDocument<oaV2.OpenAttestationDocument>);
const v3 = asDocument(v3Fixture);
const w3cCredential = [w3cPresentation.verifiableCredential].flat()[0];
const w3c = asDocument(w3cCredential);

const renderRenderer = (rawDocument: WrappedOrSignedOpenCertsDocument, extra: { showViewAnother?: boolean } = {}) => {
  const forwardedRef = createRef<{ print: () => void } | undefined>();
  const updateObfuscatedCertificate = jest.fn();
  render(
    <DecentralisedRenderer
      rawDocument={rawDocument}
      updateObfuscatedCertificate={updateObfuscatedCertificate}
      forwardedRef={forwardedRef}
      {...extra}
    />
  );
  return { forwardedRef, updateObfuscatedCertificate };
};

/** Connects the frame, returning the spy that receives the host's actions. */
const connect = (): jest.Mock => {
  const toFrame = jest.fn();
  act(() => mockFrame.onConnected?.(toFrame));
  return toFrame;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fromFrame = (action: any): void => {
  act(() => mockFrame.dispatch?.(action));
};

const TEMPLATES = [
  { id: "certificate", label: "Certificate" },
  { id: "transcript", label: "Transcript" },
];

describe("decentralisedRenderer", () => {
  describe("rendering", () => {
    it("loads the document's template url and shows a loader until the frame connects", () => {
      renderRenderer(v2);

      expect(mockFrame.props.source).toBe((v2Data.$template as { url: string }).url);
      expect(screen.getByText("Loading Renderer...")).toBeInTheDocument();
      expect(screen.getByTestId("tabs")).toHaveAttribute("data-show-view-another", "true");
    });

    it("hides the view-another button when asked to", () => {
      renderRenderer(v2, { showViewAnother: false });

      expect(screen.getByTestId("tabs")).toHaveAttribute("data-show-view-another", "false");
    });

    it("sends the document to the frame once connected", () => {
      renderRenderer(v2);

      const toFrame = connect();

      expect(toFrame).toHaveBeenCalledWith({
        type: "RENDER_DOCUMENT",
        payload: { document: v2Data, rawDocument: v2 },
      });
    });

    it("sizes the frame to the reported height plus room for a scrollbar", () => {
      renderRenderer(v2);

      fromFrame({ type: "UPDATE_HEIGHT", payload: 300 });

      expect(mockFrame.props.style).toStrictEqual({ height: "320px" });
    });

    it("lists the frame's templates as tabs, except the print template", () => {
      renderRenderer(v2);

      fromFrame({ type: "UPDATE_TEMPLATES", payload: [...TEMPLATES, { id: "print", label: "Print" }] });

      expect(screen.getByRole("button", { name: "Certificate" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Transcript" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Print" })).not.toBeInTheDocument();
    });

    it("selects a tab's template in the frame", () => {
      renderRenderer(v2);
      const toFrame = connect();
      fromFrame({ type: "UPDATE_TEMPLATES", payload: TEMPLATES });

      fireEvent.click(screen.getByRole("button", { name: "Transcript" }));

      expect(toFrame).toHaveBeenLastCalledWith({ type: "SELECT_TEMPLATE", payload: "transcript" });
    });

    it("ignores a tab click before the frame connects", () => {
      renderRenderer(v2);
      fromFrame({ type: "UPDATE_TEMPLATES", payload: TEMPLATES });

      expect(() => fireEvent.click(screen.getByRole("button", { name: "Transcript" }))).not.toThrow();
    });
  });

  describe("obfuscation", () => {
    it.each([
      ["a v2", v2],
      ["a v3", v3],
    ])("obfuscates the field in %s document and re-renders it", (_, document) => {
      const { updateObfuscatedCertificate } = renderRenderer(document);
      const toFrame = connect();

      fromFrame({ type: "OBFUSCATE", payload: "recipient.name" });

      const obfuscated = { ...document, obfuscated: true };
      expect(obfuscateDocument).toHaveBeenCalledWith(document, "recipient.name");
      expect(updateObfuscatedCertificate).toHaveBeenCalledWith(obfuscated);
      expect(toFrame).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: "RENDER_DOCUMENT",
          payload: expect.objectContaining({ rawDocument: document }),
        })
      );
    });

    it("still updates the certificate when the frame is not connected", () => {
      const { updateObfuscatedCertificate } = renderRenderer(v2);

      fromFrame({ type: "OBFUSCATE", payload: "recipient.name" });

      expect(updateObfuscatedCertificate).toHaveBeenCalledTimes(1);
    });
  });

  describe("timeout", () => {
    it.each([
      ["a v2", v2, triggerV2RendererTimeoutLogging],
      ["a v3", v3, triggerV3RendererTimeoutLogging],
      ["a W3C", w3c, triggerW3CRendererTimeoutLogging],
    ])("logs the timeout for %s document and drops the loader", (_, document, logger) => {
      renderRenderer(document);

      fromFrame({ type: "TIMEOUT" });

      expect(logger).toHaveBeenCalledWith(document);
      expect(screen.queryByText("Loading Renderer...")).not.toBeInTheDocument();
    });
  });

  describe("printing", () => {
    // eslint-disable-next-line jest/no-hooks
    afterEach(() => {
      jest.useRealTimers();
    });

    it("does nothing before the frame connects", () => {
      const { forwardedRef } = renderRenderer(v2);

      expect(() => forwardedRef.current?.print()).not.toThrow();
    });

    it("prints the current template when there is no print template", () => {
      const { forwardedRef } = renderRenderer(v2);
      const toFrame = connect();

      forwardedRef.current?.print();

      expect(toFrame).toHaveBeenLastCalledWith({ type: "PRINT" });
    });

    it("switches to the print template, prints, then restores the selected tab", () => {
      jest.useFakeTimers();
      const { forwardedRef } = renderRenderer(v2);
      const toFrame = connect();
      fromFrame({ type: "UPDATE_TEMPLATES", payload: [...TEMPLATES, { id: "print", label: "Print" }] });
      fireEvent.click(screen.getByRole("button", { name: "Transcript" }));
      toFrame.mockClear();

      forwardedRef.current?.print();
      // mock.calls arrays come from another realm, so toStrictEqual rejects them on prototype alone
      // eslint-disable-next-line jest/prefer-strict-equal
      expect(toFrame.mock.calls).toEqual([[{ type: "SELECT_TEMPLATE", payload: "print" }]]);

      jest.advanceTimersByTime(500);
      // eslint-disable-next-line jest/prefer-strict-equal
      expect(toFrame.mock.calls).toEqual([
        [{ type: "SELECT_TEMPLATE", payload: "print" }],
        [{ type: "PRINT" }],
        [{ type: "SELECT_TEMPLATE", payload: "transcript" }],
      ]);
    });
  });

  describe("analytics", () => {
    it("records a viewed OA v2 document", () => {
      renderRenderer(v2);

      expect(analyticsEvent).toHaveBeenCalledWith({
        category: ANALYTICS_EVENTS.CERTIFICATE_VIEWED,
        options: {
          documentId: v2Data.id,
          issuerId: v2Data.issuers.map((issuer) => issuer.id).join(","),
          documentSchema: "OA v2",
        },
      });
      expect(sendEventCertificateDetails).toHaveBeenCalledWith(ANALYTICS_EVENTS.CERTIFICATE_DETAILS, v2);
    });

    it("records a viewed OA v3 document with its issuer address", () => {
      // the fixture has no top-level id
      renderRenderer(v3);

      expect(analyticsEvent).toHaveBeenCalledWith({
        category: ANALYTICS_EVENTS.CERTIFICATE_VIEWED,
        options: {
          documentId: undefined,
          documentStore: expect.any(String),
          documentSchema: "OA v3",
        },
      });
    });

    it("records a viewed W3C credential with a string issuer", () => {
      renderRenderer(asDocument({ ...w3cCredential, issuer: "did:web:issuer.example" }));

      expect(analyticsEvent).toHaveBeenCalledWith({
        category: ANALYTICS_EVENTS.CERTIFICATE_VIEWED,
        options: { documentId: w3cCredential.id, issuerId: "did:web:issuer.example", documentSchema: "W3C VC" },
      });
    });

    it("records a viewed W3C credential with an issuer object", () => {
      renderRenderer(asDocument({ ...w3cCredential, id: undefined, issuer: { id: "did:web:object.example" } }));

      expect(analyticsEvent).toHaveBeenCalledWith({
        category: ANALYTICS_EVENTS.CERTIFICATE_VIEWED,
        options: { documentId: undefined, issuerId: "did:web:object.example", documentSchema: "W3C VC" },
      });
    });

    it("records a viewed W3C credential without an issuer", () => {
      renderRenderer(asDocument({ ...w3cCredential, issuer: undefined }));

      expect(analyticsEvent).toHaveBeenCalledWith(
        expect.objectContaining({ options: expect.objectContaining({ issuerId: "" }) })
      );
    });
  });
});
