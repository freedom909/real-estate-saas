
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Mic, MicOff, Loader2 } from "lucide-react";

import { useVoiceChat } from "../hooks/useVoiceChat";
import { isAuthenticated } from "../services/auth.service";

interface VoiceButtonProps {
  onTranscript?: (text: string) => void;
  onResponse?: (text: string) => void;
  language?: string;
  loginHref?: string;
}

export default function VoiceButton({
  onTranscript,
  onResponse,
  language = "ja",
  loginHref,
}: VoiceButtonProps) {
  const {
    state,
    currentTranscript,
    currentResponse,
    error,
    connect,
    startRecording,
    stopRecording,
    clearError,
  } = useVoiceChat({ language });

  const [authNotice, setAuthNotice] = useState(false);

  useEffect(() => {
    if (currentTranscript) {
      onTranscript?.(currentTranscript);
    }
  }, [currentTranscript, onTranscript]);

  useEffect(() => {
    if (currentResponse) {
      onResponse?.(currentResponse);
    }
  }, [currentResponse, onResponse]);

  const handleClick = async () => {
    if (state === "recording") {
      stopRecording();
      return;
    }

    if (state === "connecting" || state === "processing") {
      return;
    }

    if (!isAuthenticated()) {
      setAuthNotice(true);
      return;
    }

    setAuthNotice(false);

    try {
      await connect();
      await startRecording();
    } catch {
      // Connection errors are displayed by useVoiceChat.
    }
  };

  const isBusy = state === "connecting" || state === "processing";

  return (
    <div className="relative inline-flex flex-col items-center">
      <button
        type="button"
        onClick={handleClick}
        disabled={isBusy}
        aria-label={state === "recording" ? "録音停止" : "音声入力"}
        title={state === "recording" ? "録音停止" : "音声入力"}
        className={`rounded-full p-3 text-white transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
          state === "recording"
            ? "animate-pulse bg-red-500"
            : state === "processing"
              ? "bg-yellow-500"
              : "bg-blue-600 hover:bg-blue-700"
        }`}
      >
        {isBusy ? (
          <Loader2 size={20} className="animate-spin" />
        ) : state === "recording" ? (
          <MicOff size={20} />
        ) : (
          <Mic size={20} />
        )}
      </button>

      {authNotice && (
        <div
          role="alert"
          className="absolute left-1/2 top-full z-50 mt-3 w-64 -translate-x-1/2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left shadow-lg"
        >
          <p className="font-semibold text-amber-900">
            ログインが必要です
          </p>

          <p className="mt-1 text-xs leading-5 text-amber-800">
            音声入力によるAIアシスタントのご利用にはログインが必要です。
            ログイン後、もう一度お試しください。
          </p>

          {loginHref && (
            <Link
              href={loginHref}
              className="mt-3 inline-block rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              ログイン / 新規登録
            </Link>
          )}

          <button
            type="button"
            onClick={() => setAuthNotice(false)}
            className="ml-3 text-xs text-gray-500 hover:text-gray-800"
          >
            閉じる
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="absolute left-1/2 top-full z-40 mt-3 w-56 -translate-x-1/2 rounded-lg bg-red-50 p-2 text-xs text-red-600 shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="font-bold"
              aria-label="エラーを閉じる"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {state === "recording" && (
        <span
          aria-label="録音中"
          className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full bg-red-500"
        />
      )}
    </div>
  );
}
