import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { projection } from "./manuscript";
import {
  Bold,
  Italic,
  Heading2,
  List,
  Quote,
  Link as LinkIcon,
  Undo2,
  Redo2,
  MessageSquarePlus,
  PanelRight,
  Pencil,
  Eye,
  Code2,
  History,
  Timer,
} from "lucide-react";
import { NameDialog, Sheet } from "./Dialog";
import {
  WritingSession,
  words,
  type Activity,
  type Kind,
  type EditRange,
} from "./activity";
import { anchor, recover, remap } from "./anchors";
import { SheetFooter } from "./ScrollMaterial";
import { CompareEdits } from "./CompareEdits";
import { Draft } from "./drafts";
import { chapterTitle, type Note } from "./projects";

function offset(positions: number[], pos: number) {
  let i = 0;
  while (i + 1 < positions.length && positions[i + 1] <= pos) i++;
  return i;
}
export function Manuscript({
  draft,
  rename,
  jump,
  goal,
  onActivity,
  openSprint,
}: {
  draft: Draft;
  rename: (name: string) => Promise<void>;
  goal?: React.ReactNode;
  onActivity?: (event: Activity) => void;
  openSprint?: () => void;
  jump?: { text: string; occurrence?: number; note?: string; nonce: number };
}) {
  const [source, setSource] = useState(false),
    [rail, setRail] = useState(false),
    [dialog, setDialog] = useState(""),
    [editing, setEditing] = useState<Note>(),
    [selected, setSelected] = useState("");
  const [noteText, setNoteText] = useState(""),
    [tag, setTag] = useState(""),
    [count, setCount] = useState(0),
    [live, setLive] = useState(() => localStorage.getItem("live") !== "off");
  const [raw, setRaw] = useState(draft.body);
  const sourceRef = useRef(false),
    area = useRef<HTMLTextAreaElement>(null),
    notes = useRef(draft.notes),
    selection = useRef({ from: 0, to: 0 });
  const previous = useRef(""),
    session = useRef<WritingSession | null>(null),
    kind = useRef<Kind>("typing"),
    origin = useRef<number | undefined>(undefined);
  const range = useRef<EditRange | undefined>(undefined);
  const typed = useRef(0),
    composing = useRef(false);
  function change(body: string, text: string) {
    const before = previous.current;
    const event =
      session.current?.record(
        draft.item.id,
        before,
        text,
        kind.current,
        Date.now(),
        origin.current,
        range.current,
      ) ?? null;
    notes.current = remap(
      notes.current,
      before,
      text,
      origin.current,
      range.current,
    );
    previous.current = text;
    kind.current = "typing";
    origin.current = undefined;
    range.current = undefined;
    if (event) typed.current += event.typed;
    if (event) onActivity?.(event);
    draft.edit(body, notes.current, event);
    if (event) setCount((v) => v + event.net);
  }
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ link: { openOnClick: false } }),
        Markdown,
        Extension.create({
          name: "passages",
          addProseMirrorPlugins() {
            return [
              new Plugin({
                props: {
                  decorations(state) {
                    if (!notes.current.length) return DecorationSet.empty;
                    const { positions } = projection(state.doc);
                    return DecorationSet.create(
                      state.doc,
                      notes.current
                        .filter(
                          (n) =>
                            !n.detached &&
                            positions[n.from] != null &&
                            positions[n.to] != null,
                        )
                        .flatMap((n) => [
                          Decoration.widget(
                            positions[n.from],
                            () => {
                              const marker = document.createElement("button");
                              marker.className = "gutter-note";
                              marker.type = "button";
                              marker.setAttribute(
                                "aria-label",
                                "Open note on " + n.quote,
                              );
                              marker.onclick = () => {
                                setSelected(n.id);
                                setRail(true);
                              };
                              return marker;
                            },
                            { key: n.id, side: -1 },
                          ),
                          Decoration.inline(
                            positions[n.from],
                            positions[n.to],
                            { class: "passage", "data-note": n.id },
                          ),
                        ]),
                    );
                  },
                },
              }),
            ];
          },
        }),
      ],
      content: draft.body,
      contentType: "markdown",
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-label": "Chapter text",
          "aria-multiline": "true",
          spellcheck: "true",
        },
        handleDOMEvents: {
          beforeinput: (v, e) => {
            if (!composing.current) {
              const { positions } = projection(v.state.doc);
              range.current = {
                from: offset(positions, v.state.selection.from),
                to: offset(positions, v.state.selection.to),
              };
            }
            const t = e.inputType;
            kind.current =
              t.includes("Paste") || t.includes("Drop")
                ? "paste"
                : t.startsWith("delete")
                  ? "delete"
                  : t === "historyUndo"
                    ? "undo"
                    : t === "historyRedo"
                      ? "redo"
                      : "typing";
            return false;
          },
          paste: () => {
            kind.current = "paste";
            return false;
          },
          drop: () => {
            kind.current = "paste";
            return false;
          },
          compositionstart: (v) => {
            const { positions } = projection(v.state.doc);
            range.current = {
              from: offset(positions, v.state.selection.from),
              to: offset(positions, v.state.selection.to),
            };
            composing.current = true;
            return false;
          },
          compositionend: (v) => {
            composing.current = false;
            queueMicrotask(() => {
              if (
                editor &&
                !editor.isDestroyed &&
                previous.current !== projection(v.state.doc).text
              )
                change(editor.getMarkdown(), projection(v.state.doc).text);
            });
            return false;
          },
          click: (_v, e) => {
            const id = (e.target as Element)
              ?.closest("[data-note]")
              ?.getAttribute("data-note");
            if (id) {
              setSelected(id);
              setRail(true);
            }
            return false;
          },
          keydown: (_v, e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")
              kind.current = e.shiftKey ? "redo" : "undo";
            return false;
          },
        },
      },
      onCreate: ({ editor: e }) => {
        const lossless = e.getMarkdown().trim() === draft.body.trim();
        sourceRef.current = !lossless;
        setSource(!lossless);
        const text = lossless ? projection(e.state.doc).text : draft.body;
        notes.current = notes.current.map((n) => recover(n, text));
        previous.current = text;
        session.current = new WritingSession(text);
        setCount(words(text));
        e.view.dispatch(e.state.tr.setMeta("annotations", true));
      },
      onUpdate: ({ editor: e, transaction }) => {
        if (sourceRef.current || composing.current) return;
        const old = projection(transaction.before);
        if (!range.current && transaction.steps.length === 1) {
          transaction.steps[0].getMap().forEach((a, b) => {
            range.current = {
              from: offset(old.positions, a),
              to: offset(old.positions, b),
            };
          });
        }
        origin.current = offset(
          old.positions,
          transaction.before.content.findDiffStart(e.state.doc.content) ?? 0,
        );
        change(e.getMarkdown(), projection(e.state.doc).text);
      },
      onSelectionUpdate: ({ editor: e }) => {
        if (sourceRef.current) return;
        const { positions } = projection(e.state.doc);
        selection.current = {
          from: offset(positions, e.state.selection.from),
          to: offset(positions, e.state.selection.to),
        };
      },
    },
    [draft],
  );
  function focusRange(from: number, to: number) {
    selection.current = { from, to };
    if (sourceRef.current) {
      area.current?.focus();
      area.current?.setSelectionRange(from, to);
    } else if (editor) {
      const { positions } = projection(editor.state.doc);
      editor
        .chain()
        .focus()
        .setTextSelection({
          from: positions[from] ?? 1,
          to: positions[to] ?? 1,
        })
        .scrollIntoView()
        .run();
    }
  }
  useEffect(() => {
    if (!jump || !editor) return;
    const timer = setTimeout(() => {
      const n = notes.current.find((n) => n.id === jump.note);
      if (n) {
        setRail(true);
        setSelected(n.id);
        if (!n.detached) focusRange(n.from, n.to);
        return;
      }
      const i = previous.current
        .toLocaleLowerCase()
        .indexOf(jump.text.toLocaleLowerCase(), jump.occurrence || 0);
      if (i >= 0) focusRange(i, i + jump.text.length);
    }, 40);
    return () => clearTimeout(timer);
  }, [jump, editor]);
  function mark(n?: Note) {
    if (n) {
      setEditing(n);
      setNoteText(n.text);
      setTag(n.tag);
    } else {
      let { from, to } = selection.current;
      if (from === to) {
        setDialog("select");
        return;
      }
      setEditing(undefined);
      setNoteText("");
      setTag("");
    }
    setDialog("note");
  }
  function saveNotes(next: Note[]) {
    notes.current = next;
    draft.edit(draft.body, next, null);
    editor?.view.dispatch(editor.state.tr.setMeta("annotations", true));
    setDialog("");
  }
  function toggleSource() {
    if (!editor) return;
    const next = !source;
    if (!next) {
      editor.commands.setContent(draft.body, {
        contentType: "markdown",
        emitUpdate: false,
      });
      if (editor.getMarkdown().trim() !== draft.body.trim()) {
        setDialog("preserve");
        return;
      }
    }
    sourceRef.current = next;
    setSource(next);
    setRaw(draft.body);
    const text = next ? draft.body : projection(editor.state.doc).text;
    notes.current = notes.current.map((n) => recover(n, text));
    previous.current = text;
    session.current = new WritingSession(text);
    setCount(words(text));
  }
  const tool = (
    title: string,
    icon: React.ReactNode,
    run: (e: Editor) => void,
  ) => (
    <button
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => editor && run(editor)}
    >
      {icon}
    </button>
  );
  const cards = (
    <div className="notes">
      {notes.current.length === 0 ? (
        <p>Select a passage and choose Add note.</p>
      ) : (
        notes.current.map((n) => (
          <article className={n.id === selected ? "current" : ""} key={n.id}>
            <button
              onClick={() => {
                if (!n.detached) {
                  if (innerWidth < 900) setRail(false);
                  focusRange(n.from, n.to);
                }
                setSelected(n.id);
              }}
            >
              “{n.quote}”
            </button>
            {n.detached && <small>Passage removed or ambiguous</small>}
            {n.tag && <small>#{n.tag}</small>}
            <p>{n.text}</p>
            <button onClick={() => mark(n)}>Edit note</button>
          </article>
        ))
      )}
    </div>
  );
  return (
    <div className="manuscript">
      <div className="paper">
        <h1>
          <button
            className="chapter-title"
            title="Rename chapter"
            aria-label="Rename chapter"
            onClick={() => setDialog("rename")}
          >
            {chapterTitle(draft.item.path)}
            <Pencil />
          </button>
        </h1>
        {dialog === "compare" && (
          <CompareEdits draft={draft} close={() => setDialog("")} />
        )}
        {dialog === "rename" && (
          <NameDialog
            title="Rename chapter"
            label="Chapter name"
            initial={chapterTitle(draft.item.path)}
            action="Rename"
            close={() => setDialog("")}
            submit={rename}
          />
        )}
        <div className="tools" role="toolbar" aria-label="Chapter tools">
          {!source && (
            <>
              {tool("Heading", <Heading2 />, (e) =>
                e.chain().focus().toggleHeading({ level: 2 }).run(),
              )}
              {tool("Bold", <Bold />, (e) =>
                e.chain().focus().toggleBold().run(),
              )}
              {tool("Italic", <Italic />, (e) =>
                e.chain().focus().toggleItalic().run(),
              )}
              {tool("Bullet list", <List />, (e) =>
                e.chain().focus().toggleBulletList().run(),
              )}
              {tool("Quotation", <Quote />, (e) =>
                e.chain().focus().toggleBlockquote().run(),
              )}
              {tool("Link", <LinkIcon />, () => setDialog("link"))}
              {tool("Undo", <Undo2 />, (e) => {
                kind.current = "undo";
                e.chain().focus().undo().run();
              })}
              {tool("Redo", <Redo2 />, (e) => {
                kind.current = "redo";
                e.chain().focus().redo().run();
              })}
            </>
          )}
          {openSprint && (
            <button
              title="Writing sprint"
              aria-label="Writing sprint"
              onClick={openSprint}
            >
              <Timer />
            </button>
          )}
          <button
            title="Compare edits"
            aria-label="Compare edits"
            onClick={() => setDialog("compare")}
          >
            <History />
          </button>
          <button
            title="Add note"
            aria-label="Add note"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => mark()}
          >
            <MessageSquarePlus />
          </button>
          <button
            title="Passage notes"
            aria-label="Passage notes"
            onClick={() => setRail(!rail)}
          >
            <PanelRight />
          </button>
          <button
            title={source ? "Rich text" : "Markdown source"}
            aria-label={source ? "Rich text" : "Markdown source"}
            onClick={toggleSource}
          >
            {source ? <Eye /> : <Code2 />}
          </button>
        </div>
        {source ? (
          <div className="source-page">
            <div aria-hidden="true" className="source-measure">
              {raw + "\u200b"}
            </div>
            <textarea
              ref={area}
              aria-label="Markdown source"
              className="source"
              value={raw}
              onSelect={(e) => {
                selection.current = {
                  from: e.currentTarget.selectionStart,
                  to: e.currentTarget.selectionEnd,
                };
              }}
              onPaste={() => {
                kind.current = "paste";
              }}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={(e) => {
                composing.current = false;
                change(e.currentTarget.value, e.currentTarget.value);
              }}
              onChange={(e) => {
                const inputType = (e.nativeEvent as InputEvent).inputType || "";
                if (inputType === "historyUndo") kind.current = "undo";
                else if (inputType === "historyRedo") kind.current = "redo";
                else if (inputType.startsWith("delete"))
                  kind.current = "delete";
                setRaw(e.target.value);
                if (!composing.current) change(e.target.value, e.target.value);
              }}
            />
          </div>
        ) : (
          <EditorContent editor={editor} />
        )}
        <footer className="session">
          <button
            onClick={() => {
              setLive(!live);
              localStorage.setItem("live", live ? "off" : "on");
            }}
          >
            {live ? "Hide session" : "Show session"}
          </button>
          {live && (
            <span>
              {count.toLocaleString()} words · {typed.current.toLocaleString()}{" "}
              characters typed this session
            </span>
          )}
          {live && goal}
        </footer>
      </div>
      {rail && (
        <>
          <aside className="note-rail">
            <header>
              <h3>Passage notes</h3>
              <button onClick={() => setRail(false)}>Close</button>
            </header>
            {cards}
          </aside>
          <MobileNotes close={() => setRail(false)}>{cards}</MobileNotes>
        </>
      )}
      {dialog === "link" && (
        <NameDialog
          title="Insert link"
          label="URL"
          action="Apply"
          close={() => setDialog("")}
          submit={async (v) => {
            const url = new URL(v);
            if (!["http:", "https:", "mailto:"].includes(url.protocol))
              throw Error("Enter a web or email address.");
            editor?.chain().focus().setLink({ href: url.href }).run();
          }}
        />
      )}
      {(dialog === "select" || dialog === "preserve") && (
        <Sheet
          title={
            dialog === "select" ? "Select a passage" : "Keep original Markdown"
          }
          close={() => setDialog("")}
        >
          <p>
            {dialog === "select"
              ? "Select the words you want to annotate, then choose Add note."
              : "This chapter uses Markdown that the rich editor would rewrite. Continue in source mode to preserve it."}
          </p>
        </Sheet>
      )}
      {dialog === "note" && (
        <Sheet
          deliberate
          title={editing ? "Edit note" : "Passage note"}
          close={() => setDialog("")}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = editing
                ? { ...editing, text: noteText, tag }
                : anchor(
                    previous.current,
                    selection.current.from,
                    selection.current.to,
                    noteText,
                    tag,
                  );
              saveNotes([...notes.current.filter((x) => x.id !== n.id), n]);
              setSelected(n.id);
              setRail(true);
            }}
          >
            <blockquote>
              {editing?.quote ||
                previous.current.slice(
                  selection.current.from,
                  selection.current.to,
                )}
            </blockquote>
            <label>
              Note
              <textarea
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
            </label>
            <label>
              Tag
              <input value={tag} onChange={(e) => setTag(e.target.value)} />
            </label>
            <SheetFooter>
              {editing && (
                <button
                  type="button"
                  onClick={() =>
                    saveNotes(notes.current.filter((n) => n.id !== editing.id))
                  }
                >
                  Remove
                </button>
              )}
              <button className="primary">Save highlight</button>
            </SheetFooter>
          </form>
        </Sheet>
      )}
    </div>
  );
}
function MobileNotes({
  close,
  children,
}: {
  close: () => void;
  children: React.ReactNode;
}) {
  const [mobile, setMobile] = useState(() => innerWidth < 900);
  useEffect(() => {
    const q = matchMedia("(max-width:899px)");
    const sync = () => setMobile(q.matches);
    q.addEventListener("change", sync);
    return () => q.removeEventListener("change", sync);
  }, []);
  return mobile ? (
    <Sheet title="Passage notes" close={close}>
      {children}
    </Sheet>
  ) : null;
}
