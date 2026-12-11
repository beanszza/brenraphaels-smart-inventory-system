// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SidebarProfileFooter } from "@/components/shared/SidebarProfileFooter";

const staff = { id: "1", name: "Ana Cruz", username: "2026-AB-001", email: "ana@example.com" };

afterEach(cleanup);

describe("sidebar log out confirmation", () => {
  it("asks for confirmation before logging out", () => {
    render(<SidebarProfileFooter staff={staff} />);
    expect(screen.queryByText("Log out?")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Log out?");
    expect(dialog.textContent).toContain("You will be signed out of the portal and every system you opened.");
    const confirm = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Log out");
    expect(confirm?.getAttribute("type")).toBe("submit");
    expect(confirm?.getAttribute("form")).toBe("logout-form");
    expect(document.getElementById("logout-form")?.getAttribute("action")).toBe("/api/portal/logout");
  });

  it("stays signed in when the Staff member cancels", () => {
    render(<SidebarProfileFooter staff={staff} />);
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  });
});
