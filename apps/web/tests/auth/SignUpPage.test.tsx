import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import SignUpPage from "../../app/(app)/sign-up/[[...sign-up]]/page";

vi.mock("@clerk/nextjs", () => ({
  SignUp: () => <div data-testid="clerk-sign-up" />,
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

describe("Sign-up Page", () => {
  it("renders Clerk SignUp component", () => {
    render(<SignUpPage />);
    expect(screen.getByTestId("clerk-sign-up")).toBeInTheDocument();
  });

  it("wraps SignUp in a full-screen centered main element", () => {
    render(<SignUpPage />);
    const main = screen.getByRole("main");
    expect(main).toHaveClass("min-h-screen");
    expect(main).toHaveClass("items-center");
    expect(main).toHaveClass("justify-center");
  });

  it("shows the same araS wordmark as sign-in", () => {
    render(<SignUpPage />);
    expect(screen.getByText("araS")).toBeInTheDocument();
    expect(screen.getByText("註冊 araS 個人資產管理工具")).toBeInTheDocument();
  });
});
