import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Extension } from "@tiptap/core";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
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
  Focus,
  X,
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
import { paragraphAt, typewriterShift } from "./typewriter";
import { focusShortcut } from "./FocusMode";
import {
  entityFromHref,
  entityHref,
  mentionQuery,
  suggest,
  type Entity,
} from "./bible";
import { MentionCard, MentionMenu } from "./Mentions";

type Menu = {
  from: number;
  to: number;
  query: string;
  items: Entity[];
  index: number;
};
const mentionLink = (t: EventTarget | null) =>
  (t as Element | null)?.closest?.<HTMLAnchorElement>(
    'a[href^="sonder:entity/"]',
  ) ?? null;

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
  focus,
  reload,
  status,
  restoredNotice = "",
  entities = [],
  openEntity,
}: {
  draft: Draft;
  // Story bible entries offered after @, and the sheet a mention opens.
  entities?: Entity[];
  openEntity?: (id: string) => void;
  reload?: (message: string) => void;
  restoredNotice?: string;
  // The save state, shown under the session line so it stays with the text in every layout.
  status?: string;
  rename: (name: string) => Promise<void>;
  goal?: React.ReactNode;
  onActivity?: (event: Activity) => void;
  openSprint?: () => void;
  focus?: {
    on: boolean;
    dim: boolean;
    typewriter: boolean;
    toggle: () => void;
  };
  jump?: { text: string; occurrence?: number; note?: string; nonce: number };
}) {
  // A restore's result stays at the top of the chapter until it's dismissed or the chapter changes.
  const [restoreNote, setRestoreNote] = useState(restoredNotice);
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
  const [caret, setCaret] = useState(0);
  const focusOn = !!focus?.on,
    dimming = focusOn && !!focus?.dim,
    typewriter = focusOn && !!focus?.typewriter;
  const dimRef = useRef(dimming),
    typewriterRef = useRef(typewriter),
    pointerAt = useRef(0),
    caretMark = useRef<HTMLSpanElement>(null),
    followUp = useRef<ReturnType<typeof setTimeout>>(undefined),
    settling =
      useRef<() => { top: number; bottom: number } | undefined>(undefined);
  dimRef.current = dimming;
  typewriterRef.current = typewriter;
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;
  const [menu, setMenu] = useState<Menu>();
  const menuRef = useRef(menu);
  menuRef.current = menu;
  // An @ the writer closed with Escape stays plain until they type somewhere else.
  const dismissed = useRef(-1);
  const [card, setCard] = useState<{
    id: string;
    link: HTMLAnchorElement;
    touch: boolean;
  }>();
  const lastPointer = useRef("mouse");
  const openRef = useRef(openEntity);
  openRef.current = openEntity;
  // Offers entries while an @ word is being typed in plain text (not inside a link or code).
  function scanMention(view: EditorView) {
    const { selection } = view.state;
    const $from = selection.$from;
    const plain =
      selection.empty &&
      entitiesRef.current.length > 0 &&
      !$from.parent.type.spec.code &&
      !$from.marks().some((m) => m.type.name === "link" || m.type.spec.code);
    const query = plain
      ? mentionQuery(
          $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"),
        )
      : undefined;
    const from = $from.pos - (query?.length ?? 0) - 1;
    if (query === undefined) dismissed.current = -1;
    const items =
      query === undefined || dismissed.current === from
        ? []
        : suggest(entitiesRef.current, query);
    if (!items.length) {
      if (menuRef.current) setMenu(undefined);
      return;
    }
    setMenu((prev) => ({
      from,
      to: $from.pos,
      query: query!,
      items,
      index:
        prev && prev.from === from ? Math.min(prev.index, items.length - 1) : 0,
    }));
  }
  // Replaces the @ word with a link to the entry, then a space outside the link.
  function insertMention(view: EditorView, m: Menu, e: Entity) {
    const q = m.query.toLocaleLowerCase();
    const label =
      [e.name, ...e.aliases].find((n) => n.toLocaleLowerCase().startsWith(q)) ??
      e.name;
    const { schema } = view.state;
    const link = schema.marks.link.create({ href: entityHref(e.id) });
    const marks = view.state.doc
      .resolve(m.from)
      .marks()
      .filter((x) => x.type !== link.type);
    const spaced = /\s/.test(view.state.doc.textBetween(m.to, m.to + 1) || "x");
    const nodes = [schema.text(label, link.addToSet(marks))];
    if (!spaced) nodes.push(schema.text(" ", marks));
    const tr = view.state.tr.replaceWith(m.from, m.to, nodes);
    tr.setSelection(TextSelection.create(tr.doc, m.from + label.length + 1));
    tr.setStoredMarks(marks);
    // A chosen suggestion isn't typed by hand.
    kind.current = "paste";
    setMenu(undefined);
    view.dispatch(tr.scrollIntoView());
    view.focus();
  }
  /*
   * Typewriter scrolling keeps the line being written at a steady height in the visible part of
   * the workspace, which on a phone excludes the software keyboard. Clicks and taps move the caret
   * without scrolling, so the page never jumps away from where the writer pointed.
   */
  function settle(read: () => { top: number; bottom: number } | undefined) {
    if (!typewriterRef.current || Date.now() - pointerAt.current < 600) return;
    // Several updates in one turn measure once, after the DOM has been updated.
    const first = !settling.current;
    settling.current = read;
    if (!first) return;
    queueMicrotask(() => {
      const latest = settling.current;
      settling.current = undefined;
      if (!latest || !scrollToCaret(latest, true)) return;
      // The system's own caret reveal can cut a smooth scroll short; finish the move once it has had time to land.
      clearTimeout(followUp.current);
      followUp.current = setTimeout(() => scrollToCaret(latest, false), 450);
    });
  }
  function scrollToCaret(
    read: () => { top: number; bottom: number } | undefined,
    animate: boolean,
  ) {
    const rect = read();
    const pane = document.querySelector<HTMLElement>(".content");
    if (!rect || !pane) return false;
    // The iOS shell reports where the software keyboard starts; elsewhere the window is the limit.
    const keyboard = (window as { sonderKeyboardTop?: number | null })
      .sonderKeyboardTop;
    const box = pane.getBoundingClientRect();
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, innerHeight, keyboard ?? Infinity);
    const shift = typewriterShift(
      rect,
      { top, height: bottom - top },
      innerWidth < 640 ? 0.4 : 0.45,
    );
    if (!shift) return false;
    pane.scrollTo({
      top: pane.scrollTop + shift,
      behavior:
        animate && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "auto",
    });
    return true;
  }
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
        StarterKit.configure({
          link: { openOnClick: false, protocols: ["sonder"] },
          // An empty paragraph added after a closing list would change the file just by opening it.
          trailingNode: false,
        }),
        Markdown,
        Extension.create({
          name: "passages",
          addProseMirrorPlugins() {
            return [
              new Plugin({
                props: {
                  decorations(state) {
                    const current: Decoration[] = [];
                    // Focus mode keeps the paragraph holding the caret at full strength.
                    const $head = state.selection.$head;
                    for (let d = $head.depth; dimRef.current && d > 0; d--) {
                      const node = $head.node(d);
                      if (!node.isTextblock) continue;
                      const pos = $head.before(d);
                      current.push(
                        Decoration.node(pos, pos + node.nodeSize, {
                          class: "is-current",
                        }),
                      );
                      break;
                    }
                    if (!notes.current.length)
                      return current.length
                        ? DecorationSet.create(state.doc, current)
                        : DecorationSet.empty;
                    const { positions } = projection(state.doc);
                    return DecorationSet.create(state.doc, [
                      ...current,
                      ...notes.current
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
                    ]);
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
        handleKeyDown: (view, e) => {
          const m = menuRef.current;
          if (!m) return false;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            const step = e.key === "ArrowDown" ? 1 : -1;
            setMenu({
              ...m,
              index: (m.index + step + m.items.length) % m.items.length,
            });
            return true;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            insertMention(view, m, m.items[m.index]);
            return true;
          }
          if (e.key === "Escape") {
            dismissed.current = m.from;
            setMenu(undefined);
            return true;
          }
          return false;
        },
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
            // A click on a mention opens its entry; a tap only places the caret.
            const entity = entityFromHref(
              mentionLink(e.target)?.getAttribute("href"),
            );
            if (entity && lastPointer.current === "mouse" && !id) {
              setCard(undefined);
              openRef.current?.(entity);
            }
            return false;
          },
          pointerdown: (_v, e) => {
            pointerAt.current = Date.now();
            lastPointer.current = e.pointerType;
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
        scanMention(e.view);
      },
      onSelectionUpdate: ({ editor: e }) => {
        if (sourceRef.current) return;
        scanMention(e.view);
        settle(() =>
          e.isDestroyed || sourceRef.current
            ? undefined
            : e.view.coordsAtPos(e.state.selection.head),
        );
        const { positions } = projection(e.state.doc);
        selection.current = {
          from: offset(positions, e.state.selection.from),
          to: offset(positions, e.state.selection.to),
        };
      },
    },
    [draft],
  );
  /*
   * Pointing at a mention shows its card after a moment; on a touch screen a long press does.
   * The touch card stays until the next tap elsewhere so its button can be reached.
   */
  useEffect(() => {
    const dom = editor && !editor.isDestroyed ? editor.view.dom : undefined;
    if (!dom) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start = { x: 0, y: 0 };
    const show = (a: HTMLAnchorElement, touch: boolean) => {
      const id = entityFromHref(a.getAttribute("href"));
      if (!id) return;
      setCard({ id, touch, link: a });
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const a = mentionLink(e.target);
      clearTimeout(timer);
      if (a) timer = setTimeout(() => show(a, false), 300);
      else setCard((c) => (c?.touch ? c : undefined));
    };
    const down = (e: PointerEvent) => {
      const a = mentionLink(e.target);
      clearTimeout(timer);
      if (e.pointerType === "mouse" || !a) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => show(a, true), 450);
    };
    const move = (e: PointerEvent) => {
      if (
        e.pointerType !== "mouse" &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10
      )
        clearTimeout(timer);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") clearTimeout(timer);
    };
    const leave = () => {
      clearTimeout(timer);
      setCard((c) => (c?.touch ? c : undefined));
    };
    dom.addEventListener("pointerover", over);
    dom.addEventListener("pointerdown", down);
    dom.addEventListener("pointermove", move);
    dom.addEventListener("pointerup", up);
    dom.addEventListener("pointercancel", up);
    dom.addEventListener("pointerleave", leave);
    return () => {
      clearTimeout(timer);
      dom.removeEventListener("pointerover", over);
      dom.removeEventListener("pointerdown", down);
      dom.removeEventListener("pointermove", move);
      dom.removeEventListener("pointerup", up);
      dom.removeEventListener("pointercancel", up);
      dom.removeEventListener("pointerleave", leave);
    };
  }, [editor]);
  /*
   * A touch card closes on the next tap outside it. Scrolling doesn't close it: iOS scrolls the
   * page when a long press opens the keyboard, and the card follows its mention instead.
   */
  useEffect(() => {
    if (!card) return;
    const away = (e: Event) => {
      if (!(e.target as Element)?.closest?.(".mention-card"))
        setCard(undefined);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [card]);
  // The menu closes in Markdown source, and checks again when the entries arrive or change.
  useEffect(() => {
    if (source) setMenu(undefined);
    else if (editor && !editor.isDestroyed && editor.isFocused)
      scanMention(editor.view);
  }, [source, entities, editor]);
  // Redraw the dimming when it is switched; the first render already draws it.
  const dimDrawn = useRef(dimming);
  useEffect(() => {
    if (!editor || editor.isDestroyed || dimDrawn.current === dimming) return;
    dimDrawn.current = dimming;
    editor.view.dispatch(editor.state.tr.setMeta("focus", dimming));
  }, [editor, dimming]);
  useLayoutEffect(() => {
    if (source && typewriter)
      settle(() => caretMark.current?.getBoundingClientRect());
  }, [source, typewriter, raw, caret]);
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
      <div
        className={
          "paper" +
          (dimming ? " dimming" : "") +
          (typewriter ? " typewriter" : "")
        }
      >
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
          <CompareEdits
            draft={draft}
            close={() => setDialog("")}
            restored={
              reload &&
              ((message) => {
                setDialog("");
                reload(message);
              })
            }
          />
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
          {focus && (
            <button
              title={"Focus mode (" + focusShortcut + ")"}
              aria-label="Focus mode"
              aria-pressed={focus.on}
              onClick={focus.toggle}
            >
              <Focus />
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
        {restoreNote && (
          <p role="status" className="restore-notice">
            <span>{restoreNote}</span>
            <button
              aria-label="Dismiss"
              title="Dismiss"
              onClick={() => setRestoreNote("")}
            >
              <X size={16} />
            </button>
          </p>
        )}
        {source ? (
          <div className="source-page">
            <div aria-hidden="true" className="source-measure">
              {raw + "\u200b"}
            </div>
            {focusOn && (
              <div
                aria-hidden="true"
                className="source-shade"
                data-dim={dimming}
              >
                {(() => {
                  const p = paragraphAt(raw, caret);
                  return (
                    <>
                      <span className="dim">{raw.slice(0, p.from)}</span>
                      {raw.slice(p.from, caret)}
                      <span ref={caretMark}>{"\u200b"}</span>
                      {raw.slice(caret, p.to)}
                      <span className="dim">{raw.slice(p.to)}</span>
                      {"\u200b"}
                    </>
                  );
                })()}
              </div>
            )}
            <textarea
              ref={area}
              aria-label="Markdown source"
              className={"source" + (dimming ? " shaded" : "")}
              value={raw}
              onPointerDown={() => {
                pointerAt.current = Date.now();
              }}
              onSelect={(e) => {
                selection.current = {
                  from: e.currentTarget.selectionStart,
                  to: e.currentTarget.selectionEnd,
                };
                setCaret(e.currentTarget.selectionEnd);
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
                setCaret(e.target.selectionEnd);
                if (!composing.current) change(e.target.value, e.target.value);
              }}
            />
          </div>
        ) : (
          <EditorContent editor={editor} />
        )}
        {menu && editor && !source && (
          <MentionMenu
            items={menu.items}
            index={menu.index}
            anchor={() =>
              editor.isDestroyed
                ? undefined
                : editor.view.coordsAtPos(menu.from)
            }
            pick={(i) => insertMention(editor.view, menu, menu.items[i])}
          />
        )}
        {card && (
          <MentionCard
            entity={entities.find((e) => e.id === card.id)}
            anchor={() =>
              card.link.isConnected
                ? card.link.getBoundingClientRect()
                : undefined
            }
            touch={card.touch}
            open={() => {
              setCard(undefined);
              openEntity?.(card.id);
            }}
          />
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
        {status && <output className="save-state">{status}</output>}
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
