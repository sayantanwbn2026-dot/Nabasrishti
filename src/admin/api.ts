import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { compressImage } from "./compressImage";

/** Every table the CMS can edit, and the order rows are listed in. */
export const TABLES = {
  site_settings: { order: null },
  projects: { order: "position" },
  project_blocks: { order: "position" },
  home_sections: { order: "position" },
  transformations: { order: "position" },
  sketches: { order: "position" },
  pricing_packages: { order: "position" },
  services: { order: "position" },
  process_steps: { order: "position" },
  testimonials: { order: "position" },
  articles: { order: "position" },
  footer_links: { order: "position" },
  social_links: { order: "position" },
  nav_links: { order: "position" },
  article_blocks: { order: "position" },
  enquiries: { order: null },
  media: { order: "created_at" },
} as const;

export type TableName = keyof typeof TABLES;

function client() {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  return supabase;
}

/**
 * Turns the database's refusals into something the studio can act on.
 *
 * Every write here is gated on the signed-in address appearing in the
 * CMS user list. When it does not, Postgres answers "new row violates
 * row-level security policy" — true, and useless to anyone who did not
 * write the policy. It says nothing about which account is signed in or
 * what would fix it, and it looks identical whether one upload failed or
 * the whole CMS is locked out.
 *
 * This happened for real: the studio account was recreated under a
 * slightly different address and the list still named the old one, so
 * every save and upload failed with that sentence and nothing else.
 */
export function describeWriteError(error: unknown, signedInAs?: string): Error {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : JSON.stringify(error);

  if (/row-level security|violates row-level/i.test(raw)) {
    const who = signedInAs ? ` You are signed in as ${signedInAs}.` : "";
    return new Error(
      "This account is not on the CMS user list, so the database refused " +
        `the change.${who} Add the address to the cms_users table in ` +
        "Supabase, then sign out and back in.",
    );
  }

  if (/jwt|token is expired|invalid claim/i.test(raw)) {
    return new Error("Your session has expired. Sign out and back in.");
  }

  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return new Error(
      "Could not reach the database. Check the connection and try again.",
    );
  }

  return error instanceof Error ? error : new Error(raw);
}

/** Admin reads bypass the published filter — editors see drafts too. */
export function useRows<T>(table: TableName) {
  return useQuery({
    queryKey: ["admin", table],
    queryFn: async (): Promise<T[]> => {
      const order = TABLES[table].order;
      let query = client().from(table).select("*");
      if (order) query = query.order(order, { ascending: true });
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as T[];
    },
  });
}

export function useSettingsRow<T>() {
  return useQuery({
    queryKey: ["admin", "site_settings"],
    queryFn: async (): Promise<T> => {
      const { data, error } = await client()
        .from("site_settings")
        .select("*")
        .eq("id", 1)
        .single();
      if (error) throw error;
      return data as T;
    },
  });
}

/** Wraps a write failure with the address it was attempted under. */
async function explain(
  db: NonNullable<typeof supabase>,
  error: unknown,
): Promise<Error> {
  const { data } = await db.auth.getUser();
  return describeWriteError(error, data.user?.email);
}

/** Invalidates both the admin cache and the public site's cache. */
function useRefresh(table: TableName) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["admin", table] });
    queryClient.invalidateQueries({ queryKey: [table] });
    // Projects carry their blocks, so a block change refreshes projects too.
    if (table === "project_blocks") {
      queryClient.invalidateQueries({ queryKey: ["admin", "projects"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    }
    if (table === "article_blocks") {
      queryClient.invalidateQueries({ queryKey: ["admin", "articles"] });
      queryClient.invalidateQueries({ queryKey: ["articles"] });
    }
  };
}

export function useSaveRow(table: TableName) {
  const refresh = useRefresh(table);
  return useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      const db = client();
      const { error } = await db.from(table).update(row).eq("id", row.id);
      if (error) throw await explain(db, error);
    },
    onSuccess: refresh,
  });
}

export function useCreateRow(table: TableName) {
  const refresh = useRefresh(table);
  return useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      const db = client();
      const { data, error } = await db.from(table).insert(row).select().single();
      if (error) throw await explain(db, error);
      return data;
    },
    onSuccess: refresh,
  });
}

export function useDeleteRow(table: TableName) {
  const refresh = useRefresh(table);
  return useMutation({
    mutationFn: async (id: string) => {
      const db = client();
      const { error } = await db.from(table).delete().eq("id", id);
      if (error) throw await explain(db, error);
    },
    onSuccess: refresh,
  });
}

/** Writes a whole list's positions in one round trip. */
export function useReorder(table: TableName) {
  const refresh = useRefresh(table);
  return useMutation({
    mutationFn: async (rows: { id: string; position: number }[]) => {
      await Promise.all(
        rows.map((row) =>
          client().from(table).update({ position: row.position }).eq("id", row.id),
        ),
      );
    },
    onSuccess: refresh,
  });
}

/**
 * Copies a project or journal post, with every block on its page.
 *
 * The copy arrives hidden and is left for the editor to rename, so a
 * duplicate can never quietly appear on the live site under a name that
 * reads like the original.
 */
export function useDuplicatePage(
  table: "projects" | "articles",
  blockTable: "project_blocks" | "article_blocks",
  parentKey: "project_id" | "article_id",
) {
  const refreshParent = useRefresh(table);
  const refreshBlocks = useRefresh(blockTable);

  return useMutation({
    mutationFn: async (id: string) => {
      const db = client();

      const { data: source, error: readError } = await db
        .from(table)
        .select("*")
        .eq("id", id)
        .single();
      if (readError) throw readError;

      const { id: _id, created_at: _created, ...rest } = source as Record<
        string,
        unknown
      >;
      const stamp = Date.now();
      const copy = {
        ...rest,
        title: `${(rest.title as string) ?? "Untitled"} (copy)`,
        slug: `${(rest.slug as string) ?? "page"}-copy-${stamp}`,
        position: Number(rest.position ?? 0) + 1,
        is_published: false,
      };

      const { data: created, error: createError } = await db
        .from(table)
        .insert(copy)
        .select()
        .single();
      if (createError) throw createError;

      const newId = (created as { id: string }).id;

      const { data: blocks, error: blockError } = await db
        .from(blockTable)
        .select("*")
        .eq(parentKey, id);
      if (blockError) throw blockError;

      if (blocks && blocks.length > 0) {
        const copies = (blocks as Record<string, unknown>[]).map((block) => {
          const { id: _blockId, created_at: _blockCreated, ...blockRest } = block;
          return { ...blockRest, [parentKey]: newId };
        });
        const { error: insertError } = await db.from(blockTable).insert(copies);
        if (insertError) throw insertError;
      }

      return created;
    },
    onSuccess: () => {
      refreshParent();
      refreshBlocks();
    },
  });
}

/** Uploads to the `media` bucket and records it in the media table. */
export async function uploadImage(
  file: File,
  /** Told what the compressor did, so the editor sees it rather than
      wondering why the filename changed. */
  onProgress?: (note: string) => void,
): Promise<string> {
  const db = client();

  /* Shrunk here, in the browser, because the storage plan cannot resize
     on request. Without this a phone photograph goes up at two or three
     megabytes and every visitor pays for it on every visit. */
  const { file: upload, note } = await compressImage(file);
  if (note) onProgress?.(note);

  const safeName = upload.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-");
  const path = `${Date.now()}-${safeName}`;

  const { error: uploadError } = await db.storage
    .from("media")
    .upload(path, upload, { cacheControl: "31536000", upsert: false });
  if (uploadError) {
    const { data } = await db.auth.getUser();
    throw describeWriteError(uploadError, data.user?.email);
  }

  const url = db.storage.from("media").getPublicUrl(path).data.publicUrl;
  // Best-effort library entry; a failure here must not lose the upload.
  await db.from("media").insert({ path, url, label: file.name });
  return url;
}
