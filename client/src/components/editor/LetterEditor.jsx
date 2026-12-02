import { useEffect, useRef, useState } from "react";
import { EditorContent, Node, mergeAttributes, useEditor, useEditorState } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { TextAlign } from "@tiptap/extension-text-align";
import { Image } from "@tiptap/extension-image";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Braces,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Redo2,
  SeparatorHorizontal,
  Table as TableIcon,
  Underline,
  Undo2,
  WandSparkles,
} from "lucide-react";
import { cn } from "@/lib/cn";
import "./letter.css";

/** Inline, non-editable chip that stands for one field. Stored as <span data-field="key">Label</span>. */
const FieldNode = Node.create({
  name: "field",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      key: { default: null, parseHTML: (el) => el.getAttribute("data-field") },
      label: { default: "", parseHTML: (el) => el.textContent },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-field]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-field": node.attrs.key, class: "field" }), node.attrs.label || node.attrs.key];
  },
  renderText({ node }) {
    return `[${node.attrs.label || node.attrs.key}]`;
  },
});

function ToolButton({ onClick, active, disabled, label, children }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn("flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-paper hover:text-ink disabled:opacity-35", active && "bg-accent-soft text-accent")}
    >
      {children}
    </button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px bg-line" aria-hidden />;

/**
 * Rich editor for letters.
 * - fields: [{ key, label }] shown in the Insert field menu
 * - withFields: show field tools (templates); off for editing a filled letter
 * - onMakeField(selectedText) -> { key, label } | null: creates a field from the selection
 */
export function LetterEditor({ html, onChange, fields = [], withFields = true, onMakeField, header, footer, editorRef, marginMm = 18, fontPt = 11 }) {
  const [insertOpen, setInsertOpen] = useState(false);
  const menuRef = useRef(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false, code: false, codeBlock: false, heading: { levels: [1, 2, 3] } }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Image.configure({ inline: false, allowBase64: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      FieldNode,
    ],
    content: html,
    editorProps: { attributes: { class: "letter-doc focus:outline-none", "aria-label": "Letter" } },
    onUpdate: ({ editor: e }) => onChange?.(e.getHTML()),
    immediatelyRender: true,
  });

  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  useEffect(() => {
    if (!insertOpen) return;
    const close = (e) => !menuRef.current?.contains(e.target) && setInsertOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [insertOpen]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      align: ["left", "center", "right", "justify"].find((a) => e.isActive({ textAlign: a })) ?? "left",
      hasSelection: !e.state.selection.empty,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  if (!editor) return null;
  const chain = () => editor.chain().focus();

  const makeField = () => {
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, " ").trim();
    if (!text) return;
    const field = onMakeField?.(text);
    if (field) chain().insertContentAt({ from, to }, { type: "field", attrs: field }).run();
  };

  return (
    <div className="flex min-h-0 flex-col rounded-xl border border-line bg-surface shadow-card">
      <div className="sticky top-14 z-[5] flex flex-wrap items-center gap-0.5 rounded-t-lg border-b border-line bg-surface px-2 py-1.5" role="toolbar" aria-label="Formatting">
        <ToolButton label="Undo" onClick={() => chain().undo().run()} disabled={!state.canUndo}>
          <Undo2 className="size-4" />
        </ToolButton>
        <ToolButton label="Redo" onClick={() => chain().redo().run()} disabled={!state.canRedo}>
          <Redo2 className="size-4" />
        </ToolButton>
        <Divider />
        <ToolButton label="Bold" active={state.bold} onClick={() => chain().toggleBold().run()}>
          <Bold className="size-4" />
        </ToolButton>
        <ToolButton label="Italic" active={state.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic className="size-4" />
        </ToolButton>
        <ToolButton label="Underline" active={state.underline} onClick={() => chain().toggleUnderline().run()}>
          <Underline className="size-4" />
        </ToolButton>
        <Divider />
        <ToolButton label="Heading" active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
          <Heading2 className="size-4" />
        </ToolButton>
        <ToolButton label="Subheading" active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
          <Heading3 className="size-4" />
        </ToolButton>
        <ToolButton label="Bullet list" active={state.bullet} onClick={() => chain().toggleBulletList().run()}>
          <List className="size-4" />
        </ToolButton>
        <ToolButton label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered className="size-4" />
        </ToolButton>
        <Divider />
        {[
          ["left", AlignLeft, "Align left"],
          ["center", AlignCenter, "Centre"],
          ["right", AlignRight, "Align right"],
          ["justify", AlignJustify, "Justify"],
        ].map(([a, Icon, label]) => (
          <ToolButton key={a} label={label} active={state.align === a} onClick={() => chain().setTextAlign(a).run()}>
            <Icon className="size-4" />
          </ToolButton>
        ))}
        <ToolButton label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 2, withHeaderRow: false }).run()}>
          <TableIcon className="size-4" />
        </ToolButton>
        <ToolButton label="Page break" onClick={() => chain().setHorizontalRule().run()}>
          <SeparatorHorizontal className="size-4" />
        </ToolButton>

        {withFields && (
          <>
            <Divider />
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setInsertOpen((o) => !o)}
                className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-medium text-accent hover:bg-accent-soft"
                aria-haspopup="menu"
                aria-expanded={insertOpen}
              >
                <Braces className="size-4" aria-hidden />
                Insert field
              </button>
              {insertOpen && (
                <ul role="menu" className="absolute top-full left-0 z-30 mt-1 max-h-72 w-60 overflow-auto rounded-xl border border-line bg-surface p-1 shadow-pop">
                  {fields.length === 0 && <li className="px-3 py-2 text-[0.8125rem] text-muted">No fields yet. Select text and use Make field.</li>}
                  {fields.map((f) => (
                    <li key={f.key}>
                      <button
                        type="button"
                        role="menuitem"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          chain().insertContent({ type: "field", attrs: { key: f.key, label: f.label } }).insertContent(" ").run();
                          setInsertOpen(false);
                        }}
                        className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] hover:bg-paper"
                      >
                        <span className="field-chip">{f.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={makeField}
              disabled={!state.hasSelection}
              className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-medium text-accent hover:bg-accent-soft disabled:text-faint disabled:hover:bg-transparent"
              title="Select the text that changes per person, then click"
            >
              <WandSparkles className="size-4" aria-hidden />
              Make field
            </button>
          </>
        )}
      </div>

      <div className="overflow-auto bg-[#eceef3] px-3 py-6 sm:px-6">
        <div className="letter-page mx-auto" style={{ "--letter-margin": `${marginMm}mm`, "--letter-font": `${fontPt}pt` }}>
          {header && <img src={header.src} alt="Letterhead" className="letter-band" style={{ height: `${header.mm}mm` }} />}
          <EditorContent editor={editor} className="letter-body" />
          {footer && <img src={footer.src} alt="Letter footer" className="letter-band mt-auto" style={{ height: `${footer.mm}mm` }} />}
        </div>
      </div>
    </div>
  );
}

/** Update every chip for a field (rename) or remove them (delete -> plain label text). */
export function updateFieldChips(editor, key, { label, remove = false }) {
  if (!editor) return;
  const { tr } = editor.state;
  const positions = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "field" && node.attrs.key === key) positions.push({ node, pos });
  });
  // Work backwards so earlier positions stay valid.
  for (const { node, pos } of positions.reverse()) {
    if (remove) tr.replaceWith(pos, pos + node.nodeSize, editor.schema.text(node.attrs.label || key));
    else tr.setNodeMarkup(pos, undefined, { ...node.attrs, label });
  }
  if (positions.length) editor.view.dispatch(tr);
}
