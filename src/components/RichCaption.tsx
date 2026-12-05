import React, { useState, useMemo, Fragment } from "react";
import { MENTION_REGEX } from "@/lib/mentions";
import { maskProfanity } from "@/lib/profanityFilter";

class RichCaptionErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: string },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error: any) { console.error("[RichCaption] Boundary caught error:", error); }
  render() {
    if (this.state.hasError) {
      return (
        <span className="text-[15px] font-semibold text-white leading-relaxed whitespace-pre-wrap break-words">
          {this.props.fallback}
        </span>
      );
    }
    return this.props.children;
  }
}

interface Props {
  content: string;
  clampThreshold?: number;
  knownUsernames?: Set<string>;
}

const CLAMP_DEFAULT = 90;

const HASHTAG_RE = /#(\w+)/g;
const URL_RE = /https?:\/\/\S+/g;

function splitTextIntoSubTokens(
  text: string
): Array<{ text: string; kind: "plain" | "hashtag" | "url" }> {
  const out: Array<{ text: string; kind: "plain" | "hashtag" | "url" }> = [];
  const matches: Array<{ index: number; end: number; text: string; kind: "hashtag" | "url" }> = [];
  let m: RegExpExecArray | null;
  const hr = new RegExp(HASHTAG_RE.source, "g");
  const ur = new RegExp(URL_RE.source, "g");
  while ((m = hr.exec(text)) !== null)
    matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], kind: "hashtag" });
  while ((m = ur.exec(text)) !== null)
    matches.push({ index: m.index, end: m.index + m[0].length, text: m[0], kind: "url" });
  matches.sort((a, b) => a.index - b.index);
  let last = 0;
  for (const match of matches) {
    if (match.index < last) continue;
    if (match.index > last) out.push({ text: text.slice(last, match.index), kind: "plain" });
    out.push({ text: match.text, kind: match.kind });
    last = match.end;
  }
  if (last < text.length) out.push({ text: text.slice(last), kind: "plain" });
  return out;
}

type CaptionToken = { text: string; type: "text" | "pin" | "team" | "mention" | "unknown" };

function buildTokens(text: string, knownUsernames?: Set<string>): CaptionToken[] {
  if (!text) return [];
  const out: CaptionToken[] = [];
  const re = new RegExp(MENTION_REGEX.source, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), type: "text" });
    const lower = m[1].toLowerCase();
    if (lower === "pin") out.push({ text: "@pin", type: "pin" });
    else if (lower === "team") out.push({ text: "@team", type: "team" });
    else if (!knownUsernames || knownUsernames.has(lower)) out.push({ text: m[0], type: "mention" });
    else out.push({ text: m[0], type: "unknown" });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), type: "text" });
  return out;
}

export const RichCaption = ({ content, clampThreshold = CLAMP_DEFAULT, knownUsernames }: Props) => {
  const [expanded, setExpanded] = useState(false);
  const isLong = (content?.length ?? 0) > clampThreshold;

  let safeContent: string;
  try {
    safeContent = maskProfanity(content);
  } catch (err) {
    console.error("[RichCaption] maskProfanity crashed:", err);
    safeContent = content;
  }

  // The first line of a caption reads as a heading: blue and slightly bold.
  // Everything after the first newline keeps the regular caption styling.
  const firstLineBreak = safeContent.indexOf("\n");
  const firstLine = firstLineBreak === -1 ? safeContent : safeContent.slice(0, firstLineBreak);
  const restContent = firstLineBreak === -1 ? "" : safeContent.slice(firstLineBreak);

  const firstLineTokens = useMemo(
    () => buildTokens(firstLine, knownUsernames),
    [firstLine, knownUsernames]
  );
  const restTokens = useMemo(
    () => buildTokens(restContent, knownUsernames),
    [restContent, knownUsernames]
  );

  if (!safeContent) return null;

  const renderTokens = (tokens: CaptionToken[], keyPrefix: string) =>
    tokens.map((t, i) => {
      const key = `${keyPrefix}-${i}`;
      if (t.type === "pin") {
        return (
          <span key={key} className="font-black text-red-400">
            📌 {t.text}
          </span>
        );
      }
      if (t.type === "team") {
        return (
          <span key={key} className="font-black text-blue-400">
            {t.text}
          </span>
        );
      }
      if (t.type === "mention") {
        return (
          <span key={key} className="font-bold text-blue-400">
            {t.text}
          </span>
        );
      }
      if (t.type === "unknown") {
        return <Fragment key={key}>{t.text}</Fragment>;
      }
      return (
        <Fragment key={key}>
          {splitTextIntoSubTokens(t.text).map((sub, j) => {
            if (sub.kind === "hashtag")
              return (
                <span key={j} className="font-bold text-green-400">
                  {sub.text}
                </span>
              );
            if (sub.kind === "url")
              return (
                <span key={j} className="text-blue-400 underline underline-offset-2">
                  {sub.text}
                </span>
              );
            return <Fragment key={j}>{sub.text}</Fragment>;
          })}
        </Fragment>
      );
    });

  return (
    <RichCaptionErrorBoundary fallback={content}>
      <div className="px-4 pb-2">
        <p
          className={`text-[15px] font-semibold text-white leading-relaxed whitespace-pre-wrap break-words ${
            !expanded && isLong ? "line-clamp-2" : ""
          }`}
        >
          {firstLineTokens.length > 0 && (
            <span className="font-bold text-blue-400">
              {renderTokens(firstLineTokens, "lead")}
            </span>
          )}
          {renderTokens(restTokens, "rest")}
        </p>
        {isLong && (
          <button
            onClick={() => setExpanded(v => !v)}
            className="mt-0.5 text-[12px] font-semibold text-blue-300"
          >
            {expanded ? "See less" : "See more"}
          </button>
        )}
      </div>
    </RichCaptionErrorBoundary>
  );
};

export default RichCaption;
