import { supabase } from "./supabase";
import { getAttribution } from "./attribution";

export type Enquiry = {
  name: string;
  mobile: string;
  /** Where the work is. Free text with suggestions behind it, not a
      closed list: a town nobody thought to list must never cost a lead. */
  city: string;
  service: string;
  comments: string;
  /** Which project the visitor was looking at, when they came from one. */
  context?: string;
};

export type FieldErrors = Partial<Record<keyof Enquiry, string>>;

/**
 * Which of the form's removable fields are on screen.
 *
 * The studio can drop City or Comments from the CMS, and a field nobody
 * can see must never be the reason a lead is refused. Name, mobile and
 * service are not optional anywhere: without them there is nothing to
 * call back or to talk about.
 */
export type AskedFields = {
  city: boolean;
  comments: boolean;
};

const ASK_ALL: AskedFields = { city: true, comments: true };

/** Indian mobile numbers: 10 digits, first digit 6–9. */
const MOBILE = /^[6-9]\d{9}$/;

export function validateEnquiry(
  values: Enquiry,
  asked: AskedFields = ASK_ALL,
): FieldErrors {
  const errors: FieldErrors = {};

  const name = values.name.trim();
  if (!name) errors.name = "Please enter your name.";
  else if (name.length < 2) errors.name = "That name looks too short.";

  const mobile = values.mobile.replace(/\s|-/g, "");
  if (!mobile) errors.mobile = "Please enter your mobile number.";
  else if (!MOBILE.test(mobile))
    errors.mobile = "Enter a 10-digit mobile number starting with 6–9.";

  if (asked.city) {
    const city = values.city.trim();
    if (!city) errors.city = "Please tell us the city or area.";
    else if (city.length < 2) errors.city = "That looks too short.";
    else if (city.length > 80) errors.city = "Please keep this shorter.";
  }

  if (!values.service) errors.service = "Please choose a service.";

  if (asked.comments && values.comments.length > 600)
    errors.comments = "Please keep this under 600 characters.";

  return errors;
}

/**
 * Records the enquiry: the CMS first, then the Google Sheet.
 *
 * The CMS is the studio's own copy and is written whether or not the sheet
 * is configured. The sheet is the marketing team's copy — they do not have
 * CMS logins, and it is where campaign reporting happens — so it also
 * carries the campaign the visitor arrived on.
 *
 * Point VITE_ENQUIRY_ENDPOINT at the Apps Script Web App URL from
 * docs/google-sheets-setup.md. A lead is only ever rejected when neither
 * destination can take it; losing the sheet alone is logged, not surfaced.
 */
/**
 * Where the enquiry came from, as the server saw it.
 *
 * A browser cannot read its own public address, and Apps Script is not
 * told the caller's, so this asks the one server the visitor is already
 * talking to. It is best effort on purpose: the lead matters and the
 * address does not, so a slow or missing answer costs an empty column
 * rather than an enquiry.
 *
 * Worth knowing when reading the sheet: the browser relays this value,
 * so it is evidence rather than proof. Making it tamper-proof would mean
 * routing every lead through the server, which puts a new thing between
 * the visitor and the thank-you page for a column nobody acts on alone.
 */
async function lookUpIp(): Promise<string> {
  try {
    const response = await fetch("/ip.php", {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return "";
    const data = (await response.json()) as { ip?: string };
    return typeof data.ip === "string" ? data.ip : "";
  } catch {
    return "";
  }
}

export async function submitEnquiry(values: Enquiry): Promise<void> {
  const endpoint = import.meta.env.VITE_ENQUIRY_ENDPOINT as string | undefined;

  /* Only worth asking for when there is a sheet to put it in. */
  const ip = endpoint ? await lookUpIp() : "";

  const payload = {
    name: values.name.trim(),
    mobile: values.mobile,
    city: values.city.trim(),
    service: values.service,
    comments: values.comments.trim(),
    // Which CTA produced the lead.
    source: values.context ?? "Timed pop-up",
    page: typeof window === "undefined" ? "" : window.location.pathname,
    submittedAt: new Date().toISOString(),
    // Read by the site's own server; empty when it could not be reached.
    ip,
    /* Which advert paid for it. Read when the visitor first landed, since
       the query string is gone by the time they reach the form. */
    ...getAttribution(),
  };

  /* Every lead is written to the CMS first: that is the studio's own
     record, and it works whether or not the Sheets webhook is configured. */
  let storedInCms = false;
  if (supabase) {
    const { error } = await supabase.from("enquiries").insert({
      name: payload.name,
      mobile: payload.mobile,
      city: payload.city,
      service: payload.service,
      comments: payload.comments,
      source: payload.source,
      page: payload.page,
    });
    if (error) {
      console.error("[enquiry] could not record in the CMS:", error.message);
    } else {
      storedInCms = true;
    }
  }

  if (!endpoint) {
    if (!storedInCms) {
      // Nowhere to put it: fail loudly rather than show a false thank-you.
      throw new Error("Enquiry could not be recorded.");
    }
    return;
  }

  /* Apps Script Web Apps answer the CORS preflight poorly, so this posts as
     text/plain (a "simple" request). doPost still receives the JSON body. */
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      /* Apps Script can be slow to wake. The visitor should not sit on a
         spinner waiting for a copy of a lead the studio already holds. */
      signal: AbortSignal.timeout(8000),
    });
  } catch (networkError) {
    if (!storedInCms) {
      throw new Error("Enquiry could not be recorded.");
    }
    console.error("[enquiry] sheets webhook unreachable:", networkError);
    return;
  }

  if (!response.ok && !storedInCms) {
    throw new Error(`Enquiry failed with status ${response.status}`);
  }

  if (!response.ok) {
    // The studio still has the lead in the CMS; don't fail the visitor.
    console.error("[enquiry] sheets webhook failed:", response.status);
  }
}
