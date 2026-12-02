import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import AssistantPage from "../../../app/assistant/page";

const { mockChat } = vi.hoisted(() => ({
  mockChat: vi.fn(),
}));

vi.mock("@apollo/client/react", () => ({
  useMutation: () => [mockChat, { loading: false }],
}));

vi.mock("../components/navbar", () => ({
  default: () => <div>Mock Navbar</div>,
}));

vi.mock("@/app/components/LocationAddress", () => ({
  default: () => <div>Mock Location Address</div>,
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: any;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("lucide-react", () => ({
  Mic: () => <span>Mic</span>,
  MicOff: () => <span>MicOff</span>,
  Volume2: () => <span>Volume2</span>,
  VolumeX: () => <span>VolumeX</span>,
  Loader2: () => <span>Loading</span>,
}));

describe("AssistantPage - independent text chat", () => {
  const mockWebSocket = vi.fn();

  beforeEach(() => {
    mockChat.mockReset();

    // Simulate a browser without speech recognition.
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: undefined,
    });

    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      value: undefined,
    });

    // Simulate a browser without speech synthesis.
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: undefined,
    });

    // Simulate WebSocket being unavailable.
    vi.stubGlobal("WebSocket", mockWebSocket);

    // jsdom does not implement scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("sends text through GraphQL and displays the response without voice or WebSocket", async () => {
    mockChat.mockResolvedValue({
      data: {
        chat: {
          success: true,
          summary: "京都の宿泊施設をご案内します。",
          artifacts: [],
        },
      },
    });

    render(<AssistantPage />);

    // Open the chat window.
    const toggle = document.querySelector(".chatbot-toggle");
    expect(toggle).not.toBeNull();

    fireEvent.click(toggle!);

    // Find the text input.
    const input = screen.getByPlaceholderText("Type or speak...");

    // Enter a Japanese text query.
    fireEvent.change(input, {
      target: {
        value: "京都で宿泊できる民宿を探してください。",
      },
    });

    // Send the message.
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    // Verify that GraphQL received the text.
    await waitFor(() => {
      expect(mockChat).toHaveBeenCalledWith({
        variables: {
          message: "京都で宿泊できる民宿を探してください。",
        },
      });
    });

    // Verify that both user and assistant messages are displayed.
    expect(
      await screen.findByText("京都で宿泊できる民宿を探してください。")
    ).toBeTruthy();

    expect(
      await screen.findByText("京都の宿泊施設をご案内します。")
    ).toBeTruthy();

    // No WebSocket connection should be needed.
    expect(mockWebSocket).not.toHaveBeenCalled();

    // Speech recognition is unavailable in this test environment.
    expect(window.SpeechRecognition).toBeUndefined();
    expect(window.webkitSpeechRecognition).toBeUndefined();

    // Speech synthesis is also unavailable.
    expect(window.speechSynthesis).toBeUndefined();
  });
});
