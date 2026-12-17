import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Drawer } from "./drawer";

const TABS = [
  { id: "certificate", label: "Certificate" },
  { id: "transcript", label: "Transcript" },
];

const renderDrawer = (activeIdx = 0) => {
  const toggle = jest.fn();
  render(<Drawer tabs={TABS} activeIdx={activeIdx} toggle={toggle} />);
  return { toggle };
};

const openMenu = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Open certificate views menu" }));
};

describe("drawer", () => {
  it("starts closed", () => {
    renderDrawer();

    expect(screen.getByRole("button", { name: "Open certificate views menu" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.queryByRole("button", { name: "Certificate" })).not.toBeInTheDocument();
  });

  it("opens to show a button per tab, marking the active one", () => {
    renderDrawer(1);

    openMenu();

    expect(screen.getByRole("button", { name: "Open certificate views menu" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect(screen.getByRole("button", { name: "Certificate" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Certificate" })).toHaveClass("text-opacity-50");
    expect(screen.getByRole("button", { name: "Transcript" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Transcript" })).not.toHaveClass("text-opacity-50");
  });

  it("closes with the close button", () => {
    renderDrawer();
    openMenu();

    fireEvent.click(screen.getByRole("button", { name: "Close menu" }));

    expect(screen.queryByRole("button", { name: "Close menu" })).not.toBeInTheDocument();
  });

  it("toggles the open button", () => {
    renderDrawer();
    openMenu();

    openMenu();

    expect(screen.queryByRole("button", { name: "Close menu" })).not.toBeInTheDocument();
  });

  it("reports the chosen tab and closes", () => {
    const { toggle } = renderDrawer();
    openMenu();

    fireEvent.click(screen.getByRole("button", { name: "Transcript" }));

    expect(toggle).toHaveBeenCalledWith(1, "transcript");
    expect(screen.queryByRole("button", { name: "Transcript" })).not.toBeInTheDocument();
  });
});
