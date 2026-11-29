import { useEffect, useRef, useState } from "react";
import { getSystemPrompt, persona } from "./persona";
import { getRelevantSourceContext, loadPersonaIndex } from "./personaSearch";
import PromptBar from "./PromptBar";
import CrystalizedBall from "./CrystalizedBall";
import ScrubField from "./ScrubField";
import PillNav from "./PillNav";

const BrandGlyph = ({ size = 24 }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.25"
  >
    <circle cx="16" cy="16" r="11.5" />
    <path d="M16 4.5v23M4.5 16h23M8 8l16 16M24 8 8 24" opacity=".58" />
    <circle cx="16" cy="16" r="2.25" fill="currentColor" stroke="none" />
  </svg>
);

const Icon = ({ name, size = 18 }) => {
  const paths = {
    reset: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
      </>
    ),
    book: (
      <>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
};

const MODEL_IDS = {
  "GPT-4o mini": "openai/gpt-4o-mini",
  "GPT-4o": "openai/gpt-4o",
  "Claude Sonnet": "anthropic/claude-3.5-sonnet",
};

const MODELS = Object.keys(MODEL_IDS).map((name) => ({
  key: name,
  name,
  tag: name === "GPT-4o mini" ? "Fast" : "Balanced",
}));

const EFFORT_TOKENS = {
  Brief: 500,
  Balanced: 1200,
  Thorough: 2400,
};

const initialMessages = [
  {
    id: "welcome",
    role: "assistant",
    text: persona.welcomeMessage,
  },
];

export default function App() {
  const [messages, setMessages] = useState(initialMessages);
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState(MODELS[0].name);
  const [effort, setEffort] = useState("Balanced");
  const [apiKey, setApiKey] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [keyModal, setKeyModal] = useState(false);
  const [apiError, setApiError] = useState("");
  const [sourceMapOpen, setSourceMapOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState("");
  const [ocrResult, setOcrResult] = useState(null);
  const [ocrContext, setOcrContext] = useState("");
  const [ocrProgress, setOcrProgress] = useState({ percent: 0, label: "" });
  const [selectedSourceId, setSelectedSourceId] = useState(persona.sources[0]?.id ?? "");
  const [brightness, setBrightness] = useState(100);
  const endRef = useRef(null);
  const abortRef = useRef(null);
  const ocrInputRef = useRef(null);
  const selectedSource =
    persona.sources.find((source) => source.id === selectedSourceId) ?? persona.sources[0];
  const hasSubjects = persona.subjectGroups.some((group) => group.subjects.length > 0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const saveKey = () => {
    const cleanKey = keyDraft.trim();
    if (!cleanKey) return;
    setApiKey(cleanKey);
    setKeyDraft("");
    setKeyModal(false);
    setApiError("");
  };

  const clearKey = () => {
    abortRef.current?.abort();
    setApiKey("");
    setKeyDraft("");
    setBusy(false);
  };

  const send = async (text, options = {}) => {
    const clean = text.trim();
    if (!clean || busy) return;
    if (!apiKey) {
      setKeyModal(true);
      return;
    }

    const selectedModel = options.model?.name ?? model;
    const selectedEffort = options.effort ?? effort;
    setModel(selectedModel);
    setEffort(selectedEffort);

    const userMessage = {
      id: crypto.randomUUID(),
      role: "user",
      text: clean,
    };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setApiError("");
    setBusy(true);

    const assistantId = crypto.randomUUID();
    setMessages((current) => [...current, { id: assistantId, role: "assistant", text: "" }]);
    abortRef.current = new AbortController();

    try {
      let sourceContext = "";
      if (persona.sourceIndex) {
        try {
          const index = await loadPersonaIndex(persona.sourceIndex);
          sourceContext = getRelevantSourceContext(clean, index, persona.bookTitle);
        } catch (error) {
          const detail = error instanceof Error ? error.message : "The index could not be loaded.";
          setApiError(`Book search is unavailable: ${detail}`);
        }
      }
      if (ocrContext) {
        sourceContext = [
          sourceContext,
          `Text extracted with Indra OCR:\n\n${ocrContext}`,
        ].filter(Boolean).join("\n\n").slice(0, 24000);
      }

      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: abortRef.current.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": window.location.origin,
          "X-Title": persona.bookTitle,
        },
        body: JSON.stringify({
          model: MODEL_IDS[selectedModel],
          messages: [
            { role: "system", content: getSystemPrompt(sourceContext) },
            ...nextMessages.map(({ role, text }) => ({ role, content: text })),
          ],
          stream: true,
          max_tokens: EFFORT_TOKENS[selectedEffort],
          temperature:
            selectedEffort === "Brief" ? 0.5 : selectedEffort === "Thorough" ? 0.8 : 0.65,
        }),
      });

      if (!response.ok) throw new Error(`OpenRouter request failed (${response.status}).`);
      if (!response.body) throw new Error("OpenRouter returned an empty response.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const payload = line.trim();
          if (!payload.startsWith("data: ")) continue;
          const data = payload.slice(6).trim();
          if (data === "[DONE]") break;

          try {
            const json = JSON.parse(data);
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantId
                    ? { ...message, text: message.text + delta }
                    : message,
                ),
              );
            }
          } catch {
            // Ignore malformed provider events.
          }
        }
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        setApiError(error instanceof Error ? error.message : "The request could not be completed.");
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId && !message.text
              ? { ...message, text: "The request could not be completed. Check your API key and try again." }
              : message,
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setBusy(false);
  };

  const reset = () => {
    abortRef.current?.abort();
    setMessages(initialMessages);
    setApiError("");
    setBusy(false);
    setOcrContext("");
    setOcrResult(null);
    setOcrError("");
  };

  const runOcr = async (file) => {
    if (!file) return;
    setOcrBusy(true);
    setOcrError("");
    setOcrResult(null);
    setOcrProgress({ percent: 3, label: "Uploading document" });

    try {
      const response = await fetch("/api/ocr", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-OCR-Filename": encodeURIComponent(file.name),
          Accept: "text/event-stream",
        },
        body: file,
      });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || "The document could not be processed.");
      }
      if (!response.body) throw new Error("The OCR server returned no progress stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const eventLine = part.split("\n").find((line) => line.startsWith("event: "));
          const dataLine = part.split("\n").find((line) => line.startsWith("data: "));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(7);
          const payload = JSON.parse(dataLine.slice(6));
          if (event === "progress") setOcrProgress(payload);
          if (event === "error") throw new Error(payload.error);
          if (event === "complete") setOcrResult(payload);
        }
      }
    } catch (error) {
      setOcrError(error instanceof Error ? error.message : "The document could not be processed.");
    } finally {
      setOcrBusy(false);
      if (ocrInputRef.current) ocrInputRef.current.value = "";
    }
  };

  const openSubject = (subject, chapter) => {
    send(`Explain "${subject.title}" from ${chapter} in ${persona.bookTitle}. ${subject.summary}`);
  };

  const headerNavItems = [
    { label: "New", ariaLabel: "New conversation", action: reset },
    ...(hasSubjects
      ? [{ label: "Topics", ariaLabel: "Book topics", action: () => setSourceMapOpen(true) }]
      : []),
    ...(selectedSource
      ? [{ label: "Source", ariaLabel: "Read source", action: () => setPdfOpen(true) }]
      : []),
    { label: "OCR", ariaLabel: "OCR document", action: () => setOcrOpen(true) },
  ];

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><BrandGlyph size={23} /></div>
          <div>
            <p className="brand-kicker">Book Persona</p>
            <strong>{persona.bookTitle}</strong>
          </div>
        </div>

        <button className="new-thread" type="button" onClick={reset}>
          <Icon name="reset" size={17} />
          New conversation
        </button>

        {hasSubjects ? (
          <nav className="topic-nav branched-topics" aria-label="Book topics">
            <p>Explore the book</p>
            {persona.subjectGroups.map((group, index) => (
              <details className="branch-section" key={group.title} open={index === 0 || undefined}>
                <summary className="branch-head">{group.title}</summary>
                <div className="branch-children">
                  {group.subjects.map((subject) => (
                    <button
                      key={subject.title}
                      type="button"
                      onClick={() => openSubject(subject, group.title)}
                      disabled={busy}
                      title={subject.description}
                    >
                      {subject.page ? <span>p. {subject.page}</span> : null}
                      {subject.title}
                    </button>
                  ))}
                </div>
              </details>
            ))}
          </nav>
        ) : (
          <p className="template-hint">Add chapter topics in <code>src/persona.js</code>.</p>
        )}

        {selectedSource ? (
          <button className="source-card" type="button" onClick={() => setPdfOpen(true)}>
            <div className="source-icon"><Icon name="book" size={18} /></div>
            <div>
              <span>Book source</span>
              <strong>{persona.bookTitle}</strong>
              <small>Open source document</small>
            </div>
          </button>
        ) : null}

        <div className="sidebar-display">
          <p>Page brightness</p>
          <ScrubField
            label="Bright"
            suffix="%"
            value={brightness}
            defaultValue={100}
            min={40}
            max={100}
            step={1}
            size="md"
            accent="#d7cbb3"
            chipColor="#303330"
            showDirty
            onChange={setBrightness}
          />
        </div>
      </aside>

      <section className="conversation">
        <header className="conversation-header">
          <div className="topbar-identity">
            <div className="topbar-brand">
              <span className="topbar-logo"><BrandGlyph size={22} /></span>
              <span className="topbar-brand-copy">
                <strong>BOOK PERSONA</strong>
                <small>{persona.bookTitle}</small>
              </span>
            </div>
            <span className="topbar-divider" aria-hidden="true" />
            <div className="persona-heading">
              <div className="avatar"><BrandGlyph size={22} /></div>
              <div>
                <div className="name-row">
                  <h1>{persona.name}</h1>
                  <span className="status">AI persona</span>
                </div>
                <p>{persona.role}</p>
              </div>
            </div>
          </div>
          <div className="header-actions">
            <div className="header-nav">
              <PillNav
                items={headerNavItems}
                activeHref=""
                indicator="none"
                itemStyle="plain"
                hoverEffect="glide"
                size="sm"
                theme="light"
                surface="glass"
                barColor="rgba(255, 255, 255, 0.72)"
                ariaLabel="Book tools"
                onItemClick={(item) => item.action?.()}
              />
            </div>
            {apiKey ? (
              <button className="key-button connected" type="button" onClick={clearKey} title="Clear API key">
                Key connected
              </button>
            ) : (
              <button className="key-button" type="button" onClick={() => setKeyModal(true)}>
                Add API key
              </button>
            )}
          </div>
        </header>

        <div className="messages" aria-live="polite">
          {messages.length === 1 ? (
            <div className="persona-hero">
              <CrystalizedBall
                preset="solar"
                color="#d8a24a"
                theme="dark"
                size={0.82}
                particleCount={9000}
                hoverStrength={0.8}
                className="persona-hero-ball"
              />
            </div>
          ) : null}
          {messages.map((message) => (
            <article className={`message ${message.role}`} key={message.id}>
              {message.role === "assistant" ? (
                <div className="message-avatar"><BrandGlyph size={17} /></div>
              ) : null}
              <div className="message-column">
                <div className="message-meta">
                  {message.role === "assistant" ? persona.name : "You"}
                  {message.role === "assistant" ? <span>· Book guide</span> : null}
                </div>
                <p>{message.text}</p>
              </div>
            </article>
          ))}
          {messages.length === 1 ? (
            <div className="suggestions">
              {persona.suggestedPrompts.map((prompt) => (
                <button key={prompt} type="button" onClick={() => send(prompt)} disabled={busy}>
                  {prompt}
                </button>
              ))}
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        <footer className="composer-wrap">
          <PromptBar
            placeholder={`Ask about ${persona.bookTitle}...`}
            sources={[]}
            models={MODELS}
            efforts={["Brief", "Balanced", "Thorough"]}
            defaultModel={model}
            defaultEffort={effort}
            busy={busy}
            onSend={(text, options) => send(text, options)}
            onStop={stop}
            onEffortChange={setEffort}
            background="#272725"
            color="#f7f5ef"
            menuBackground="#32322f"
            width={760}
            radius={14}
          />
          {apiError ? <p className="api-error" role="alert">{apiError}</p> : null}
          <p className="disclaimer">
            Configure your book and persona in <code>src/persona.js</code> · Requests use OpenRouter
          </p>
        </footer>
      </section>

      {pdfOpen && selectedSource ? (
        <div className="pdf-backdrop" role="presentation" onMouseDown={() => setPdfOpen(false)}>
          <section
            className="pdf-viewer"
            role="dialog"
            aria-modal="true"
            aria-label="Book source reader"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="pdf-toolbar">
              <div className="pdf-title">
                <p>Book source</p>
                <strong>{selectedSource.title}</strong>
              </div>
              <div className="pdf-toolbar-actions">
                {persona.sources.length > 1 ? (
                  <div className="pdf-language-switch" role="group" aria-label="Book sources">
                    {persona.sources.map((source) => (
                      <button
                        type="button"
                        key={source.id}
                        className={selectedSourceId === source.id ? "selected" : ""}
                        aria-pressed={selectedSourceId === source.id}
                        onClick={() => setSelectedSourceId(source.id)}
                      >
                        {source.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <a href={selectedSource.file} target="_blank" rel="noreferrer">Open</a>
                <a href={selectedSource.file} download>Download</a>
                <button type="button" onClick={() => setPdfOpen(false)} aria-label="Close source">×</button>
              </div>
            </header>
            <iframe
              key={selectedSource.id}
              title={selectedSource.title}
              src={`${selectedSource.file}#view=FitH`}
            />
          </section>
        </div>
      ) : null}

      {sourceMapOpen && hasSubjects ? (
        <div className="source-map-backdrop" role="presentation" onMouseDown={() => setSourceMapOpen(false)}>
          <section
            className="source-map"
            role="dialog"
            aria-modal="true"
            aria-label="Book topic map"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="source-map-header">
              <div>
                <p>{persona.bookTitle}</p>
                <h2>Book topics</h2>
              </div>
              <button type="button" onClick={() => setSourceMapOpen(false)} aria-label="Close topics">×</button>
            </header>
            <div className="bento-grid">
              {persona.subjectGroups.flatMap((group) =>
                group.subjects.map((subject) => ({ ...subject, chapter: group.title })),
              ).map((subject, index) => (
                <button
                  type="button"
                  className={`bento-card bento-card-${index % 4}`}
                  key={`${subject.chapter}-${subject.title}`}
                  onClick={() => {
                    setSourceMapOpen(false);
                    openSubject(subject, subject.chapter);
                  }}
                  style={{ "--bento-i": index }}
                >
                  <span className="bento-card-index">
                    {subject.page ? `P. ${subject.page} · ` : ""}{subject.chapter}
                  </span>
                  <span className="bento-card-orbit" aria-hidden="true"><i /><i /><i /></span>
                  <strong>{subject.title}</strong>
                  <p className="bento-card-summary">{subject.summary}</p>
                  {subject.description ? <small>{subject.description}</small> : null}
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {ocrOpen ? (
        <div className="ocr-backdrop" role="presentation" onMouseDown={() => {
          if (!ocrBusy) setOcrOpen(false);
        }}>
          <section
            className="ocr-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ocr-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="ocr-modal-header">
              <div>
                <p>Indra OCR</p>
                <h2 id="ocr-modal-title">Extract document text</h2>
              </div>
              <button type="button" onClick={() => {
                if (!ocrBusy) setOcrOpen(false);
              }} aria-label="Close OCR tool">×</button>
            </header>

            <input
              ref={ocrInputRef}
              className="ocr-file-input"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.bmp,.webp"
              onChange={(event) => runOcr(event.target.files?.[0])}
            />
            <button
              type="button"
              className="ocr-dropzone"
              onClick={() => ocrInputRef.current?.click()}
              disabled={ocrBusy}
            >
              {ocrBusy ? (
                <>
                  <strong>{ocrProgress.label || "Reading document…"}</strong>
                  <div className="ocr-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={ocrProgress.percent}>
                    <span style={{ width: `${ocrProgress.percent}%` }} />
                  </div>
                  <b className="ocr-progress-value">{ocrProgress.percent}%</b>
                </>
              ) : (
                <>
                  <strong>Choose PDF or image</strong>
                  <span>PDF, PNG, JPG, TIFF, BMP or WebP · 100 MB max</span>
                </>
              )}
            </button>

            {ocrError ? <p className="ocr-error" role="alert">{ocrError}</p> : null}

            {ocrResult ? (
              <div className="ocr-result">
                <div className="ocr-result-head">
                  <strong>{ocrResult.filename}</strong>
                  {ocrContext === ocrResult.text ? <span>Added to chat</span> : null}
                </div>
                <pre>{ocrResult.text.slice(0, 5000)}{ocrResult.text.length > 5000 ? "\n…" : ""}</pre>
                <div className="ocr-result-actions">
                  <button
                    type="button"
                    className="ocr-clear"
                    onClick={() => {
                      setOcrContext("");
                      setOcrResult(null);
                    }}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="ocr-use"
                    onClick={() => {
                      setOcrContext(ocrResult.text);
                      setOcrOpen(false);
                    }}
                  >
                    Use in chat
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {keyModal ? (
        <div className="key-modal-backdrop" role="presentation" onMouseDown={() => setKeyModal(false)}>
          <section
            className="key-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="key-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p className="key-modal-kicker">Bring your own key</p>
            <h2 id="key-modal-title">Connect OpenRouter</h2>
            <p>
              Use a dedicated, spend-capped key. It stays in memory for this page session and is
              cleared when you reload or disconnect it.
            </p>
            <label htmlFor="openrouter-key">OpenRouter API key</label>
            <input
              id="openrouter-key"
              type="password"
              value={keyDraft}
              onChange={(event) => setKeyDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") saveKey();
              }}
              placeholder="sk-or-v1-..."
              autoComplete="off"
              autoFocus
            />
            <div className="key-modal-actions">
              <button className="key-cancel" type="button" onClick={() => setKeyModal(false)}>Cancel</button>
              <button className="key-save" type="button" onClick={saveKey} disabled={!keyDraft.trim()}>
                Connect
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <div
        className="page-dim"
        style={{ opacity: (100 - brightness) / 100 }}
        aria-hidden="true"
      />
    </main>
  );
}
