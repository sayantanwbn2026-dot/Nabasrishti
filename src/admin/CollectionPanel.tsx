import { useEffect, useState } from "react";
import {
  useCreateRow,
  useDeleteRow,
  useReorder,
  useRows,
  useSaveRow,
  type TableName,
} from "./api";
import {
  ImageField,
  ImageList,
  StringList,
  TextArea,
  TextField,
  Toggle,
} from "./Fields";
import { confirmDiscard, useSaveShortcut, useUnsavedGuard } from "./unsaved";

type FieldSpec = {
  key: string;
  label: string;
  type: "text" | "textarea" | "image" | "list" | "images";
  hint?: string;
  rows?: number;
  /** For list fields: the wording on the add button. */
  addLabel?: string;
};

export type CollectionSpec = {
  table: TableName;
  title: string;
  description: string;
  /** Shown in the row list. */
  titleKey: string;
  fields: FieldSpec[];
  blank: Record<string, unknown>;
  addLabel: string;
};

type Row = Record<string, unknown> & { id: string; position: number };

export function CollectionPanel({ spec }: { spec: CollectionSpec }) {
  const { data = [], isLoading, error } = useRows<Row>(spec.table);
  const save = useSaveRow(spec.table);
  const create = useCreateRow(spec.table);
  const remove = useDeleteRow(spec.table);
  const reorder = useReorder(spec.table);

  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);

  // Reset the draft whenever a different row is opened.
  useEffect(() => {
    const row = data.find((item) => item.id === openId) ?? null;
    setDraft(row ? { ...row } : null);
  }, [openId, data]);

  const dirty = Boolean(
    draft && JSON.stringify(draft) !== JSON.stringify(data.find((r) => r.id === draft.id)),
  );

  /* Every hook has to run on every render, including the loading and error
     ones below. Calling these after an early return changes the hook count
     between renders, which React treats as a fatal error — it took the
     whole content manager down to a blank page. */
  useUnsavedGuard(dirty);
  useSaveShortcut(dirty && !save.isPending, () => {
    if (draft) save.mutate(draft);
  });

  if (isLoading) return <p className="amuted">Loading…</p>;
  if (error) return <p className="aerror">{(error as Error).message}</p>;

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= data.length) return;
    const next = [...data];
    [next[index], next[target]] = [next[target], next[index]];
    reorder.mutate(next.map((row, i) => ({ id: row.id, position: (i + 1) * 10 })));
  };

  return (
    <div className="apanel">
      <header className="apanel__head">
        <div>
          <h1>{spec.title}</h1>
          <p className="amuted">{spec.description}</p>
        </div>
        <button
          type="button"
          className="abtn"
          onClick={() =>
            create.mutate(
              { ...spec.blank, position: (data.length + 1) * 10 },
              { onSuccess: (row) => setOpenId((row as Row).id) },
            )
          }
        >
          {spec.addLabel}
        </button>
      </header>

      <div className="alist">
        {data.map((row, index) => {
          const isOpen = openId === row.id;
          return (
            <div className={`arow ${isOpen ? "is-open" : ""}`} key={row.id}>
              <div className="arow__head">
                <button
                  type="button"
                  className="arow__title"
                  onClick={() => {
                    if (!confirmDiscard()) return;
                    setOpenId(isOpen ? null : row.id);
                  }}
                >
                  <span className="arow__index">{index + 1}</span>
                  <span>{String(row[spec.titleKey] || "Untitled")}</span>
                  {row.is_published === false ? (
                    <span className="atag">Hidden</span>
                  ) : null}
                </button>
                <div className="arow__actions">
                  <button type="button" className="aicon" onClick={() => move(index, -1)} aria-label="Move up">↑</button>
                  <button type="button" className="aicon" onClick={() => move(index, 1)} aria-label="Move down">↓</button>
                  <button
                    type="button"
                    className="aicon aicon--danger"
                    aria-label="Delete"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete “${String(row[spec.titleKey])}”? This cannot be undone.`,
                        )
                      ) {
                        remove.mutate(row.id);
                        if (openId === row.id) setOpenId(null);
                      }
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>

              {isOpen && draft ? (
                <div className="arow__body">
                  <div className="aform">
                    {spec.fields.map((field) => {
                      const value = String(draft[field.key] ?? "");
                      const set = (next: string) =>
                        setDraft({ ...draft, [field.key]: next });

                      if (field.type === "textarea") {
                        return (
                          <TextArea
                            key={field.key}
                            label={field.label}
                            hint={field.hint}
                            rows={field.rows ?? 4}
                            value={value}
                            onChange={set}
                          />
                        );
                      }
                      if (field.type === "list") {
                        /* A text[] column — the editor needs rows it can
                           add to and reorder, not a comma-separated box. */
                        const list = Array.isArray(draft[field.key])
                          ? (draft[field.key] as string[])
                          : [];
                        return (
                          <StringList
                            key={field.key}
                            label={field.label}
                            hint={field.hint}
                            addLabel={field.addLabel ?? "Add line"}
                            value={list}
                            onChange={(next) =>
                              setDraft({ ...draft, [field.key]: next })
                            }
                          />
                        );
                      }
                      if (field.type === "images") {
                        /* A jsonb array of URLs: an ordered set of
                           pictures with nothing written about each. */
                        const urls = Array.isArray(draft[field.key])
                          ? (draft[field.key] as string[])
                          : [];
                        return (
                          <ImageList
                            key={field.key}
                            label={field.label}
                            hint={field.hint}
                            addLabel={field.addLabel ?? "add one"}
                            value={urls}
                            onChange={(next) =>
                              setDraft({ ...draft, [field.key]: next })
                            }
                          />
                        );
                      }
                      if (field.type === "image") {
                        return (
                          <ImageField
                            key={field.key}
                            label={field.label}
                            hint={field.hint}
                            value={value}
                            onChange={set}
                          />
                        );
                      }
                      return (
                        <TextField
                          key={field.key}
                          label={field.label}
                          hint={field.hint}
                          value={value}
                          onChange={set}
                        />
                      );
                    })}

                    {"is_published" in draft ? (
                      <Toggle
                        label="Visible on the website"
                        hint="Turn off to hide without deleting."
                        value={Boolean(draft.is_published)}
                        onChange={(next) => setDraft({ ...draft, is_published: next })}
                      />
                    ) : null}
                  </div>

                  <div className="arow__foot">
                    <button
                      type="button"
                      className="abtn"
                      disabled={!dirty || save.isPending}
                      onClick={() => save.mutate(draft)}
                    >
                      {save.isPending ? "Saving…" : dirty ? "Save" : "Saved"}
                    </button>
                    {save.isError ? (
                      <span className="aerror">{(save.error as Error).message}</span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}

        {data.length === 0 ? (
          <p className="amuted">Nothing here yet. Use “{spec.addLabel}”.</p>
        ) : null}
      </div>
    </div>
  );
}

export const COLLECTIONS: Record<string, CollectionSpec> = {
  pricing_packages: {
    table: "pricing_packages",
    title: "Pricing",
    description:
      "The packages on the pricing band. Each button carries its package name into the enquiry, so you can see which one brought the lead.",
    titleKey: "name",
    addLabel: "Add a package",
    blank: {
      name: "New package",
      price: "",
      price_prefix: "Starting from",
      price_unit: "",
      inclusions: [],
      badge: "",
      cta_label: "Get a free quote",
    },
    fields: [
      { key: "name", label: "Package name", type: "text" },
      {
        key: "price",
        label: "Price",
        type: "text",
        hint: "Written as you want it read — ₹1,350, or On request.",
      },
      {
        key: "price_prefix",
        label: "Words before the price",
        type: "text",
        hint: "Starting from, From, or leave blank.",
      },
      {
        key: "price_unit",
        label: "Words after the price",
        type: "text",
        hint: "per sq ft, one-off, and so on.",
      },
      {
        key: "inclusions",
        label: "What it includes",
        type: "list",
        addLabel: "Add an inclusion",
        hint: "One line each, kept short. Four reads best — more and the card starts to crowd the price.",
      },
      {
        key: "badge",
        label: "Flag",
        type: "text",
        hint: "A short line like “Most chosen”. Leave blank on all but one — it outlines the card and darkens its button.",
      },
      { key: "cta_label", label: "Button", type: "text" },
    ],
  },
  sketches: {
    table: "sketches",
    title: "3D sketches",
    description:
      "The gallery that drifts sideways under the journal. Drawn at 4:3 — anything else is cropped to fit.",
    titleKey: "title",
    addLabel: "Add a sketch",
    blank: {
      title: "New sketch",
      caption: "",
      image_url: "",
      image_alt: "",
      gallery: [],
    },
    fields: [
      { key: "title", label: "Name", type: "text" },
      {
        key: "caption",
        label: "Caption",
        type: "text",
        hint: "A short line under the image — the room, or the project.",
      },
      {
        key: "image_url",
        label: "Sketch",
        type: "image",
        hint: "4:3 works best. Taller or wider images are cropped to it.",
      },
      { key: "image_alt", label: "Image description", type: "text" },
      {
        key: "gallery",
        label: "More views of this room",
        type: "images",
        addLabel: "add one",
        hint: "Add 5 or 6 and the card becomes clickable, opening a gallery of just these pictures — no text. Leave it empty and the card stays as it is.",
      },
    ],
  },
  transformations: {
    table: "transformations",
    title: "Transformations",
    description:
      "The before and after pairs behind “From Concept to Creation”. Each one becomes a slider the visitor can drag.",
    titleKey: "title",
    addLabel: "Add a pairing",
    blank: {
      title: "New pairing",
      caption: "",
      before_url: "",
      before_alt: "",
      after_url: "",
      after_alt: "",
    },
    fields: [
      { key: "title", label: "Name", type: "text" },
      {
        key: "caption",
        label: "Caption",
        type: "textarea",
        rows: 2,
        hint: "A line below the slider — where it is, or what changed.",
      },
      {
        key: "before_url",
        label: "Before image",
        type: "image",
        hint: "The drawing, the plan, or the room as it was.",
      },
      { key: "before_alt", label: "Before image description", type: "text" },
      {
        key: "after_url",
        label: "After image",
        type: "image",
        hint: "The finished room. Both images should be the same shape.",
      },
      { key: "after_alt", label: "After image description", type: "text" },
    ],
  },
  services: {
    table: "services",
    title: "Services",
    description: "The expanding list in the “How We Can Help” section.",
    titleKey: "title",
    addLabel: "Add service",
    blank: { title: "New service", body: "", image_url: "", image_alt: "" },
    fields: [
      { key: "title", label: "Service name", type: "text" },
      { key: "body", label: "Description", type: "textarea", rows: 4 },
      { key: "image_url", label: "Image", type: "image" },
      { key: "image_alt", label: "Image description", type: "text" },
    ],
  },
  process_steps: {
    table: "process_steps",
    title: "Process",
    description: "The numbered steps explaining how you work.",
    titleKey: "title",
    addLabel: "Add step",
    blank: { number: "", title: "New step", description: "" },
    fields: [
      { key: "number", label: "Step number", type: "text", hint: "For example 01" },
      { key: "title", label: "Step name", type: "text" },
      { key: "description", label: "Description", type: "textarea", rows: 3 },
    ],
  },
  testimonials: {
    table: "testimonials",
    title: "Testimonials",
    description: "Client quotes and the photograph shown beside them.",
    titleKey: "name",
    addLabel: "Add testimonial",
    blank: { name: "New client", quote: "", portrait_url: "", image_url: "", image_alt: "" },
    fields: [
      { key: "name", label: "Client name", type: "text" },
      { key: "quote", label: "Quote", type: "textarea", rows: 5 },
      { key: "portrait_url", label: "Client portrait", type: "image" },
      { key: "image_url", label: "Project photograph", type: "image" },
      { key: "image_alt", label: "Photograph description", type: "text" },
    ],
  },
  nav_links: {
    table: "nav_links",
    title: "Navigation",
    description: "The links across the top of the website.",
    titleKey: "label",
    addLabel: "Add link",
    blank: { label: "New link", href: "#" },
    fields: [
      { key: "label", label: "Link text", type: "text" },
      {
        key: "href",
        label: "Link target",
        type: "text",
        hint: "A section on the page such as #projects, or a full https:// address.",
      },
    ],
  },
  social_links: {
    table: "social_links",
    title: "Social links",
    description: "The icons in the footer. Platform picks the icon.",
    titleKey: "label",
    addLabel: "Add social link",
    blank: { platform: "instagram", label: "Instagram", url: "" },
    fields: [
      {
        key: "platform",
        label: "Platform",
        type: "text",
        hint: "instagram, facebook, linkedin, youtube, x or pinterest",
      },
      { key: "label", label: "Name", type: "text" },
      { key: "url", label: "Address", type: "text", hint: "The full https:// link" },
    ],
  },
  footer_links: {
    table: "footer_links",
    title: "Footer links",
    description: "Grouped by column heading — rows sharing a heading appear together.",
    titleKey: "label",
    addLabel: "Add link",
    blank: { column_label: "Studio", label: "New link", href: "#", is_external: false },
    fields: [
      { key: "column_label", label: "Column heading", type: "text" },
      { key: "label", label: "Link text", type: "text" },
      { key: "href", label: "Link target", type: "text", hint: "For example #projects or https://instagram.com/…" },
    ],
  },
};
