// Apify · blackfalcondata/reclameaqui-scraper: reclamações e reputação da empresa no Reclame Aqui.
import { APIFY_ACTORS } from "../lib/ingest";
import { runApifyActor } from "./http";

/** `company` aceita o slug (ex.: "bora-comer") ou a URL https://www.reclameaqui.com.br/empresa/<slug>/. */
export async function fetchReclameAqui(token: string, company: string, maxComplaints = 30): Promise<unknown[]> {
  return runApifyActor(
    token,
    APIFY_ACTORS.reclameAqui,
    { companies: [company], maxComplaintsPerCompany: maxComplaints, maxItems: maxComplaints + 1 },
    maxComplaints + 1,
  );
}
