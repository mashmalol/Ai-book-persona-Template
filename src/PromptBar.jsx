import {
  isValidElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  Attachment01Icon,
  Cancel01Icon,
  File02Icon,
  Globe02Icon,
  PlusSignIcon,
  SparklesIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import "./PromptBar.css";

const ARROW_UP = [12, 4.5, 18.5, 11, 14.25, 11, 14.25, 19.5, 9.75, 19.5, 9.75, 11, 5.5, 11];
const SQUARE = [12, 6, 18, 6, 18, 12, 18, 18, 6, 18, 6, 12, 6, 6];
const EASE = [0.77, 0, 0.175, 1];

const DEFAULT_SOURCES = [
  {
    key: "files",
    name: "PDF or text",
    description: "Add a source from this device",
    icon: Attachment01Icon,
    attach: true,
  },
  {
    key: "web",
    name: "Web research",
    description: "Find relevant background",
    icon: Globe02Icon,
  },
];

const DEFAULT_COMMANDS = [
  { key: "explain", name: "/explain", description: "A clear conceptual walkthrough" },
  { key: "compare", name: "/compare", description: "Compare ideas or perspectives" },
  { key: "quote", name: "/source", description: "Locate a relevant passage" },
];

const mix = (a, b, t) => a + (b - a) * t;

function pathAt(a, b, t) {
  let path = "";
  for (let i = 0; i < a.length; i += 2) {
    path += `${i ? "L" : "M"}${mix(a[i], b[i], t).toFixed(2)} ${mix(a[i + 1], b[i + 1], t).toFixed(2)}`;
  }
  return `${path}Z`;
}

function renderIcon(icon, size) {
  if (isValidElement(icon)) return icon;
  if (!icon) return null;
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.8} />;
}

function SendGlyph({ busy, morphDuration, squash, tilt }) {
  const reduce = useReducedMotion();
  const svgRef = useRef(null);
  const pathRef = useRef(null);
  const direction = useRef(busy ? 1 : -1);
  const progress = useMotionValue(busy ? 1 : 0);

  useEffect(() => {
    const target = busy ? 1 : 0;
    direction.current = busy ? 1 : -1;
    if (progress.get() === target) return undefined;
    const controls = animate(progress, target, {
      duration: reduce ? 0 : morphDuration / 1000,
      ease: EASE,
    });
    return () => controls.stop();
  }, [busy, morphDuration, progress, reduce]);

  useMotionValueEvent(progress, "change", (value) => {
    pathRef.current?.setAttribute("d", pathAt(ARROW_UP, SQUARE, value));
    const flex = reduce ? 0 : Math.sin(value * Math.PI);
    if (svgRef.current) {
      svgRef.current.style.transform = flex
        ? `rotate(${direction.current * tilt * flex}deg) scale(${1 - squash * flex}, ${1 / (1 - squash * flex)})`
        : "";
    }
  });

  return (
    <svg
      ref={svgRef}
      className="prompt-bar__glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path ref={pathRef} d={pathAt(ARROW_UP, SQUARE, progress.get())} />
    </svg>
  );
}

export default function PromptBar({
  placeholder = "Ask anything",
  sources = DEFAULT_SOURCES,
  commands = DEFAULT_COMMANDS,
  models = [],
  efforts = ["Brief", "Balanced", "Thorough"],
  defaultModel = "",
  defaultEffort = "",
  onEffortChange,
  busy = false,
  onSend,
  onStop,
  onAttach,
  background = "#27272a",
  color = "#f5f5f5",
  menuBackground = "#323236",
  width = 760,
  radius = 16,
  maxRows = 5,
}) {
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const glowRef = useRef(null);
  const rowRefs = useRef([]);

  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [modelKey, setModelKey] = useState(defaultModel);
  const [menu, setMenu] = useState(null);
  const [active, setActive] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [effortIndex, setEffortIndex] = useState(() => {
    const found = efforts.indexOf(defaultEffort);
    return found >= 0 ? found : Math.floor((efforts.length - 1) / 2);
  });

  const model = models.find((item) => item.key === modelKey) ?? models[0];
  const tokenMatch = /(^|\s)([@/])([\w-]*)$/.exec(draft);
  const token = tokenMatch
    ? {
        kind: tokenMatch[2] === "@" ? "at" : "slash",
        query: tokenMatch[3].toLowerCase(),
        start: tokenMatch.index + tokenMatch[1].length,
      }
    : null;
  const open = menu ?? token?.kind ?? null;
  const query = token?.query ?? "";
  const list = useMemo(() => {
    if (open === "at") {
      return sources.filter((item) => item.name.toLowerCase().includes(query));
    }
    if (open === "slash") {
      return commands.filter((item) =>
        item.name.replace(/^\//, "").toLowerCase().startsWith(query),
      );
    }
    if (open === "model") return models;
    return [];
  }, [commands, models, open, query, sources]);
  const cursor = Math.min(active, Math.max(0, list.length - 1));
  const canSend = draft.trim().length > 0 || attachments.length > 0;
  const armed = busy || canSend;
  const effort = efforts[effortIndex] ?? "";

  useEffect(() => {
    if (!open) return;
    const row = rowRefs.current[cursor];
    const glow = glowRef.current;
    if (!row || !glow) return;
    glow.style.top = `${row.offsetTop}px`;
    glow.style.height = `${row.offsetHeight}px`;
    glow.style.opacity = "1";
  }, [cursor, list, open]);

  useEffect(() => {
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setMenu(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "0px";
    const maxHeight = 22 * maxRows;
    input.style.height = `${Math.min(input.scrollHeight, maxHeight)}px`;
    input.style.overflowY = input.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [draft, maxRows]);

  const focusInput = () => inputRef.current?.focus({ preventScroll: true });
  const closeMenus = () => setMenu(null);

  const pick = (row) => {
    if (open === "model") {
      setModelKey(row.key);
      setMenu(null);
      focusInput();
      return;
    }

    const head = token ? draft.slice(0, token.start) : draft;
    if (row.attach) {
      setDraft(head);
      Promise.resolve(onAttach?.()).then((files) => {
        if (!files) return;
        setAttachments((current) => [
          ...current,
          ...(Array.isArray(files) ? files : [files]),
        ]);
      });
    } else if (open === "at") {
      setDraft(`${head}@${row.name} `);
    } else {
      setDraft(`${head}${row.name} `);
    }
    setMenu(null);
    focusInput();
  };

  const send = () => {
    if (!canSend || busy) return;
    onSend?.(draft.trim(), {
      attachments,
      model,
      effort,
    });
    setDraft("");
    setAttachments([]);
  };

  const setEffort = (nextIndex) => {
    const bounded = Math.max(0, Math.min(efforts.length - 1, nextIndex));
    setEffortIndex(bounded);
    onEffortChange?.(efforts[bounded]);
  };

  const effortPosition = (index) =>
    `calc(11px + (100% - 22px) * ${index / Math.max(1, efforts.length - 1)})`;

  const handleKeyDown = (event) => {
    if (open && list.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive((cursor + (event.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
        return;
      }
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
        event.preventEventDefault?.();
        event.preventDefault();
        pick(list[cursor]);
        return;
      }
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setMenu(null);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div
      ref={rootRef}
      className="prompt-bar"
      data-busy={busy ? "" : undefined}
      style={{
        "--pb-bg": background,
        "--pb-ink": color,
        "--pb-menu": menuBackground,
        "--pb-w": `${width}px`,
        "--pb-radius": `${radius}px`,
        "--pb-spark": "#d2c49f",
      }}
    >
      {open ? (
        <div
          className="prompt-bar__menu"
          role={open === "effort" ? "dialog" : "listbox"}
          aria-label={open === "effort" ? "Effort" : "Prompt options"}
          data-kind={open}
        >
          {open === "effort" ? (
            <>
              <div className="prompt-bar__effort-head">
                <span>Effort</span>
                <strong>{effort}</strong>
              </div>
              <div className="prompt-bar__effort-ends">
                <span>Brief</span>
                <span>Thorough</span>
              </div>
              <div
                className="prompt-bar__effort-track"
                role="slider"
                tabIndex={0}
                aria-valuemin={0}
                aria-valuemax={efforts.length - 1}
                aria-valuenow={effortIndex}
                aria-valuetext={effort}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  const rect = event.currentTarget.getBoundingClientRect();
                  const ratio = (event.clientX - rect.left - 11) / Math.max(1, rect.width - 22);
                  setEffort(Math.round(ratio * (efforts.length - 1)));
                }}
                onPointerMove={(event) => {
                  if (!(event.buttons & 1)) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const ratio = (event.clientX - rect.left - 11) / Math.max(1, rect.width - 22);
                  setEffort(Math.round(ratio * (efforts.length - 1)));
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                    event.preventDefault();
                    setEffort(effortIndex + 1);
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                    event.preventDefault();
                    setEffort(effortIndex - 1);
                  }
                }}
                style={{
                  "--effort-x": effortPosition(effortIndex),
                  "--effort-fill": effortPosition(effortIndex),
                }}
              >
                <span className="prompt-bar__effort-fill" />
                {efforts.map((label, index) => (
                  <i
                    key={label}
                    className="prompt-bar__effort-dot"
                    style={{ left: effortPosition(index) }}
                  />
                ))}
                <span className="prompt-bar__effort-thumb" />
              </div>
            </>
          ) : (
            <>
              <span ref={glowRef} className="prompt-bar__glow" aria-hidden="true" />
              {list.map((row, index) => (
                <button
                  key={row.key}
                  ref={(element) => {
                    rowRefs.current[index] = element;
                  }}
                  type="button"
                  role="option"
                  aria-selected={index === cursor}
                  className="prompt-bar__row"
                  onMouseDown={(event) => event.preventDefault()}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => pick(row)}
                >
                  {open === "at" ? (
                    <span className="prompt-bar__row-icon">{renderIcon(row.icon, 15)}</span>
                  ) : null}
                  <span className="prompt-bar__row-name">{row.name}</span>
                  {row.description ? (
                    <span className="prompt-bar__row-desc">{row.description}</span>
                  ) : null}
                  {open === "model" ? (
                    <>
                      <span className="prompt-bar__row-tag">{row.tag}</span>
                      <span
                        className="prompt-bar__row-check"
                        data-on={row.key === model?.key ? "" : undefined}
                      >
                        <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.5} />
                      </span>
                    </>
                  ) : null}
                </button>
              ))}
              {list.length === 0 ? (
                <div className="prompt-bar__empty">No matches for “{query}”</div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <div
        className="prompt-bar__field"
        onClick={focusInput}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) closeMenus();
        }}
      >
        {attachments.length > 0 ? (
          <div className="prompt-bar__chips">
            {attachments.map((file, index) => (
              <span key={`${file}-${index}`} className="prompt-bar__chip">
                <HugeiconsIcon icon={File02Icon} size={12} strokeWidth={2} />
                <span className="prompt-bar__chip-name">{file}</span>
                <button
                  type="button"
                  className="prompt-bar__chip-x"
                  aria-label={`Remove ${file}`}
                  onClick={() =>
                    setAttachments((current) =>
                      current.filter((_, currentIndex) => currentIndex !== index),
                    )
                  }
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={10} strokeWidth={2.5} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <textarea
          ref={inputRef}
          className="prompt-bar__input"
          rows={1}
          value={draft}
          placeholder={placeholder}
          aria-label="Prompt"
          onChange={(event) => {
            setDraft(event.target.value);
            setActive(0);
            setMenu(null);
          }}
          onKeyDown={handleKeyDown}
        />

        <div className="prompt-bar__bar">
          {sources.length > 0 ? (
            <button
              type="button"
              className="prompt-bar__tool"
              aria-label="Add files and sources"
              aria-expanded={menu === "at"}
              data-on={menu === "at" ? "" : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setActive(0);
                setMenu((current) => (current === "at" ? null : "at"));
                focusInput();
              }}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={2} />
            </button>
          ) : null}

          {models.length > 0 ? (
            <button
              type="button"
              className="prompt-bar__pick"
              aria-expanded={menu === "model"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setActive(Math.max(0, models.indexOf(model)));
                setMenu((current) => (current === "model" ? null : "model"));
                focusInput();
              }}
            >
              <span>{model.name}</span>
              <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2.4} />
            </button>
          ) : null}

          {efforts.length > 0 ? (
            <button
              type="button"
              className="prompt-bar__pick"
              aria-expanded={menu === "effort"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setMenu((current) => (current === "effort" ? null : "effort"));
                focusInput();
              }}
            >
              <HugeiconsIcon icon={SparklesIcon} size={13} strokeWidth={2} />
              <span>{effort}</span>
            </button>
          ) : null}

          <span className="prompt-bar__spacer" />

          <button
            type="button"
            className="prompt-bar__send"
            disabled={!armed}
            aria-label={busy ? "Stop" : "Send"}
            data-armed={armed ? "" : undefined}
            data-pressed={pressed ? "" : undefined}
            onPointerDown={(event) => {
              if (event.button === 0 && armed) setPressed(true);
            }}
            onPointerUp={() => setPressed(false)}
            onPointerCancel={() => setPressed(false)}
            onPointerLeave={() => setPressed(false)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (busy) onStop?.();
              else send();
            }}
          >
            <SendGlyph busy={busy} morphDuration={240} squash={0.12} tilt={8} />
          </button>
        </div>
      </div>
    </div>
  );
}
