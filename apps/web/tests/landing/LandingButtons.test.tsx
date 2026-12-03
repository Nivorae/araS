import "@testing-library/jest-dom";
import type { MouseEvent, ReactNode } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { LandingButtons } from "../../app/(app)/welcome/landing-buttons";

const mockNavigate = vi.fn();

// Stands in for next/link: runs the component's onClick first, then navigates
// unless that handler called preventDefault — the order next/link uses.
vi.mock("next/link", () => ({
  default: ({
    href,
    onClick,
    children,
    ...rest
  }: {
    href: string;
    onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        mockNavigate(href);
      }}
    >
      {children}
    </a>
  ),
}));

describe("LandingButtons", () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it.each([
    ["登入", "/sign-in"],
    ["註冊", "/sign-up"],
    ["訪客", "/assets"],
  ])("renders %s as a link to %s", (name, href) => {
    render(<LandingButtons />);
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  });

  it("navigates and shows the loading label on the clicked link", () => {
    render(<LandingButtons />);
    fireEvent.click(screen.getByRole("link", { name: "登入" }));
    expect(mockNavigate).toHaveBeenCalledWith("/sign-in");
    expect(screen.getByText("登入中")).toBeInTheDocument();
  });

  it("marks every link disabled once one is followed", () => {
    render(<LandingButtons />);
    fireEvent.click(screen.getByRole("link", { name: "註冊" }));
    screen
      .getAllByRole("link")
      .forEach((link) => expect(link).toHaveAttribute("aria-disabled", "true"));
  });

  it("ignores a second tap while the first navigation loads", () => {
    render(<LandingButtons />);
    fireEvent.click(screen.getByRole("link", { name: "登入" }));
    fireEvent.click(screen.getByRole("link", { name: "訪客" }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith("/sign-in");
  });

  it("leaves the page usable after a modified click (opened in a new tab)", () => {
    render(<LandingButtons />);
    fireEvent.click(screen.getByRole("link", { name: "註冊" }), { metaKey: true });
    expect(screen.queryByText("註冊中")).not.toBeInTheDocument();
    screen
      .getAllByRole("link")
      .forEach((link) => expect(link).not.toHaveAttribute("aria-disabled"));
  });
});
