import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { compressImage } from "./compressImage";
import { useRows } from "./api";

type MediaRow = { id: string; url: string; path: string; label: string };

type Report = {
  label: string;
  beforeKB: number;
  afterKB: number;
  status: "smaller" | "skipped" | "failed";
  detail?: string;
};

const kb = (n: number) => Math.round(n / 1024);

/**
 * Shrinks pictures that were uploaded before the editor started doing it.
 *
 * New uploads are compressed on the way in, but anything already in the
 * library is whatever was first chosen — and a run of PNG photographs
 * came to 26MB across the home page, the slowest taking nine seconds to
 * arrive.
 *
 * Each file is written back to the path it already occupies, so its
 * address never changes and nothing that points at it has to be found
 * and updated. That is the whole reason this is safe to run: there is no
 * list of references to get wrong, because there are no new references.
 */
export function ImagesPanel() {
  const { data: media = [], isLoading } = useRows<MediaRow>("media");
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [reports, setReports] = useState<Report[]>([]);

  const run = async () => {
    if (!supabase) return;
    setRunning(true);
    setReports([]);
    setDone(0);

    const out: Report[] = [];
    for (const row of media) {
      try {
        const response = await fetch(row.url, { cache: "no-store" });
        if (!response.ok) throw new Error(`fetch ${response.status}`);
        const blob = await response.blob();
        const original = new File([blob], row.label || row.path, {
          type: blob.type,
        });

        const { file } = await compressImage(original);

        if (file.size >= original.size) {
          out.push({
            label: row.label || row.path,
            beforeKB: kb(original.size),
            afterKB: kb(original.size),
            status: "skipped",
            detail: "already small",
          });
        } else {
          /* Same path, so the public URL is unchanged and every page,
             project and block that already points here keeps working.
             The stored type changes to image/webp, which is what the
             browser reads — the extension in the name is decoration. */
          const { error } = await supabase.storage
            .from("media")
            .upload(row.path, file, {
              upsert: true,
              cacheControl: "31536000",
              contentType: file.type,
            });
          if (error) throw error;

          out.push({
            label: row.label || row.path,
            beforeKB: kb(original.size),
            afterKB: kb(file.size),
            status: "smaller",
          });
        }
      } catch (error) {
        out.push({
          label: row.label || row.path,
          beforeKB: 0,
          afterKB: 0,
          status: "failed",
          detail: error instanceof Error ? error.message : String(error),
        });
      }

      setDone((n) => n + 1);
      setReports([...out]);
    }

    setRunning(false);
  };

  const saved = reports
    .filter((r) => r.status === "smaller")
    .reduce((total, r) => total + (r.beforeKB - r.afterKB), 0);

  return (
    <section className="apanel">
      <header className="apanel__head">
        <h2>Images</h2>
        <p className="apanel__hint">
          Pictures uploaded from now on are shrunk automatically. This
          re-does the ones already in the library. Each file keeps its
          address, so nothing on the website needs changing afterwards —
          the pages simply get lighter.
        </p>
      </header>

      <div className="aimg-opt">
        <button
          type="button"
          className="abtn"
          onClick={run}
          disabled={running || isLoading || media.length === 0}
        >
          {running
            ? `Working… ${done} of ${media.length}`
            : `Shrink ${media.length} image${media.length === 1 ? "" : "s"}`}
        </button>

        {saved > 0 ? (
          <p className="aimg-opt__saved">
            {saved >= 1024
              ? `${(saved / 1024).toFixed(1)}MB`
              : `${saved}KB`}{" "}
            saved so far.
          </p>
        ) : null}
      </div>

      {reports.length > 0 ? (
        <ul className="aimg-opt__list">
          {reports.map((r, index) => (
            <li key={`${r.label}-${index}`} className={`aimg-opt__${r.status}`}>
              <span className="aimg-opt__name">{r.label}</span>
              <span className="aimg-opt__size">
                {r.status === "smaller"
                  ? `${r.beforeKB}KB → ${r.afterKB}KB`
                  : r.status === "skipped"
                    ? r.detail
                    : `failed — ${r.detail}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {!running && reports.length > 0 ? (
        <p className="apanel__hint">
          Reload the website to see the lighter versions. A browser that
          already has the old file may hold it for a while; a hard reload
          clears that.
        </p>
      ) : null}
    </section>
  );
}
