
"use client";

import { useState } from "react";
import Link from "next/link";
import { Mic, MicOff, Send, Loader2 } from "lucide-react";

import { useVoiceChat } from "../hooks/useVoiceChat";
import { isAuthenticated } from "../services/auth.service";

interface VoiceChatProps {
  loginHref?: string;
  language?: string;
}

export default function VoiceChat({
  loginHref,
  language = "ja",
}: VoiceChatProps) {
  const {
    state,
    currentTranscript,
    currentResponse,
    error,
    connect,
    startRecording,
    stopRecording,
    sendText,
    clearError,
  } = useVoiceChat({ language });

  const [authNotice, setAuthNotice] = useState(false);
  const [inputText, setInputText] = useState("");

  const requireLogin = (): boolean => {
    if (isAuthenticated()) {
      setAuthNotice(false);
      return true;
    }

    setAuthNotice(true);
    return false;
  };

  const handleMicClick = async () => {
    if (state === "recording") {
      stopRecording();
      return;
    }

    if (state === "connecting" || state === "processing") {
      return;
    }

    if (!requireLogin()) {
      return;
    }

    try {
      await connect();
      await startRecording();
    } catch {
      // Connection errors are displayed by useVoiceChat.
    }
  };

  const handleSendText = () => {
    const message = inputText.trim();

    if (!message) return;

    if (!requireLogin()) {
      return;
    }

    sendText(message);
    setInputText("");
  };

  const isBusy = state === "connecting" || state === "processing";

  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <div className="rounded-2xl bg-white p-6 shadow-lg">
        <h2 className="mb-4 text-xl font-bold text-gray-800">
          音声チャット
        </h2>

        {/* Login notice */}
        {authNotice && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4"
          >
            <h3 className="font-bold text-amber-900">
              ログインが必要です
            </h3>

            <p className="mt-2 text-sm leading-6 text-amber-800">
              ホテル・旅館の検索やAIアシスタントをご利用いただくには、
              ログインが必要です。ログイン後、もう一度送信してください。
            </p>

            {loginHref && (
              <Link
                href={loginHref}
                className="mt-3 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                ログイン / 新規登録
              </Link>
            )}
          </div>
        )}

        {/* Microphone */}
        <div className="mb-5 flex justify-center">
          <button
            type="button"
            onClick={handleMicClick}
            disabled={isBusy}
            aria-label={
              state === "recording" ? "録音停止" : "音声入力"
            }
            className={`rounded-full p-6 text-white transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
              state === "recording"
                ? "animate-pulse bg-red-500"
                : state === "processing"
                  ? "bg-yellow-500"
                  : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {isBusy ? (
              <Loader2 size={32} className="animate-spin" />
            ) : state === "recording" ? (
              <MicOff size={32} />
            ) : (
              <Mic size={32} />
            )}
          </button>
        </div>

        {/* Status */}
        <div className="mb-4 text-center text-sm text-gray-500">
          {state === "idle" && "マイクをクリックして開始"}
          {state === "connecting" && "接続中..."}
          {state === "recording" && "録音中... もう一度クリックで停止"}
          {state === "processing" && "処理中..."}
          {state === "speaking" && "応答を再生中..."}
        </div>

        {/* Error */}
        {error && (
          <div
            role="alert"
            className="mb-4 flex items-start justify-between rounded-lg bg-red-50 p-3 text-sm text-red-600"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="ml-3 font-bold"
              aria-label="エラーを閉じる"
            >
              ×
            </button>
          </div>
        )}

        {/* Transcript */}
        {currentTranscript && (
          <div className="mb-4 rounded-lg bg-gray-50 p-4">
            <p className="mb-1 text-xs text-gray-500">あなたの入力:</p>
            <p className="whitespace-pre-wrap text-gray-800">
              {currentTranscript}
            </p>
          </div>
        )}

        {/* AI response */}
        {currentResponse && (
          <div className="mb-4 rounded-lg bg-blue-50 p-4">
            <p className="mb-1 text-xs text-gray-500">応答:</p>
            <p className="whitespace-pre-wrap text-gray-800">
              {currentResponse}
            </p>
          </div>
        )}

        {/* Text input */}
        <div className="mt-4 flex gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(event) => setInputText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                handleSendText();
              }
            }}
            placeholder="テキストで入力..."
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-4 py-2 outline-none focus:border-blue-500"
          />

          <button
            type="button"
            onClick={handleSendText}
            disabled={!inputText.trim() || isBusy}
            aria-label="メッセージを送信"
            className="rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
